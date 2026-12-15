# Are we in a recession? Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A self-updating public page that answers "Is Australia in a recession?" with three YES/NO verdicts and one uncounted early warning.

**Architecture:** A Python pipeline fetches, checks and calculates, then writes JSON and CSV files to `data/published/`. An Astro site reads those files at build time and puts every answer and chart in static HTML. GitHub Actions runs the pipeline and commits accepted data; Cloudflare Pages deploys each commit to `main`.

**Tech Stack:** Python 3.9+ (standard library only; pytest for tests), Node 24, Astro, TypeScript strict, Vitest, Playwright, satori + resvg for the share image.

**Spec:** `docs/superpowers/specs/2026-12-15-are-we-in-a-recession-design.md` (the design). It overrides `Code/Are we in a recession Australia website spec.md` (the website spec) and `Design/recession-site-handoff.zip` (the handoff) where they differ.

## Global Constraints

- Verdicts are only `YES` or `NO`. Early warnings are only `Warning` or `Quiet`. Early warnings never change the count, title or description.
- Site name "Are we in a recession?"; H1 "Is Australia in a recession?"; canonical URL `https://areweinarecession.au/`.
- Thresholds exist only in `config/measures.json`: Sahm `0.75`, Sahm US reference `0.50`, jobs `0.35`, jobs US reference `0.29`.
- Decide on published levels, never on rounded growth. Equal levels are not a fall.
- Never print "0.0%" or "−0.0%" for a real fall or rise; print "less than 0.1%".
- All calculation modules are pure: no network, clock or file access. Pass `now` in as an aware UTC `datetime`.
- No NAB, Melbourne Institute or aussielayoffs data anywhere in the repo, including inside the handoff zip: `Design/`, `Code/` and `.DS_Store` are gitignored.
- Light theme only. Colours come from the handoff's `tokens.css`. Red `#B4361F` means YES only; Warning uses `#A15C00`.
- Page JavaScript under 100 KB. Verdicts, charts and dates work with JavaScript off. Fonts (Inter, Newsreader) are self-hosted.
- **If a figure doesn't match this plan, stop and report it. Never edit an expectation to match output.**
- Subagents: never `cd`; use `git -C <abs-path>` and absolute paths. Batch independent commands. No `python -c` or `node -e` probes; run named test files. Stop and report if a task passes 25 tool calls.

## Review Focus

1. **ABS is late on release day:** the old period comes back at 11:30am. Expect no error and the "recalculating" banner, not a false verdict or an alert on the first retry. (Tasks 8, 11, 18)
2. **The ABS revises history:** a past quarter flips from fall to rise. Expect a new changelog entry, with old entries untouched. (Task 9)
3. **One source is down and the others are fine:** expect fresh verdicts for the working sources, last good data for the failed one, and an alert. (Task 11)
4. **The visitor isn't in Canberra time:** a reader in Perth or London must see the banner change at the correct instant, with times labelled AEDT or AEST. (Task 18)
5. **The release calendar runs out:** expect an alert 45 days beforehand, never a missing date or a crash. (Task 8)

## File map

```
config/       measures.json  releases.json  rba_forecast.json  history_labels.json
pipeline/     periods.py  sources.py  checks.py  gdp.py  sahm.py  jobs.py  forecast.py
              releases.py  changelog.py  publish.py  run.py
tests/        pipeline tests, fixtures/2026-12-15/ (already saved)
data/raw/     last accepted raw files          data/published/  site inputs
site/         src/lib  src/components  src/pages  tests  fixtures
.github/workflows/  ci.yml  update.yml  freshness.yml
```

**Fixtures already saved** in `tests/fixtures/2026-12-15/`: `abs_gdp.csv`, `abs_unemployment.csv`, `rba_h5.csv`, `rba_h1.csv`, `indeed_au.csv`. Do not refetch them: the November jobs figures replace October's on 17 December.

---

## Stage 1: the numbers

### Task 1: Repository and periods

**Files:** Create `.gitignore`, `pyproject.toml`, `CLAUDE.md`, `config/measures.json`, `pipeline/__init__.py`, `pipeline/periods.py`. Test `tests/test_periods.py`.

**Interfaces (produces):** months are integers, `year * 12 + month - 1`. Quarters are identified by their last month.
- `parse_month(text: str) -> int` accepts `2026-10`, `2026-Q3`, `31/10/2026`, `31-Oct-2026`
- `month_key(m: int) -> str` gives `"2026-10"`
- `month_end(m: int) -> datetime.date`

