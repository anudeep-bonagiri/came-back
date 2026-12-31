# Proof it runs live

Newest last. Each entry is a real run in this project, with what it printed.

## 2026-12-31 12:20 PASS command: `.venv/bin/python pipeline/run.py --zip 10453 --from 2026-10-01 --to 2026-11-01 --out /tmp/cb/prove`
Commit: 325ed4e
Exit 0. Reads NYC Open Data live (311 Service Requests, erm2-nwe9), with no key.
```
3802 closed rows in 10453, 2026-10-01 to 2026-11-01. 3539 by lot number, 220 by address, 43 with neither.
521 chains (236 in the headline, without noise and parking).
Headline: 323 of 873 claimed closures were reported again within 30 days (37.0%).
Wrote /tmp/cb/prove/zip/10453.json
```
The first run of this command, at commit 3051574, printed 624 chains and 46.2%. The repeat rule was tightened after it: a repeat now needs the same street address and the same detail, not only the same lot and problem type.

## 2026-12-31 12:20 PASS command: `.venv/bin/python pipeline/proven.py test --raw data/raw/heat --from 2026-11-01 --to 2026-12-01`
Commit: 325ed4e
Exit 0. Reads the files that `pipeline/pull_housing.py` saved from NYC Open Data (HPD Complaints and Problems, ygpa-z7cr, and HPD Violations, wvxf-dwi5).
```
444330 heat and hot water complaints read, the last one filed 2026-12-30 00:07:05.
{
 "closed_from": "2026-11-01",
 "closed_to": "2026-12-01",
 "closures": 7712,
 "proven": 157,
 "buildings_with_proven": 130,
 "compared": 4180,
 "compared_buildings": 1918,
 "compared_proven": 116,
 "same_apartment_pct": 2.78,
 "neighbour_pct": 1.67,
 "ratio": 1.66,
 "ratio_95": [1.36, 2.04],
 "difference_points": 1.11,
 "difference_95": [0.65, 1.61],
 "pass": true,
 "old_rule_pct": 64.98,
 "old_rule_same_apartment_pct": 36.72,
 "against_closures_that_claimed_nothing": {"closures": 3248, "claimed_pct": 2.96, "claimed_nothing_pct": 2.44}
}
```
The two ranges and the last entry are folded onto one line each here. Nothing else is changed.
