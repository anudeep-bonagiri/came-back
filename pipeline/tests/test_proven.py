"""The proven rule on made-up rows: one apartment told "fixed", then found without heat."""
import csv
import os
import sys
from datetime import datetime

import duckdb
import pytest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import proven  # noqa: E402

FIXED = "HPD called the telephone number on file for this complaint. Someone at that number indicated that the condition was corrected."
CLEAR = ("HPD conducted an inspection of this complaint. The conditions observed by the inspector did not violate the "
         "housing laws enforced by HPD. The complaint has been closed.")
FOUND = "HPD inspected this condition so the complaint has been closed. Violations were issued."
NOT_NOW = "HPD responded to a complaint of no heat or hot water. Heat was not required at the time of the inspection"
NO_ACCESS = "HPD was not able to gain access to your apartment to inspect for a lack of heat or hot water."
P = ["problem_id", "unique_key", "received_date", "building_id", "bbl", "house_number", "street_name", "borough", "post_code",
     "apartment", "problem_duplicate_flag", "problem_status", "problem_status_date", "status_description"]
V = ["violationid", "buildingid", "apartment", "class", "inspectiondate", "ordernumber", "novdescription"]


def problem(k, apt, made, closed, words, b="7", dup="N"):
    return [k, "u" + k, made, b, "2000010001", "10", "EAST 1 STREET", "BRONX", "10451", apt, dup, "CLOSE", closed, words]


def run(tmp_path, problems, violations, kind="claimed"):
    for name, head, rows in (("problems", P, problems), ("violations", V, violations)):
        with open(tmp_path / (name + "_a.csv"), "w", newline="") as f:
            w = csv.writer(f)
            w.writerow(head)
            w.writerows(rows)
    con = duckdb.connect()
    proven.load(con, str(tmp_path))
    proven.closures(con, datetime(2026, 1, 1), datetime(2026, 2, 1), kind)
    proven.outcomes(con)
    return {k: (y, n, h) for k, y, n, h in con.execute("SELECT k, y, neighbours, neighbours_hit FROM o").fetchall()}


FIRST = problem("1", "4B", "2026-01-05T08:00:00", "2026-01-06T10:00:00", FIXED)
AGAIN = problem("2", "4B", "2026-01-08T08:00:00", "2026-01-09T10:00:00", FOUND)
COLD = ["900", "7", "4B", "C", "2026-01-09T00:00:00", "666", "PROVIDE AN ADEQUATE SUPPLY OF HEAT"]


def test_same_apartment_found_cold_within_a_week_is_proven(tmp_path):
    assert run(tmp_path, [FIRST, AGAIN], [COLD])["1"][0] == 1


@pytest.mark.parametrize("problems, violations", [
    ([FIRST, AGAIN], [COLD[:2] + ["4C"] + COLD[3:]]),                                     # violation in another apartment
    ([FIRST, AGAIN], [COLD[:1] + ["8"] + COLD[2:]]),                                      # violation in another building
    ([FIRST, AGAIN], [COLD[:4] + ["2026-01-07T00:00:00"] + COLD[5:]]),                    # violation older than the new complaint
    ([FIRST, problem("2", "4C", "2026-01-08T08:00:00", "2026-01-09T10:00:00", FOUND)], [COLD]),   # another apartment complained
    ([FIRST, problem("2", "4B", "2026-01-14T08:00:00", "2026-01-15T10:00:00", FOUND)],
     [COLD[:4] + ["2026-01-15T00:00:00"] + COLD[5:]]),                                    # more than 7 days later
    ([FIRST, problem("2", "4B", "2026-01-08T08:00:00", "2026-01-09T10:00:00", CLEAR)], [COLD]),   # no violation on the new one
    ([FIRST, problem("2", "4B", "2026-01-08T08:00:00", "2026-01-09T10:00:00", FOUND, dup="Y")], [COLD]),  # another tenant's result
])
def test_anything_less_is_not_proven(tmp_path, problems, violations):
    assert run(tmp_path, problems, violations)["1"][0] == 0


