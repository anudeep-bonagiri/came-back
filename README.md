# Came Back

For New York tenants and council offices: type an address and see each heat complaint the city closed as fixed, or as "no violation", days before its own inspector wrote a violation in the same apartment.

Live page: https://anudeepb.tech/hackathon/beyondtomorrow

No New York address? Open [10 East 28 Street](https://anudeepb.tech/hackathon/beyondtomorrow?q=10%20East%2028%20Street).

The deck: [`docs/media/deck.pdf`](docs/media/deck.pdf), ten slides. Its code is in [`web/app/deck`](web/app/deck).

![10 East 28 Street, Manhattan: a hot water complaint closed as corrected on December 15, reported again by the same apartment 4.4 days later, and a violation written on December 23](docs/media/the-case.png)

This file describes only what runs today.

## Run it

Tested with Python 3.12 and Node 22.13. Needs Python 3.10 and Node 22.6, or newer. Everything here works with no key and no login.

```
git clone https://github.com/anudeep-bonagiri/came-back && cd came-back
python3 -m venv .venv
.venv/bin/pip install -q -r requirements.txt
.venv/bin/python -m pytest -q pipeline/tests
cd web && npm install && npx next build
npx next start -p 3000      # the page, at http://localhost:3000
```

The page's data files are in the repo, so it starts without pulling anything.

To see the pipeline read the city's live records for one ZIP code, then run every test, from the top folder:

```sh
python3 -m venv .venv
.venv/bin/pip install -q -r requirements.txt
.venv/bin/python pipeline/run.py --zip 10453 --from 2026-10-01 --to 2026-11-01 --out data
sh scripts/test.sh
```

The run prints how many closed rows it read, how many chains it found, and where it wrote them. On 2026-12-31 it printed:

```
3802 closed rows in 10453, 2026-10-01 to 2026-11-01. 3539 by lot number, 220 by address, 43 with neither.
521 chains (236 in the headline, without noise and parking).
Headline: 323 of 873 claimed closures were reported again within 30 days (37.0%).
Wrote data/zip/10453.json
```

The city's file changes, so the counts can move a little. An NYC Open Data app token is optional: set `SOCRATA_APP_TOKEN` if the city throttles a bulk pull.

## Where the work is

- [`pipeline/proven.py`](pipeline/proven.py): DuckDB finds the closures that came days before a violation (`outcomes`), compares each apartment with its neighbors (`neighbour_test`, `timing`), and writes the page's data (`page`).
- [`pipeline/pull_housing.py`](pipeline/pull_housing.py): reads the housing department's complaints and violations from the NYC Open Data API, a month at a time.
- [`pipeline/chains.py`](pipeline/chains.py): matches plain repeats by lot, address, problem type and detail (`find_chains`). [`pipeline/closing.py`](pipeline/closing.py) sorts the agency's closing words into groups (`group_of`).
- [`pipeline/facts.py`](pipeline/facts.py): the 12 month numbers and the survey check (`survey_split`, `gap_inside_agencies`).
- [`web/lib/address.ts`](web/lib/address.ts): matches what a person types to a building. [`web/app/page.tsx`](web/app/page.tsx) and [`web/app/proven.tsx`](web/app/proven.tsx) are the page.
- [`checks/`](checks): scripts that click through the page and look the cases up again in the city's live records.

## The rule: closed, then found by the city's own inspector

`pipeline/pull_housing.py` reads two files of the housing department (HPD) from NYC Open Data. Complaints and Problems (ygpa-z7cr) carries the apartment, which the 311 file does not. Violations (wvxf-dwi5) carries what the inspector wrote. `pipeline/proven.py` counts a closure only when all four are on file:

1. An apartment's heat or hot water complaint was closed as fixed, or as inspected with no violation.
2. The same apartment filed a new heat or hot water complaint within 7 days of that close.
3. The city closed the new complaint with "Violations were issued".
4. The violation file holds a no heat or no hot water violation for that same apartment, dated from the day of the new complaint to the day after it was closed.

For complaints closed from 2025-12-01 to 2026-11-30, in all five boroughs: 56,190 closures at 22,513 buildings. In 10,383 the same apartment complained again within 7 days. In 1,077, at 808 buildings, the violation was on file. That is 1 in 52. One violation can follow several closures: the 1,077 lead to 951 violations in 839 apartments.

Two groups with the same closing words are left out: 159,262 that the city marks as more than one complaint about the same problem, and 61,843 with no apartment on file. `pipeline/proven.py page` prints all of these.

**Does being told "fixed" make a violation more likely? We cannot say that it does.**

- The first test asked the same of the neighbors: other apartments in the building that had also complained in the 30 days before the close. The rule and the mark to beat, 1.5, were committed first ([the plan](docs/TEST_PLAN.md)), then November 2026 was counted once. The apartment was written up 2.78% of the time, its neighbors 1.67%. That is 1.66 times as often (95% range 1.36 to 2.04, 4,180 closures), so it passed.
- It passed for the wrong reason. In that comparison the neighbors' complaints were older at the close (a median of 4.6 days, against 1.7 for the apartment's own), and a fresh complaint is more likely to end in a violation whatever anybody was told. The same test gives 1.67 on closures that claimed nothing.
- The fair test takes only neighbors who complained within 24 hours of the closed complaint. November 2026: 2.66% against 2.88%, 0.92 times (0.74 to 1.14, 2,071 closures). All 12 months: 0.88 times (0.74 to 1.05, 8,855 closures). With 48 hours it is 1.04 and 1.00. It was written after the data had been seen. `pipeline/proven.py timing` prints it and [`docs/timing.json`](docs/timing.json) holds it.