- [ ] **Step 1:** Run `git init -b main`, commit the docs and fixtures, then create branch `feat/launch`. Write `CLAUDE.md` from `~/.claude/templates/project-CLAUDE.md`, using Global Constraints as the architecture rules and these smoke checks: `python3 -m pytest`; `npm --prefix site run check`; `npm --prefix site test`; `grep -rnE "0\.75|0\.35" pipeline site/src --include=*.py --include=*.ts --include=*.astro` returns nothing.
- [ ] **Step 2: Failing test**

```python
def test_parse_formats():
    assert parse_month("2026-10") == parse_month("31/10/2026") == parse_month("31-Oct-2026")
    assert month_key(parse_month("2026-Q3")) == "2026-09"
    assert month_end(parse_month("2028-02")) == date(2028, 2, 29)

def test_rejects_nonsense():
    with pytest.raises(ValueError):
        parse_month("2026-13")
```

- [ ] **Step 3:** Run `python3 -m pytest tests/test_periods.py`; expect import failure. Implement; expect pass.
- [ ] **Step 4:** Commit `feat: repository and period helpers`.

### Task 2: Source parsers

**Files:** Create `pipeline/sources.py`. Test `tests/test_sources.py`.

**Interfaces (produces):** `Series = dict[int, float]`; `class SourceError(Exception)`
- `parse_abs(text: str, item: str) -> Series`, where `item` is the code before the colon in DATA_ITEM or MEASURE: `GPM`, `GPM_PCA`, `M13`
- `parse_rba(text: str, series_id: str) -> Series` (BOM-safe; blanks skipped)
- `parse_indeed(text: str) -> dict[date, float]` (`total postings`, column `indeed_job_postings_index_SA`)

Missing columns or series raise `SourceError` naming what is missing.

- [ ] **Step 1: Failing tests**, reading the fixtures

```python
assert parse_abs(gdp, "GPM")[Q3_2026] == 720867
assert parse_abs(gdp, "GPM_PCA")[Q3_2026] == 25664
assert parse_abs(gdp, "GPM_PCA")[Q2_2026] == 25666
assert parse_abs(ur, "M13")[OCT_2026] == 4.86483265
assert parse_rba(h5, "GLFSURSA")[OCT_2026] == 4.9
assert parse_rba(h5, "GLFOSVT")[AUG_2026] == 325.0
assert parse_rba(h1, "GGDPCVGDP")[Q3_2026] == 720867
assert parse_indeed(ind)[date(2026, 12, 4)] == 156.77
with pytest.raises(SourceError, match="GLFOSVT"):
    parse_rba(h5.replace("GLFOSVT", "X"), "GLFOSVT")
```

- [ ] **Step 2:** Run, expect failure; implement; expect pass. Commit `feat: source parsers`.

### Task 3: GDP verdicts

**Files:** Create `pipeline/gdp.py`. Test `tests/test_gdp.py`.

**Interfaces (produces):**
- `growth(levels: Series) -> Series` (percent, unrounded)
- `falls_in_a_row(levels: Series) -> int` (ending at the latest quarter, capped at 2)
- `fired(levels: Series) -> dict[int, bool]` (per quarter: it and the previous quarter both fell)

- [ ] **Step 1: Failing tests**

```python
assert round(growth(gdp)[Q3_2026], 1) == 0.3 and falls_in_a_row(gdp) == 0
assert round(growth(per_person)[Q3_2026], 3) == -0.008 and falls_in_a_row(per_person) == 1
assert [month_key(q) for q, yes in fired(gdp).items() if yes and q >= Y1990] == ["1991-06", "2020-06"]
assert [month_key(q) for q, yes in fired(per_person).items() if yes and q >= Y2018] == [
    "2018-12", "2020-06", "2023-09", "2023-12", "2024-03", "2024-06", "2024-09"]
assert falls_in_a_row({0: 100, 3: 100, 6: 99}) == 1            # flat is not a fall
assert falls_in_a_row({0: 100, 3: 99, 6: 98, 9: 97}) == 2      # capped
```

- [ ] **Step 2:** Run, expect failure; implement; expect pass. Commit `feat: GDP verdicts`.

### Task 4: Sahm verdict

**Files:** Create `pipeline/sahm.py`. Test `tests/test_sahm.py`.

**Interfaces (produces):**
- `to_tenths(rates: Series) -> dict[int, int]` (half-up to one decimal, via `Decimal`)
- `sahm(tenths: dict[int, int]) -> dict[int, int]`, in thirtieths of a point: 3-month sum minus the lowest 3-month sum of the previous 12 months
- `reaches(thirtieths: int, threshold: float) -> bool`
- `crossings(readings: dict[int, int], threshold: float) -> list[int]`

- [ ] **Step 1: Failing tests**

