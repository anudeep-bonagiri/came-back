"""Came Back, the proven rule: closed as fine, then the city's own inspector found it, in the same apartment.

  .venv/bin/python pipeline/proven.py test --raw data/raw/heat --from 2026-11-01 --to 2026-12-01 --out docs/proven_november.json
  .venv/bin/python pipeline/proven.py timing --raw data/raw/heat --from 2025-12-01 --to 2026-12-01 \\
      --test docs/proven_november.json --out docs/timing.json
  .venv/bin/python pipeline/proven.py page --raw data/raw/heat --from 2025-12-01 --to 2026-12-01 \\
      --test docs/proven_november.json --timing docs/timing.json --facts docs/facts.json --out web/public/data

page writes heat.json, and places.json: where each building is and which City Council district it is in.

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

THE TIMING TEST is the fair one, and it came later. A neighbour's complaint in those 30 days is older than the closed
one, and a fresh complaint is more likely to end in a violation whatever anyone was told. So it compares only with
neighbours who complained within 24 hours of the closed complaint. Then the difference is gone (docs/timing.json).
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
NEAR_HOURS = 24    # the timing test: a neighbour counts when it complained this close in time to the closed complaint
DRAWS = 2000
RATIO_MARK = 1.5   # written down in docs/TEST_PLAN.md before the November run
NOT_REQUIRED = re.compile(r"heat was not required", re.I)
VIOLATION = re.compile(r"(?<!no )violations were issued", re.I)
OTHER_COMPLAINT = re.compile(r"^more than one complaint was received", re.I)
OTHER_COMPLAINT_NOTE = re.compile(r"^more than one complaint was received.*?initial complaint\.\s*", re.I)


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


def about(words):
    """Which half a complaint code or a violation is about: heat, water, or both. 'NO HEAT AND NO HOT WATER' is both."""
    t = (words or "").upper()
    return ({"water"} if "HOT WATER" in t else set()) | ({"heat"} if "NO HEAT" in t or "SUPPLY OF HEAT" in t or re.search(r"PROVIDE (ADEQUATE )?HEAT", t) else set())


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
    codes = sorted(glob.glob(os.path.join(raw, "codes_*.csv")))
    con.execute("CREATE OR REPLACE TABLE code AS SELECT problem_id AS k, any_value(problem_code) AS what FROM " + read + " GROUP BY 1"
                if codes else "CREATE OR REPLACE TABLE code (k VARCHAR, what VARCHAR)", [codes] if codes else [])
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


def left_out(con, start, end):
    """Closings with the same wording that the count does not use: duplicates of another complaint, and no apartment on file."""
    bare = lambda t: OTHER_COMPLAINT_NOTE.sub("", t)  # noqa: E731
    texts = [(t,) for (t,) in con.execute("SELECT t FROM kinds").fetchall() if OTHER_COMPLAINT.search(t) and kind_of(bare(t)) == "claimed"]
    con.execute("CREATE OR REPLACE TABLE twice (t VARCHAR)")
    if texts:
        con.executemany("INSERT INTO twice VALUES (?)", texts)
    inside = "closed >= created AND closed >= ? AND closed < ?"
    dup = con.execute("SELECT count(*) FROM p0 WHERE words IN (SELECT t FROM twice) AND " + inside, [start, end]).fetchone()[0]
    none = con.execute("""SELECT count(*) FROM p0 JOIN kinds ON t = words WHERE kind = 'claimed' AND NOT dup
                          AND (b IS NULL OR apt IN ('', 'BLDG', 'BUILDING')) AND """ + inside, [start, end]).fetchone()[0]
    return {"duplicates": dup, "no_apartment": none}


def outcomes(con, near=None):
    """One row per closure: y is 1 when proven, z is the share of its recent neighbours that were (null without one).
    near: only neighbours who complained within this many hours of the closed complaint, not any in the 30 days before."""
    recent = ("abs(date_diff('second', m.created, c.created)) <= %d" % (near * 3600) if near
              else "m.created > c.closed - INTERVAL %d DAY" % NEIGHBOUR_DAYS)
    con.execute("""CREATE OR REPLACE TABLE o AS
        WITH y AS (SELECT DISTINCT c.k FROM c JOIN hit h ON h.b = c.b AND h.apt = c.apt
                   AND h.created2 > c.closed AND h.created2 <= c.closed + INTERVAL %d DAY),
        n AS (SELECT DISTINCT c.k, m.apt FROM c JOIN x m ON m.b = c.b AND m.apt <> c.apt
              AND %s AND m.created <= c.closed),
        nh AS (SELECT DISTINCT n.k, n.apt FROM n JOIN c ON c.k = n.k JOIN hit h ON h.b = c.b AND h.apt = n.apt
               AND h.created2 > c.closed AND h.created2 <= c.closed + INTERVAL %d DAY),
        s AS (SELECT n.k, count(*) AS neighbours, count(nh.apt) AS neighbours_hit FROM n LEFT JOIN nh USING (k, apt) GROUP BY 1)
        SELECT c.*, (y.k IS NOT NULL)::INT AS y, coalesce(neighbours, 0) AS neighbours,
               coalesce(neighbours_hit, 0) AS neighbours_hit, neighbours_hit / neighbours AS z
        FROM c LEFT JOIN y USING (k) LEFT JOIN s USING (k)""" % (DAYS, recent, DAYS))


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


def timing(con, windows):
    """The neighbour test with neighbours who complained at the same time, for closings that claimed a fix and for those that did not."""
    keep = ("compared", "same_apartment_pct", "neighbour_pct", "ratio", "ratio_95", "difference_points", "difference_95")
    out = {"hours": NEAR_HOURS}
    for name, (start, end) in windows.items():
        got = {"closed_from": start.date().isoformat(), "closed_to": end.date().isoformat()}
        for label, kind, near in (("told_fixed", "claimed", NEAR_HOURS), ("told_fixed_48_hours", "claimed", 2 * NEAR_HOURS),
                                  ("claimed_nothing", "other", NEAR_HOURS), ("claimed_nothing_30_days", "other", None)):
            closures(con, start, end, kind)
            outcomes(con, near)
            t = neighbour_test(con)
            got[label] = {k: t[k] for k in keep if k in t}
        # How old the complaints were at the close, in days: the apartment's own, and the latest one of each neighbour in the 30 days.
        closures(con, start, end)
        got["days_before_close"] = dict(zip(("own", "neighbours"), con.execute("""SELECT round(median(own), 1), round(median(theirs), 1) FROM (
            SELECT date_diff('minute', any_value(c.created), any_value(c.closed)) / 1440.0 AS own, date_diff('minute', max(m.created), any_value(c.closed)) / 1440.0 AS theirs
            FROM c JOIN x m ON m.b = c.b AND m.apt <> c.apt AND m.created > c.closed - INTERVAL %d DAY AND m.created <= c.closed
            GROUP BY c.k, m.apt)""" % NEIGHBOUR_DAYS).fetchone()))
        out[name] = got
    return out


def tidy(words):
    """The violation's own words, without where in the apartment it was, so no apartment number is printed."""
    t = " ".join((words or "").split())
    t = re.sub(r"^.*?(?:ADM(?:IN)?\.? ?CODE|HMC):?\s*", "", t, count=1, flags=re.I)
    return re.split(r"\s+(?:IN THE|LOCATED AT|FOR THE (?:APARTMENT|FIXTURES)|AT ALL|AT APT)\b", t, maxsplit=1, flags=re.I)[0].strip(" .:,")


