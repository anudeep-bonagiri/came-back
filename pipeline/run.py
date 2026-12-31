"""Came Back, one ZIP: pull real NYC 311 rows and write the chains.

  .venv/bin/python pipeline/run.py --zip 10453 --from 2026-10-01 --to 2026-11-01 --out data

Reads NYC Open Data, dataset erm2-nwe9 (311 Service Requests). No key is needed for one ZIP.
If SOCRATA_APP_TOKEN is set it is sent, which the bulk pull needs.
Writes OUT/zip/ZIP.json and OUT/closing_texts.json.
"""
import argparse
import json
import os
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta
from http.client import HTTPException

import duckdb

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from chains import find_chains, NOT_HEADLINE, prepare, problem_key  # noqa: E402
from closing import CLAIMED  # noqa: E402

DATASET = "erm2-nwe9"
URL = "https://data.cityofnewyork.us/resource/%s.json" % DATASET
FIELDS = ("unique_key,created_date,closed_date,agency,complaint_type,descriptor,bbl,"
          "incident_address,incident_zip,borough,status,resolution_description")
PAGE = 50000
# A report can close late and come back up to 30 days after that, so read past the window.
FOLLOW_DAYS = 60
# A page usually arrives in 2 to 12 seconds. A connection that has gone quiet never recovers, a new one does.
TRIES, WAIT = 3, 20


def stop(message):
    print("came-back: " + message, file=sys.stderr)
    sys.exit(1)


def ask(request):
    """One page of rows. A dropped, stalled or busy answer is tried again. A refusal is not."""
    for left in reversed(range(TRIES)):
        try:
            with urllib.request.urlopen(request, timeout=WAIT) as res:
                return json.load(res)
        except urllib.error.HTTPError as e:
            if e.code == 429:
                stop("NYC Open Data answered 429. It is throttling requests with no app token. Set SOCRATA_APP_TOKEN.")
            trouble = "NYC Open Data answered %s. Check the token or try again." % e.code
            if e.code < 500:
                stop(trouble)
        except (OSError, HTTPException, ValueError) as e:  # URLError and TimeoutError are both OSError
            trouble = "could not reach NYC Open Data (%s). Nothing was written." % e
        if left:
            time.sleep(1)
    stop(trouble)


def fetch(zip_code, start, read_to):
    """Every 311 row in the ZIP created in [start, read_to), open or closed."""
    headers = {"User-Agent": "came-back-pipeline"}
    token = os.environ.get("SOCRATA_APP_TOKEN")
    if token:
        headers["X-App-Token"] = token
    rows, offset = [], 0
    while True:
        query = urllib.parse.urlencode({
            "$select": FIELDS,
            "$where": "incident_zip='%s' AND created_date >= '%s' AND created_date < '%s'"
                      % (zip_code, start.isoformat(), read_to.isoformat()),
            "$order": "unique_key",
            "$limit": PAGE,
            "$offset": offset,
        })
        page = ask(urllib.request.Request(URL + "?" + query, headers=headers))
        rows.extend(page)
        if len(page) < PAGE:
            return rows
        offset += PAGE


def count(rows, start, end):
    """Recount the come-back share in DuckDB, apart from the chain builder.

    A claimed closure counts as came back when any other report at the same lot and address for the
    same problem type and detail was created after its close and no more than 30 days after it.
    """
    with tempfile.NamedTemporaryFile("w", suffix=".ndjson", delete=False) as f:
        for r in rows:
            f.write(json.dumps({
                "k": r["unique_key"], "lot": r["lot"], "same": "|".join(str(x) for x in problem_key(r)), "has_bbl": r["matched_by"] == "bbl",
                "agency": r.get("agency"), "type": r.get("complaint_type"),
                "created": r["created_date"], "closed": r.get("closed_date"),
                "claimed": r["claimed"], "grp": r["group"],
                "headline": r["matched_by"] == "bbl" and not NOT_HEADLINE.match(r.get("complaint_type") or ""),
            }) + "\n")
        path = f.name
    try:
        con = duckdb.connect()
        con.execute("""CREATE TABLE r AS SELECT * FROM read_json(?, format='newline_delimited', columns={
            k:'VARCHAR', lot:'VARCHAR', same:'VARCHAR', has_bbl:'BOOLEAN', agency:'VARCHAR', type:'VARCHAR',
            created:'TIMESTAMP', closed:'TIMESTAMP', claimed:'BOOLEAN', grp:'VARCHAR', headline:'BOOLEAN'})""", [path])
        con.execute("""CREATE TABLE c AS
            SELECT a.k, a.agency, a.type, a.headline,
                   min(b.created) AS back_at, a.closed
            FROM r a LEFT JOIN r b
              ON b.same = a.same AND b.lot IS NOT NULL AND b.k <> a.k
             AND b.created > a.closed AND b.created <= a.closed + INTERVAL 30 DAY
            WHERE a.claimed AND a.lot IS NOT NULL AND a.created >= ? AND a.created < ?
            GROUP BY ALL""", [start, end])

        def one(where):
            n, back, fast = con.execute(
                "SELECT count(*), count(back_at), count(*) FILTER (back_at < closed + INTERVAL 1 HOUR) FROM c WHERE "
                + where).fetchone()
            return {"claimed_closures": n, "came_back": back, "came_back_inside_one_hour": fast,
                    "came_back_pct": round(100.0 * back / n, 1) if n else None}

        by_group = dict(con.execute(
            "SELECT coalesce(grp, 'not_closed'), count(*) FROM r WHERE created >= ? AND created < ? GROUP BY 1",
            [start, end]).fetchall())
        by_agency = [
            {"agency": a, "claimed_closures": n, "came_back": b, "came_back_pct": round(100.0 * b / n, 1)}
            for a, n, b in con.execute(
                "SELECT agency, count(*), count(back_at) FROM c WHERE headline GROUP BY 1 ORDER BY 2 DESC, 1").fetchall()]
        by_group = dict(sorted(by_group.items()))
        return {"all": one("true"), "headline": one("headline"), "headline_by_agency": by_agency,
                "closures_by_group": by_group}
    finally:
        os.unlink(path)


