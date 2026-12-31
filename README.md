# Came Back

For New York tenants and council offices: see every city complaint at your address that was closed and then came back.

This file describes only what runs today.

## Run it

Needs Python 3.10 or newer. No key and no login.

```sh
python3 -m venv .venv
.venv/bin/pip install -q -r requirements.txt
.venv/bin/python pipeline/run.py --zip 10453 --from 2026-10-01 --to 2026-11-01 --out data
sh scripts/test.sh
```

The run prints how many closed rows it read, how many chains it found, and where it wrote them.

## What runs today

One command reads real 311 records for one ZIP code from NYC Open Data (dataset erm2-nwe9, 311 Service Requests) over the Socrata API. It writes `data/zip/10453.json`.

A chain is:

1. A report that the agency closed with words that say it was fixed, or that it looked and found no problem.
2. A new report at the same building lot, for the same problem type, filed after that close and no more than 30 days after it.

How it works:

- `pipeline/closing.py` sorts each closing text into one of seven plain groups with a short list of rules. Only "says fixed" and "did not observe" can start a chain. A wording no rule knows goes to "other".
- `pipeline/chains.py` matches reports by the city's lot number (BBL). Where the lot number is empty it falls back to the address plus ZIP. The output states how many rows matched each way.
- `pipeline/run.py` pulls the rows, builds the chains, and recounts the come-back share with a DuckDB self-join as a second count.
- Noise, illegal parking and blocked driveway reports are kept but marked as not in the headline. They are new events, not unfinished repairs.
- Each step keeps the agency's own closing words and the minutes from report to close. Closes under 10 minutes are flagged.

The run also writes `data/closing_texts.json`: every distinct closing text it saw, the group it was sorted into, and the row count. That file is there so a person can check the sorting.

## The page

`web/` is a Next.js page. Type an address in ZIP 10453 and it shows every chain at that building: each report, how long until it was closed, the agency's own closing words, "reported again" with the gap, and a link to the city's record.

Beside each chain is a survey bar. It comes from the city's 311 Customer Satisfaction Survey (NYC Open Data, dataset 5ijn-vbdv). For the chain's agency and problem type, it is the share of all survey answers, across the city, whose dissatisfaction reason starts with "The Agency did not correct the issue". The survey has no link to a single request or building, so the bar is about that kind of report, not about that address. Groups with fewer than 30 answers show no bar.

To run the page:

```sh
.venv/bin/python pipeline/run.py --zip 10453 --from 2026-10-01 --to 2026-11-01 --out web/public/data
.venv/bin/python pipeline/survey.py --out web/public/data
cd web && npm install && npm run build && npm start
```

Then open http://localhost:3000. Needs Node 22.6 or newer. The two data files from the last run are in the repo, so the page also works without the first two lines.

What the page does not do yet:

- Only ZIP 10453 is loaded, for reports filed from 2026-10-01 to 2026-11-01. An address anywhere else gets a plain note.
- The address search only knows addresses that have a chain in the loaded file. It does not look up addresses with a geocoder.
- There is no map.
- The agency's words are shown as the city has them, with one repair: a degree sign that the city's file stores encoded twice is shown as a degree sign. Some city records stop in the middle of a word. The page says so where that happens.

## The 12 month numbers

```sh
sh scripts/facts.sh
```

The first run pulls about 2.4 GB of 311 rows from NYC Open Data into `data/raw` (it took about 3 minutes here, with no app token). It then counts everything in DuckDB, prints the numbers and writes `docs/facts.json`. `pipeline/pull.py` does the pull and `pipeline/facts.py` does the counting.

From the run on 2026-12-31, for reports filed from 2025-11-01 to 2026-11-01:

- 3,975,630 reports. 3,842,828 have a close date. 88.2% of the closed rows have a lot number.
- 776,291 closures said fixed or did not observe, had a lot number, and were not noise or parking. 282,956 of them (36.45%) were followed by a new report at the same lot for the same problem type within 30 days of the close.
- Per agency, came-back rate beside the share of its reports that have a close date: HPD 51.23% beside 96.38%. NYPD 41.2% beside 99.97%. DPR 37.89% beside 71.23%. DEP 22.28% beside 98.37%. DSNY 18.0% beside 98.87%. DOT 9.4% beside 95.26%. The full list is in `docs/facts.json`.
- A simpler rule, any later report at the same lot within 30 days whatever the problem type or closing words, flags 68.64% of closures.
- Survey check (311 Customer Satisfaction Survey, dataset 5ijn-vbdv). The survey cannot be joined to one request, so it is checked by kind of closure: agency, problem type and closing group. Kinds were marked "comes back often" using only reports from 2025-11-01 to 2026-05-01. Survey answers were then counted only from 2026-05-01 to 2026-11-01. In the 10 kinds that come back often, 784 of 1,703 answers (46.04%) said the agency did not correct the issue. In the 46 other kinds it was 3,327 of 10,148 (32.78%). The gap is 13.26 points. The simpler rule gives a gap of 9.29 points.
- Does one kind carry the gap? With any one kind left out, the gap runs from 7.49 points (without NYPD encampment reports closed as did not observe) to 20.81 points (without DPR maintenance reports closed as fixed).
- The gap does not hold for heat. HPD heat and hot water closures that say fixed came back 74.7% of the time in the first half. In the survey, 40 of 146 answers on that kind (27.4%) said the agency did not correct the issue. That is below the 32.78% for kinds that seldom come back. So for heat the survey does not back the flag. The gap comes mostly from NYPD and DPR kinds.
- One lot, 35 East 176 Street in the Bronx (lot 2028510036): the city's data holds 334 rows for it in the window. The same reports form 60 chains. This is a count, not a timed test with a person.

What these numbers do not say:

- They do not say a problem was not fixed. They say it was closed and then reported again.
- The hand read is not done. `data/hand_read.csv` holds 100 came-back closures picked by a fixed rule, each with links to both city records. A person has to mark each one yes or no: is the second report the same problem as the first? `.venv/bin/python pipeline/read.py` shows both full records for each chain and saves a y or n key press. It never fills a mark itself. Until then no share of true repeats can be quoted. The public records carry no apartment number, so two reports at one lot can come from different apartments.
- The rules that sort closing words into groups were written by one reader and not yet checked by a second person. They were first written from ZIP 10453 texts for September to November 2026, which is inside the measured half. Leaving that ZIP out moves the measured half from 31.77% to 31.62%.
- Reports closed more than 29 days after 2026-11-01 have fewer than 30 days of later reports to look at.
- The survey check rests on 11,851 answers in 56 kinds of closure. Survey answers come from people who chose to answer. HPD brings only 267 of them. Most HPD survey answers sit on closures worded "conducted or attempted to conduct an inspection", which claim no fix and are left out.

## What is not built yet

- The page is not deployed. It runs on your own machine.
- The page still shows one ZIP and one month. The 12 month numbers are not on the page yet.
- The hand read of 100 chains (see above).
