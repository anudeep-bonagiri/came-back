# Test plan: can the page tell a bad closure from a busy building?

Written 2026-12-31, before the test month was counted. The commit that adds this file is the proof of the order.

## What was wrong

The first rule was: closed as fixed or no problem seen, then any new report at the same building for the same problem within 30 days. Over 12 months that gives 282,956 of 776,291 closures (36.45%).

A reviewer who did not build this ran the same rule on closures that claimed nothing (no access, violation issued, passed on). They came back more often: 461,109 of 1,143,489 (40.32%). At the same building, for the same problem, closed in the same month, it was 74.57% against 75.10%. We counted it again with our own query and got the same numbers. So the first rule measures how busy a building is. It does not show that a closure was wrong.

## The new rule

`pipeline/proven.py` holds it. A closure is proven when all four are on file:

1. One apartment's heat or hot water complaint was closed as fixed, or as inspected with no violation. "Heat was not required" and duplicates are left out.
2. The same apartment filed a new heat or hot water complaint within 7 days of that close.
3. The city closed the new complaint with "Violations were issued".
4. The city's violation file holds a no heat or no hot water violation in that same apartment, dated from the day of the new complaint to the day after it was closed.

Heat only, on purpose. On earlier months the same idea was tried on mold, leaks, pests and repairs with a 30 day limit. A neighbour in the same building was written up about 0.72 to 0.85 times as often as the apartment itself, so a busy building explains most of it. Those problems are not called proven.

## The test

Data: heat and hot water complaints closed from 2026-11-01 to 2026-11-30. No rule was tried on these closures. The rule was chosen on closures up to 2026-10-23.

For each closure, take every other apartment in the building that also reported no heat or hot water in the 30 days up to the close. Ask steps 2 to 4 of them over the same 7 days. If a busy building is the whole story, the two rates are the same and the ratio is 1.

Command: `.venv/bin/python pipeline/proven.py test --raw data/raw/heat --from 2026-11-01 --to 2026-12-01`

**Pass mark, both needed:**
- the apartment that was told "fixed" is written up at least **1.5 times** as often as its neighbours, and
- the low end of the 95% range of the difference is **above zero** (2,000 draws, whole buildings drawn).

It can fail. The same command gave 2.08 on all the earlier months, 1.57 on November 2025 and 1.06 on October 2026.

**Then the page:** a new reviewer who has seen none of this gets the event's criteria, the page and the code, and is asked for the one real reason the entry loses. It passes when the answer is not this one.

**If either fails,** the page keeps the old version and this file says so.

## Printed with the test, not marked

- How often the old rule fires on the same closures.
- The same outcome after closures that claimed nothing, in other apartments of the same building closed the same month. Earlier months: 2.34% after a claimed fix, 1.83% after no claim.

The reviewer suggested a different test: claimed closures against all other closures at the same building, problem and month. It leans toward a pass. A new complaint that ends in a violation is itself a closure that claimed no fix, so every hit adds a member to its own comparison group. The version above leaves the apartment itself out.

---

# Result

Added after the run. Nothing above this line was changed.

**November 2026, counted once: pass.** 4,180 closures with a neighbour to compare, at 1,918 buildings. Written up within the 7 days: 2.78% of the apartments that were told "fixed" or "no violation", 1.67% of their neighbours. Ratio 1.66 (95% range 1.36 to 2.04), over the mark of 1.5. Difference 1.11 points (95% range 0.65 to 1.61), above zero. The numbers are in `docs/proven_november.json`.

**The page: pass.** A new reviewer, an AI model given the criteria, the page and the code, named a different reason: the page shows a past case and gives no next step.

**Printed, not marked.** The old rule, counting any new heat complaint from any apartment, fires on 64.98% of the same closures. After closures that claimed nothing the rate was 2.44%, against 2.96%.

**What the new reviewer added.** Over 12 months, without matching buildings, closures that claimed nothing are followed by a violation more often (3.97%) than closures that claimed a fix (1.92%). We counted it again and got the same. The page and the README now say so. A line that called the list "where to look first" was removed, because a plain count of past violations finds the next cold building more often.

**The other months, counted after the page was up.** The rule was chosen on closures up to October 23, so these are not a test. October 2026 above, 1.06, is October 1 to 23, and all of October gives 0.93 (95% range 0.57 to 1.48), so that month shows no difference. The others: December 2025 2.69, January 2026 2.05, February 2.62, March 2.83, April 1.80 (0.75 to 5.45), May to September together 1.80 (0.95 to 3.66). All 12 months together: 2.05 (1.80 to 2.34). Same command, with `--from` and `--to` changed.

**Is the violation about what was first reported?** In 822 of the 1,077 cases, yes. In 248 the first complaint was about heat and the violation about hot water, or the reverse. Command: `.venv/bin/python pipeline/kinds.py`.

Recounted on December 31, 13:07, from the city's problem codes for every case: 826, 250, and one that began as a "heat on in summer" complaint. The first count could not match 7 of them. `pipeline/proven.py page` prints it.

---

# Next test: December 2026

Written 2026-12-31, before any December 2026 closing was counted with this rule. The November plan and its result were committed on this Mac 15 minutes apart and pushed later, so no outside clock saw their order. This one is pushed first.

- Data: heat and hot water complaints closed from 2026-12-01 to 2026-12-31.
- When: once, on or after 2027-01-12, so every closing has its 7 days and the violation file has caught up. The files on disk are pulled again first.
- Command: `.venv/bin/python pipeline/proven.py test --raw data/raw/heat --from 2026-12-01 --to 2027-01-01`
- Pass mark, the same two: a ratio of at least 1.5, and the low end of the 95% range of the difference above zero.
- The result is added under this section whichever way it comes out.

---

# Correction, December 31, 2026

Nothing above was changed. The November test passed its mark, and it does not show what it was meant to show.

**The flaw.** A neighbour counted when it had complained in the 30 days before the close. Those complaints were older than the closed one: a median of 4.6 days at the close, against 1.7. A fresh complaint is more likely to end in a violation whatever anyone was told. The same test gives 1.67 (95% range 1.45 to 1.92) on November closures that claimed nothing. A reviewer, an AI model that did not build this, found it. We counted it again with our own query and got the same.

**The fair comparison.** Only neighbours who complained within 24 hours of the closed complaint, and before its close. November 2026: 2.66% against 2.88%, ratio 0.92 (0.74 to 1.14), 2,071 closures. All 12 months: 0.88 (0.74 to 1.05), 8,855 closures. With 48 hours: 1.04 and 1.00. This was written after the data had been seen, so it is a correction and not a test passed in advance. Command: `.venv/bin/python pipeline/proven.py timing --raw data/raw/heat --from 2025-12-01 --to 2026-12-01 --test docs/proven_november.json --out docs/timing.json`

**What follows.** We cannot say that being told "fixed" makes a violation more likely. The page, the README and the write-up no longer say it.

**The December test is changed, before any December closure was counted with either rule.**

- The marked number is now `told_fixed` from `.venv/bin/python pipeline/proven.py timing --raw data/raw/heat --from 2026-12-01 --to 2027-01-01`.
- The pass mark stays: a ratio of at least 1.5, and the low end of the 95% range of the difference above zero.
- We expect it to miss the mark. If it does, that is one more month that says the same.
- The date stays: once, on or after 2027-01-12. The 30 day version is printed beside it and not marked.