```python
s = sahm(to_tenths(ur))
assert s[OCT_2026] == 18                     # 18/30 = 0.60
assert not reaches(s[OCT_2026], 0.75)
assert reaches(15, 0.50) and not reaches(14, 0.50)
assert reaches(23, 0.75) and not reaches(22, 0.75)
assert keys(crossings(s, 0.75)) == ["1982-04", "1990-07", "2001-06", "2009-02", "2020-05"]
assert keys(crossings(s, 0.50)) == ["1982-02", "1986-11", "1987-04", "1990-05", "2001-04", "2009-01",
    "2013-06", "2013-08", "2014-01", "2014-11", "2020-05", "2024-07", "2026-10"]
assert to_tenths(abs_ur) == to_tenths(rba_ur)
```

- [ ] **Step 2:** Run, expect failure; implement; expect pass. Commit `feat: Sahm verdict`.

### Task 5: Jobs and hiring early warning

**Files:** Create `pipeline/jobs.py`. Test `tests/test_jobs.py`.

**Interfaces (consumes):** `sahm()` from Task 4. **(Produces):**
- `fit(vacancy_rate: Series, ads: dict[date, float]) -> Fit(a, b, n, resid_sd)`: least squares on each ABS month against that month's mean index, from August 2020
- `ads_leg(ads, fit) -> dict[date, float]`: 91-day mean (at least 60 days) of `a + b × index`, then the highest in the last 365 days (at least 200 days) minus today
- `combined(ads_leg, sahm_by_release: list[tuple[date, float]]) -> list[JobsPoint(day, ads, unemployment, combined)]`: the unemployment leg steps on its release date; the series runs to the later of the last ads date and last release date, carrying the ads leg forward
- `quarterly_record(vacancy_rate, sahm) -> Series`: the same rule on quarterly data with a 12-calendar-month window and at least 3 values in it

- [ ] **Step 1: Failing tests**

```python
assert (round(f.a, 3), round(f.b, 4), f.n) == (0.620, 0.0115, 25)
assert round(points[-1].ads, 4) == 0.0068 and round(points[-1].combined, 2) == 0.01
assert points[-1].unemployment == 0.6
q = quarterly_record(vac_rate, s)
assert all(m not in q for m in months("2008-08", "2010-02"))   # ABS survey gap
assert peak(q, 1981, 1983) == 0.26 and peak(q, 1989, 1991) == 0.46
assert peak(q, 2020, 2020) == 0.71 and peak(q, 2023, 2024) == 0.50
# A release on 19 Nov must not affect 18 Nov
assert value_on(points, date(2026, 11, 18)).unemployment < value_on(points, date(2026, 11, 19)).unemployment
```

Use release date 2026-11-19 for October. Other past months use month end plus 20 days.

- [ ] **Step 2:** Run, expect failure; implement; expect pass. Commit `feat: jobs and hiring early warning`.

### Task 6: Forecast and what-if paths

**Files:** Create `pipeline/forecast.py`, `config/rba_forecast.json` (`{"published": "2026-11", "quarters": {"2026-06": 4.4, "2026-12": 4.7, "2027-06": 4.8, "2027-12": 4.9, "2028-06": 5.0, "2028-12": 5.1}}`). Test `tests/test_forecast.py`.

**Interfaces (produces):**
- `next_month(tenths) -> Forecast(month, mean, low, high)`: regress the monthly change on the mean change of the previous three months, from January 1990, dropping March 2020 to December 2021 both as targets and inside the three-month averages; range is the 10th and 90th percentile of residuals, linearly interpolated
- `rate_needed(tenths, threshold) -> float`: lowest one-decimal rate next month that reaches the threshold
- `paths(tenths, rba_quarters, months=6) -> dict[str, list[tuple[int, float, float]]]` with keys `rba`, `flat`, `rising`; tuples are month, assumed rate, Sahm reading

- [ ] **Step 1: Failing tests**

```python
assert (round(f.mean, 1), round(f.low, 1), round(f.high, 1)) == (4.9, 4.7, 5.1)
assert rate_needed(t, 0.75) == 5.2
assert rates(p["rba"]) == approx([4.6, 4.6, 4.75, 4.75, 4.75, 4.8])
assert rates(p["flat"]) == approx([4.9] * 6)
assert rates(p["rising"]) == approx([5.0, 5.1, 5.2, 5.3, 5.4, 5.5])
```

- [ ] **Step 2:** Run, expect failure; implement. Quarters without a forecast take the midpoint of their neighbours; months left in the current quarter are set so it averages the forecast. Expect pass. Commit `feat: forecast and paths`.

### Task 7: Data checks

**Files:** Create `pipeline/checks.py`. Test `tests/test_checks.py`.

