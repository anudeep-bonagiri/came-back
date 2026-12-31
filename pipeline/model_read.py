"""Came Back, the model read: two AI models from different companies read the 100 chains. The plan is docs/READ_PLAN.md.
Reader a is Claude Sonnet 5.6 (Anthropic), reader b is GPT-6 Sol (OpenAI). This file makes no model call: it writes the packets and counts the answers.

  .venv/bin/python pipeline/model_read.py packets --raw data/raw --out DIR   write what each reader sees
  .venv/bin/python pipeline/model_read.py count --answers DIR                count once, fill data/hand_read.csv and data/model_read.csv
"""
import argparse
import csv
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from read import SHOWN, key_of, load, records, save  # noqa: E402

BATCH = 20
QUESTION = """Below are pairs of public complaint records from New York City. For each pair, answer one question:
is the second report about the same problem as the first?

yes: the same kind of problem at the same place, so the second report reads as the first one not being solved, or coming back.
no: a different problem, or a different thing at that address.
unsure: the two records do not settle it.

Judge each pair only from its own two records. Do not look anything up and do not guess what anyone hopes the answer is.
Answer with one JSON object and nothing else: {"answers": [{"chain": 1, "answer": "yes", "why": "at most 15 words"}, ...]} with one entry for every pair."""


def packets(raw, hand, out):
    rows = load(hand)[1:]
    recs = records(raw, {key_of(r[c]) for r in rows for c in (2, 3)})
    os.makedirs(out, exist_ok=True)
    for b in range(0, len(rows), BATCH):
        text = [QUESTION]
        for r in rows[b:b + BATCH]:
            text.append("\n=== Pair %s ===" % r[0])
            for title, c in (("FIRST REPORT", 2), ("SECOND REPORT", 3)):
                rec = recs.get(key_of(r[c]))
                if not rec:
                    sys.exit("came-back: record %s is not in the pulled months" % key_of(r[c]))
                text.append(title + "\n" + "\n".join("  %s: %s" % (k, rec[k] or "(empty)") for k in SHOWN))
        with open(os.path.join(out, "packet-%d.txt" % (b // BATCH + 1)), "w") as f:
            f.write("\n".join(text) + "\n")
    print("%d packets, %d pairs" % ((len(rows) + BATCH - 1) // BATCH, len(rows)))


def kappa(a, b):
    n = len(a)
    same = sum(x == y for x, y in zip(a, b)) / n
    chance = sum((a.count(k) / n) * (b.count(k) / n) for k in ("yes", "no", "unsure"))
    return round((same - chance) / (1 - chance), 3) if chance < 1 else None


def read_answers(folder, who, want):
    got = {}
    for n in range(1, (len(want) + BATCH - 1) // BATCH + 1):
        with open(os.path.join(folder, "%s-%d.json" % (who, n))) as f:
            for x in json.load(f)["answers"]:
                got[str(x["chain"])] = (str(x["answer"]).strip().lower(), str(x.get("why") or "")[:160])
    bad = [c for c in want if got.get(c, ("",))[0] not in ("yes", "no", "unsure")]
    if bad or set(got) != set(want):
        sys.exit("came-back: reader %s has no usable answer for %s" % (who, bad or sorted(set(got) ^ set(want))))
    return got


def count(folder, hand, out):
    rows = load(hand)
    want = [r[0] for r in rows[1:]]
    a, b = read_answers(folder, "a", want), read_answers(folder, "b", want)
    with open(out, "w", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["chain", "reader_a", "reader_b", "both_yes", "why_a", "why_b"])
        for r in rows[1:]:
            both = "yes" if a[r[0]][0] == b[r[0]][0] == "yes" else "no"
            r[1] = both
            w.writerow([r[0], a[r[0]][0], b[r[0]][0], both, a[r[0]][1], b[r[0]][1]])
    save(hand, rows)
    print(json.dumps(summary(out)))


def summary(path):
    """What data/model_read.csv says, for the facts file."""
    if not os.path.exists(path):
        return None
    with open(path, newline="") as f:
        rows = list(csv.DictReader(f))
    a, b = [r["reader_a"] for r in rows], [r["reader_b"] for r in rows]
    return {"readers": "two AI models from different companies, not a person", "plan": "docs/READ_PLAN.md", "file": path,
            "chains": len(rows), "both_yes": sum(r["both_yes"] == "yes" for r in rows),
            "a_yes": a.count("yes"), "b_yes": b.count("yes"), "a_unsure": a.count("unsure"), "b_unsure": b.count("unsure"),
            "both_no": sum(x == y == "no" for x, y in zip(a, b)), "same_answer": sum(x == y for x, y in zip(a, b)), "kappa": kappa(a, b)}


def main():
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("what", choices=["packets", "count"])
    p.add_argument("--raw", default="data/raw")
    p.add_argument("--hand", default="data/hand_read.csv")
    p.add_argument("--out", default="data/model_read.csv")
    p.add_argument("--answers")
    a = p.parse_args()
    packets(a.raw, a.hand, a.out) if a.what == "packets" else count(a.answers, a.hand, a.out)


if __name__ == "__main__":
    main()