def page(con, start, end, last, tested, facts, timed=None):
    """What the page loads: every building with a claimed closure, and the proven cases in full."""
    closures(con, start, end)
    outcomes(con)
    con.execute("""CREATE OR REPLACE TABLE again AS SELECT DISTINCT c.k FROM c JOIN x ON x.b = c.b AND x.apt = c.apt
                   AND x.created > c.closed AND x.created <= c.closed + INTERVAL %d DAY""" % DAYS)
    # Every heat or hot water violation at the building in the same months, so an address with no case is never told all is well.
    con.execute("""CREATE OR REPLACE TABLE wrote AS SELECT b, count(DISTINCT vid) AS n FROM v
                   WHERE day >= CAST(? AS DATE) AND day < CAST(? AS DATE) GROUP BY b""", [start, end])
    rows = con.execute("""SELECT b, mode(address ORDER BY address), mode(borough ORDER BY borough), mode(zip ORDER BY zip), count(*), count(again.k), sum(y),
                          coalesce(any_value(wrote.n), 0)
                          FROM o LEFT JOIN again USING (k) LEFT JOIN wrote USING (b) GROUP BY b ORDER BY 2, 4, b""").fetchall()
    place = {b: i for i, (b, *_) in enumerate(rows)}
    con.execute("CREATE OR REPLACE TABLE listed (i INTEGER, b VARCHAR)")
    if rows:
        con.executemany("INSERT INTO listed VALUES (?, ?)", [(i, b) for b, i in place.items()])
    cases = con.execute("""SELECT o.b, o.uk, o.created, o.closed, o.words, h.uk2, h.created2, h.closed2, h.vid, h.vday, h.class,
            h.vwords, o.neighbours, o.neighbours_hit, o.whole, o.apt, a.what, z.what
        FROM o JOIN hit h ON h.b = o.b AND h.apt = o.apt AND h.created2 > o.closed AND h.created2 <= o.closed + INTERVAL %d DAY
        LEFT JOIN code a ON a.k = o.k LEFT JOIN code z ON z.k = h.k2
        QUALIFY row_number() OVER (PARTITION BY o.k ORDER BY h.created2) = 1 ORDER BY o.b, o.closed, o.k""" % DAYS).fetchall()
    said = sorted({c[4] for c in cases})
    codes = sorted({w for c in cases for w in c[16:18] if w})
    # Is the violation about what the first complaint was about? Heat and hot water can fail one after the other.
    same = sum(bool(about(c[16]) & about(c[11])) for c in cases)
    half = sum(bool(about(c[16]) and about(c[11]) and not about(c[16]) & about(c[11])) for c in cases)
    closures(con, start, end, "other")
    outcomes(con)
    no_claim = con.execute("SELECT count(*), sum(y)::INT, round(100 * avg(y), 2) FROM o").fetchone()
    iso = lambda t: t.isoformat() if t else None  # noqa: E731
    return {
        "source": "NYC Open Data: Housing Maintenance Code Complaints and Problems (ygpa-z7cr) and Violations (wvxf-dwi5)",
        "window": {"from": start.date().isoformat(), "to": end.date().isoformat(), "by": "close date", "read_to": iso(last)},
        "days": DAYS,
        "totals": {"closures": sum(r[4] for r in rows), "again": sum(r[5] for r in rows), "proven": len(cases),
                   "proven_filed_for_whole_building": sum(bool(c[14]) for c in cases), "buildings": len(rows), "buildings_proven": sum(r[6] > 0 for r in rows),
                   # One violation can follow several closings, and one apartment can have several.
                   "violations": len({c[8] for c in cases}), "apartments": len({(c[0], c[15]) for c in cases}),
                   "same_problem": same, "other_half": half,
                   "no_case_but_violations": sum(r[6] == 0 and r[7] > 0 for r in rows), "left_out": left_out(con, start, end)},
        "test": tested,
        "timing": timed,
        # The same outcome after closures that claimed neither a fix nor "no violation" (no access, violation issued).
        "no_claim": dict(zip(("closures", "proven", "pct"), no_claim)),
        # The first rule, for the note that says why a plain repeat is not proof.
        "repeats": facts and {"window": facts["window"]["from"] + " to " + facts["window"]["to"],
                              "claimed_pct": facts["came_back"]["rate_pct"],
                              "claimed_nothing_pct": facts["came_back"]["closures_that_claimed_nothing"]["rate_pct"]},
        # address, borough, ZIP, closures, reported again by the same apartment, proven, heat or hot water violations of any kind of case
        "buildings": [[r[1], (r[2] or "").title(), r[3], r[4], r[5], int(r[6]), r[7]] for r in rows],
        "said": said,
        "codes": codes,  # what was reported, in the city's words. A case points here for its first and second report
        "cases": [{"at": place[c[0]], "first": c[1], "made": iso(c[2]), "closed": iso(c[3]), "said": said.index(c[4]), "second": c[5],
                   "made2": iso(c[6]), "violation": c[8], "seen": iso(c[9]), "class": c[10], "wrote": tidy(c[11]),
                   "neighbours": c[12], "neighbours_hit": c[13], **({"whole": 1} if c[14] else {}),
                   "about": [codes.index(w) if w else None for w in c[16:18]]} for c in cases],
    }


