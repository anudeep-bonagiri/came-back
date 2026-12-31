"""Came Back, the proven rule: closed as fine, then the city's own inspector found it, in the same apartment.

  .venv/bin/python pipeline/proven.py test --raw data/raw/heat --from 2026-11-01 --to 2026-12-01 --out docs/proven_november.json
  .venv/bin/python pipeline/proven.py page --raw data/raw/heat --from 2025-12-01 --to 2026-12-01 \\
      --test docs/proven_november.json --facts docs/facts.json --out web/public/data

Needs the files from pipeline/pull_housing.py. Both datasets come from the city's housing department (HPD).

A closure is PROVEN when all of this is on file:
  1. An apartment's heat or hot water complaint was closed with words that say it was fixed, or that an
     inspector came and saw no violation. "Heat was not required" and duplicates are left out.
  2. The same apartment in the same building filed a new heat or hot water complaint within 7 days of that close.
  3. The city closed that new complaint with "Violations were issued".
  4. The violation file holds a violation for no heat or no hot water in that same apartment, dated from
     the day of the new complaint to the day after it was closed.

THE NEIGHBOUR TEST asks if a busy building alone explains it. For every closure it takes the other apartments
in the same building that also reported no heat or hot water in the 30 days up to the close, and asks steps 2 to 4
of them, over the same 7 days. If the building were the whole story, both rates would be the same.
"""
import argparse
import glob
import json
import os
import random
import re
import sys
from datetime import datetime

import duckdb

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from closing import CLAIMED, group_of  # noqa: E402

DAYS = 7           # a new complaint has to come this soon after the close
NEIGHBOUR_DAYS = 30  # a neighbour counts when it complained this recently before the close
DRAWS = 2000
RATIO_MARK = 1.5   # written down in docs/TEST_PLAN.md before the November run
NOT_REQUIRED = re.compile(r"heat was not required", re.I)
VIOLATION = re.compile(r"(?<!no )violations were issued", re.I)
OTHER_COMPLAINT = re.compile(r"^more than one complaint was received", re.I)


def stop(message):
    print("came-back: " + message, file=sys.stderr)
    sys.exit(1)


def kind_of(words):
    """What a closing text says: claimed (fixed or no violation), violation, or other."""
    if not words or OTHER_COMPLAINT.search(words):
        return "other"
    if VIOLATION.search(words):
        return "violation"
    if group_of(words) in CLAIMED and not NOT_REQUIRED.search(words):
        return "claimed"
    return "other"


def load(con, raw):
    """Tables x (heat complaints of one apartment) and hit (a new complaint the inspector confirmed)."""
    files = {n: sorted(glob.glob(os.path.join(raw, n + "_*.csv"))) for n in ("problems", "violations")}
    if not all(files.values()):
        stop("no heat files in %s. Run pipeline/pull_housing.py first." % raw)
    read = "read_csv(?, header=true, all_varchar=true, quote='\"', escape='\"')"
    clean_apt = "regexp_replace(regexp_replace(upper(coalesce(apartment, '')), '^APT', ''), '[^A-Z0-9]', '', 'g')"
    # Filed as "entire building": the complaint still names an apartment, and the violation is written for that apartment.
    scope = sorted(glob.glob(os.path.join(raw, "scope_*.csv")))
    con.execute("CREATE OR REPLACE TABLE whole AS SELECT DISTINCT problem_id AS k FROM " + read + " WHERE minor_category = 'ENTIRE BUILDING'"
                if scope else "CREATE OR REPLACE TABLE whole (k VARCHAR)", [scope] if scope else [])
    con.execute("""CREATE OR REPLACE TABLE p0 AS SELECT DISTINCT ON (problem_id)
        problem_id AS k, unique_key AS uk, building_id AS b, bbl, upper(trim(house_number)) || ' ' || upper(trim(street_name)) AS address,
        borough, post_code AS zip, """ + clean_apt + """ AS apt, problem_duplicate_flag = 'Y' AS dup,
        CAST(received_date AS TIMESTAMP) AS created,
        CASE WHEN problem_status = 'CLOSE' THEN CAST(problem_status_date AS TIMESTAMP) END AS closed,
        trim(regexp_replace(coalesce(status_description, ''), '\\s+', ' ', 'g')) AS words
        FROM """ + read, [files["problems"]])
    texts = [t for (t,) in con.execute("SELECT DISTINCT words FROM p0").fetchall()]
    con.execute("CREATE OR REPLACE TABLE kinds (t VARCHAR, kind VARCHAR)")
    con.executemany("INSERT INTO kinds VALUES (?, ?)", [(t, kind_of(t)) for t in texts])
    con.execute("""CREATE OR REPLACE TABLE x AS SELECT p0.*, kind, p0.k IN (SELECT k FROM whole) AS whole FROM p0 JOIN kinds ON t = words
                   WHERE b IS NOT NULL AND apt NOT IN ('', 'BLDG', 'BUILDING')""")
    con.execute("""CREATE OR REPLACE TABLE v AS SELECT DISTINCT violationid AS vid, buildingid AS b, """ + clean_apt + """ AS apt,
        class, CAST(inspectiondate AS DATE) AS day, novdescription AS vwords FROM """ + read, [files["violations"]])
    con.execute("""CREATE OR REPLACE TABLE hit AS SELECT x.b, x.apt, x.k AS k2, x.uk AS uk2, x.created AS created2,
        x.closed AS closed2, min(v.vid) AS vid, arg_min(v.day, v.vid) AS vday, arg_min(v.vwords, v.vid) AS vwords, arg_min(class, v.vid) AS class
        FROM x JOIN v ON v.b = x.b AND v.apt = x.apt AND v.day >= CAST(x.created AS DATE) AND v.day <= CAST(x.closed AS DATE) + 1
        WHERE x.kind = 'violation' AND NOT x.dup GROUP BY ALL""")
    return con.execute("SELECT count(*), max(created) FROM p0").fetchone()


