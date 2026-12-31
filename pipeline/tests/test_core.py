"""Tests for the closing-text groups and the chain builder.

The rows below are made up for the tests ("sample"). They are a test tool only and
never reach the output. The closing texts are real wordings from NYC 311.
"""
import os
import sys
from datetime import datetime

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from chains import find_chains, lot_key, prepare  # noqa: E402
from closing import group_of  # noqa: E402

FIXED = "The Department of Transportation inspected this complaint and repaired the problem."
NOT_SEEN = "The Department of Sanitation investigated this complaint and found no condition at the location."
NO_ACCESS = "The Department of Housing Preservation and Development was unable to access the rooms where the following conditions were reported. No violations were issued. The complaint has been closed."
START, END = datetime(2026, 10, 1), datetime(2026, 11, 1)


@pytest.mark.parametrize("text,group", [
    (FIXED, "says_fixed"),
    (NOT_SEEN, "did_not_observe"),
    (NO_ACCESS, "no_action"),
    ("The New York City Police Department responded to the complaint and their investigation determined that no criminal violation existed. The condition was corrected without the need to issue a summons or effect an arrest. If necessary, your complaint may be referred to your local precinct's special operations units.", "says_fixed"),
    ("HPD inspected this condition so the complaint has been closed. Violations were issued. The law provides the property owner time to correct the condition(s).", "still_going"),
    ("The Department of Buildings reviewed this complaint and referred it to the Department of Environmental Protection for further action.", "passed_on"),
    ("NYC Parks created a work order for the tree condition.", "work_scheduled"),
    ("The Department of Consumer and Worker Protection (DCWP) closed your complaint. It was closed because you didn't submit a completed complaint form.", "no_action"),
    ("The Department of Transportation inspected the condition you reported and determined that it requires general maintenance. It is expected to be repaired in a future project.", "work_scheduled"),
    ("A wording nobody has seen before.", "other"),
    ("", "other"),
    (None, "other"),
    ("N/A", "other"),
])
def test_group_of(text, group):
    assert group_of(text) == group


def row(key, created, closed, text, bbl="2028260072", kind="HEAT/HOT WATER", address="1815 GRAND CONCOURSE"):
    return {"unique_key": key, "created_date": created, "closed_date": closed, "agency": "HPD",
            "complaint_type": kind, "descriptor": "ENTIRE BUILDING", "bbl": bbl, "incident_address": address,
            "incident_zip": "10453", "resolution_description": text}


def chains(rows):
    return find_chains(prepare(rows), START, END)


def test_closed_then_reported_again_is_a_chain():
    out = chains([row("1", "2026-10-02T08:00:00.000", "2026-10-03T08:00:00.000", FIXED),
                  row("2", "2026-10-07T08:00:00.000", "2026-10-08T08:00:00.000", NOT_SEEN),
                  row("3", "2026-10-20T08:00:00.000", None, None)])
    assert len(out) == 1
    assert [s["unique_key"] for s in out[0]["steps"]] == ["1", "2", "3"]
    assert out[0]["steps"][0]["minutes_to_close"] == 1440
    assert out[0]["first_gap_hours"] == 96.0
    assert out[0]["headline"] is True


def test_report_after_30_days_is_not_a_chain():
    assert chains([row("1", "2026-10-02T08:00:00.000", "2026-10-03T08:00:00.000", FIXED),
                   row("2", "2026-11-02T08:00:01.000", "2026-11-03T08:00:00.000", FIXED)]) == []


def test_report_filed_before_the_close_is_not_a_return():
    assert chains([row("1", "2026-10-02T08:00:00.000", "2026-10-05T08:00:00.000", FIXED),
                   row("2", "2026-10-03T08:00:00.000", "2026-10-04T08:00:00.000", "N/A")]) == []


def test_a_closure_that_claimed_nothing_starts_no_chain():
    assert chains([row("1", "2026-10-02T08:00:00.000", "2026-10-03T08:00:00.000", NO_ACCESS),
                   row("2", "2026-10-07T08:00:00.000", "2026-10-08T08:00:00.000", FIXED)]) == []


def test_other_lot_or_other_problem_does_not_count():
    assert chains([row("1", "2026-10-02T08:00:00.000", "2026-10-03T08:00:00.000", FIXED),
                   row("2", "2026-10-07T08:00:00.000", None, None, bbl="2028260099"),
                   row("3", "2026-10-07T08:00:00.000", None, None, kind="PLUMBING")]) == []