So a cold building can explain these cases. The page shows what the tenant was told and what the inspector wrote days later. It does not say that one caused the other.

The first test on other months: 2.08 on the earlier months, 1.57 on November 2025 and 1.06 on October 1 to 23, 2026 were known before November 2026 was counted, and the plan lists them. All of October 2026 gives 0.93.

What the rule does not say:

- It does not prove the first closure was false. Heat can fail twice in a week.
- It does not say the violation is always about the first complaint. In 826 of the 1,077 it is. In 250 one is about heat and the other about hot water. One began as a "heat on in summer" complaint. `pipeline/proven.py page` prints the count, and the page names what each report was about.
- It does not say a claimed fix is worse than no claim. Over the 12 months the same thing followed 1.92% of closures that claimed a fix or no violation, and 3.97% of the 55,340 closures that claimed neither (no access, violation issued, heat not required). Inside the same building and month the two are close: 2.96% against 2.44% in November.
- The list of buildings with the most cases is a record, not a forecast. A plain count of past heat violations was tried as a forecast and did better. The script for that count is not in this repo, so no number is given here.
- It covers heat and hot water only.
- It misses some cases. One home can be spelled several ways in the city's file (1, 1FL, 1STFLO), and each spelling counts as its own apartment.
- An address with no case is not an address with no problem. 6,742 of the 21,705 buildings with no case had a heat or hot water violation in the same 12 months, and the page says how many.
- 310 of the 1,077 cases began as an "entire building" complaint filed from a named apartment, and the violation was written for that apartment. The page marks those cases. `pipeline/proven.py page` prints the count.

## Plain repeats

This was the first rule. It is background on the page now, because it mostly measures how busy a building is: over 12 months, closures that said fixed or did not observe came back 28.78% of the time, and closures that claimed nothing came back 33.06%. At the same building, for the same problem type, closed in the same month, it was 61.37% against 62.21%.

One command reads real 311 records for one ZIP code from NYC Open Data (dataset erm2-nwe9, 311 Service Requests) over the Socrata API. It writes `data/zip/10453.json`.

A chain is:

1. A report that the agency closed with words that say it was fixed, or that it looked and found no problem.
2. A new report at the same street address and building lot, for the same problem type and the same detail (311 calls it the descriptor), filed after that close and no more than 30 days after it.

How it works:

- `pipeline/closing.py` sorts each closing text into one of seven plain groups with a short list of rules. Only "says fixed" and "did not observe" can start a chain. A wording no rule knows goes to "other".
- `pipeline/chains.py` matches reports by the city's lot number (BBL). Where the lot number is empty it falls back to the address plus ZIP. The output states how many rows matched each way.
- A stalled or dropped connection is tried again, three times in all, 20 seconds each.
- `pipeline/run.py` pulls the rows, builds the chains, and recounts the come-back share with a DuckDB self-join as a second count.
- Noise, illegal parking and blocked driveway reports are kept but marked as not in the headline. They are new events, not unfinished repairs.
- Each step keeps the agency's own closing words and the minutes from report to close. Closes under 10 minutes are flagged.

