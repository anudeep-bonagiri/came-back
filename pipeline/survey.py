"""Came Back, survey: count the city's 311 survey answers per agency and problem type.

  .venv/bin/python pipeline/survey.py --out web/public/data

Reads NYC Open Data, dataset 5ijn-vbdv (311 Customer Satisfaction Survey). No key is needed.
For each agency and problem type it counts every survey answer, and how many gave a
dissatisfaction reason that starts with "The Agency did not correct the issue".
The survey has no link to one request or one building, so this is a number for a kind of
closure across the whole city. Writes OUT/survey.json.
"""
import argparse
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime

DATASET = "5ijn-vbdv"
URL = "https://data.cityofnewyork.us/resource/%s.json" % DATASET
NOT_CORRECTED = "The Agency did not correct the issue"


def stop(message):
    print("came-back: " + message, file=sys.stderr)
    sys.exit(1)


def read(params):
    headers = {"User-Agent": "came-back-pipeline"}
    token = os.environ.get("SOCRATA_APP_TOKEN")
    if token:
        headers["X-App-Token"] = token
    try:
        req = urllib.request.Request(URL + "?" + urllib.parse.urlencode(params), headers=headers)
        with urllib.request.urlopen(req, timeout=150) as res:
            return json.load(res)
    except urllib.error.HTTPError as e:
        stop("NYC Open Data answered %s for the survey. Nothing was written." % e.code)
    except (urllib.error.URLError, TimeoutError, ValueError) as e:
        stop("could not reach NYC Open Data (%s). Nothing was written." % e)


def groups(all_rows, bad_rows):
    """Join the two counts. The survey writes problem types in mixed case, so key in capitals."""
    bad = {(r.get("agency"), r.get("type")): int(r["n"]) for r in bad_rows}
    out = []
    for r in all_rows:
        if not r.get("agency") or not r.get("type"):
            continue
        n = int(r["n"])
        b = bad.get((r["agency"], r["type"]), 0)
        out.append({"agency": r["agency"], "complaint_type": r["type"], "answers": n,
                    "not_corrected": b, "not_corrected_pct": round(100.0 * b / n, 1)})
    out.sort(key=lambda g: -g["answers"])
    return out


def main():
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--out", required=True)
    a = p.parse_args()
    select = "agency,upper(complaint_type) as type,count(*) as n"
    group = "agency,upper(complaint_type)"
    all_rows = read({"$select": select, "$group": group, "$limit": 50000})
    bad_rows = read({"$select": select, "$group": group, "$limit": 50000,
                     "$where": "starts_with(dissatisfaction_reason,'%s')" % NOT_CORRECTED})
    years = read({"$select": "min(year) as first,max(year) as last,count(*) as n"})[0]
    if not all_rows:
        stop("the survey returned no rows. Nothing was written.")
    data = {
        "source": "NYC Open Data, 311 Customer Satisfaction Survey (5ijn-vbdv)",
        "pulled_at": datetime.now().replace(microsecond=0).isoformat(),
        "years": {"from": years.get("first"), "to": years.get("last")},
        "answers": int(years["n"]),
        "rule": "Share of all survey answers for the agency and problem type whose dissatisfaction "
                "reason starts with '%s'." % NOT_CORRECTED,
        "groups": groups(all_rows, bad_rows),
    }
    os.makedirs(a.out, exist_ok=True)
    path = os.path.join(a.out, "survey.json")
    with open(path, "w") as f:
        json.dump(data, f, indent=1)
    print("%d survey answers, %s to %s, in %d agency and problem type groups."
          % (data["answers"], data["years"]["from"], data["years"]["to"], len(data["groups"])))
    print("Wrote " + path)


if __name__ == "__main__":
    main()