def test_only_closures_that_claim_a_fix_are_counted(tmp_path):
    rows = [FIRST, problem("3", "5A", "2026-01-05T08:00:00", "2026-01-06T10:00:00", NOT_NOW),
            problem("4", "5C", "2026-01-05T08:00:00", "2026-01-06T10:00:00", NO_ACCESS),
            problem("5", "BLDG", "2026-01-05T08:00:00", "2026-01-06T10:00:00", FIXED)]
    assert set(run(tmp_path, rows, [COLD])) == {"1"}
    assert set(run(tmp_path, rows, [COLD], "other")) == {"3", "4"}


def test_neighbours_are_the_ones_who_complained_before_the_close(tmp_path):
    rows = [FIRST, AGAIN,
            problem("6", "2A", "2026-01-03T08:00:00", "2026-01-04T10:00:00", NO_ACCESS),   # a neighbour, not written up
            problem("7", "2C", "2026-01-04T08:00:00", "2026-01-05T10:00:00", NO_ACCESS),   # a neighbour, written up after
            problem("8", "2C", "2026-01-07T08:00:00", "2026-01-08T10:00:00", FOUND),
            problem("9", "3D", "2026-01-07T08:00:00", "2026-01-08T10:00:00", FOUND)]       # first complained after the close
    assert run(tmp_path, rows, [COLD, ["901", "7", "APT 2C", "C", "2026-01-08T00:00:00", "670", "PROVIDE HOT WATER"]])["1"] == (1, 2, 1)


def test_apartment_is_not_printed():
    said = "§ 27-2029 ADM CODE PROVIDE AN ADEQUATE SUPPLY OF HEAT FOR THE APARTMENT IN THE ENTIRE APARTMENT LOCATED AT APT 16, 3rd STORY"
    assert proven.tidy(said) == "PROVIDE AN ADEQUATE SUPPLY OF HEAT"
    said = "§ 27-2031 ADMIN. CODE: PROVIDE HOT WATER AT ALL HOT WATER FIXTURES IN THE ENTIRE APARTMENT LOCATED AT APT FIRSTF, 1st STORY"
    assert proven.tidy(said) == "PROVIDE HOT WATER"


def test_the_class_and_the_date_belong_to_the_violation_that_is_shown(tmp_path):
    first = problem("1", "4A", "2026-01-05T09:00:00", "2026-01-06T09:00:00", FIXED)
    again = problem("2", "4A", "2026-01-08T09:00:00", "2026-01-12T09:00:00", FOUND)
    # Two violations fit. The lower number is shown, and it is the later and the more serious one.
    run(tmp_path, [first, again], [
        ["100", "7", "4A", "C", "2026-01-11T00:00:00", "", "PROVIDE HEAT"],
        ["200", "7", "4A", "B", "2026-01-09T00:00:00", "", "PROVIDE HOT WATER"]])
    con = duckdb.connect()
    proven.load(con, str(tmp_path))
    vid, day, kind, words = con.execute("SELECT vid, vday, class, vwords FROM hit").fetchone()
    assert (vid, str(day), kind, words) == ("100", "2026-01-11", "C", "PROVIDE HEAT")


def test_a_case_filed_for_the_entire_building_is_kept_and_marked(tmp_path):
    with open(tmp_path / "scope_a.csv", "w", newline="") as f:
        csv.writer(f).writerows([["problem_id", "minor_category", "space_type"], ["1", "ENTIRE BUILDING", "BUILDING-WIDE"],
                                 ["2", "APARTMENT ONLY", "ENTIRE APARTMENT"]])
    assert run(tmp_path, [FIRST, AGAIN], [COLD])["1"][0] == 1
    con = duckdb.connect()
    proven.load(con, str(tmp_path))
    got = proven.page(con, datetime(2026, 1, 1), datetime(2026, 2, 1), None, None, None)
    assert got["totals"]["proven_filed_for_whole_building"] == 1 and got["cases"][0]["whole"] == 1


