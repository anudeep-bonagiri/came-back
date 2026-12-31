"""Came Back, the hand read: show each of the 100 chains and save a person's yes or no.

  .venv/bin/python pipeline/read.py --raw data/raw --hand data/hand_read.csv

For each unmarked chain it prints both city records in full, from the pulled months, and asks:
is the second report the same problem as the first? Keys: y = yes, n = no, s = skip, b = back one,
q = stop. Every answer is saved at once, so stopping loses nothing. Only a person may answer.
This tool never fills a mark itself.
"""
import argparse
import csv
import glob
import os
import sys
import textwrap

SHOWN = ["created_date", "closed_date", "agency", "complaint_type", "descriptor", "incident_address",
         "incident_zip", "resolution_description"]


def load(path):
    with open(path, newline="") as f:
        return list(csv.reader(f))


def save(path, rows):
    """Write the whole file beside the old one, then swap, so a stop mid-write cannot damage it."""
    tmp = path + ".tmp"
    with open(tmp, "w", newline="") as f:
        csv.writer(f, lineterminator="\n").writerows(rows)
    os.replace(tmp, path)


def mark(rows, i, answer):
    """Set row i (1 is the first chain) to yes, no or empty. Anything else is refused."""
    if answer not in ("yes", "no", ""):
        raise ValueError("a mark is yes, no or empty")
    rows[i][1] = answer
    return rows


def next_unmarked(rows, after=0):
    for i in range(after + 1, len(rows)):
        if rows[i][1].strip().lower() not in ("yes", "no"):
            return i
    return None


def key_of(link):
    return link.rsplit("=", 1)[-1]


def records(raw, keys):
    """The full pulled row for each report key, read from the monthly files."""
    import duckdb
    files = sorted(glob.glob(os.path.join(raw, "20*.csv")))
    if not files:
        return {}
    cur = duckdb.connect().execute(
        "SELECT unique_key, %s FROM read_csv(?, all_varchar=true) WHERE unique_key IN (SELECT unnest(?))"
        % ", ".join(SHOWN), [files, list(keys)])
    return {r[0]: dict(zip(SHOWN, r[1:])) for r in cur.fetchall()}


def show(title, link, rec):
    print("  %s  %s" % (title, link))
    if not rec:
        print("    (not in the pulled months: open the link)")
        return
    for c in SHOWN:
        text = textwrap.fill(rec[c] or "(empty)", 96, subsequent_indent=" " * 28)
        print("    %-22s  %s" % (c, text))


def main():
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--raw", default="data/raw")
    p.add_argument("--hand", default="data/hand_read.csv")
    a = p.parse_args()
    if not os.path.exists(a.hand):
        sys.exit("came-back: %s is missing. Run sh scripts/facts.sh first." % a.hand)
    if not sys.stdin.isatty():
        sys.exit("came-back: the hand read needs a person at a terminal. Nothing was marked.")
    rows = load(a.hand)
    recs = records(a.raw, {key_of(r[c]) for r in rows[1:] for c in (2, 3)})
    i = next_unmarked(rows)
    while i:
        r = rows[i]
        done = sum(x[1].strip().lower() in ("yes", "no") for x in rows[1:])
        print("\n" + "=" * 100)
        print("Chain %s of %d (%d marked). Second report filed %s days after the first was closed."
              % (r[0], len(rows) - 1, done, r[9]))
        show("FIRST ", r[2], recs.get(key_of(r[2])))
        show("SECOND", r[3], recs.get(key_of(r[3])))
        try:
            ans = input("Same problem as the first? y = yes, n = no, s = skip, b = back one, q = stop: ").strip().lower()
        except EOFError:
            break
        if ans in ("y", "yes", "n", "no"):
            save(a.hand, mark(rows, i, "yes" if ans[0] == "y" else "no"))
            i = next_unmarked(rows, i) or next_unmarked(rows)
        elif ans == "s":
            i = next_unmarked(rows, i) or next_unmarked(rows)
        elif ans == "b" and i > 1:
            i -= 1
            save(a.hand, mark(rows, i, ""))
        elif ans == "q":
            break
    yes = sum(x[1].strip().lower() == "yes" for x in rows[1:])
    no = sum(x[1].strip().lower() == "no" for x in rows[1:])
    print("\n%d yes, %d no, %d left. Then run: sh scripts/facts.sh" % (yes, no, len(rows) - 1 - yes - no))


if __name__ == "__main__":
    main()
