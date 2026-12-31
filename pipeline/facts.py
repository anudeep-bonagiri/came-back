"""Came Back, the 12 month numbers: read the pulled months and write the facts file.

  .venv/bin/python pipeline/facts.py --raw data/raw --from 2025-11-01 --to 2026-11-01 --out docs/facts.json

Needs the months from pipeline/pull.py. Reads the survey (NYC Open Data, 5ijn-vbdv) once and keeps it
in RAW/survey.json. Every count is made in DuckDB. Nothing here is typed in by hand.

How the rules are kept apart from the result:
  The window is cut in two. On the first half (tuned_on) each kind of closure, meaning agency,
  problem type and closing group, is marked "comes back often" when its came-back rate is at or
  above the rate for all closures in that half. The survey shares are then counted only on
  answers from the second half (measured_on).
"""
import argparse
import csv
import json
import os
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timedelta

import duckdb

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from chains import find_chains, prepare  # noqa: E402
from closing import CLAIMED, group_of  # noqa: E402
from model_read import summary as model_summary  # noqa: E402
from pull import month_files  # noqa: E402

SURVEY = "https://data.cityofnewyork.us/resource/5ijn-vbdv.json"
RECORD = "https://data.cityofnewyork.us/resource/erm2-nwe9.json?unique_key="
NOT_CORRECTED = "The Agency did not correct the issue"
NOT_HEADLINE_SQL = "regexp_matches(type, '^(noise|illegal parking|blocked driveway)', 'i')"
MIN_ANSWERS = 30      # a kind of closure needs this many survey answers in the measured half
MIN_CLOSURES = 100    # and this many claimed closures in the tuned half
SEED = "came-back-read-2"   # round 1 was drawn with came-back-hand-read-1, under the older, looser rule
ROUND_1 = "data/read_round_1.csv"
HAND_COLUMNS = ["chain", "same_problem", "first_report", "second_report", "agency", "complaint_type", "address",
                "first_descriptor", "second_descriptor", "days_between", "first_closing_words"]


def stop(message):
    print("came-back: " + message, file=sys.stderr)
    sys.exit(1)


def pct(a, b):
    return round(100.0 * a / b, 2) if b else None


def month_starts(start, end):
    out, cur = [], start
    while cur < end:
        nxt = min((cur.replace(day=1) + timedelta(days=32)).replace(day=1), end)
        out.append((cur, nxt))
        cur = nxt
    return out


