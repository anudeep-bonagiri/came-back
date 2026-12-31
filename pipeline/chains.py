"""Find the chains: a claimed closure, then a new report at the same lot for the same problem."""
import re
from datetime import datetime, timedelta

from closing import CLAIMED, group_of

WINDOW = timedelta(days=30)
# Noise and parking reports are new events, not unfinished repairs. They stay out of the headline.
NOT_HEADLINE = re.compile(r"^(noise|illegal parking|blocked driveway)", re.I)
EMPTY_BBL = {"", "0", "0000000000"}


def when(text):
    return datetime.fromisoformat(text) if text else None


def lot_key(row):
    """Return (key, how). The city's lot number (BBL) first, else the address plus ZIP."""
    bbl = (row.get("bbl") or "").strip()
    if bbl not in EMPTY_BBL:
        return "bbl:" + bbl, "bbl"
    address = " ".join((row.get("incident_address") or "").upper().split())
    if address:
        return "addr:%s|%s" % (address, (row.get("incident_zip") or "").strip()), "address"
    return None, None


def prepare(rows):
    """Add the lot key, the closing group and parsed dates to each raw 311 row."""
    out = []
    for raw in rows:
        r = dict(raw)
        r["lot"], r["matched_by"] = lot_key(r)
        r["created"] = when(r.get("created_date"))
        r["closed"] = when(r.get("closed_date"))
        r["group"] = group_of(r.get("resolution_description")) if r["closed"] else None
        # A close time before the report time is a record error. It cannot start a chain.
        r["claimed"] = bool(r["closed"] and r["group"] in CLAIMED and r["closed"] >= r["created"])
        out.append(r)
    return out


def step(r):
    minutes = round((r["closed"] - r["created"]).total_seconds() / 60) if r["closed"] else None
    return {
        "unique_key": r["unique_key"],
        "created_date": r["created_date"],
        "closed_date": r.get("closed_date"),
        "minutes_to_close": minutes,
        "quick_close": minutes is not None and 0 <= minutes < 10,
        "group": r["group"],
        "descriptor": r.get("descriptor"),
        "resolution_description": r.get("resolution_description"),
    }


def find_chains(rows, start, end):
    """Build chains whose first report was created in [start, end).

    Each next step is the earliest unused report at the same lot and problem type
    created after the previous close and no more than 30 days after it. The previous
    step must be a claimed closure. A report sits in one chain at most.
    """
    by_place = {}
    for r in rows:
        if r["lot"] and r["created"]:
            by_place.setdefault((r["lot"], r["complaint_type"]), []).append(r)
    chains = []
    for (lot, complaint_type), group in by_place.items():
        group.sort(key=lambda r: (r["created"], r["unique_key"]))
        used = set()
        for first in group:
            if first["unique_key"] in used or not first["claimed"] or not (start <= first["created"] < end):
                continue
            steps, cur = [first], first
            while cur["claimed"]:
                nxt = next((r for r in group if r["unique_key"] not in used and r is not cur
                            and r not in steps and cur["closed"] < r["created"] <= cur["closed"] + WINDOW), None)
                if nxt is None:
                    break
                steps.append(nxt)
                cur = nxt
            if len(steps) < 2:
                continue
            used.update(r["unique_key"] for r in steps)
            bbl = lot[4:] if lot.startswith("bbl:") else None
            chains.append({
                "bbl": bbl,
                "address": " ".join((first.get("incident_address") or "").split()) or None,
                "matched_by": first["matched_by"],
                "agency": first.get("agency"),
                "complaint_type": complaint_type,
                "headline": bool(bbl) and not NOT_HEADLINE.match(complaint_type or ""),
                "first_gap_hours": round((steps[1]["created"] - first["closed"]).total_seconds() / 3600, 1),
                "steps": [step(r) for r in steps],
            })
    chains.sort(key=lambda c: (not c["headline"], -len(c["steps"]), c["steps"][0]["created_date"]))
    return chains