**Interfaces (produces):** `check(name: str, new: dict, old: Optional[dict]) -> list[str]` returns problems; an empty list means accept. Limits live in a `LIMITS` table:

| Name | Values between | Spacing | Allowed gap |
| --- | --- | --- | --- |
| `gdp` | 100,000 and 2,000,000 | 3 months | none |
| `gdp_per_person` | 5,000 and 60,000 | 3 months | none |
| `unemployment` | 2 and 15 | 1 month | none |
| `vacancies` | 20 and 1,000 | 3 months | May 2008 to November 2009 |
| `labour_force` | 5,000 and 30,000 | 1 month | none |
| `job_ads` | 20 and 400 | 1 day | none |

- [ ] **Step 1: Failing tests:** every fixture series passes; each of these returns a problem naming the cause: an earlier latest date than `old`, an earlier start missing compared with `old`, a missing middle month, a value outside limits, an empty series. A revised past value returns no problem.
- [ ] **Step 2:** Run, expect failure; implement; expect pass. Commit `feat: data checks`.

### Task 8: Release calendar and staleness

**Files:** Create `pipeline/releases.py`, `config/releases.json`. Test `tests/test_releases.py`.

All times are 11:30 `Australia/Sydney`. Contents, from the ABS calendar on 15 December 2026:

- `labour`: 2026-11-19 (2026-10), 2026-12-17 (2026-11), 2027-01-21 (2026-12), 2027-02-18 (2027-01), 2027-03-25 (2027-02), 2027-04-22 (2027-03), 2027-05-20 (2027-04)
- `gdp`: 2027-03-03 (2026-12)
- `vacancies`: 2027-01-13 (2026-11), 2027-04-01 (2027-02)

**Interfaces (produces):**
- `next_release(source, latest_period, calendar) -> Optional[Release(source, at, period)]`: the first release for a period after the one we hold, even if its time has passed
- `stale_after(source, latest, calendar) -> datetime`: next release plus 7 days; for `job_ads`, latest date plus 21 days
- `is_release_day(now, calendar) -> bool` (Canberra date; labour and GDP only)
- `overdue(now, latest_periods, calendar) -> list[str]`: released at least 3 hours ago but still not held
- `calendar_warnings(now, calendar) -> list[str]`: labour or GDP has no release more than 45 days ahead

- [ ] **Step 1: Failing tests**

```python
assert next_release("labour", OCT_2026, cal).at == utc(2026, 12, 17, 0, 30)     # AEDT
assert next_release("labour", MAR_2027, cal).at == utc(2027, 5, 20, 1, 30)      # AEST
assert stale_after("gdp", Q3_2026, cal) == utc(2027, 3, 10, 0, 30)
assert overdue(utc(2026, 12, 17, 0, 45), {"labour": OCT_2026}, cal) == []       # late, not yet overdue
assert overdue(utc(2026, 12, 17, 3, 30), {"labour": OCT_2026}, cal) == ["labour"]
assert calendar_warnings(utc(2026, 12, 15), cal) == []
assert calendar_warnings(utc(2027, 4, 10), cal) != []
```

- [ ] **Step 2:** Run, expect failure; implement with `zoneinfo`; expect pass. Commit `feat: release calendar`.

### Task 9: Changelog

**Files:** Create `pipeline/changelog.py`. Test `tests/test_changelog.py`.

**Interfaces (produces):** `update(entries: list[dict], old: Optional[dict], new: dict, now: datetime) -> list[dict]`, returning the old entries plus new ones. `old` and `new` are the Task 10 `history` and `state` objects. Every entry has `at`, `kind`, `measure`.

| `kind` | Extra fields | Written when |
| --- | --- | --- |
| `verdict` | `from`, `to`, `reading`, `period` | A verdict changes with a new period |
| `warning` | same | An early warning changes |
| `revision` | `period`, `from`, `to` | A past period's result differs from what we published |
| `forecast` | `month`, `mean`, `low`, `high` | No forecast exists for the next month and its release hasn't happened |
| `forecast-result` | `month`, `actual`, `hit` | A forecast month's rate arrives; hit means `low ≤ actual ≤ high` after rounding to one decimal |

- [ ] **Step 1: Failing tests:** one per kind; a run with no change adds nothing; the first run with `old=None` adds only the forecast; a flipped past quarter adds one `revision` and leaves earlier entries identical; no forecast is added once its release time has passed.
- [ ] **Step 2:** Run, expect failure; implement; expect pass. Commit `feat: changelog`.

### Task 10: Published files

**Files:** Create `pipeline/publish.py`, `config/history_labels.json`. Test `tests/test_publish.py` (the golden test).

