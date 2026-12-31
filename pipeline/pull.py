"""Came Back, bulk pull: every NYC 311 row for 12 months plus the days after, one CSV per month.

  .venv/bin/python pipeline/pull.py --from 2025-11-01 --to 2026-11-01 --out data/raw

Reads NYC Open Data, dataset erm2-nwe9 (311 Service Requests). A month already on disk is
not pulled again. If SOCRATA_APP_TOKEN is set it is sent. Rows are read up to 60 days past
--to (or up to today), so a late close and its return are both seen.
"""
import argparse
import gzip
import os
import re
import shutil
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta

DATASET = "erm2-nwe9"
URL = "https://data.cityofnewyork.us/resource/%s.csv" % DATASET
FIELDS = ("unique_key,created_date,closed_date,agency,complaint_type,descriptor,bbl,"
          "incident_address,incident_zip,borough,resolution_description")
FOLLOW_DAYS = 60


def months(start, end):
    """Split [start, end) at each first of the month."""
    out, cur = [], start
    while cur < end:
        nxt = min((cur.replace(day=1) + timedelta(days=32)).replace(day=1), end)
        out.append((cur, nxt))
        cur = nxt
    return out


def month_files(folder):
    """The pulled files to read, and the ones left out because another file holds all their days.

    A pull with another --from or --to leaves a part month beside the whole one (2026-10-01_2026-10-14.csv
    beside 2026-10-01_2026-11-01.csv). Reading both would count those reports twice.
    """
    spans = []
    for name in sorted(os.listdir(folder)):
        m = re.fullmatch(r"(\d{4}-\d\d-\d\d)_(\d{4}-\d\d-\d\d)\.csv", name)
        if m:
            spans.append((m.group(1), m.group(2), os.path.join(folder, name)))
    use, left_out = [], []
    for s, e, path in spans:
        inside = any(s2 <= s and e <= e2 and (s2, e2) != (s, e) for s2, e2, _ in spans)
        (left_out if inside else use).append(path)
    return use, left_out


def pull_one(job):
    start, end, path = job
    if os.path.exists(path):
        return path, "kept"
    query = urllib.parse.urlencode({
        "$select": FIELDS,
        "$where": "created_date >= '%s' AND created_date < '%s'" % (start.isoformat(), end.isoformat()),
        "$limit": 20000000,
    })
    headers = {"User-Agent": "came-back-pipeline", "Accept-Encoding": "gzip"}
    token = os.environ.get("SOCRATA_APP_TOKEN")
    if token:
        headers["X-App-Token"] = token
    last = None
    for attempt in range(4):
        try:
            req = urllib.request.Request(URL + "?" + query, headers=headers)
            with urllib.request.urlopen(req, timeout=300) as res, open(path + ".part", "wb") as f:
                body = gzip.GzipFile(fileobj=res) if res.headers.get("Content-Encoding") == "gzip" else res
                shutil.copyfileobj(body, f, 1 << 20)
            os.replace(path + ".part", path)
            return path, "pulled"
        except urllib.error.HTTPError as e:
            last = "NYC Open Data answered %s%s" % (e.code, ", it is throttling requests with no app token"
                                                    if e.code == 429 else "")
        except (urllib.error.URLError, TimeoutError, OSError, EOFError) as e:
            last = "could not read NYC Open Data (%s)" % e
        time.sleep(5 * (attempt + 1))
    if os.path.exists(path + ".part"):
        os.unlink(path + ".part")
    return path, "FAILED: " + last


def main():
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--from", dest="start", required=True)
    p.add_argument("--to", dest="end", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--streams", type=int, default=7)
    a = p.parse_args()
    start, end = datetime.fromisoformat(a.start), datetime.fromisoformat(a.end)
    today = datetime.now().replace(hour=0, minute=0, second=0, microsecond=0)
    read_to = min(end + timedelta(days=FOLLOW_DAYS), today)
    os.makedirs(a.out, exist_ok=True)
    jobs = [(s, e, os.path.join(a.out, "%s_%s.csv" % (s.date(), e.date()))) for s, e in months(start, read_to)]
    bad = 0
    with ThreadPoolExecutor(a.streams) as pool:
        for path, state in pool.map(pull_one, jobs):
            print("%s %s" % (os.path.basename(path), state), flush=True)
            bad += state.startswith("FAILED")
    if bad:
        print("came-back: %d months did not arrive. Run it again; months on disk are kept." % bad, file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