def load_rows(con, raw):
    """Read the pulled months, each report once. Returns the count of closing texts and what was left out."""
    files, left_out = month_files(raw)
    if not files:
        stop("no pulled months in %s. Run pipeline/pull.py." % raw)
    con.execute("""CREATE TABLE every AS SELECT * FROM read_csv(?, header=true, all_varchar=true,
                   union_by_name=true, quote='"', escape='"', filename=true)""", [files])
    # A report number is kept once. Where two files hold it, the later file wins.
    con.execute("""CREATE TABLE raw AS SELECT * EXCLUDE (filename) FROM every
                   QUALIFY row_number() OVER (PARTITION BY unique_key ORDER BY filename DESC) = 1""")
    twice = con.execute("SELECT (SELECT count(*) FROM every) - (SELECT count(*) FROM raw)").fetchone()[0]
    con.execute("DROP TABLE every")
    names = [os.path.basename(f) for f in left_out]
    if names:
        print("came-back: not read, because another file holds the same days: " + ", ".join(names), file=sys.stderr)
    if twice:
        print("came-back: %d rows were in the files a second time and are counted once." % twice, file=sys.stderr)
    con.execute("""CREATE TABLE texts AS SELECT DISTINCT
                   trim(regexp_replace(coalesce(resolution_description, ''), '\\s+', ' ', 'g')) AS t FROM raw""")
    texts = [t for (t,) in con.execute("SELECT t FROM texts").fetchall()]
    con.execute("CREATE TABLE grp (t VARCHAR, g VARCHAR)")
    con.executemany("INSERT INTO grp VALUES (?, ?)", [(t, group_of(t)) for t in texts])
    con.execute("""CREATE TABLE r AS
        SELECT unique_key AS k, agency, complaint_type AS type, descriptor, borough, incident_zip AS zip,
               trim(regexp_replace(coalesce(incident_address, ''), '\\s+', ' ', 'g')) AS address,
               CAST(created_date AS TIMESTAMP) AS created, CAST(closed_date AS TIMESTAMP) AS closed,
               x.t AS words, CASE WHEN closed_date IS NULL THEN NULL ELSE grp.g END AS g,
               CASE WHEN trim(coalesce(bbl, '')) NOT IN ('', '0', '0000000000') THEN trim(bbl) END AS bbl
        FROM (SELECT *, trim(regexp_replace(coalesce(resolution_description, ''), '\\s+', ' ', 'g')) AS t FROM raw) x
        JOIN grp ON grp.t = x.t""")
    con.execute("DROP TABLE raw")
    con.execute("""ALTER TABLE r ADD COLUMN lot VARCHAR""")
    con.execute("""UPDATE r SET lot = CASE WHEN bbl IS NOT NULL THEN 'bbl:' || bbl
                   WHEN address <> '' THEN 'addr:' || upper(address) || '|' || coalesce(trim(zip), '') END""")
    # The same thing as problem_key in chains.py: lot, address, problem type and detail.
    con.execute("ALTER TABLE r ADD COLUMN same VARCHAR")
    con.execute("""UPDATE r SET same = lot || '|' || upper(address) || '|' || type || '|' ||
                   upper(trim(regexp_replace(coalesce(descriptor, ''), '\\s+', ' ', 'g')))""")
    return len(texts), {"files_read": len(files), "files_left_out": names, "rows_seen_twice_and_counted_once": twice}


def mark_returns(con, start, end):
    """One row per closure in the window, with the next report about the same thing.

    back_at: the next report at the same address for the same problem type and detail after the close. This is the rule.
    any_at:  the next report of any type after the close. This is the simpler baseline.
    """
    con.execute("""CREATE TABLE c AS
        WITH a AS (SELECT * FROM r WHERE closed IS NOT NULL AND closed >= created AND lot IS NOT NULL
                   AND created >= ? AND created < ?)
        SELECT a.*, b.k AS back_k, b.created AS back_created, b.descriptor AS back_descriptor,
               (b.created IS NOT NULL AND b.created <= a.closed + INTERVAL 30 DAY) AS back,
               (n.created IS NOT NULL AND n.created <= a.closed + INTERVAL 30 DAY) AS any_back,
               a.g IN ('says_fixed', 'did_not_observe') AS claimed,
               (a.bbl IS NOT NULL AND NOT """ + NOT_HEADLINE_SQL.replace("type", "a.type") + """) AS headline
        FROM a
        ASOF LEFT JOIN r b ON b.same = a.same AND b.created > a.closed
        ASOF LEFT JOIN r n ON n.lot = a.lot AND n.created > a.closed""", [start, end])


def fetch_survey(raw):
    """Survey answers counted by agency, problem type, closing words, year and month."""
    path = os.path.join(raw, "survey.json")
    if os.path.exists(path):
        return json.load(open(path))
    headers = {"User-Agent": "came-back-pipeline"}
    if os.environ.get("SOCRATA_APP_TOKEN"):
        headers["X-App-Token"] = os.environ["SOCRATA_APP_TOKEN"]
    by = "agency,upper(complaint_type),resolution_description,year,month"
    select = "agency,upper(complaint_type) as type,resolution_description,year,month,count(*) as n"
    out = {"pulled_at": datetime.now().replace(microsecond=0).isoformat()}
    for name, where in (("all", None), ("bad", "starts_with(dissatisfaction_reason,'%s')" % NOT_CORRECTED)):
        params = {"$select": select, "$group": by, "$limit": 2000000}
        if where:
            params["$where"] = where
        req = urllib.request.Request(SURVEY + "?" + urllib.parse.urlencode(params), headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=240) as res:
                out[name] = json.load(res)
        except Exception as e:  # noqa: BLE001
            stop("could not read the survey from NYC Open Data (%s). Nothing was written." % e)
    with open(path, "w") as f:
        json.dump(out, f)
    return out


