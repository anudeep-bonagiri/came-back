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

## What is not built yet

- The page is not deployed. It runs on your own machine.
- The 12 month numbers for the whole city.
- The check of came-back closures against other closures in the survey. The bar today is one share per agency and problem type.
- A hand read of chains. The public records carry no apartment number, so two reports at one lot can come from different apartments. How often a chain is a true repeat has not been measured.