**Interfaces (produces):** `build(inputs: Inputs, now, config, previous: Optional[dict]) -> dict[str, str]`, filename to content. `Inputs` holds the six checked series. Files:

- `verdicts.json`:

```json
{"generatedAt": "…Z", "yesCount": 0, "totalCount": 3,
 "verdicts": [{"id": "technical", "verdict": "NO", "period": "2026-09", "reading": 0.337, "falls": 0, "progress": 0.0, "source": "gdp"},
              {"id": "per-capita", "…": "…"},
              {"id": "sahm", "verdict": "NO", "period": "2026-10", "reading": 0.60, "threshold": 0.75, "progress": 0.8,
               "rate": 4.9, "lowRate": 4.1, "lowMonth": "2026-01", "rateNeeded": 5.2, "source": "labour"}],
 "warnings": [{"id": "jobs-hiring", "state": "Quiet", "asOf": "2026-12-04", "reading": 0.0068, "threshold": 0.35,
               "unemploymentLeg": 0.60, "adsLeg": 0.0068, "adsYearChange": 6.1, "source": "job_ads"}],
 "sources": {"gdp": {"latest": "2026-09", "nextRelease": "…Z", "nextPeriod": "2026-12", "staleAfter": "…Z"}, "labour": {}, "job_ads": {}}}
```

  `lowMonth` is the latest month with the lowest rate in the previous 12. `progress` is reading ÷ threshold, or falls ÷ 2, held between 0 and 1.
- `charts.json`: `technical` and `perCapita` (last 16 quarters), `sahm` (from January 2023, plus forecast and paths), `jobs` (from January 2025)
- `track_record.json`: technical and per-capita fired quarters since 1990; the Sahm table; the jobs table from design section 5
- `history.json`: each measure's result for every period
- `changelog.json`, and CSVs `technical.csv`, `per-capita.csv`, `sahm.csv`, `jobs-hiring.csv` holding the full history

`history_labels.json` Sahm rows, by year range: 1982 Recession; 1986–87 No recession; 1990 Recession; 2001 Slowdown, no recession; 2009 GFC slowdown, no technical recession; 2013–14 No recession; 2020 Recession (COVID); 2024 No recession. Each rule's cell is "Fired" in a recession or the GFC, "False alarm" otherwise (with "×n" when above one), or "Quiet". A crossing outside every row gets its own row labelled "Not yet classified". The last row is the current year, labelled "Now".

- [ ] **Step 1: Failing golden test** with the fixtures and `now = 2026-12-15T06:00Z`: every value shown above; `yesCount == 0`; per-capita `falls == 1`, `progress == 0.5`, `reading ≈ -0.0078`; one changelog entry, a forecast for `2026-11` of 4.9 (4.7–5.1); the 1986–87 row reads Quiet and "False alarm (×2)"; 2013–14 reads Quiet and "False alarm (×4)"; every CSV parses with a header and no blank rows.
- [ ] **Step 2:** Run, expect failure; implement; expect pass. Commit `feat: published data files`.

### Task 11: Fetch and run

**Files:** Create `pipeline/run.py`. Test `tests/test_run.py`. Creates `data/raw/`, `data/published/`.

**Interfaces (produces):** `python3 -m pipeline.run [--raw DIR] [--now ISO] [--only-release-days]`. `--raw` reads files instead of downloading. `main(argv, fetch=http_get) -> int`.

URLs: ABS `https://data.api.abs.gov.au/rest/data/ABS,ANA_AGG/M1.GPM+GPM_PCA.20.AUS.Q?startPeriod=1973-Q3` and `…/ABS,LF/M13.3.1599.20.AUS.M?startPeriod=1978-02`, both with header `Accept: application/vnd.sdmx.data+csv;labels=both`; RBA `https://www.rba.gov.au/statistics/tables/csv/h5-data.csv` and `h1-data.csv`; Indeed `https://raw.githubusercontent.com/hiring-lab/job_postings_tracker/master/AU/aggregate_job_postings_AU.csv`. 40-second timeout, three tries, a generic User-Agent with no personal details.

Behaviour: parse and check each source. If the ABS fails, try the RBA fallback for GDP and unemployment. If that fails too, use the file in `data/raw/`. Write files only after `build` succeeds, through a temporary directory. Exit codes: `0` fine; `2` published but needs attention (a source failed, is overdue, or the calendar is running out), with reasons on stderr; `1` nothing published.