def load_survey(con, raw):
    data = fetch_survey(raw)
    con.execute("CREATE TABLE s (agency VARCHAR, type VARCHAR, g VARCHAR, month DATE, n BIGINT, bad BIGINT)")
    bad = {(x.get("agency"), x.get("type"), x.get("resolution_description"), x.get("year"), x.get("month")): int(x["n"])
           for x in data["bad"]}
    rows = []
    for x in data["all"]:
        if not (x.get("agency") and x.get("type") and x.get("year") and x.get("month")):
            continue
        key = (x.get("agency"), x.get("type"), x.get("resolution_description"), x.get("year"), x.get("month"))
        rows.append((x["agency"], x["type"], group_of(x.get("resolution_description")),
                     "%04d-%02d-01" % (int(x["year"]), int(x["month"])), int(x["n"]), bad.get(key, 0)))
    con.executemany("INSERT INTO s VALUES (?, ?, ?, ?, ?, ?)", rows)
    return data["pulled_at"]


def gap_of(kinds):
    """Points between the two sides' share of 'not corrected' answers. None when a side has no answers."""
    tot = {"came_back_groups": [0, 0], "other_groups": [0, 0]}
    for k in kinds:
        tot[k["side"]][0] += k["answers"]
        tot[k["side"]][1] += k["not_corrected"]
    if not all(t[0] for t in tot.values()):
        return None
    return round(100.0 * tot["came_back_groups"][1] / tot["came_back_groups"][0]
                 - 100.0 * tot["other_groups"][1] / tot["other_groups"][0], 2)


def leave_one_out(kinds):
    """The gap again with each kind of closure left out in turn: does one kind carry it?"""
    gaps = [(gap_of(kinds[:i] + kinds[i + 1:]), k) for i, k in enumerate(kinds)]
    gaps = [(g, k) for g, k in gaps if g is not None]
    if not gaps:
        return None
    name = lambda k: " / ".join(str(k[c]) for c in ("agency", "complaint_type", "closing_group") if k[c])  # noqa: E731
    low, high = min(gaps, key=lambda x: x[0]), max(gaps, key=lambda x: x[0])
    return {"lowest": low[0], "lowest_leaves_out": name(low[1]), "highest": high[0], "highest_leaves_out": name(high[1])}


def gap_inside_agencies(kinds):
    """The gap counted inside each agency that has kinds on both sides, then averaged by its came-back answers.

    Agencies are liked and disliked for many reasons. If the gap is only "NYPD against the rest", it vanishes here."""
    out = {}
    for agency in sorted({k["agency"] for k in kinds}):
        own = [k for k in kinds if k["agency"] == agency]
        gap = gap_of(own)
        if gap is not None:
            out[agency] = {"gap_points": gap, "came_back_answers": sum(k["answers"] for k in own if k["side"] == "came_back_groups")}
    n = sum(a["came_back_answers"] for a in out.values())
    return {"points": round(sum(a["gap_points"] * a["came_back_answers"] for a in out.values()) / n, 2), "agencies": out} if n else None


def by_agency_sides(kinds):
    """Survey answers each agency brings to each side, so a reader sees who the check covers."""
    out = {}
    for k in kinds:
        out.setdefault(k["agency"], {"came_back_groups": 0, "other_groups": 0})[k["side"]] += k["answers"]
    return dict(sorted(out.items()))