CORNER = (40.49, -74.27)  # south west of the city. Places are kept as steps of 0.0001 degree (about 11 meters) from here.


def where(con, raw):
    """Location and City Council district of every building page() listed, in the same order. Call it after page()."""
    path = os.path.join(raw, "places.csv")
    if not os.path.exists(path):
        stop("no places.csv in %s. Run pipeline/pull_housing.py first." % raw)
    rows = con.execute("""SELECT CAST(district AS INTEGER), CAST(lat AS DOUBLE), CAST(lon AS DOUBLE)
        FROM listed LEFT JOIN read_csv(?, header=true, all_varchar=true) ON building_id = b ORDER BY i""", [path]).fetchall()
    step = lambda v, i: None if v is None else round((v - CORNER[i]) * 10000)  # noqa: E731
    return {"source": "NYC Open Data: Housing Maintenance Code Complaints and Problems (ygpa-z7cr)", "corner": CORNER, "step": 0.0001,
            "district": [r[0] for r in rows], "lat": [step(r[1], 0) for r in rows], "lon": [step(r[2], 1) for r in rows]}


def main():
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("what", choices=["test", "timing", "page"])
    p.add_argument("--raw", required=True)
    p.add_argument("--from", dest="start", required=True, help="first day a complaint was closed")
    p.add_argument("--to", dest="end", required=True, help="day after the last day")
    p.add_argument("--test", help="page: the saved test result to show. timing: the same, for its window")
    p.add_argument("--timing", help="page: docs/timing.json, the fairer comparison")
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
    tested = json.load(open(a.test)) if a.test else None
    if a.what == "timing":
        windows = {"all": (start, end)}
        if tested:
            windows["test_month"] = tuple(datetime.fromisoformat(tested[k]) for k in ("closed_from", "closed_to"))
        got = timing(con, windows)
        print(json.dumps(got, indent=1))
        if a.out:
            json.dump(got, open(a.out, "w"), indent=1)
        return
    if not a.out:
        stop("page needs --out")
    data = page(con, start, end, last, tested, json.load(open(a.facts)) if a.facts else None,
                json.load(open(a.timing)) if a.timing else None)
    os.makedirs(a.out, exist_ok=True)
    path = os.path.join(a.out, "heat.json")
    json.dump(data, open(path, "w"), separators=(",", ":"))
    t = data["totals"]
    print("%d closures at %d buildings. %d reported again by the same apartment within %d days. %d proven, at %d buildings."
          % (t["closures"], t["buildings"], t["again"], DAYS, t["proven"], t["buildings_proven"]))
    print("%d of the %d proven began as a complaint filed for the entire building, from a named apartment."
          % (t["proven_filed_for_whole_building"], t["proven"]))
    print("The %d are %d violations in %d apartments. %d buildings have no such case and do have a heat or hot water violation."
          % (t["proven"], t["violations"], t["apartments"], t["no_case_but_violations"]))
    print("The violation names what the first complaint was about in %d of the %d, and the other half of heat and hot water in %d."
          % (t["same_problem"], t["proven"], t["other_half"]))
    print("Left out, with the same closing words: %(duplicates)d marked as duplicates, %(no_apartment)d with no apartment." % t["left_out"])
    print("Wrote %s (%d KB)" % (path, os.path.getsize(path) // 1024))
    put = where(con, a.raw)
    path = os.path.join(a.out, "places.json")
    json.dump(put, open(path, "w"), separators=(",", ":"))
    with_case = {c["at"] for c in data["cases"]}
    known = {d for i, d in enumerate(put["district"]) if d and i in with_case}
    print("%d of %d buildings have a council district. Cases sit in %d of the 51 districts." % (sum(d is not None for d in put["district"]), len(put["district"]), len(known)))
    print("Wrote %s (%d KB)" % (path, os.path.getsize(path) // 1024))


if __name__ == "__main__":
    main()
