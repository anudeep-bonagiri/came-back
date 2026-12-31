#!/bin/sh
# The project's own tests and type check. Runs each one only where its code exists yet.
set -e
cd "$(dirname "$0")/.."
if [ -d pipeline/tests ]; then .venv/bin/python -m pytest -q pipeline/tests; fi
if [ -f web/package.json ]; then (cd web && npx tsc --noEmit && npm test --silent); fi
echo "base ok"