def day(text):
    try:
        return datetime.fromisoformat(text)
    except ValueError:
        stop("--from and --to must be dates like 2026-10-01")


def build(zip_code, start, end, now, read=fetch):
    """One ZIP, from the city's rows to the finished file. Returns the file and how each closing text was sorted."""
    read_to = min(end + timedelta(days=FOLLOW_DAYS), now)
    rows = prepare(read(zip_code, start, read_to))
    window = [r for r in rows if r["closed"] and start <= r["created"] < end]
    if not window:
        stop("no closed 311 rows for ZIP %s from %s to %s. Nothing was written." % (zip_code, start.date(), end.date()))
    texts = {}
    for r in window:
        t = " ".join((r.get("resolution_description") or "").split())
        texts.setdefault(t, {"text": t, "group": r["group"], "rows": 0})["rows"] += 1
    return {
        "zip": zip_code,
        "source": "NYC Open Data, 311 Service Requests (erm2-nwe9)",
        "pulled_at": now.isoformat(),
        "window": {"from": start.date().isoformat(), "to": end.date().isoformat(), "later_reports_read_to": read_to.isoformat(),
                   # False when the 30 days after the window have not all passed yet.
                   "complete": end + timedelta(days=30) <= now},
        "rule": "Closed as %s, then reported again at the same address, on the same lot, for the same problem type "
                "and detail within 30 days of the close." % " or ".join(CLAIMED),
        "coverage": {
            "rows": len(window),
            "with_bbl": sum(r["matched_by"] == "bbl" for r in window),
            "by_address": sum(r["matched_by"] == "address" for r in window),
            "unmatched": sum(r["matched_by"] is None for r in window),
        },
        "counts": count(rows, start, end),
        "chains": find_chains(rows, start, end),
    }, texts


def save_texts(out, texts):
    with open(os.path.join(out, "closing_texts.json"), "w") as f:
        json.dump(sorted(texts.values(), key=lambda t: (-t["rows"], t["text"])), f, indent=1)


def main():
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--zip", required=True)
    p.add_argument("--from", dest="start", required=True, help="first day, YYYY-MM-DD")
    p.add_argument("--to", dest="end", required=True, help="day after the last day, YYYY-MM-DD")
    p.add_argument("--out", required=True)
    a = p.parse_args()
    if not (a.zip.isdigit() and len(a.zip) == 5):
        stop("--zip must be five digits, got %r" % a.zip)
    start, end = day(a.start), day(a.end)
    if end <= start:
        stop("--to must be after --from")

    data, texts = build(a.zip, start, end, datetime.now().replace(microsecond=0))
    os.makedirs(os.path.join(a.out, "zip"), exist_ok=True)
    path = os.path.join(a.out, "zip", a.zip + ".json")
    with open(path, "w") as f:
        json.dump(data, f, indent=1)
    save_texts(a.out, texts)

    chains, cov, head = data["chains"], data["coverage"], data["counts"]["headline"]
    print("%d closed rows in %s, %s to %s. %d by lot number, %d by address, %d with neither."
          % (cov["rows"], a.zip, a.start, a.end, cov["with_bbl"], cov["by_address"], cov["unmatched"]))
    print("%d chains (%d in the headline, without noise and parking)."
          % (len(chains), sum(c["headline"] for c in chains)))
    print("Headline: %d of %d claimed closures were reported again within 30 days (%s%%)."
          % (head["came_back"], head["claimed_closures"], head["came_back_pct"]))
    print("Wrote " + path)


if __name__ == "__main__":
    main()