def survey_split(con, label_sql, claimed_only, cut, end):
    """Mark each kind of closure on the tuned half, then count survey answers from the measured half.

    label_sql gives (agency, type, g, closures, back) per kind for the tuned half.
    Returns the two sides, the gap and the number of kinds compared.
    """
    con.execute("CREATE OR REPLACE TEMP TABLE lab AS " + label_sql)
    total, back = con.execute("SELECT sum(closures), sum(back) FROM lab").fetchone()
    cutoff = 100.0 * back / total
    s_where = "month >= ? AND month < ?" + (" AND g IN ('says_fixed', 'did_not_observe')" if claimed_only else "")
    key = "agency, type, g" if claimed_only else "agency, type"
    con.execute("""CREATE OR REPLACE TEMP TABLE sv AS
        SELECT %s, sum(n) AS answers, sum(bad) AS bad FROM s WHERE %s AND NOT %s GROUP BY ALL"""
                % (key, s_where, NOT_HEADLINE_SQL), [cut, end])
    on = " AND ".join("upper(lab.%s) = upper(sv.%s)" % (c, c) for c in key.split(", "))
    rows = con.execute("""SELECT lab.agency, lab.type, %s 100.0 * lab.back / lab.closures AS rate,
                                 lab.closures, sv.answers, sv.bad
                          FROM lab JOIN sv ON %s
                          WHERE lab.closures >= ? AND sv.answers >= ?"""
                       % ("lab.g," if claimed_only else "NULL AS g,", on), [MIN_CLOSURES, MIN_ANSWERS]).fetchall()
    sides = {"came_back_groups": [0, 0, 0], "other_groups": [0, 0, 0]}
    kinds = []
    for agency, type_, g, rate, closures, answers, bad_n in rows:
        side = "came_back_groups" if rate >= cutoff else "other_groups"
        sides[side][0] += answers
        sides[side][1] += bad_n
        sides[side][2] += 1
        kinds.append({"agency": agency, "complaint_type": type_, "closing_group": g,
                      "came_back_pct_tuned_half": round(rate, 1), "closures_tuned_half": closures, "side": side,
                      "answers": answers, "not_corrected": bad_n, "not_corrected_pct": pct(bad_n, answers)})
    out = {"cutoff_pct": round(cutoff, 2), "groups_compared": len(rows)}
    for side, (answers, bad_n, n) in sides.items():
        out[side] = {"groups": n, "answers": answers, "not_corrected": bad_n, "pct": pct(bad_n, answers)}
    a, b = out["came_back_groups"]["pct"], out["other_groups"]["pct"]
    out["gap_points"] = round(a - b, 2) if a is not None and b is not None else None
    out["gap_without_one_kind"] = leave_one_out(kinds)
    out["gap_inside_agencies"] = gap_inside_agencies(kinds)
    out["answers_by_agency"] = by_agency_sides(kinds)
    kinds.sort(key=lambda k: (-k["answers"], k["agency"], k["complaint_type"], k["closing_group"] or ""))
    out["kinds"] = kinds
    return out


def hand_read(con, path):
    """Write the 100 chains to read, once. If the file is there, count the answers in it."""
    seen = []
    if os.path.exists(ROUND_1):   # the rule was changed after round 1, so round 2 may not reuse its chains
        with open(ROUND_1, newline="") as f:
            seen = [r["first_report"].rsplit("=", 1)[-1] for r in csv.DictReader(f)]
    if not os.path.exists(path):
        rows = con.execute("""
            SELECT k, back_k, agency, type, address, descriptor, back_descriptor,
                   round(date_diff('hour', closed, back_created) / 24.0, 1), words
            FROM c WHERE claimed AND headline AND back AND NOT list_contains(?, k)
            ORDER BY md5(k || ?) LIMIT 100""", [seen, SEED]).fetchall()
        os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
        with open(path, "w", newline="") as f:
            w = csv.writer(f, lineterminator="\n")
            w.writerow(HAND_COLUMNS)
            for i, (k, bk, agency, type_, address, d1, d2, days, words) in enumerate(rows, 1):
                w.writerow([i, "", RECORD + k, RECORD + bk, agency, type_, address, d1, d2, days, words])
    with open(path, newline="") as f:
        marks = [(row[1].strip().lower() if len(row) > 1 else "") for row in list(csv.reader(f))[1:]]
    yes, no = marks.count("yes"), marks.count("no")
    done = yes + no == 100 and len(marks) == 100
    return {"file": path, "chains": len(marks), "marked": yes + no,
            "true_repeats": yes if done else None,
            "state": "read by two AI models from different companies, not by a person" if done else
                     "not read yet: %d of %d rows are marked. No share may be quoted." % (yes + no, len(marks)),
            "question": "Is the second report the same problem as the first? Write yes or no in same_problem.",
            "models": model_summary("data/model_read.csv") if done else None,
            "round_1": model_summary("data/model_read_round_1.csv"),
            "picked": "100 came-back closures in the headline, none of them from round 1, ordered by md5(unique_key + '%s')" % SEED}


