"""Tests for the survey counts. The rows are made up for the tests ("sample") and never reach the output."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from survey import groups  # noqa: E402


def test_groups_join_the_two_counts():
    all_rows = [{"agency": "HPD", "type": "HEAT/HOT WATER", "n": "200"},
                {"agency": "NYPD", "type": "PANHANDLING", "n": "40"},
                {"type": "NO AGENCY", "n": "5"}]
    bad_rows = [{"agency": "HPD", "type": "HEAT/HOT WATER", "n": "75"}]
    out = groups(all_rows, bad_rows)
    assert out == [
        {"agency": "HPD", "complaint_type": "HEAT/HOT WATER", "answers": 200, "not_corrected": 75, "not_corrected_pct": 37.5},
        {"agency": "NYPD", "complaint_type": "PANHANDLING", "answers": 40, "not_corrected": 0, "not_corrected_pct": 0.0},
    ]