- [ ] **Step 1: Failing tests** with a fake `fetch`: all good gives 0; Indeed down gives 2, with labour and GDP updated and old ads kept; ABS down uses RBA and still gives Sahm 0.60; everything down with no raw files gives 1 and writes nothing; a bad GDP file leaves `data/raw/abs_gdp.csv` byte-identical; an old period 15 minutes after release gives 0; `--only-release-days` on an ordinary day gives 0 without calling `fetch`.
- [ ] **Step 2:** Run, expect failure; implement; expect pass.
- [ ] **Step 3:** Seed the record: `python3 -m pipeline.run --raw tests/fixtures/2026-12-15 --now 2026-12-15T06:00:00Z`. Then run once live with no flags. Report any difference in pre-October values, and the November forecast result if it has been released.
- [ ] **Step 4:** Commit `feat: pipeline runner and first published data`.

---

## Stage 2: the page

Before Stage 2, extract the handoff zip into the scratchpad. `Main.dc.html`, `Mobile.dc.html`, `States.dc.html` and `Panels.dc.html` set the look; design sections 3 and 4 correct their content.

### Task 12: Site scaffold and data

**Files:** Create `site/` (Astro, TypeScript strict), `site/src/styles/tokens.css` (from the handoff), `site/src/lib/data.ts`, `site/fixtures/{live,yes,warning,disagree}/`. Test `site/tests/data.test.ts`.

**Interfaces (produces):** `loadSite(dir?: string): SiteData`, using `DATA_DIR` or `../data/published`, with types matching Task 10. It throws a message naming the file and field when one is missing. Scripts: `dev`, `build`, `check`, `test`, `e2e`.

Fixtures: `live` is the golden output. `yes` has all three verdicts YES. `disagree` has Sahm YES at 0.81, the rest NO. `warning` has jobs and hiring at 0.41. Write them with a small script from `live` so they can't drift.

- [ ] **Step 1: Failing tests:** `live` loads with `yesCount` 0; removing `sahm.threshold` throws an error containing `threshold`; a `yesCount` that doesn't match the verdicts throws.
- [ ] **Step 2:** Run, expect failure; implement; `npm --prefix site run build` succeeds with a placeholder page. Commit `feat: site scaffold`.

### Task 13: Words

**Files:** Create `site/src/lib/copy.ts`. Test `site/tests/copy.test.ts`.

**Interfaces (produces):** `countLine`, `closestLine`, `disagreeLine`, `needLine`, `meaningLine`, `dataLine`, `metaTitle`, `metaDescription`, `yesExplainer`, each taking a measure or `SiteData` and returning a string (`disagreeLine` may return `null`).

- [ ] **Step 1: Failing tests** with exact strings for `live`:

```ts
countLine      "0 of 3 measures say yes."        // 1: "1 of 3 measures says yes."
closestLine    "The closest to tipping is the Sahm indicator: 0.60 of the 0.75 that signals a recession."
needLine       technical "0 of the 2 falling quarters needed"; per-capita "1 of the 2 falling quarters needed"; sahm "0.60 of the 0.75 needed"
meaningLine    technical "GDP grew 0.3% in the September quarter."
               per-capita "Output per person slipped by less than 0.1% in the September quarter."
               sahm "Unemployment is 4.9%, up from 4.1% in January."
               jobs "Job ads are up 6.1% on a year ago, so hiring isn't falling."
dataLine       sahm "October data · next 17 Dec"; jobs "Data to 4 Dec · usually updated weekly"
metaTitle      "Is Australia in a recession? 3 measures, updated 15 Dec 2026"
metaDescription "No on all three measures as of 15 Dec 2026: GDP up 0.3%, GDP per person down less than 0.1%, Sahm indicator 0.60 (trigger 0.75)."
disagreeLine   null; for `disagree`: "The measures disagree, and this page doesn't pick between them."
```

Also test: an exactly flat quarter says "was flat"; falls say "fell 0.4%"; ads down says "Job ads are down 3.2% on a year ago." with no second clause; past a trigger, `needLine` says "0.81, past the 0.75 trigger"; with all three YES, `closestLine` is empty.

`yesExplainer` copy:
- technical: "This is the textbook definition of a recession. It last happened in the March and June quarters of 2020. It looks backwards: the quarters it describes are already over."
- per-capita: "Output per person is shrinking even if the whole economy isn't. This last happened in 2023 and 2024, when population growth kept total GDP rising."
- sahm: "Since 1978 this has fired in the 1982, 1990 and 2020 recessions and the 2009 slowdown, and once with no downturn, in 2001."

- [ ] **Step 2:** Run, expect failure; implement; expect pass. Commit `feat: page copy`.

### Task 14: Bar charts

**Files:** Create `site/src/lib/charts/scale.ts`, `site/src/lib/charts/bars.ts`. Test `site/tests/bars.test.ts`. Read the `dataviz` skill first; the approved design wins on look.

