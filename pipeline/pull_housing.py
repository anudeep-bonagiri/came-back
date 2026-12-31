"""Came Back, heat pull: heat and hot water complaints with their apartment, and the inspectors' violations.

  .venv/bin/python pipeline/pull_housing.py --from 2025-11-01 --to 2026-12-31 --out data/raw/heat

Reads two NYC Open Data datasets from the housing department (HPD), one CSV per dataset and month:
  ygpa-z7cr  Housing Maintenance Code Complaints and Problems. Has the apartment and the 311 request number.
  wvxf-dwi5  Housing Maintenance Code Violations. Has the apartment and the day the inspector was there.
A third file per month, scope, says if a complaint was filed as "entire building" or "apartment only". It is its
own file so the months already on disk stay as they were read. A fourth, codes, says if it was about heat, hot water
or both. One more file, places.csv, has each building's location
and City Council district, from the complaints file.
A month already on disk is not pulled again. If SOCRATA_APP_TOKEN is set it is sent.
"""
import argparse
import gzip
import os
import shutil
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pull import months  # noqa: E402

# Violations that say heat or hot water was not being supplied. Water that is too hot, a locked boiler
# room and missing notices have their own order numbers and are not asked for.
NO_SUPPLY = ("666", "966", "664", "964", "670", "970", "577", "877")
SETS = {
    "problems": ("ygpa-z7cr", "received_date",
                 "problem_id,unique_key,received_date,building_id,bbl,house_number,street_name,borough,post_code,"
                 "apartment,problem_duplicate_flag,problem_status,problem_status_date,status_description",
                 "major_category='HEAT/HOT WATER'"),
    "scope": ("ygpa-z7cr", "received_date", "problem_id,minor_category,space_type", "major_category='HEAT/HOT WATER'"),
    # What was reported: no heat, no hot water, or both. Its own file for the same reason as scope.
    "codes": ("ygpa-z7cr", "received_date", "problem_id,problem_code", "major_category='HEAT/HOT WATER'"),
    "violations": ("wvxf-dwi5", "inspectiondate",
                   "violationid,buildingid,apartment,class,inspectiondate,ordernumber,novdescription",
                   "ordernumber in (%s)" % ",".join("'%s'" % o for o in NO_SUPPLY)),
}


def pull_one(job):
    name, start, end, path = job
    if os.path.exists(path):
        return path, "kept"
    ask = {}
    if name == "places":  # one row per building for the whole window
        dataset, date, _, only = SETS["problems"]
        fields, ask = "building_id,max(latitude) AS lat,max(longitude) AS lon,max(council_district) AS district", {"$group": "building_id"}
    else:
        dataset, date, fields, only = SETS[name]
    url = "https://data.cityofnewyork.us/resource/%s.csv?%s" % (dataset, urllib.parse.urlencode({
        "$select": fields, "$limit": 20000000,
        "$where": "%s >= '%s' AND %s < '%s' AND %s" % (date, start.isoformat(), date, end.isoformat(), only), **ask}))
    headers = {"User-Agent": "python-urllib", "Accept-Encoding": "gzip"}
    if os.environ.get("SOCRATA_APP_TOKEN"):
        headers["X-App-Token"] = os.environ["SOCRATA_APP_TOKEN"]
    last = None
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=300) as res, \
                    open(path + ".part", "wb") as f:
                body = gzip.GzipFile(fileobj=res) if res.headers.get("Content-Encoding") == "gzip" else res
                shutil.copyfileobj(body, f, 1 << 20)
            os.replace(path + ".part", path)
            return path, "pulled"
        except (OSError, EOFError) as e:
            last = str(e)
        time.sleep(5 * (attempt + 1))
    return path, "FAILED: " + last


def main():
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--from", dest="start", required=True)
    p.add_argument("--to", dest="end", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--streams", type=int, default=4)
    a = p.parse_args()
    os.makedirs(a.out, exist_ok=True)
    jobs = [(n, s, e, os.path.join(a.out, "%s_%s_%s.csv" % (n, s.date(), e.date())))
            for s, e in months(datetime.fromisoformat(a.start), datetime.fromisoformat(a.end)) for n in SETS]
    jobs.append(("places", datetime.fromisoformat(a.start), datetime.fromisoformat(a.end), os.path.join(a.out, "places.csv")))
    bad = 0
    with ThreadPoolExecutor(a.streams) as pool:
        for path, state in pool.map(pull_one, jobs):
            print("%s %s" % (os.path.basename(path), state), flush=True)
            bad += state.startswith("FAILED")
    if bad:
        print("came-back: %d files did not arrive. Run it again; files on disk are kept." % bad, file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
