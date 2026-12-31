#!/bin/sh
# The numbers the submission may quote. Writes docs/facts.json and prints the 12 month numbers.
# First run pulls about 2.4 GB of NYC 311 rows into data/raw (a few minutes). Later runs reuse them.
# FROM and TO set the window by report date; the default is the 12 months the entry quotes.
set -e
cd "$(dirname "$0")/.."
FROM=${FROM:-2025-11-01}
TO=${TO:-2026-11-01}
commits=$(git rev-list --count HEAD 2>/dev/null || echo 0)
first=$(git log --reverse --format=%cI 2>/dev/null | head -1)
last=$(git log -1 --format=%cI 2>/dev/null)
files=$(git ls-files 2>/dev/null | wc -l | tr -d ' ')
loc=$(git ls-files 2>/dev/null | grep -Ev '(lock|\.json|\.md|\.svg|\.png|\.jpg|\.mp4|\.csv)$' | xargs cat 2>/dev/null | wc -l | tr -d ' ')
tests=$(git ls-files 2>/dev/null | grep -Eci '(test|spec)[._]' || true)
printf '{"commits": %s, "first_commit": "%s", "last_commit": "%s", "tracked_files": %s, "lines_of_code": %s, "test_files": %s}\n' \
  "$commits" "$first" "$last" "$files" "$loc" "$tests" > docs/facts.json
.venv/bin/python pipeline/pull.py --from "$FROM" --to "$TO" --out data/raw > /dev/null
.venv/bin/python pipeline/facts.py --raw data/raw --from "$FROM" --to "$TO" --out docs/facts.json
# The proven rule: heat complaints by apartment, and the inspectors' violations. The page's file is made here too.
.venv/bin/python pipeline/pull_housing.py --from 2025-11-01 --to 2026-12-31 --out data/raw/heat > /dev/null
.venv/bin/python pipeline/proven.py test --raw data/raw/heat --from 2026-11-01 --to 2026-12-01 --out docs/proven_november.json
.venv/bin/python pipeline/proven.py timing --raw data/raw/heat --from 2025-12-01 --to 2026-12-01 \
  --test docs/proven_november.json --out docs/timing.json
.venv/bin/python pipeline/proven.py page --raw data/raw/heat --from 2025-12-01 --to 2026-12-01 \
  --test docs/proven_november.json --timing docs/timing.json --facts docs/facts.json --out web/public/data
