#!/usr/bin/env bash
# Prepare a runner for ./check.sh. The release and the workers use it.
set -euo pipefail
npm ci --no-audit --no-fund
npx playwright install --with-deps --only-shell chromium