The run also writes `data/closing_texts.json`: every distinct closing text it saw, the group it was sorted into, and the row count. That file is there so a person can check the sorting.

## The page

`web/` is a Next.js page. It loads `web/public/data/heat.json`, made by `pipeline/proven.py`. Type any New York City address:

- If the city closed a heat complaint there days before its inspector wrote a violation in the same apartment, each case shows both reports, the agency's own closing words, the inspector's date, the violation's own words, and links to the city records. A box beside it says if other apartments in the building were written up in the same 7 days. Each report carries the city's own problem code: no heat, no hot water, or both. The apartment number is not printed. The city's violation record, which is public, does show it.
- "Copy this case to send" puts it in plain sentences with the record numbers on file and a link (`caseInWords` in [`web/lib/format.ts`](web/lib/format.ts)). Under the cases the page says what a tenant can do next, from HPD's and 311's own pages, which it links.
- The next step names the building's City Council district and links to that council member's page.
- If not, the page says so, says how many came back without a violation, and says how many heat or hot water violations the city wrote there anyway.
- "Where in the city" is a map of all 22,513 buildings, with the 808 that have a case in red ([`web/app/citymap.tsx`](web/app/citymap.tsx)). Pick one of the 51 council districts and it shows that district's sums, its buildings with the most cases, and a list to copy. A building with fewer than 3 closed complaints is drawn and not named. `web/public/data/places.json` holds the places and districts (`where` in `pipeline/proven.py`).
- For any address in the Bronx it also lists plain repeats of any problem in October 2026, marked as not proof: 8,025 chains at 4,115 addresses in 25 ZIP codes. In the other boroughs it says, next to the result, that these are not loaded.

Beside each chain is a survey bar. It comes from the city's 311 Customer Satisfaction Survey (NYC Open Data, dataset 5ijn-vbdv). For the chain's agency and problem type, it is the share of all survey answers, across the city, whose dissatisfaction reason starts with "The Agency did not correct the issue". The survey has no link to a single request or building, so the bar is about that kind of report, not about that address. Groups with fewer than 30 answers show no bar.

"Run it" above starts the page. To make the Bronx repeats and the survey file again first:

```sh
.venv/bin/python pipeline/bronx.py --from 2026-10-01 --to 2026-11-01 --out web/public/data
.venv/bin/python pipeline/survey.py --out web/public/data
```

`pipeline/bronx.py` is the one-ZIP run for all 25 Bronx ZIP codes. With `--raw data/raw` it reads the months that `scripts/facts.sh` saved instead of the live service. Both gave the same 8,025 chains on 2026-12-31.

What the page does not do yet:

- Plain repeats are loaded for the Bronx only, for reports filed from 2026-10-01 to 2026-11-01.
- The address search knows the 22,513 buildings with a closed heat complaint, plus the 4,115 Bronx addresses with a plain repeat. It does not look up other addresses with a geocoder, and says none is on file.
- The map draws buildings only, from the city's own coordinates. It has no streets, and 6 of the 22,513 buildings have no place on file.
- The agency's words are shown as the city has them, with one repair: a degree sign that the city's file stores encoded twice is shown as a degree sign. Some city records stop in the middle of a word. The page says so where that happens.

## The 12 month numbers

```sh
sh scripts/facts.sh
```

The first run pulls about 2.4 GB of 311 rows and 224 MB of heat records from NYC Open Data into `data/raw` (about 6 minutes here, with no app token). It then counts everything in DuckDB, prints the numbers and writes `docs/facts.json`. With the files already on disk, the whole count and the page's file took 39 seconds here on 2026-12-31. `pipeline/pull.py` does the pull and `pipeline/facts.py` does the counting. `FROM` and `TO` set another window (`FROM=2026-01-01 TO=2026-08-15 sh scripts/facts.sh`). A part month left on disk by such a run is not read beside the whole month, and each report number is counted once.

From the run on 2026-12-31, for reports filed from 2025-11-01 to 2026-11-01:

