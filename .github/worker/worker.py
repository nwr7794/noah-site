"""Build independent GitHub issues on isolated runners. The README beside this file explains the system.

pick      choose up to three ready issues
work      run the model and the checks, with read access only
publish   push the result for review, or move the task up a level, then report to Mission Control
backup    let Codex accept easy tasks that wait too long for Claude
"""
from datetime import datetime
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

BRAIN = "https://nwr7794--brain-connections.us-east.modal.run/worker/"
AUDIENCE = "brain-workers"
UP = {"easy": "medium", "medium": "hard"}  # Claude or Codex does hard tasks.
TRIES = 2  # The first try, then one repair with the check output.
REFUSALS = 5  # Errors in a row from the model provider, about a minute.
AGENT_MINUTES, CHECK_MINUTES = 20, 15
LATE = 5 * 60  # Seconds before a review is late and Codex steps in.
CODEX = "chatgpt-codex-connector[bot]"  # Only this GitHub app can use the name.
PROTECTED = [".github", "check.sh", "AGENTS.md", "CLAUDE.md"]  # A worker cannot change its own rules.
OUT = Path("out")
TREE = Path("tree")
REPO = os.getenv("GITHUB_REPOSITORY", "")
RUN = f"https://github.com/{REPO}/actions/runs/{os.getenv('GITHUB_RUN_ID', '')}"


class Paused(Exception):
    """The setup needs a fix. The task is not at fault, so it keeps its level."""


class Broken(Paused):
    """A pause that Claude or Codex can fix in the repository."""


def send(url, token, body=None, method=None):
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(url, data, method=method, headers={
        "Authorization": "Bearer " + token, "Content-Type": "application/json", "Accept": "application/json"})
    with urllib.request.urlopen(request, timeout=60) as response:
        return json.loads(response.read() or b"null")


def github(path, body=None, method=None):
    return send(f"https://api.github.com/repos/{REPO}/{path}", os.environ["GH_TOKEN"], body, method)


def listing(path):
    """Every page, so that a long project still counts correctly."""
    found, page = [], 1
    while True:
        batch = github(f"{path}{'&' if '?' in path else '?'}per_page=100&page={page}")
        found += batch
        if len(batch) < 100:
            return found
        page += 1


