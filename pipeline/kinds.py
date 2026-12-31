"""Came Back, one honest look at the cases: is the violation about what the first complaint was about?

  .venv/bin/python pipeline/kinds.py

A case can start with "no heat" and end with a hot water violation. This asks the city's live complaint file (HPD
Complaints and Problems, ygpa-z7cr) what each first complaint said, and compares it with the violation's words.
"""
import collections
import json
import os
import urllib.parse
import urllib.request

URL = "https://data.cityofnewyork.us/resource/ygpa-z7cr.json?"


def kinds(text):
    """Which half a text is about: heat, water, or both. 'NO HEAT AND NO HOT WATER' is both."""
    t = (text or "").upper()
    return ({"water"} if "HOT WATER" in t else set()) | ({"heat"} if "NO HEAT" in t or "SUPPLY OF HEAT" in t else set())


def main():
    page = json.load(open(os.path.join(os.path.dirname(__file__), "..", "web", "public", "data", "heat.json")))
    cases, said = page["cases"], collections.defaultdict(set)
    keys = sorted({c["first"] for c in cases if c["first"]})
    for i in range(0, len(keys), 150):
        q = {"$select": "unique_key,problem_code", "$limit": 5000, "$where": "major_category='HEAT/HOT WATER' AND unique_key in (%s)"
             % ",".join("'%s'" % k for k in keys[i:i + 150])}
        with urllib.request.urlopen(URL + urllib.parse.urlencode(q), timeout=60) as res:
            for r in json.load(res):
                said[r["unique_key"]] |= kinds(r.get("problem_code"))
    n = collections.Counter("unknown" if not said.get(c["first"]) else "same" if said[c["first"]] & kinds(c["wrote"]) else "other half" for c in cases)
    print("%d cases. The violation names what the first complaint was about in %d, the other half of heat and hot water in %d. %d unknown."
          % (len(cases), n["same"], n["other half"], n["unknown"]))


if __name__ == "__main__":
    main()