def closures(con, start, end, kind="claimed"):
    con.execute("""CREATE OR REPLACE TABLE c AS SELECT * FROM x WHERE kind %s 'claimed' AND NOT dup
                   AND closed >= created AND closed >= ? AND closed < ?""" % ("=" if kind == "claimed" else "<>"), [start, end])


def outcomes(con):
    """One row per closure: y is 1 when proven, z is the share of its recent neighbours that were (null without one)."""
    con.execute("""CREATE OR REPLACE TABLE o AS
        WITH y AS (SELECT DISTINCT c.k FROM c JOIN hit h ON h.b = c.b AND h.apt = c.apt
                   AND h.created2 > c.closed AND h.created2 <= c.closed + INTERVAL %d DAY),
        n AS (SELECT DISTINCT c.k, m.apt FROM c JOIN x m ON m.b = c.b AND m.apt <> c.apt
              AND m.created > c.closed - INTERVAL %d DAY AND m.created <= c.closed),
        nh AS (SELECT DISTINCT n.k, n.apt FROM n JOIN c ON c.k = n.k JOIN hit h ON h.b = c.b AND h.apt = n.apt
               AND h.created2 > c.closed AND h.created2 <= c.closed + INTERVAL %d DAY),
        s AS (SELECT n.k, count(*) AS neighbours, count(nh.apt) AS neighbours_hit FROM n LEFT JOIN nh USING (k, apt) GROUP BY 1)
        SELECT c.*, (y.k IS NOT NULL)::INT AS y, coalesce(neighbours, 0) AS neighbours,
               coalesce(neighbours_hit, 0) AS neighbours_hit, neighbours_hit / neighbours AS z
        FROM c LEFT JOIN y USING (k) LEFT JOIN s USING (k)""" % (DAYS, NEIGHBOUR_DAYS, DAYS))