**Interfaces (produces):** `barChart({points, domain, title}): string` returns SVG; `sharedDomain(a, b): [number, number]`; `linear(domain, range)`, `ticks(domain, n)`.

Falls use the design's fall colour, labelled below the axis. A bar too small to see gets a 2 px minimum on the correct side of zero.

- [ ] **Step 1: Failing tests:** 16 bars; both GDP charts share one domain; September 2026 per-capita draws below zero and is labelled "less than −0.1%"; the SVG has `role="img"`, a `<title>` and a `<desc>` stating the latest value.
- [ ] **Step 2:** Run, expect failure; implement; expect pass. Commit `feat: bar charts`.

### Task 15: Line charts

**Files:** Create `site/src/lib/charts/lines.ts`. Test `site/tests/lines.test.ts`.

**Interfaces (consumes):** `linear`, `ticks`. **(Produces):** `sahmChart(data): string`, `jobsChart(data): string`.

Solid lines are used for the verdict; dashed lines are reference or what-if. Threshold labels sit at the left: "RBA staff trigger 0.75 · used for verdict", "US rule 0.50 · reference", "Warning at 0.35", "US 0.29 · reference". The jobs chart has no layoff columns.

- [ ] **Step 1: Failing tests:** the Sahm chart has one solid data line, three dashed paths, the forecast dot with its range, and a printed "Oct 0.60"; the jobs chart has three lines and both thresholds; labels are read from data, not typed; y-domains always include the threshold; both have a title and description.
- [ ] **Step 2:** Run, expect failure; implement; expect pass. Commit `feat: line charts`.

### Task 16: Top of the page

**Files:** Create `site/src/components/{Header,Hero,VerdictCard,EarlyWarnings,Meter}.astro`, `site/src/pages/index.astro`. Test `site/e2e/top.spec.ts`.

Build from `Main.dc.html` (desktop) and `Mobile.dc.html` (phone rows under 560 px). The early warnings strip follows design section 4: heading "Early warning", subheading "Not counted in the answer above", quiet white card, and the line "Caught 1990 and 2020. Missed 1982. False alarm in 2024." It lays out one, two or three entries.

- [ ] **Step 1: Failing Playwright tests:** with JavaScript off, the H1, count, three verdicts, "Quiet" and data dates are in the page; at 390 × 844, the bottom of the early warning row is at or above 844; at 1440, three cards share a row; `yes` shows three red YES cards with explainers; `warning` shows Warning while the count stays 0 of 3; `disagree` shows the disagreement sentence; no horizontal scrolling at 320 px.
- [ ] **Step 2:** Run, expect failure; implement; expect pass. Take screenshots at both sizes and compare them with the handoff. Commit `feat: verdict cards and early warning`.

### Task 17: Panels and downloads

**Files:** Create `site/src/components/Panel.astro`, `site/src/components/TrackRecord.astro`, and a build step copying CSVs to `site/public/data/`. Test `site/e2e/panels.spec.ts`.

One `<details>` per measure, closed by default, in the spec's order: chart, rule, formula, track record, sources, CSV. "How we got this" opens and scrolls to its panel; without JavaScript it still links to it. Use the rules and formulas in `Panels.dc.html` and `Main.dc.html`, with the corrections in design section 3. Both histories are labelled "on today's revised data". Credit Indeed Hiring Lab with a CC BY 4.0 link.

- [ ] **Step 1: Failing tests:** four panels, all closed; clicking the Sahm card's link opens Sahm; `/#sahm` opens it on load; each panel has a chart, rule, formula, record and source; each CSV link downloads a file with the expected header; the jobs panel shows 2008–09 as "Can't be tested"; the page never contains "grown every quarter since" or "aussielayoffs".
- [ ] **Step 2:** Run, expect failure; implement; expect pass. Commit `feat: measure panels`.

### Task 18: Banner, staleness and tooltips

**Files:** Create `site/src/lib/timing.ts`, `site/src/scripts/live.ts`, `site/src/components/Banner.astro`. Tests `site/tests/timing.test.ts`, `site/e2e/live.spec.ts`.

**Interfaces (produces):** `bannerState(now, releases): {kind: "upcoming"|"today"|"updating"|"delayed", text} | null`; `isStale(now, source): boolean`.

| State | When | Text |
| --- | --- | --- |
| upcoming | within 7 days | "New jobs data is out Thursday 17 December at 11:30am AEDT. The Sahm verdict updates soon after." |
| today | same Canberra day, before release | "New jobs data is out today at 11:30am AEDT. The Sahm verdict updates soon after." |
| updating | up to 3 hours after, period not held | "November jobs data is out. Recalculating the Sahm verdict now; the numbers below are still October's." |
| delayed | more than 3 hours after | "We couldn't process the latest jobs data yet. The verdict below is from October and will update once fixed." |