def brain(action, body):
    """GitHub signs a short token that names this repository and workflow. Brain needs no stored secret."""
    identity = send(f"{os.environ['ACTIONS_ID_TOKEN_REQUEST_URL']}&audience={AUDIENCE}",
                    os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"])["value"]
    return send(BRAIN + action, identity, body)


def age(when):
    return time.time() - datetime.fromisoformat(when).timestamp()


def labels(issue):
    return {label["name"] for label in issue["labels"]}


def level_of(issue):
    return next((level for level in UP if f"worker:{level}" in labels(issue)), None)


def trusted(item):
    """Follow only text from the owner or from this workflow, also in a public repository."""
    return item["user"]["login"] in (REPO.split("/")[0], "github-actions[bot]")


def ready():
    """Labelled tasks with nothing open in front of them, oldest first."""
    tasks = [i for level in UP for i in listing(f"issues?state=open&labels=worker:{level}") if "pull_request" not in i]
    for issue in sorted(tasks, key=lambda i: i["number"]):
        if trusted(issue) and not labels(issue).intersection({"needs-noah", "worker:review", "worker:hard"}):
            if unblocked(issue):
                yield issue


def branch_for(issue):
    try:
        return f"project/{github(f'issues/{issue['number']}/parent')['number']}"
    except urllib.error.HTTPError as error:
        if error.code != 404:
            raise
        return f"project/{issue['number']}"


def unblocked(issue):
    return all(b["state"] == "closed" for b in listing(f"issues/{issue['number']}/dependencies/blocked_by"))


def in_review(tasks):
    return [t for t in tasks if t["state"] == "open" and "worker:review" in labels(t)]


def projects():
    """Each open project with its tasks."""
    return [(p, listing(f"issues/{p['number']}/sub_issues")) for p in listing("issues?state=open&labels=project")]


def for_claude(tasks):
    """What waits for Claude or Codex in one project, in a few words."""
    review = [t["number"] for t in in_review(tasks)]
    build = [t["number"] for t in tasks if t["state"] == "open" and "worker:hard" in labels(t)
             and "needs-noah" not in labels(t) and unblocked(t)]
    unread = [t["number"] for t in tasks if "worker:codex" in labels(t)]  # Accepted by Codex only.
    return " ".join(f"{verb} {', '.join(f'#{n}' for n in numbers)}."
                    for verb, numbers in (("Review", review), ("Build", build), ("Read", unread)) if numbers)


def pulls(number):
    """The open pull request of a project."""
    return github(f"pulls?state=open&head={REPO.split('/')[0]}:project/{number}")


def wake(number, message):
    """Mark the project's pull request. That wakes the Claude session that watches it, and sends no email."""
    for pull in pulls(number):
        github(f"statuses/{pull['head']['sha']}", dict(
            state="failure", context="Claude review", description=message[:140],
            target_url=f"https://github.com/{REPO}/issues/{number}"))


def remind():
    """A wake can get lost, so the schedule repeats it while something waits."""
    for parent, tasks in projects():
        if message := for_claude(tasks):
            wake(parent["number"], message)


def snapshot():
    """Progress for Mission Control."""
    found, decisions = [], {}
    for parent, tasks in projects():
        number = parent["number"]
        found_pulls = pulls(number)
        watch = ("missing" if not found_pulls else "confirmed" if any(
            "<!-- review-subscribed -->" in (pr.get("body") or "") for pr in found_pulls) else "unknown")
        for t in tasks:
            if t["state"] == "open" or t.get("state_reason") == "not_planned":
                decisions[t["number"]] = "open"
            elif t.get("closed_at") and t.get("state_reason") != "not_planned":
                decisions[t["number"]] = [t["closed_at"], "<!-- lead-rewrite -->" in (t.get("body") or "")]
        left, review = [t for t in tasks if t["state"] == "open"], in_review(tasks)
        found.append(dict(
            number=parent["number"], title=parent["title"], total=len(tasks), done=len(tasks) - len(left),
            watch=watch, runnable=any(level_of(t) and trusted(t) and "needs-noah" not in labels(t)
                                      and unblocked(t) for t in left),
            cheap=sum(bool(level_of(t)) for t in left), hard=sum("worker:hard" in labels(t) for t in left),
            review=len(review), since=min((t["updated_at"] for t in review), default="")))
    needs = [dict(number=i["number"], title=i["title"]) for i in listing("issues?state=open&labels=needs-noah")]
    return dict(projects=found, needs=needs, decisions=dict(sorted(decisions.items(), reverse=True)[:500]))


def output(**values):
    with open(os.environ["GITHUB_OUTPUT"], "a") as file:
        file.writelines(f"{name}={value}\n" for name, value in values.items())


def scope(issue):
    """Only explicit, exact repository paths grant permission to batch."""
    lines = re.findall(r"^<!-- parallel: ([a-zA-Z0-9_./ -]+) -->$", issue["body"] or "", re.M)
    if len(lines) != 1 or level_of(issue) != "easy":
        return set()
    paths = set(lines[0].split())
    if any(path.startswith(("/", "-")) or str(Path(path)) != path or
           any(part in ("", ".", "..", ".git") for part in path.split("/")) or
           path.split("/")[0] in PROTECTED for path in paths):
        return set()
    return paths


def batch(issues, limit):
    chosen, used = [], set()
    for issue in issues:
        paths = scope(issue)
        if chosen and (not paths or any(a == b or a.startswith(b + "/") or b.startswith(a + "/")
                                        for a in used for b in paths)):
            continue
        if any(i["number"] == issue["number"] for i in chosen):
            continue
        chosen.append(issue)
        used.update(paths)
        if not paths or len(chosen) >= min(limit, 3):
            break
    return chosen


def pick():
    status = snapshot()
    scheduled = os.getenv("GITHUB_EVENT_NAME") == "schedule"
    if (scheduled and any(for_claude(tasks) for _, tasks in projects())) or any(p["since"] and age(p["since"]) >= LATE
                        for p in status["projects"]):
        output(remind="yes")
    reply = brain("report", status) or {}
    issues = batch(ready(), reply.get("parallel", 1))
    OUT.mkdir(exist_ok=True)
    for slot, issue in enumerate(issues, 1):
        comments = [c["body"] for c in listing(f"issues/{issue['number']}/comments") if trusted(c)]
        task = dict(number=issue["number"], title=issue["title"], body=issue["body"] or "", level=level_of(issue),
                    branch=branch_for(issue), comments=[c[:6000] for c in comments[-3:]],
                    paths=sorted(scope(issue)) if len(issues) > 1 else [])
        name = f"task-{slot}.json"
        (OUT / name).write_text(json.dumps(task))
        output(**{f"slot{slot}": issue["number"]})
        print(f"Task {slot}: #{issue['number']} ({task['level']})")


def run_id(number):
    return f"{os.environ['GITHUB_RUN_ID']}.{os.getenv('GITHUB_RUN_ATTEMPT', '1')}.{number}"


def git(*args, cwd=TREE):
    return subprocess.run(["git", "-c", "core.hooksPath=/dev/null", *args], cwd=cwd, check=True,
                          capture_output=True, text=True).stdout.strip()


def clean_env(**extra):
    """Model-written code gets no token and no key."""
    keep = ("PATH", "HOME", "LANG", "USER", "SHELL", "TMPDIR", "CI")
    return {name: os.environ[name] for name in keep if name in os.environ} | extra


def shell(command, minutes, cwd=TREE):
    """Return True and the output, or False and the end of the output."""
    process = subprocess.Popen(["bash", "-c", command], cwd=cwd, env=clean_env(), text=True, errors="replace",
                               stdout=subprocess.PIPE, stderr=subprocess.STDOUT, start_new_session=True)
    try:
        text, _ = process.communicate(timeout=minutes * 60)
    except subprocess.TimeoutExpired:
        stop(process)
        return False, f"Stopped after {minutes} minutes."
    return process.returncode == 0, text[-6000:]


def stop(process):
    try:
        os.killpg(process.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass


def prompt(task):
    notes = "\n\n".join(task["comments"])
    return f"""Complete this task in the current directory. Read AGENTS.md first if it exists.

# {task['title']}

{task['body']}
{f'{chr(10)}# Notes from earlier attempts{chr(10)}{notes}{chr(10)}' if notes else ''}
# Rules
- Do only this task. Keep the change small and match the code around it.
- Run ./check.sh, and any check in the task, before you finish. Never weaken or delete a test to pass.
- You cannot change .github, check.sh, AGENTS.md or CLAUDE.md.
- Do not commit. Do not work outside this directory.
- Nobody can answer questions. If the task cannot be done as written, change nothing and say why.
- End with two or three plain sentences on what you changed and what you are unsure about."""


def agent(text, access, spend, session=None):
    """Run OpenCode once. Stop it at the cost limit. Return its last message and its session."""
    config = {"autoupdate": False, "share": "disabled", "snapshot": False,
              "permission": {"external_directory": "deny", "question": "deny"}} | access.get("config", {})
    command = ["opencode", "run", "--auto", "--format", "json", "-m", access["model"],
               "--title", "worker", "--print-logs", "--log-level", "ERROR"]
    command += ["--session", session] if session else []
    process = subprocess.Popen(command, cwd=TREE, start_new_session=True, text=True, errors="replace",
                               stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                               env=clean_env(OPENCODE_API_KEY=access["key"], OPENCODE_CONFIG_CONTENT=json.dumps(config)))
    refused = []

    def watch():
        # OpenCode retries a used-up budget or an outage forever and reports it only in its log.
        for line in process.stderr:
            if 'message="stream error"' in line and "mode=primary" in line:
                refused.append(line.partition("error.error=")[2].strip().strip('"'))
                if len(refused) >= REFUSALS:
                    stop(process)

    watcher = threading.Thread(target=watch, daemon=True)
    watcher.start()
    timed_out = threading.Event()
    timer = threading.Timer(AGENT_MINUTES * 60, lambda: (timed_out.set(), stop(process)))
    timer.start()
    said, problem = "", ""
    try:
        process.stdin.write(text)
        process.stdin.close()
        for line in process.stdout:
            try:
                event = json.loads(line)
            except ValueError:
                continue
            session = event.get("sessionID") or session
            part = event.get("part") or {}
            if event.get("type") == "text":
                said = part.get("text") or said
            elif event.get("type") == "step_finish":
                refused.clear()
                spend["cost"] += part.get("cost") or 0
                tokens = part.get("tokens") or {}
                spend["tokens"] += (tokens.get("input") or 0) + (tokens.get("output") or 0)
                print(f"step, ${spend['cost']:.4f} so far", flush=True)
                if spend["cost"] >= access["max_cost"]:
                    stop(process)
                    return "Stopped at the cost limit.", session, False
            elif event.get("type") == "error":
                error = event.get("error") or {}
                data = error.get("data") or {}
                problem = f"{data.get('statusCode') or ''} {data.get('message') or error.get('name') or 'error'}".strip()
        process.wait()
        watcher.join(5)
    finally:
        timer.cancel()
        stop(process)
    if len(refused) >= REFUSALS:
        raise Paused(f"The model did not answer: {refused[-1][:200]}")
    if timed_out.is_set():
        return f"Stopped after {AGENT_MINUTES} minutes.", session, False
    if problem or process.returncode:
        # A refused key, empty credits or an outage would fail every task in the same way.
        raise Paused(f"OpenCode could not run the model: {problem[:200] or 'no details'}")
    return said, session, True


def protect(base):
    """Undo any change to the files that control the worker."""
    for path in PROTECTED:
        git("rm", "-rfq", "--cached", "--ignore-unmatch", path)
        target = TREE / path
        if target.is_symlink() or target.is_file():
            target.unlink()
        elif target.exists():
            shutil.rmtree(target)
        if git("ls-tree", base, path):
            git("checkout", base, "--", path)


def checks(task):
    """The repository check, then each ```check block in the issue."""
    blocks = re.findall(r"^```check\r?\n(.*?)^```", task["body"], re.S | re.M)
    for command in ["./check.sh", *(b.replace("\r", "") for b in blocks)]:
        passed, text = shell(f"set -eo pipefail\n{command}", CHECK_MINUTES)
        if not passed:
            return False, f"$ {command.strip()}\n{text}"
    return True, ""


def attempt(task, access, result):
    main = git("rev-parse", "HEAD", cwd=".")
    try:
        base = git("rev-parse", f"refs/remotes/origin/{task['branch']}", cwd=".")
    except subprocess.CalledProcessError:
        base = main  # The first task of a project starts from main.
    git("worktree", "add", "-q", "--detach", str(TREE), base, cwd=".")
    if not (TREE / "check.sh").exists():
        raise Broken("This repository has no check.sh")
    setup = Path(".github/worker/setup.sh").resolve()
    if setup.exists():
        passed, text = shell(f"bash {setup}", CHECK_MINUTES)
        if not passed:
            print(text)
            raise Broken("setup.sh failed")
    passed, text = shell("./check.sh", CHECK_MINUTES)
    if not passed:
        print(text)
        raise Broken(f"Checks already fail on {task['branch'] if base != main else 'main'}")
    ask, session = prompt(task), None
    for number in range(1, TRIES + 1):
        result["tries"] = number
        said, session, finished = agent(ask, access, result, session)
        result["summary"] = said[-1500:]
        protect(base)
        git("add", "-A")
        changed = subprocess.run(["git", "diff", "--cached", "--quiet", base], cwd=TREE).returncode
        passed, text = checks(task) if changed else (False, "No files changed.")
        print(f"Try {number}: {'passed' if passed else 'failed'}\n{text}")
        if passed:
            git("add", "-A")
            protect(base)
            git("reset", "-q", "--soft", base)
            git("-c", "user.name=Brain worker", "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com",
                "commit", "-qm", f"[AI] {task['title']} (#{task['number']})\n\nModel: {access['model']}")
            git("update-ref", "refs/heads/worker-result", "HEAD")
            git("bundle", "create", str((OUT / "work.bundle").resolve()), f"{base}..refs/heads/worker-result")
            return result.update(outcome="done", note="", base=base)
        result.update(outcome="failed", reason="checks" if changed else "no changes", note=text[-3000:])
        if not finished or result["cost"] >= access["max_cost"] or not session:
            return
        ask = f"The checks failed. Fix the cause and keep to the same rules.\n\n{text}"


def work():
    task = json.loads((OUT / "task.json").read_text())
    result = dict(outcome="paused", note="", summary="", cost=0.0, tokens=0, model="", started=int(time.time()))
    try:
        access = brain("key", dict(id=run_id(task["number"]), number=task["number"], title=task["title"], level=task["level"], url=RUN))
        if access.get("paused"):
            raise Paused(access["paused"])
        print(f"::add-mask::{access['key']}")
        result["model"] = access["model"]
        attempt(task, access, result)
    except Paused as reason:
        result.update(outcome="paused", note=str(reason), broken=isinstance(reason, Broken))
    finally:
        result["seconds"] = int(time.time()) - result["started"]
        (OUT / "result.json").write_text(json.dumps(result))
        print(f"Outcome: {result['outcome']}. {result['note'][:300]}")


def refresh():
    """One offline retry in a fresh read-only checkout. Never run checks in publish."""
    file = OUT / "result.json"
    if not file.exists():
        return
    result = json.loads(file.read_text())
    if result["outcome"] != "done":
        return
    task = json.loads((OUT / "task.json").read_text())
    ref = "refs/remotes/origin/" + task["branch"]
    if not git("branch", "-r", "--list", "origin/" + task["branch"], cwd="."):
        ref = "refs/remotes/origin/main"
    base = git("rev-parse", ref, cwd=".")
    if base == result["base"]:
        return
    bundle = str((OUT / "work.bundle").resolve())
    git("fetch", "-q", "--no-tags", bundle, "refs/heads/worker-result", cwd=".")
    commit = git("rev-parse", "FETCH_HEAD", cwd=".")
    if (git("show", "-s", "--format=%P", commit, cwd=".") != result["base"]
            or git("diff", "--no-renames", "--name-only", result["base"], commit, "--", *PROTECTED, cwd=".")):
        return
    git("worktree", "add", "-q", "--detach", str(TREE), base, cwd=".")
    try:
        git("-c", "user.name=Brain worker", "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com",
            "cherry-pick", commit)
    except subprocess.CalledProcessError:
        result.update(outcome="failed", reason="branch conflict", note="Cannot apply to the current branch.")
    else:
        setup = Path(".github/worker/setup.sh").resolve()
        if setup.exists() and not shell(f"bash {setup}", CHECK_MINUTES)[0]:
            result.update(outcome="paused", broken=True, note="setup.sh failed during recheck")
        else:
            passed, note = checks(task)
            if passed and git("show", "-s", "--format=%P", "HEAD") == base:
                git("update-ref", "refs/heads/worker-result", "HEAD")
                git("bundle", "create", bundle, f"{base}..refs/heads/worker-result")
                result.update(base=base, refreshed=True)
            else:
                result.update(outcome="failed", reason="recheck", note=note[-3000:])
    file.write_text(json.dumps(result))
    output(refreshed="yes")


def current_task(task):
    issue = github(f"issues/{task['number']}")
    return (trusted(issue) and issue["state"] == "open" and level_of(issue) == task["level"]
            and not labels(issue).intersection({"needs-noah", "worker:review", "worker:hard"})
            and unblocked(issue) and issue["title"] == task["title"] and (issue["body"] or "") == task["body"]
            and branch_for(issue) == task["branch"])


def push(task, base):
    """Only the trusted publisher can append a checked commit to the intended branch."""
    if (not re.fullmatch(r"project/[1-9][0-9]*", task["branch"])
            or not re.fullmatch(r"[0-9a-f]{40}", base) or not current_task(task)):
        return None
    head = subprocess.run(["git", "rev-parse", "-q", "--verify", f"refs/remotes/origin/{task['branch']}"],
                          capture_output=True, text=True).stdout.strip()
    expected = head or git("rev-parse", "refs/remotes/origin/main", cwd=".")
    if base != expected:
        return None
    result = "refs/heads/worker-result"
    git("fetch", "-q", "--no-tags", str((OUT / "work.bundle").resolve()), f"{result}:{result}", cwd=".")
    if git("show", "-s", "--format=%P", result, cwd=".") != expected:
        return None

    def protected(revision):
        return git("diff", "--no-renames", "--name-only", expected, revision, "--", *PROTECTED, cwd=".")

    if task.get("paths"):
        changed = subprocess.check_output(["git", "diff", "--no-renames", "--name-only", "-z", expected, result])
        if not set(changed.rstrip(b"\0").split(b"\0")).issubset(p.encode() for p in task["paths"]):
            return None
    if protected(result):
        return None
    git("checkout", "-q", "--detach", expected, cwd=".")
    try:
        git("-c", "user.name=Brain worker", "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com",
            "cherry-pick", "refs/heads/worker-result", cwd=".")
    except subprocess.CalledProcessError:
        return None
    if protected("HEAD"):
        return None
    git("push", "-q", "origin", f"HEAD:refs/heads/{task['branch']}", cwd=".")
    return git("rev-parse", "HEAD", cwd=".")


def add_note(number, text):
    """Notes go in the issue text. A comment would send an email each time."""
    body = github(f"issues/{number}")["body"] or ""
    github(f"issues/{number}", {"body": f"{body}\n\n---\n{text}"}, "PATCH")


def move(number, old, new):
    # Add first. If the second call fails, the task stays visible in a queue.
    github(f"issues/{number}/labels", {"labels": [f"worker:{new}"]})
    github(f"issues/{number}/labels/worker:{old}", method="DELETE")


def quiet(text):
    """Model text must not notify anyone or end its own block."""
    return text.replace("@", "@\u200b").replace("```", "'''")


def publish():
    task = json.loads((OUT / "task.json").read_text())
    file = OUT / "result.json"
    # A job that was cut off leaves no result. Treat it as a failed try, so that it cannot repeat forever.
    result = json.loads(file.read_text()) if file.exists() else dict(
        outcome="failed", note="The job stopped before it finished.", summary="", cost=None, tokens=0, model="", seconds=0)
    number, level = task["number"], task["level"]
    if not current_task(task):
        result.update(outcome="paused", note="Task changed while building. Check the new task before retrying.")
    if result["outcome"] == "done":
        result["commit"] = push(task, result["base"])
        if not result["commit"]:
            result.update(outcome="failed", reason="publisher", note="The publisher rejected a stale, conflicting or disallowed change.")
    cost = "unknown" if result["cost"] is None else f"${result['cost']:.3f}"
    facts = f"{result['model'] or level} · {cost} · [run]({RUN})"
    if result["outcome"] == "done":
        add_note(number, f"**Built and passed the checks** in {result['commit'][:10]} on `{task['branch']}`. {facts}\n\n"
                         f"{quiet(result['summary'])}\n\n<!-- built: {result['commit']} {level} -->")
        move(number, level, "review")
    elif result["outcome"] == "failed":
        add_note(number, f"**Failed as {level}.** Moved to {UP[level]}. {facts}\n\n{quiet(result['summary'])}\n\n"
                         f"```\n{quiet(result['note'])}\n```")
        move(number, level, UP[level])
    project = int(task["branch"].split("/")[1])
    if result.get("broken"):
        wake(project, f"Workers paused. {result['note']}")
    elif result["outcome"] == "done" or result["outcome"] == "failed" and UP[level] == "hard":
        wake(project, for_claude(listing(f"issues/{project}/sub_issues")) or f"Look at #{number}.")
    brain("report", snapshot() | {"run": dict(
        id=run_id(number), number=number, title=task["title"],
        level=level, url=RUN, **{k: result[k] for k in ("outcome", "model", "cost", "tokens", "seconds")},
        tries=result.get("tries", 0), refreshed=result.get("refreshed", False),
        reason=result.get("reason", "interrupted") if result["outcome"] == "failed" else "",
        # Check output can hold project data, so only a pause reason leaves GitHub.
        note=result["note"] if result["outcome"] == "paused" else "")})
    # A pause would stop the next task too. The schedule tries again later.
    output(paused="yes" if result["outcome"] == "paused" else "no")


def codex_review(pull):
    """What Codex says about its latest review. It keeps this in one comment. An unknown format counts as no review."""
    for comment in reversed(listing(f"issues/{pull['number']}/comments")):
        found = re.search(r"<!-- codex-review-state:v1 (\{.*\}) -->", comment["body"] or "")
        if found and comment["user"]["login"] == CODEX:
            review = json.loads(found[1]).get("code_review") or {}
            if review.get("status") == "running" and age(comment["updated_at"]) > 30 * 60:
                return {}  # It stopped without an answer.
            return review
    return {}


def built(task):
    """The commit and level that publish recorded. It comes last, after any text from the model."""
    return (re.findall(r"^<!-- built: ([0-9a-f]{40}) (\w+) -->$", (task["body"] or "").replace("\r", ""), re.M)
            or [("", "")])[-1]


def covers(review, commit):
    """Codex looked at this commit or a later one, and nothing it ever found is still open."""
    return (review.get("status") == "completed" and review.get("has_any_findings") is False
            and review.get("has_unresolved_findings") is False
            and github(f"compare/{commit}...{review['commit_sha']}")["status"] in ("ahead", "identical"))


def accept(task, commit):
    number = task["number"]
    add_note(number, f"**Accepted by Codex** at {commit[:10]}, because the review was late. "
                     "Claude or Codex must still read this change before it goes to `main`.")
    github(f"issues/{number}/labels", {"labels": ["worker:codex"]})
    github(f"issues/{number}", dict(state="closed", state_reason="completed"), "PATCH")
    github(f"issues/{number}/labels/worker:review", method="DELETE")


def backup():
    """Keep a project moving when Claude is away. Codex accepts easy tasks onto the project branch, never onto main."""
    asking = os.getenv("GITHUB_EVENT_NAME") == "workflow_run"  # Never ask in reply to Codex, or it could loop.

    def waiting(tasks):
        return [t for t in in_review(tasks) if trusted(t) and built(t)[1] == "easy" and "needs-noah" not in labels(t)]

    if asking:
        ages = [age(t["updated_at"]) for _, tasks in projects() for t in waiting(tasks)]
        time.sleep(max(0, LATE - min(ages, default=LATE)) + 1)  # Claude normally answers first.
    accepted = False
    for parent, tasks in projects():
        late = [t for t in waiting(tasks) if age(t["updated_at"]) >= LATE]
        for pull in pulls(parent["number"]) if late else []:
            review = codex_review(pull)
            passed = [t for t in late if covers(review, built(t)[0])]
            for task in passed:
                accept(task, review["commit_sha"])
                print(f"Codex accepted #{task['number']}")
            if passed:
                accepted = True
                wake(parent["number"], for_claude(listing(f"issues/{parent['number']}/sub_issues")))
            elif asking and review.get("status") != "running" and review.get("commit_sha") != pull["head"]["sha"]:
                # Codex answers only a connected account, so Brain asks with Noah's key. The key stays there.
                reply = brain("ask", {"pull": pull["number"]})
                print(f"Asked Codex about {', '.join(f'#{t['number']}' for t in late)}: {reply}")
                time.sleep(30)  # Codex marks its review as running first, so the next run in the queue does not ask again.
    if accepted:  # Closing an issue from here starts nothing by itself.
        github("actions/workflows/worker.yml/dispatches", {"ref": "main"})


def continue_queue():
    waiting = github("actions/workflows/worker.yml/runs?status=pending&per_page=1")["total_count"]
    if not waiting and next(ready(), None):
        github("actions/workflows/worker.yml/dispatches", {"ref": "main"})


if __name__ == "__main__":
    {"continue": continue_queue, "refresh": refresh, "pick": pick, "work": work, "publish": publish, "remind": remind,
     "backup": backup}[sys.argv[1]]()
