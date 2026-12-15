# Are we in a recession?

A small public page that answers one question: **Is Australia in a recession?** It gives three YES or NO verdicts, shows the working behind each, and keeps one early warning on the side. It is meant to update itself. The planned address is `https://areweinarecession.au/` (not registered or live yet).

## The three verdicts

Each verdict is only ever YES or NO.

1. **Technical recession.** Two falls in a row in real GDP, quarter on quarter.
2. **Per-capita recession.** Two falls in a row in real GDP per person.
3. **Sahm indicator.** The Sahm rule on the unemployment rate. YES when the reading reaches the threshold.

The page headline counts how many of the three say YES. Decisions use the published levels, never rounded growth rates, and equal levels are not a fall. A real but tiny fall is printed as "less than 0.1%", never "0.0%".

## The early warning

**Jobs and hiring** is an early warning, not a verdict. It reads Quiet or Warning, combines unemployment with Indeed job ads, and is our own Australian adaptation of the US "Michez rule" (Michaillat and Saez, 2025, https://doi.org/10.1111/obes.12685). Its warning line is our best guess. It never changes the count of verdicts, the page title or its description.

Business conditions (NAB) and consumer confidence (Westpac-Melbourne Institute) may be added later as more early warnings, only with written permission. No data from either is in this repository.

## Where the data comes from

- Australian Bureau of Statistics: GDP, population and the labour force (unemployment).
- Reserve Bank of Australia: back-up copies of the same series, and job vacancies.
- **Indeed Hiring Lab**: Australian job postings. Licensed CC BY 4.0, credited on the page. Data from Indeed Hiring Lab, https://github.com/hiring-lab/job_postings_tracker (CC BY 4.0).

The thresholds live only in `config/measures.json`. Release dates are in `config/releases.json`. The page reports published figures only and makes no forecasts.

## How it works

```
ABS / RBA / Indeed -> fetch -> check -> calculate -> data/published (JSON + CSV) -> Astro build -> Cloudflare Pages
```

A Python pipeline (`pipeline/`, standard library only, Python 3.9+) downloads the sources, checks them, calculates the verdicts and writes JSON and CSV files to `data/published/`. If anything looks wrong it keeps the last good data and exits with an error, which makes the GitHub job fail and email the owner. An Astro site (`site/`) reads those files at build time. GitHub Actions (`.github/workflows/`) runs the pipeline daily and commits accepted data; Cloudflare Pages deploys `main`.

## Run it

Python pipeline and tests:

```
python3 -m venv .venv && .venv/bin/python -m pip install pytest
.venv/bin/python -m pytest
.venv/bin/python -m pipeline.run        # downloads the data and rewrites data/published/
```

`pipeline.run` exit codes: 0 fine, 2 published but needs attention, 1 nothing published.

Site (Node 24):

```
npm --prefix site ci
npm --prefix site run dev               # local preview
npm --prefix site run build             # builds site/dist from data/published
npm --prefix site run check             # type check
npm --prefix site test                  # Vitest
npm --prefix site run e2e               # Playwright, including accessibility checks
```

The Playwright run builds the site from fixed test data in `site/fixtures/` (live, yes, warning, disagree) so a real data change cannot break it. If the browsers are missing, run `npx --prefix site playwright install chromium` once.

## Launching and running it

See `docs/LAUNCH.md` (steps for the owner) and `docs/HANDOVER.md` (state of the build, for the next Claude session). The design is in `docs/superpowers/specs/`.

## Licence

Not chosen yet. This is a decision for the owner (see `docs/LAUNCH.md`). Until one is added, the code is not licensed for reuse. The data keeps its sources' own licences.