def neighbour_test(con, seed=311):
    n_all, y_all, b_all = con.execute("SELECT count(*), sum(y), count(DISTINCT b) FILTER (y = 1) FROM o").fetchone()
    rows = con.execute("SELECT b, count(*), sum(y), sum(z) FROM o WHERE z IS NOT NULL GROUP BY 1 ORDER BY 1").fetchall()
    n, y, z = (sum(r[i] for r in rows) for i in (1, 2, 3))
    out = {"closures": n_all, "proven": int(y_all or 0), "buildings_with_proven": b_all,
           "compared": n, "compared_buildings": len(rows), "compared_proven": int(y or 0)}
    if not n or not z:
        return out
    rng, diffs, ratios = random.Random(seed), [], []
    for _ in range(DRAWS):
        draw = rng.choices(rows, k=len(rows))
        dn, dy, dz = (sum(r[i] for r in draw) for i in (1, 2, 3))
        diffs.append(100.0 * (dy - dz) / dn)
        ratios.append(dy / dz if dz else float("inf"))
    diffs.sort()
    ratios.sort()
    low, high = int(DRAWS * 0.025), int(DRAWS * 0.975) - 1
    out.update({"same_apartment_pct": round(100.0 * y / n, 2), "neighbour_pct": round(100.0 * z / n, 2),
                "ratio": round(y / z, 2), "ratio_95": [round(ratios[low], 2), round(ratios[high], 2)],
                "difference_points": round(100.0 * (y - z) / n, 2),
                "difference_95": [round(diffs[low], 2), round(diffs[high], 2)]})
    return out


def test(con, start, end):
    """The marked test, then two numbers that are printed and not marked."""
    closures(con, start, end)
    outcomes(con)
    t = neighbour_test(con)
    if "ratio" in t:
        t["pass"] = t["ratio"] >= RATIO_MARK and t["difference_95"][0] > 0
    # Not marked: how often any new report from anywhere in the building follows, which is all the old rule could see.
    t["old_rule_pct"], t["old_rule_same_apartment_pct"] = con.execute("""SELECT round(100 * avg((any_apt)::INT), 2), round(100 * avg((same)::INT), 2)
        FROM (SELECT c.k, coalesce(bool_or(x.k IS NOT NULL), false) AS any_apt, coalesce(bool_or(x.apt = c.apt), false) AS same
              FROM c LEFT JOIN x ON x.b = c.b AND x.created > c.closed AND x.created <= c.closed + INTERVAL 30 DAY GROUP BY 1)""").fetchone()
    # Not marked: the same outcome after closures that claimed nothing (no access, violation issued), in other
    # apartments of the same building closed in the same month.
    con.execute("CREATE OR REPLACE TABLE claimed AS SELECT k, b, apt, closed, y FROM o")
    closures(con, start, end, "other")
    outcomes(con)
    n, a, b = con.execute("""SELECT count(*), round(100 * avg(y), 2), round(100 * avg(oy), 2) FROM (
        SELECT q.k, any_value(q.y) AS y, avg(o.y) AS oy FROM claimed q JOIN o ON o.b = q.b AND o.apt <> q.apt
        AND date_trunc('month', o.closed) = date_trunc('month', q.closed) GROUP BY 1)""").fetchone()
    t["against_closures_that_claimed_nothing"] = {"closures": n, "claimed_pct": a, "claimed_nothing_pct": b}
    return t


def tidy(words):
    """The violation's own words, without where in the apartment it was, so no apartment number is printed."""
    t = " ".join((words or "").split())
    t = re.sub(r"^.*?(?:ADM(?:IN)?\.? ?CODE|HMC):?\s*", "", t, count=1, flags=re.I)
    return re.split(r"\s+(?:IN THE|LOCATED AT|FOR THE (?:APARTMENT|FIXTURES)|AT ALL|AT APT)\b", t, maxsplit=1, flags=re.I)[0].strip(" .:,")