def page_window(path="web/public/data/repeats.json"):
    """The month of plain repeats the page holds, or None before it is made."""
    if not os.path.exists(path):
        return None
    with open(path) as f:
        w = json.load(f)["window"]
    return datetime.fromisoformat(w["from"]), datetime.fromisoformat(w["to"])


def impact(con, bbl, start, end, page=None):
    cols = "k, created, closed, agency, type, descriptor, bbl, address, zip, words"
    rows = [dict(unique_key=k, created_date=cr.isoformat(), closed_date=cl.isoformat() if cl else None, agency=ag,
                 complaint_type=ty, descriptor=de, bbl=b, incident_address=ad, incident_zip=z,
                 resolution_description=wo)
            for k, cr, cl, ag, ty, de, b, ad, z, wo in
            con.execute("SELECT %s FROM r WHERE bbl = ?" % cols, [bbl]).fetchall()]

    def both(start, end):
        return (sum(start <= datetime.fromisoformat(x["created_date"]) < end for x in rows),
                find_chains(prepare(rows), start, end))

    in_window, chains = both(start, end)
    if not in_window or not chains:
        stop("lot %s has no rows or no chains in the window, so the impact number cannot be made." % bbl)
    # A report sits in one chain at most. A chain that starts late in the window can run past its end.
    in_chains = {s["unique_key"]: s["created_date"] for c in chains for s in c["steps"]}
    filed_in_window = sum(start <= datetime.fromisoformat(d) < end for d in in_chains.values())
    return {"bbl": bbl, "address": chains[0]["address"], "rows_to_read_without": in_window,
            "chains_shown_with": len(chains), "reports_inside_those_chains": len(in_chains),
            "rows_inside_those_chains": filed_in_window, "rows_in_no_chain": in_window - filed_in_window,
            "times_fewer": round(in_window / len(chains), 2),
            "times_fewer_note": "Rows divided by chains. It is not reading saved: the chains hold only "
                                "rows_inside_those_chains of the rows, and the rest are in no chain.",
            "page_now": page and {"from": page[0].date().isoformat(), "to": page[1].date().isoformat(),
                                  "rows": both(*page)[0], "chains": len(both(*page)[1])},
            "what": "Rows the city's open data holds for this lot in the 12 months, against the chains our rule makes of them. "
                    "The page holds one month of them: page_now. Counted, not timed with a person."}


