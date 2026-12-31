"""Tests for the hand read tool and the leave-one-out count. Rows here are made up ("sample")."""
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from closing import group_of  # noqa: E402
from facts import by_agency_sides, gap_inside_agencies, gap_of, leave_one_out  # noqa: E402
from read import key_of, load, mark, next_unmarked, save  # noqa: E402

HEAD = ["chain", "same_problem", "first_report", "second_report"]


def sample(tmp_path):
    path = str(tmp_path / "hand.csv")
    save(path, [HEAD, ["1", "", "u?unique_key=11", "u?unique_key=12"], ["2", "", "u?unique_key=21", "u?unique_key=22"]])
    return path


def test_a_mark_is_saved_and_the_next_unmarked_chain_is_found(tmp_path):
    path = sample(tmp_path)
    rows = load(path)
    assert next_unmarked(rows) == 1
    save(path, mark(rows, 1, "yes"))
    rows = load(path)
    assert rows[1][1] == "yes" and rows[2][1] == ""
    assert next_unmarked(rows) == 2
    save(path, mark(rows, 2, "no"))
    assert next_unmarked(load(path)) is None


def test_only_yes_no_or_empty_can_be_written(tmp_path):
    rows = load(sample(tmp_path))
    with pytest.raises(ValueError):
        mark(rows, 1, "maybe")


def test_key_comes_from_the_record_link():
    assert key_of("https://data.cityofnewyork.us/resource/erm2-nwe9.json?unique_key=67598057") == "67598057"


def kind(agency, side, answers, bad):
    return {"agency": agency, "complaint_type": "T", "closing_group": "says_fixed", "side": side,
            "answers": answers, "not_corrected": bad}


def test_gap_and_the_gap_with_each_kind_left_out():
    kinds = [kind("A", "came_back_groups", 100, 60), kind("B", "came_back_groups", 100, 40),
             kind("C", "other_groups", 100, 30), kind("D", "other_groups", 100, 10)]
    assert gap_of(kinds) == 30.0
    out = leave_one_out(kinds)
    assert out["lowest"] == 20.0 and out["lowest_leaves_out"].startswith("A")
    assert out["highest"] == 40.0 and out["highest_leaves_out"].startswith("B")
    assert by_agency_sides(kinds)["A"] == {"came_back_groups": 100, "other_groups": 0}


def test_a_gap_that_is_only_one_agency_against_another_is_gone_inside_them():
    kinds = [kind("A", "came_back_groups", 300, 180), kind("A", "other_groups", 100, 60),
             kind("B", "came_back_groups", 100, 20), kind("B", "other_groups", 300, 30), kind("C", "other_groups", 50, 5)]
    assert gap_of(kinds) > 25
    out = gap_inside_agencies(kinds)
    assert out["agencies"]["A"]["gap_points"] == 0 and out["agencies"]["B"]["gap_points"] == 10
    assert out["points"] == 2.5 and "C" not in out["agencies"]


def test_gap_is_empty_when_one_side_has_no_answers():
    assert gap_of([kind("A", "came_back_groups", 100, 60)]) is None


def test_the_survey_housing_wording_is_a_claimed_fix():
    text = ("The Department of Housing Preservation and Development contacted an occupant of the apartment or "
            "building and verified that the complaint was addressed.  The complaint has been closed.")
    assert group_of(text) == "says_fixed"
