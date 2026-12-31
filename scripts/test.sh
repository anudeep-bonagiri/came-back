#!/bin/sh
# The project's own tests and type check. Runs each one only where its code exists yet.
set -e
cd "$(dirname "$0")/.."
if [ -d pipeline/tests ]; then .venv/bin/python -m pytest -q pipeline/tests; fi
if [ -d web/node_modules ]; then (cd web && npx tsc --noEmit && npm test --silent); else echo "page tests skipped: run npm install in web/ first"; fi
echo "base ok"