def main():
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--raw", required=True)
    p.add_argument("--from", dest="start", required=True)
    p.add_argument("--to", dest="end", required=True)
    p.add_argument("--cut", help="first day of the measured half; default is the middle month")
    p.add_argument("--lot", default="2028510036", help="lot number (BBL) for the impact count")
    p.add_argument("--hand", default="data/hand_read.csv")
    p.add_argument("--out", required=True)
    a = p.parse_args()
    start, end = datetime.fromisoformat(a.start), datetime.fromisoformat(a.end)
    months = month_starts(start, end)
    cut = datetime.fromisoformat(a.cut) if a.cut else months[len(months) // 2][0]

    con = duckdb.connect()
    distinct_texts, read_once = load_rows(con, a.raw)
    first, last, n_all = con.execute("SELECT min(created), max(created), count(*) FROM r").fetchone()
    if first > start + timedelta(days=1) or last < end - timedelta(days=1):
        stop("the pulled months run %s to %s and do not cover the window. Run pipeline/pull.py." % (first, last))
    mark_returns(con, start, end)
    one = lambda sql, *args: con.execute(sql, list(args)).fetchone()  # noqa: E731

    # Rows and coverage.
    closed, with_bbl, by_address = one("""SELECT count(*), count(bbl), count(*) FILTER (bbl IS NULL AND lot IS NOT NULL)
        FROM r WHERE closed IS NOT NULL AND created >= ? AND created < ?""", start, end)
    reports, = one("SELECT count(*) FROM r WHERE created >= ? AND created < ?", start, end)
    by_month = [{"from": s.date().isoformat(), "to": e.date().isoformat(),
                 "closed": one("SELECT count(*) FROM r WHERE closed IS NOT NULL AND created >= ? AND created < ?", s, e)[0]}
                for s, e in months]
    by_group = dict(con.execute("""SELECT g, count(*) FROM r WHERE closed IS NOT NULL AND created >= ? AND created < ?
                                   GROUP BY 1 ORDER BY 2 DESC""", [start, end]).fetchall())

    # The came-back rate.
    def rate(where, *args):
        n, b, fast = one("""SELECT count(*), count(*) FILTER (back),
                            count(*) FILTER (back AND back_created < closed + INTERVAL 1 HOUR) FROM c WHERE """ + where, *args)
        return {"claimed_closures": n, "came_back": b, "rate_pct": pct(b, n), "came_back_inside_one_hour": fast}

    head = rate("claimed AND headline")
    closed_rate = dict(con.execute("""SELECT agency, 100.0 * count(closed) / count(*) FROM r
                                      WHERE created >= ? AND created < ? GROUP BY 1""", [start, end]).fetchall())
    by_agency = [{"agency": ag, "claimed_closures": n, "came_back": b, "rate_pct": pct(b, n),
                  "closed_rate_pct": round(closed_rate[ag], 2)}
                 for ag, n, b in con.execute("""SELECT agency, count(*), count(*) FILTER (back) FROM c
                     WHERE claimed AND headline GROUP BY 1 HAVING count(*) >= 100 ORDER BY 2 DESC""").fetchall()]
    by_type = [{"agency": ag, "complaint_type": ty, "claimed_closures": n, "came_back": b, "rate_pct": pct(b, n)}
               for ag, ty, n, b in con.execute("""SELECT agency, type, count(*), count(*) FILTER (back) FROM c
                   WHERE claimed AND headline GROUP BY 1, 2 HAVING count(*) >= 500 ORDER BY 3 DESC LIMIT 40""").fetchall()]
    came_back = dict(head)
    came_back.update({
        "rule": "Closed as %s, with a lot number, not noise or parking. Came back means the next report at the "
                "same address, on the same lot, for the same problem type and detail was filed after the close and "
                "within 30 days of it."
                % " or ".join(CLAIMED),
        "by_agency": by_agency, "by_agency_note": "Agencies with 100 or more claimed closures in the headline. "
        "closed_rate_pct is the share of all the agency's reports in the window that have a close date.",
        "by_problem_type": by_type,
        "with_noise_and_parking_and_address_matches": rate("claimed"),
        # The comparison this rule needs. Closures that claimed nothing come back as often, so a plain
        # repeat shows a busy building, not a wrong closure. pipeline/proven.py is the answer to that.
        "closures_that_claimed_nothing": rate("NOT claimed AND headline"),
        "same_building_problem_and_month": dict(zip(("claimed_closures", "claimed_pct", "claimed_nothing_pct"), one("""
            WITH m AS (SELECT count(*) FILTER (claimed) AS a, count(*) FILTER (claimed AND back) AS ab,
                              count(*) FILTER (NOT claimed) AS b, count(*) FILTER (NOT claimed AND back) AS bb
                       FROM c WHERE headline GROUP BY lot, type, date_trunc('month', closed) HAVING a > 0 AND b > 0)
            SELECT sum(a)::BIGINT, round(100.0 * sum(ab) / sum(a), 2), round(100.0 * sum(a * (bb / b)) / sum(a), 2) FROM m"""))),
        "quick_closes_under_10_minutes": rate("claimed AND headline AND closed < created + INTERVAL 10 MINUTE"),
    })

    # The simpler baseline: any later report at the lot, whatever the closing words said.
    bn, bb = one("SELECT count(*), count(*) FILTER (any_back) FROM c WHERE headline")

    # Survey.
    survey_pulled = load_survey(con, a.raw)
    survey = survey_split(con, """SELECT agency, type, g, count(*) AS closures, count(*) FILTER (back) AS back
        FROM c WHERE claimed AND headline AND created < TIMESTAMP '%s' GROUP BY ALL""" % cut, True, cut, end)
    base_survey = survey_split(con, """SELECT agency, type, count(*) AS closures, count(*) FILTER (any_back) AS back
        FROM c WHERE headline AND created < TIMESTAMP '%s' GROUP BY ALL""" % cut, False, cut, end)
    survey.update({
        "source": "NYC Open Data, 311 Customer Satisfaction Survey (5ijn-vbdv), pulled " + survey_pulled,
        "answers_from": cut.date().isoformat(), "answers_to": end.date().isoformat(),
        "rule": "A kind of closure is one agency, problem type and closing group (says fixed or did not observe). "
                "Kinds with %d or more claimed closures in the tuned half and %d or more survey answers in the "
                "measured half are compared. A kind is on the came-back side when its came-back rate in the tuned "
                "half is at or above cutoff_pct, the rate for all headline closures in that half. pct is the share "
                "of survey answers whose dissatisfaction reason starts with '%s'. The survey cannot be joined to "
                "one request, so this is a check on kinds of closure, not on single closures."
                % (MIN_CLOSURES, MIN_ANSWERS, NOT_CORRECTED),
    })
    baseline = {"name": "Any later report at the same lot within 30 days of a close, whatever the problem type "
                        "and whatever the closing words said",
                "closures": bn, "came_back": bb, "rate_pct": pct(bb, bn),
                "survey_gap_points": base_survey["gap_points"],
                "survey": {k: base_survey[k] for k in ("cutoff_pct", "groups_compared", "came_back_groups", "other_groups")},
                "note": "Same split and same survey months as the main check, with kinds being agency and problem type."}

    measured = rate("claimed AND headline AND created >= ?", cut)
    measured.update({"from": cut.date().isoformat(), "to": end.date().isoformat(),
                     "without_zip_10453": rate("claimed AND headline AND created >= ? AND coalesce(zip, '') <> '10453'", cut)})
    tuned = rate("claimed AND headline AND created < ?", cut)
    tuned.update({"from": start.date().isoformat(), "to": cut.date().isoformat(),
                  "what": "The cutoff that marks a kind of closure as 'comes back often' was set on this half.",
                  "not_held_out": "The rules that sort closing words into groups were written by reading texts from "
                                  "ZIP 10453, September to November 2026, which is inside the measured half. "
                                  "measured_on.without_zip_10453 leaves that ZIP out."})

    facts = {
        "made_at": datetime.now().replace(microsecond=0).isoformat(),
        "source": "NYC Open Data, 311 Service Requests (erm2-nwe9), pulled into %s" % a.raw,
        "window": {"from": start.date().isoformat(), "to": end.date().isoformat(), "by": "report date",
                   "later_reports_read_to": last.isoformat(),
                   "complete": bool(end + timedelta(days=30) <= last),
                   "note": "A report closed more than %d days after the window has less than 30 days of later "
                           "reports to look at." % max(0, (last - end).days - 30)},
        "tuned_on": tuned, "measured_on": measured,
        "rows": {"reports": reports, "closed": closed, "with_bbl": with_bbl, "by_address": by_address,
                 "unmatched": closed - with_bbl - by_address, "with_bbl_pct": pct(with_bbl, closed),
                 "distinct_closing_texts": distinct_texts, "closed_by_closing_group": by_group,
                 "all_rows_read": n_all, "each_report_once": read_once,
                 "by_month": by_month},
        "came_back": came_back, "baseline": baseline, "survey": survey,
        "hand_read": hand_read(con, a.hand),
        "impact": impact(con, a.lot, start, end, page_window()),
    }
    if os.path.exists(a.out):
        try:
            old = json.load(open(a.out))
            facts = {**{k: v for k, v in old.items() if k not in facts}, **facts}
        except ValueError:
            pass
    with open(a.out, "w") as f:
        json.dump(facts, f, indent=1)

    cb, sv, hr, im = facts["came_back"], facts["survey"], facts["hand_read"], facts["impact"]
    print("NYC 311, reports filed %s to %s: %d reports, %d closed, %s%% of closed rows have a lot number."
          % (a.start, a.end, reports, closed, facts["rows"]["with_bbl_pct"]))
    print("Came back: %d of %d claimed closures were reported again at the same address for the same problem "
          "and detail within 30 days (%s%%)." % (cb["came_back"], cb["claimed_closures"], cb["rate_pct"]))
    print("Measured half (%s to %s): %s%%. Without ZIP 10453: %s%%."
          % (measured["from"], measured["to"], measured["rate_pct"], measured["without_zip_10453"]["rate_pct"]))
    print("Per agency, came-back rate beside the closed rate:")
    for x in by_agency:
        print("  %-6s %7d of %8d came back (%5s%%), closed rate %5s%%"
              % (x["agency"], x["came_back"], x["claimed_closures"], x["rate_pct"], x["closed_rate_pct"]))
    print("Baseline (any later report at the lot): %d of %d (%s%%)." % (bb, bn, baseline["rate_pct"]))
    print("Survey, answers from the measured half, share saying the agency did not correct the issue:")
    for name, side in (("kinds that come back often", "came_back_groups"), ("other kinds", "other_groups")):
        g = sv[side]
        print("  %-27s %6d of %7d answers (%s%%), %d kinds" % (name, g["not_corrected"], g["answers"], g["pct"], g["groups"]))
    print("  Gap: %s points over %d kinds. Baseline gap: %s points over %d kinds."
          % (sv["gap_points"], sv["groups_compared"], baseline["survey_gap_points"], base_survey["groups_compared"]))
    loo = sv.get("gap_without_one_kind")
    if loo:
        print("  With any one kind left out the gap runs from %s points (without %s) to %s points (without %s)."
              % (loo["lowest"], loo["lowest_leaves_out"], loo["highest"], loo["highest_leaves_out"]))
    ins = sv.get("gap_inside_agencies")
    if ins:
        print("  Inside one agency at a time the gap is %s points: %s." % (ins["points"], ", ".join(
            "%s %s on %d answers" % (ag, v["gap_points"], v["came_back_answers"]) for ag, v in ins["agencies"].items())))
    print("  Survey answers used, per agency (come back often / other): "
          + ", ".join("%s %d / %d" % (ag, v["came_back_groups"], v["other_groups"])
                      for ag, v in sv["answers_by_agency"].items()))
    print("The 100 chains: %s (%s)" % (hr["state"], hr["file"]))
    if hr.get("models"):
        print("  Both models say yes on %d of %d. Kappa %s." % (hr["models"]["both_yes"], hr["models"]["chains"], hr["models"]["kappa"]))
    print("One lot, %s (%s): %d rows to read in the city's data for the 12 months, %d chains by our rule. "
          "Those chains hold %d of the %d rows. The other %d rows are in no chain."
          % (im["bbl"], im["address"], im["rows_to_read_without"], im["chains_shown_with"],
             im["rows_inside_those_chains"], im["rows_to_read_without"], im["rows_in_no_chain"]))
    if im["page_now"]:
        print("  The page holds {from} to {to} of it: {rows} rows, {chains} chains.".format(**im["page_now"]))
    print("Wrote " + a.out)


if __name__ == "__main__":
    main()
