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

## What is not built yet

- The web page. There is no address search and no map yet.
- The 12 month numbers for the whole city.
- The check against the city's 311 satisfaction survey.
- A hand read of chains. The public records carry no apartment number, so two reports at one lot can come from different apartments. How often a chain is a true repeat has not been measured.
