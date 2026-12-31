"""The Bronx files are the one-ZIP files put side by side: the totals add up and every address points at its ZIP."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import bronx  # noqa: E402


def one(zip_code, chains, claimed, back, agency="HPD"):
    head = {"claimed_closures": claimed, "came_back": back, "came_back_pct": round(100.0 * back / claimed, 1)}
    return {"zip": zip_code, "window": {"from": "2026-10-01", "to": "2026-11-01"},
            "coverage": {"rows": 10, "with_bbl": 7, "by_address": 2, "unmatched": 1},
            "counts": {"headline": head, "headline_by_agency": [{"agency": agency, **head}]}, "chains": chains}


def chain(address, borough="BRONX", reports=2):
    return {"address": address, "borough": borough, "steps": [{}] * reports}


def test_the_bronx_is_twenty_five_zip_codes():
    assert len(bronx.ZIPS) == 25 and bronx.ZIPS[0] == "10451" and bronx.ZIPS[-1] == "10475"


def test_totals_add_up_and_shares_are_worked_out_again():
    got = bronx.index([one("10453", [chain("1 A STREET")], 4, 1), one("10467", [chain("2 B STREET")], 6, 4)])
    assert got["counts"]["headline"] == {"claimed_closures": 10, "came_back": 5, "came_back_pct": 50.0}
    assert got["counts"]["headline_by_agency"] == [{"agency": "HPD", "claimed_closures": 10, "came_back": 5, "came_back_pct": 50.0}]
    assert got["coverage"] == {"rows": 20, "with_bbl": 14, "by_address": 4, "unmatched": 2}
    assert got["zips"] == ["10453", "10467"]


def test_each_address_is_listed_once_with_its_borough_zip_chains_and_reports_filed_again():
    got = bronx.index([one("10463", [chain("5 C STREET", reports=7), chain("5 C STREET"), chain("9 D STREET", "MANHATTAN"), chain(None)], 4, 1)])
    # A chain of 7 reports is 6 filed again, and a chain of 2 is 1.
    assert got["places"] == [["5 C STREET", "Bronx", "10463", 2, 7], ["9 D STREET", "Manhattan", "10463", 1, 1]]