def page(con, start, end, last, tested, facts):
    """What the page loads: every building with a claimed closure, and the proven cases in full."""
    closures(con, start, end)
    outcomes(con)
    con.execute("""CREATE OR REPLACE TABLE again AS SELECT DISTINCT c.k FROM c JOIN x ON x.b = c.b AND x.apt = c.apt
                   AND x.created > c.closed AND x.created <= c.closed + INTERVAL %d DAY""" % DAYS)
    rows = con.execute("""SELECT b, mode(address ORDER BY address), mode(borough ORDER BY borough), mode(zip ORDER BY zip), count(*), count(again.k), sum(y)
                          FROM o LEFT JOIN again USING (k) GROUP BY b ORDER BY 2, 4, b""").fetchall()
    place = {b: i for i, (b, *_) in enumerate(rows)}
    cases = con.execute("""SELECT o.b, o.uk, o.created, o.closed, o.words, h.uk2, h.created2, h.closed2, h.vid, h.vday, h.class,
            h.vwords, o.neighbours, o.neighbours_hit, o.whole
        FROM o JOIN hit h ON h.b = o.b AND h.apt = o.apt AND h.created2 > o.closed AND h.created2 <= o.closed + INTERVAL %d DAY
        QUALIFY row_number() OVER (PARTITION BY o.k ORDER BY h.created2) = 1 ORDER BY o.b, o.closed, o.k""" % DAYS).fetchall()
    said = sorted({c[4] for c in cases})
    closures(con, start, end, "other")
    outcomes(con)
    no_claim = con.execute("SELECT count(*), sum(y)::INT, round(100 * avg(y), 2) FROM o").fetchone()
    iso = lambda t: t.isoformat() if t else None  # noqa: E731
    return {
        "source": "NYC Open Data: Housing Maintenance Code Complaints and Problems (ygpa-z7cr) and Violations (wvxf-dwi5)",
        "window": {"from": start.date().isoformat(), "to": end.date().isoformat(), "by": "close date", "read_to": iso(last)},
        "days": DAYS,
        "totals": {"closures": sum(r[4] for r in rows), "again": sum(r[5] for r in rows), "proven": len(cases),
                   "proven_filed_for_whole_building": sum(bool(c[14]) for c in cases), "buildings": len(rows), "buildings_proven": sum(r[6] > 0 for r in rows)},
        "test": tested,
        # The same outcome after closures that claimed neither a fix nor "no violation" (no access, violation issued).
        "no_claim": dict(zip(("closures", "proven", "pct"), no_claim)),
        # The first rule, for the note that says why a plain repeat is not proof.
        "repeats": facts and {"window": facts["window"]["from"] + " to " + facts["window"]["to"],
                              "claimed_pct": facts["came_back"]["rate_pct"],
                              "claimed_nothing_pct": facts["came_back"]["closures_that_claimed_nothing"]["rate_pct"]},
        # address, borough, ZIP, closures, reported again by the same apartment, proven
        "buildings": [[r[1], (r[2] or "").title(), r[3], r[4], r[5], int(r[6])] for r in rows],
        "said": said,
        "cases": [{"at": place[c[0]], "first": c[1], "made": iso(c[2]), "closed": iso(c[3]), "said": said.index(c[4]), "second": c[5],
                   "made2": iso(c[6]), "violation": c[8], "seen": iso(c[9]), "class": c[10], "wrote": tidy(c[11]),
                   "neighbours": c[12], "neighbours_hit": c[13], **({"whole": 1} if c[14] else {})} for c in cases],
    }


def main():
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("what", choices=["test", "page"])
    p.add_argument("--raw", required=True)
    p.add_argument("--from", dest="start", required=True, help="first day a complaint was closed")
    p.add_argument("--to", dest="end", required=True, help="day after the last day")
    p.add_argument("--test", help="page: the saved test result to show")
    p.add_argument("--facts", help="page: docs/facts.json, for the first rule's two rates")
    p.add_argument("--out", help="test: a file to save the result in. page: the page's data folder")
    a = p.parse_args()
    start, end = datetime.fromisoformat(a.start), datetime.fromisoformat(a.end)
    con = duckdb.connect()
    rows, last = load(con, a.raw)
    print("%d heat and hot water complaints read, the last one filed %s." % (rows, last))
    if a.what == "test":
        got = {"closed_from": a.start, "closed_to": a.end, **test(con, start, end)}
        print(json.dumps(got, indent=1))
        if a.out:
            json.dump(got, open(a.out, "w"), indent=1)
        return
    if not a.out:
        stop("page needs --out")
    data = page(con, start, end, last, json.load(open(a.test)) if a.test else None,
                json.load(open(a.facts)) if a.facts else None)
    os.makedirs(a.out, exist_ok=True)
    path = os.path.join(a.out, "heat.json")
    json.dump(data, open(path, "w"), separators=(",", ":"))
    t = data["totals"]
    print("%d closures at %d buildings. %d reported again by the same apartment within %d days. %d proven, at %d buildings."
          % (t["closures"], t["buildings"], t["again"], DAYS, t["proven"], t["buildings_proven"]))
    print("%d of the %d proven began as a complaint filed for the entire building, from a named apartment."
          % (t["proven_filed_for_whole_building"], t["proven"]))
    print("Wrote %s (%d KB)" % (path, os.path.getsize(path) // 1024))


if __name__ == "__main__":
    main()