GDP uses "New GDP data" and "The two GDP verdicts update soon after." Stale cards use the grey header from `States.dc.html` and "Data is 9 days late. Last good: 4 Dec."

- [ ] **Step 1: Failing unit tests** for each state at its exact boundaries, AEST wording in May, and null more than 7 days out.
- [ ] **Step 2: Failing Playwright tests** with a fixed clock: browsers set to `Australia/Perth` and `Europe/London` change state at the same instant and still show AEDT; 60 days later every card is stale without a rebuild, and verdict words remain; tapping and focusing a chart point shows its value; total page JavaScript is under 100 KB.
- [ ] **Step 3:** Implement; expect pass. Commit `feat: release banner, staleness and tooltips`.

### Task 19: Method, changelog, footer and search

**Files:** Create `site/src/components/{Method,Changelog,Footer,Seo}.astro`, `site/src/pages/og.png.ts`, `site/src/pages/status.json.ts`, `site/public/robots.txt`, and the sitemap. Test `site/e2e/seo.spec.ts`.

Method covers why yes or no, when it updates, known limits, why early warnings aren't counted, and that figures are revised. The changelog is newest first and shows the forecast with "Waiting for the figures", "Right" or "Missed". The footer shows last updated in Canberra time, "A Flat Out Futures tool", "Not financial advice" and "Data: ABS, RBA, Indeed Hiring Lab". `status.json` contains `{generatedAt}`.

- [ ] **Step 1: Failing tests:** exact title, description and canonical; JSON-LD parses as a `Dataset` with `dateModified` equal to `generatedAt`; "Are we in a recession?" and an answer sentence are in the first 100 words; `/og.png` is 1200 × 630 and differs between `live` and `yes`; sitemap and robots resolve; the changelog shows the November forecast.
- [ ] **Step 2:** Run, expect failure; implement; expect pass. Look at both share images. Commit `feat: method, changelog and search metadata`.

---

## Stage 3: running it

### Task 20: Scheduled updates

**Files:** Create `.github/workflows/{ci,update,freshness}.yml`, `scripts/check_fresh.py`. Test `tests/test_check_fresh.py`.

- `ci.yml`: on pull requests and pushes, run Python tests, site check, unit tests, build and Playwright.
- `update.yml`: crons `0 3 * * *` (full run) and `30,45 0 * * *`, `*/15 1-2 * * *` (with `--only-release-days`), plus manual start. One run at a time, `contents: write` only. Steps: run the pipeline, build and test the site, commit `data/` to `main` if changed, then fail the job if the exit code was 2 so GitHub emails Dave. Exit code 1 fails before any commit.
- `freshness.yml`: daily at 06:00 UTC, runs `check_fresh.py https://areweinarecession.au/status.json`; fails if over 36 hours old. Off until the repository variable `SITE_LIVE` is `true`.

**Interfaces (produces):** `is_fresh(status: dict, now: datetime, max_hours: int = 36) -> bool`

- [ ] **Step 1: Failing tests:** 35 hours is fresh, 37 is not, a missing or malformed `generatedAt` is not.
- [ ] **Step 2:** Implement; expect pass. Pin actions to commit hashes. Commit `feat: scheduled updates and alerts`.

### Task 21: Launch readiness

**Files:** Create `README.md`, `docs/LAUNCH.md`, `docs/HANDOVER.md`. Add `site/e2e/a11y.spec.ts`.

- [ ] **Step 1:** Add axe accessibility tests for `live`, `yes` and `warning` at phone and desktop sizes; fix failures.
- [ ] **Step 2:** Run Lighthouse on the built site in mobile mode; expect 90+ for performance and accessibility. Record the scores in `HANDOVER.md`.
- [ ] **Step 3:** Run the whole suite. Walk the design's "Done when" list and record the evidence for each line; list anything unmet.
- [ ] **Step 4:** Write `LAUNCH.md` with Dave's steps in order: register the domain, approve and create the GitHub repository, connect Cloudflare Pages (build command `npm --prefix site ci && npm --prefix site run build`, output `site/dist`), point the domain's nameservers at Cloudflare from the registrar and attach it, set `SITE_LIVE`, trigger one manual update, test a failure alert, add the site to Search Console. Include how to add an early warning once permission arrives, and the quarterly jobs: RBA forecasts and release dates.
- [ ] **Step 5:** Commit `docs: launch guide and handover`.

After Task 21, the pipeline in `~/.claude/CLAUDE.md` continues: smoke-tester, code-reviewer, ui-reviewer, then Dave tests it in a browser. Nothing is pushed or deployed without Dave's explicit go-ahead.