- 3,975,630 reports. 3,842,828 have a close date. 88.2% of the closed rows have a lot number.
- 776,291 closures said fixed or did not observe, had a lot number, and were not noise or parking. 223,445 of them (28.78%) were followed by a new report at the same address for the same problem type and detail within 30 days of the close.
- Per agency, came-back rate beside the share of its reports that have a close date: HPD 40.52% beside 96.38%. NYPD 37.56% beside 99.97%. DPR 24.32% beside 71.23%. DEP 14.92% beside 98.37%. DSNY 14.01% beside 98.87%. DOT 6.05% beside 95.26%. The full list is in [`docs/facts.json`](docs/facts.json).
- A simpler rule, any later report at the same lot within 30 days whatever the problem type or closing words, flags 68.64% of closures.
- Survey check (311 Customer Satisfaction Survey, dataset 5ijn-vbdv). The survey cannot be joined to one request, so it is checked by kind of closure: agency, problem type and closing group. Kinds were marked "comes back often" using only reports from 2025-11-01 to 2026-05-01. Survey answers were then counted only from 2026-05-01 to 2026-11-01. In the 10 kinds that come back often, 862 of 1,813 answers (47.55%) said the agency did not correct the issue. In the 46 other kinds it was 3,249 of 10,038 (32.37%). The gap is 15.18 points. The simpler rule gives a gap of 9.29 points. Our own first rule, same lot and problem type only, gave 13.26.
- Most of that gap is one agency against another, not repeats. Counted inside one agency at a time, it is 5.35 points: DPR 9.48, HPD 16.65, DHS 17.04 (on 38 answers) and NYPD -0.82. So for the police, closures that come back often are not rated worse than the rest.
- Does one kind carry the gap? With any one kind left out, the gap runs from 10.19 points (without NYPD encampment reports closed as did not observe) to 23.06 points (without DPR maintenance reports closed as fixed).
- The gap does not hold for heat. HPD heat and hot water closures that say fixed came back 66.7% of the time in the first half. In the survey, 40 of 146 answers on that kind (27.4%) said the agency did not correct the issue. That is below the 32.37% for kinds that seldom come back. So for heat the survey does not back the flag.
- One lot, 35 East 176 Street in the Bronx (lot 2028510036): the city's data holds 334 rows for it in the window. Our rule turns them into 57 chains. Those chains hold 162 of the 334 rows, plus 5 reports filed after the window. The other 172 rows are in no chain, so the chains are not a shorter way to read all 334. The page holds one month of that, October 2026: 36 rows, 4 chains. This is a count, not a timed test with a person.

What these numbers do not say:

- They do not say a problem was not fixed. They say it was closed and then reported again.
- They do not say it was the same apartment. The 311 records carry no apartment number. Two AI models from different companies, not a person, each read 100 chains alone: Claude Sonnet 5.6 (Anthropic) and GPT-6 Sol (OpenAI), seeing only the two city records ([the plan](docs/READ_PLAN.md), written before each round). Under the rule above, 47 of 100 were a repeat to both models, 52 left at least one of them unsure, and 1 was a no from one of them. That is under the pass mark of 80 we set beforehand. The usual reason is that the records do not say which apartment, vehicle or person it was.
- The first rule was looser, and the same read caught it: 59 of 100 were a repeat to both, and 25 were a no from at least one, because one lot can hold several addresses and one problem type can hold mold and pests. A person can still read the same 100: `.venv/bin/python pipeline/read.py`.
- The rules that sort closing words into groups were written by one reader and not yet checked by a second person. They were first written from ZIP 10453 texts for September to November 2026, which is inside the measured half. Leaving that ZIP out moves the measured half from 24.05% to 23.93%.
- Reports closed more than 29 days after 2026-11-01 have fewer than 30 days of later reports to look at.
- The survey check rests on 11,851 answers in 56 kinds of closure. Survey answers come from people who chose to answer. HPD brings only 267 of them. Most HPD survey answers sit on closures worded "conducted or attempted to conduct an inspection", which claim no fix and are left out.

## License

MIT, in [`LICENSE`](LICENSE). It covers this code and text. The city's records belong to NYC Open Data.

## What is not built yet

- Plain repeats show one borough and one month.
- A read of the 100 chains by a person.
