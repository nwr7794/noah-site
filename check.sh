#!/usr/bin/env bash
# Run before each push. The release and the workers run the same file. Screenshots go to out/.
set -euo pipefail
cd "$(dirname "$0")"
# The repository is public. Stop on anything shaped like a real key.
if git grep -nIE 'gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,}|ntn_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9-]{20,}|BEGIN ([A-Z]+ )*PRIVATE KEY'; then
  echo 'FAIL possible secret above'; exit 1
fi
timeout 120 node --test --test-reporter=spec test/*.test.js
echo 'All checks passed'