def test_chain_stops_at_a_closure_that_claimed_nothing():
    out = chains([row("1", "2026-10-02T08:00:00.000", "2026-10-03T08:00:00.000", FIXED),
                  row("2", "2026-10-07T08:00:00.000", "2026-10-08T08:00:00.000", NO_ACCESS),
                  row("3", "2026-10-09T08:00:00.000", None, None)])
    assert [s["unique_key"] for s in out[0]["steps"]] == ["1", "2"]


def test_empty_lot_number_falls_back_to_address():
    a = row("1", "2026-10-02T08:00:00.000", "2026-10-03T08:00:00.000", FIXED, bbl="", kind="Street Condition",
            address="100  main street")
    b = row("2", "2026-10-07T08:00:00.000", None, None, bbl=None, kind="Street Condition", address="100 MAIN STREET")
    assert lot_key(a) == ("addr:100 MAIN STREET|10453", "address")
    out = chains([a, b])
    assert len(out) == 1 and out[0]["bbl"] is None and out[0]["headline"] is False
    assert lot_key(row("3", None, None, None, bbl="0000000000", address="")) == (None, None)


def test_noise_stays_out_of_the_headline_and_quick_closes_are_flagged():
    out = chains([row("1", "2026-10-02T08:00:00.000", "2026-10-02T08:04:00.000", NOT_SEEN, kind="Noise - Residential"),
                  row("2", "2026-10-02T23:00:00.000", None, None, kind="Noise - Residential")])
    assert out[0]["headline"] is False
    assert out[0]["steps"][0]["quick_close"] is True


def test_close_time_before_report_time_starts_no_chain():
    assert chains([row("1", "2026-10-02T08:00:00.000", "2026-10-01T08:00:00.000", FIXED),
                   row("2", "2026-10-07T08:00:00.000", None, None)]) == []


def test_citywide_fix_wordings_are_claimed_fixes():
    from closing import group_of
    for text in ("The Police Department responded to the complaint and took action to fix the condition.",
                 "The Department of Sanitation plowed the area.",
                 "The Department of Sanitation investigated this complaint and salted the area.",
                 "The Department of Environmental Protection has investigated this complaint and has performed repair work."):
        assert group_of(text) == "says_fixed"
    assert group_of("Police issued a summons in response to the complaint.") == "other"


def test_pull_splits_the_window_at_each_first_of_the_month():
    from pull import months
    out = months(datetime(2025, 11, 1), datetime(2026, 1, 15))
    assert out == [(datetime(2025, 11, 1), datetime(2025, 12, 1)), (datetime(2025, 12, 1), datetime(2026, 1, 1)),
                   (datetime(2026, 1, 1), datetime(2026, 1, 15))]


def pair(**second):
    """Two heat reports three days apart, the first closed as fixed; `second` changes the later one."""
    a = {"unique_key": "1", "created_date": "2026-10-01T08:00:00.000", "closed_date": "2026-10-02T08:00:00.000", "agency": "HPD",
         "complaint_type": "UNSANITARY CONDITION", "descriptor": "MOLD", "bbl": "2028080051", "incident_address": "100 MAIN STREET",
         "incident_zip": "10453", "resolution_description": "The Department of Housing Preservation and Development inspected the "
         "following conditions. Violations were previously issued for these conditions, and the conditions were corrected. The complaint has been closed."}
    rows = prepare([a, {**a, "unique_key": "2", "created_date": "2026-10-05T08:00:00.000", "closed_date": None, "resolution_description": None, **second}])
    rows[0]["claimed"] = True
    return find_chains(rows, datetime(2026, 10, 1), datetime(2026, 11, 1))


def test_a_repeat_needs_the_same_address_and_the_same_detail():
    assert len(pair()) == 1
    assert len(pair(incident_address="100  main street", descriptor="mold")) == 1
    assert pair(incident_address="102 MAIN STREET") == []
    assert pair(descriptor="PESTS") == []
    assert pair(complaint_type="PLUMBING") == []
    assert pair(bbl="2028080052") == []


def test_the_same_rows_in_another_order_give_the_same_list():
    fixed = "The Department of Housing Preservation and Development inspected the following conditions. The condition was corrected."
    rows = []
    for n in range(4):  # four buildings, reported and closed at the very same times
        rows += [row("%d1" % n, "2026-10-02T09:00:00", "2026-10-03T09:00:00", fixed, bbl="202826007%d" % n),
                 row("%d2" % n, "2026-10-05T09:00:00", "2026-10-06T09:00:00", fixed, bbl="202826007%d" % n)]
    assert len(chains(rows)) == 4 and chains(rows) == chains(rows[::-1])