def test_the_fair_comparison_takes_only_neighbours_who_complained_at_the_same_time(tmp_path):
    rows = [FIRST, AGAIN,
            problem("6", "2A", "2026-01-02T08:00:00", "2026-01-03T10:00:00", NO_ACCESS),   # three days before: only in the 30 day group
            problem("7", "2C", "2026-01-05T20:00:00", "2026-01-06T09:00:00", NO_ACCESS),   # twelve hours after, before the close
            problem("8", "3D", "2026-01-06T07:00:00", "2026-01-06T12:00:00", NO_ACCESS)]   # 23 hours after, before the close
    assert run(tmp_path, rows, [COLD])["1"] == (1, 3, 0)
    con = duckdb.connect()
    proven.load(con, str(tmp_path))
    proven.closures(con, datetime(2026, 1, 1), datetime(2026, 2, 1))
    proven.outcomes(con, proven.NEAR_HOURS)
    assert con.execute("SELECT neighbours FROM o WHERE k = '1'").fetchone() == (2,)


def test_the_page_counts_violations_apart_from_closings_and_says_what_is_left_out(tmp_path):
    twice = "More than one complaint was received for this building-wide condition. This complaint status is for the initial complaint." + FIXED
    rows = [FIRST, problem("1b", "4B", "2026-01-05T09:00:00", "2026-01-06T11:00:00", FIXED), AGAIN,   # two closings, one violation
            problem("20", "9Z", "2026-01-05T08:00:00", "2026-01-06T10:00:00", FIXED, b="8"),           # no case at building 8
            problem("21", "", "2026-01-05T08:00:00", "2026-01-06T10:00:00", FIXED),
            problem("22", "4C", "2026-01-05T08:00:00", "2026-01-06T10:00:00", twice, dup="Y")]
    run(tmp_path, rows, [COLD, ["902", "8", "1A", "C", "2026-01-20T00:00:00", "666", "PROVIDE HOT WATER"]])
    con = duckdb.connect()
    proven.load(con, str(tmp_path))
    got = proven.page(con, datetime(2026, 1, 1), datetime(2026, 2, 1), None, None, None)
    t = got["totals"]
    assert (t["proven"], t["violations"], t["apartments"], t["no_case_but_violations"]) == (2, 1, 1, 1)
    assert t["left_out"] == {"duplicates": 1, "no_apartment": 1}
    assert sorted(b[5:] for b in got["buildings"]) == [[0, 1], [2, 1]]


def test_each_building_gets_its_own_place_and_district_in_the_order_of_the_list(tmp_path):
    rows = [FIRST, AGAIN, problem("20", "9Z", "2026-01-05T08:00:00", "2026-01-06T10:00:00", FIXED, b="8"),
            problem("21", "1C", "2026-01-05T08:00:00", "2026-01-06T10:00:00", FIXED, b="9")]
    run(tmp_path, rows, [COLD])
    with open(tmp_path / "places.csv", "w", newline="") as f:   # another order than the page's, and building 9 has no place on file
        csv.writer(f).writerows([["building_id", "lat", "lon", "district"], ["8", "40.8501", "-73.9000", "15"], ["9", "", "", ""], ["7", "40.4901", "-74.2698", "51"]])
    con = duckdb.connect()
    proven.load(con, str(tmp_path))
    got = proven.page(con, datetime(2026, 1, 1), datetime(2026, 2, 1), None, None, None)
    put = proven.where(con, str(tmp_path))
    assert [b for (b,) in con.execute("SELECT b FROM listed ORDER BY i").fetchall()] == ["7", "8", "9"] and len(got["buildings"]) == 3
    assert put["district"] == [51, 15, None]
    assert (put["lat"], put["lon"]) == ([1, 3601, None], [2, 3700, None])
