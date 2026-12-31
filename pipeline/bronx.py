"""Came Back, the whole Bronx: the one-ZIP run for all 25 ZIP codes, for the page.

  .venv/bin/python pipeline/bronx.py --from 2026-10-01 --to 2026-11-01 --out web/public/data

Reads NYC Open Data, dataset erm2-nwe9 (311 Service Requests), with no key. With --raw data/raw it reads the months
pipeline/pull.py already saved instead. Nothing is written unless every ZIP arrived.
Writes OUT/zip/ZIP.json for each ZIP, OUT/closing_texts.json, and OUT/repeats.json: the totals, and each
address with its borough, ZIP, number of chains and number of reports filed again, so the page fetches one ZIP only when it is asked for.
"""
import argparse
import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

import duckdb

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pull import month_files  # noqa: E402
from run import build, day, fetch, save_texts, stop  # noqa: E402

ZIPS = [str(z) for z in range(10451, 10476)]


def saved(folder, start, end):
    """The same rows from the months on disk. Returns a reader that build() can use in place of the live one."""
    files = sorted(f for f in month_files(folder)[0] if os.path.basename(f)[:7] >= start.strftime("%Y-%m"))
    if not files or os.path.basename(files[0])[:10] > start.date().isoformat() or os.path.basename(files[-1])[11:21] <= end.date().isoformat():
        stop("the months in %s do not reach from %s past %s. Run pipeline/pull.py." % (folder, start.date(), end.date()))
    found = duckdb.connect().execute(
        """SELECT * EXCLUDE (filename) FROM read_csv(?, all_varchar=true, header=true, union_by_name=true, filename=true)
           WHERE incident_zip IN (SELECT unnest(?))
           QUALIFY row_number() OVER (PARTITION BY unique_key ORDER BY filename DESC) = 1""", [files, ZIPS])
    names, by_zip = [d[0] for d in found.description], {}
    for values in found.fetchall():
        r = {k: v for k, v in zip(names, values) if v}  # an empty field is left out, as the live service does
        by_zip.setdefault(r["incident_zip"], []).append(r)

    def read(zip_code, start, read_to):
        return [r for r in by_zip.get(zip_code, []) if start.isoformat() <= r["created_date"] < read_to.isoformat()]
    return read


def share(parts):
    n, back = (sum(p[k] for p in parts) for k in ("claimed_closures", "came_back"))
    return {"claimed_closures": n, "came_back": back, "came_back_pct": round(100.0 * back / n, 1) if n else None}


def index(files):
    """What the page needs before anyone types: the totals of all ZIPs, and where the chains are."""
    agencies, places = {}, {}
    for f in files:
        for a in f["counts"]["headline_by_agency"]:
            agencies.setdefault(a["agency"], []).append(a)
        for c in f["chains"]:
            if c["address"]:
                key = (c["address"], (c.get("borough") or "Bronx").title(), f["zip"])
                n, again = places.get(key, (0, 0))
                # A chain of 7 reports is 6 reports filed again after a closure.
                places[key] = (n + 1, again + max(len(c["steps"]) - 1, 0))
    by_agency = [{"agency": a, **share(parts)} for a, parts in agencies.items()]
    return {
        "window": files[0]["window"],
        "zips": [f["zip"] for f in files],
        "coverage": {k: sum(f["coverage"][k] for f in files) for k in ("rows", "with_bbl", "by_address", "unmatched")},
        "counts": {"headline": share([f["counts"]["headline"] for f in files]),
                   "headline_by_agency": sorted(by_agency, key=lambda a: (-a["claimed_closures"], a["agency"]))},
        # address, borough, ZIP, chains, reports filed again
        "places": [[*key, *n] for key, n in sorted(places.items())],
    }


def main():
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--from", dest="start", required=True, help="first day, YYYY-MM-DD")
    p.add_argument("--to", dest="end", required=True, help="day after the last day, YYYY-MM-DD")
    p.add_argument("--out", required=True)
    p.add_argument("--raw", help="folder with the months pipeline/pull.py saved")
    a = p.parse_args()
    start, end, now = day(a.start), day(a.end), datetime.now().replace(microsecond=0)
    if end <= start:
        stop("--to must be after --from")
    read = saved(a.raw, start, end) if a.raw else fetch
    with ThreadPoolExecutor(5) as pool:
        done = list(pool.map(lambda z: build(z, start, end, now, read), ZIPS))
    texts = {}
    for _, seen in done:
        for t, x in seen.items():
            texts.setdefault(t, {**x, "rows": 0})["rows"] += x["rows"]
    files = [f for f, _ in done]
    os.makedirs(os.path.join(a.out, "zip"), exist_ok=True)
    for name, data in [("zip/%s.json" % f["zip"], f) for f in files] + [("repeats.json", index(files))]:
        with open(os.path.join(a.out, name), "w") as f:
            json.dump(data, f, separators=(",", ":"))
    save_texts(a.out, texts)
    print("%d ZIP codes, %d closed rows, %d chains at %d addresses. Wrote %s"
          % (len(files), sum(f["coverage"]["rows"] for f in files), sum(len(f["chains"]) for f in files),
             len(index(files)["places"]), a.out))


if __name__ == "__main__":
    main()
