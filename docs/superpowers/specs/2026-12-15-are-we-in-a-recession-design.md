# Are we in a recession? Build design

15 December 2026. Status: **approved by Dave, 15 December 2026**.

This builds on two existing documents and overrides them where they differ:

- **Website spec:** `Code/Are we in a recession Australia website spec.md`
- **Design handoff:** `Design/recession-site-handoff.zip` (look, tokens, prototype code and data)

Items marked **[my call]** are Claude's choices, not Dave's. Change any of them.

## 0. Changes after Dave's browser test, 16 December 2026

These override anything below that differs.

- **No header bar.** No site name or Method link at the top.
- **No forecasts anywhere.** Our forecast and the what-if paths are gone from the page, the data and the changelog. The page reports published figures only.
- **Release dates** live in a "What's next" list directly above "What changed". The strip at the top appears only once a release is out and our numbers are behind it.
- **The answer sentence** ("No, not on any of...") is gone. The count line stays.
- **The cards come straight after the question** (after launch). The count, the closest line and the dates sit below them. There is still no combined answer: readers see the three verdicts and decide. Dave tried a headline YES or NO with a two-of-three rule and dropped it. The page says "indicators", not "measures".
- **Charts** fill the column at every width, with the rule beneath. Desktop shows ten years of GDP, Sahm since 2000 and five years of jobs and hiring. Tablets show six years of GDP. Phones show the recent part of each. **[my call]**
- **Early warnings** is its own section on white, with a heading as large as the page's other sections.
- **Jobs and hiring** credits the Michez rule and says the 0.35 line is our best guess. Its colour is a muted plum, `#6A5A8C`, which differs from the handoff. **[my call]**

## 1. Intent

Someone types "are we in a recession" or "is Australia in a recession" into Google. They should land here and have a straight answer within seconds, not a podcast that says "it depends".

**Goals**

- A YES or NO for each measure, from a fixed public rule, readable without scrolling on a phone.
- Every number is correct, dated and reproducible.
- The page is easy for search engines and link previews to read and quote.
- It keeps itself up to date, and says so plainly when it can't.

**Non-goals for launch:** one blended verdict, forecasts presented as verdicts, commentary, other countries, accounts, newsletters.

**What would make it a failure even if it works**

- A YES that an informed critic can easily discredit.
- An old verdict that looks current.
- So many indicators that the page becomes "it depends" again.

## 2. Decisions Dave has made

| Decision | Detail |
| --- | --- |
| Three verdicts | Technical recession, per-capita recession, Sahm indicator |
| Jobs and hiring | An uncounted early warning, not a verdict |
| More early warnings | Business conditions (NAB) and consumer confidence (Westpac–Melbourne Institute) are added once written permission exists. Three early warnings at most |
| Domain | `areweinarecession.au` |

Site name: "Are we in a recession?". Page headline: "Is Australia in a recession?". **[my call]**

## 3. Corrections to the spec and design

Found by recomputing from the source data on 15 December 2026.

| Was | Now | Why |
| --- | --- | --- |
| Per-capita: 0 of 2 falls | **1 of 2 falls** | ABS output per person went from $25,666 to $25,664, a fall of 0.008%. The spec's own rule uses unrounded values |
| "Output per person was flat" | "Output per person slipped by less than 0.1% in the September quarter." | Same |
| "GDP has grown every quarter since" 2020 | "Last time: March and June quarters 2020." | GDP fell 1.6% in the September quarter 2021 |
| Jobs and hiring at 0.35 caught 2008–09 | "Can't be tested" | The ABS has no vacancy data between May 2008 and November 2009 |
| US 0.50 Sahm line crossed 12 times | **13 times**, including October 2026 | A rounding error in the prototype missed a reading of exactly 0.50 in one month |
| Indeed licence unknown | Resolved: CC BY 4.0, credit required | Stated in Indeed Hiring Lab's own repository |
| Per-capita history missing | Resolved: quarterly from September 1973 | ABS Data API |

Anything that says "three" or "four" verdicts, or "0 of 4", follows section 2.

## 4. What the visitor sees

Phone, above the fold at 390 × 844:

```
Are we in a recession?                 Method
New jobs data Thu 17 Dec, 11:30am AEDT.
---------------------------------------------
Is Australia in a recession?
0 of 3 measures say yes.
Updated 15 Dec 2026

[Technical recession]   NO   0 of 2 falls needed
[Per-capita recession]  NO   1 of 2 falls needed
[Sahm indicator]        NO   0.60 of the 0.75 needed

EARLY WARNING (not counted)
[Jobs and hiring]       Quiet   0.01 of 0.35
```

Page order:

1. **Header, release banner, headline, count and data dates.**
2. **Three verdict cards.** Three across on desktop, stacked on tablet, compact rows on phone (`Mobile.dc.html`).
3. **Early warnings strip.** Visually quieter: a white card with a thin outline, the measure's colour as a small chip rather than a filled header, and no giant serif word. It shows "Warning" or "Quiet", a meter, and one line of track record. It works with one, two or three entries. **[my call]**
4. **One panel per measure**, closed by default: chart, rule, formula, track record, sources, CSV download.
5. **Method, update schedule and changelog.**
6. **Footer:** last updated, Flat Out Futures, "Not financial advice", data credits.

**Wording rules**

- Verdicts are only YES or NO. Early warnings are only Warning or Quiet.
- The count line is "N of 3 measures say yes." One sentence beneath it names the closest measure.
- If verdicts disagree, use the design's sentence: "The measures disagree, and this page doesn't pick between them."
- Early warnings never change the count, title or search description.
- "Closest" compares reading ÷ trigger. For the two GDP measures it is falls ÷ 2. Today that is Sahm (80%), then per-capita (50%). **[my call]**

**Look:** follow the handoff's tokens and layouts. Red (`#B4361F`) is for YES only. Warning uses the amber `#A15C00`. **[my call]**

**Light theme only at launch. [my call]** The spec asks for dark too, but the approved design has no dark version. Colours will be CSS variables, so it can be added later.

## 5. Rules and calculations

### Verdicts

| Measure | Input | YES when | 15 Dec 2026 |
| --- | --- | --- | --- |
| Technical | ABS real GDP, seasonally adjusted, chain volume | Latest two quarters both fell | +0.3%, 0 of 2, NO |
| Per-capita | ABS real GDP per person, same basis | Latest two quarters both fell | −0.008%, 1 of 2, NO |
| Sahm | ABS unemployment rate, seasonally adjusted, rounded to one decimal | Three-month average is at least 0.75 above its lowest three-month average of the previous 12 months | 0.60, NO |

- Decide on the levels the ABS publishes, never on rounded growth rates. Equal levels are not a fall.
- A small negative that rounds to 0.0 is displayed as "less than 0.1% fall", never "0.0%" or "−0.0%".
- The unemployment rate is rounded to one decimal first, because that is the official headline figure and what the RBA publishes. **[my call]** (Unrounded gives 0.597, the same verdict.)
- Do Sahm arithmetic in whole tenths of a point so a reading exactly on a line counts as reaching it.
- "Falls needed" counts consecutive falls ending in the latest quarter, capped at 2.

### Early warning: jobs and hiring

As the spec's three steps, with these changes:

- Every "past year" window means 12 calendar months, not a number of rows. No reading is produced unless at least three quarterly values are in the window.
- On the daily chart, an unemployment reading counts from its release date, not from the month it describes. The prototype used the month end, which gave the chart knowledge it didn't have. For months without a recorded release date, use 20 days after month end. **[my call]**
- Warning when the combined score is at least 0.35. This lives in one config value.
- 15 December 2026: unemployment leg 0.60, job-ads leg 0.01, combined 0.01, Quiet.

Track record to print, using quarterly vacancies since 1979:

| Period | What happened | Highest score | At 0.35 |
| --- | --- | --- | --- |
| 1982 | Recession | 0.26 | Missed |
| 1990–91 | Recession | 0.46 | Caught |
| 2008–09 | GFC slowdown | No data | Can't be tested |
| 2020 | Recession | 0.71 | Caught |
| 2024 | No recession | 0.50 | False alarm |

### Forecast and what-if paths

As the spec. These appear only in the Sahm panel, dashed and labelled. The forecast for November, made on 15 December 2026, is 4.9% (4.7–5.1%). It is the first changelog entry, with its result added after the 17 December release. November needs 5.2% to reach 0.75.

**RBA path rule (changed 16 December after code review).** The RBA path takes the RBA's quarterly average rate for each quarter and spreads it over the months of that quarter that have no data yet. If the quarter now in progress has fewer than two months left without data (the latest month is the second of its quarter), those months hold the latest actual rate and the RBA's path starts the following quarter. With two or three months left the path starts at the next month as before. The path stops at the last quarter in the RBA's file; it is not extended by repeating the last value, so it may be shorter than the other paths, or empty. The forecast the page shows is the one logged in the changelog, when there is one.

### Track records

Sahm history comes from the data, not typed text:

- **0.75 crossings:** April 1982, July 1990, June 2001, February 2009, May 2020.
- **0.50 crossings:** February 1982, November 1986, April 1987, May 1990, April 2001, January 2009, June 2013, August 2013, January 2014, November 2014, May 2020, July 2024, October 2026.

Labels such as "Recession" or "No recession" live in a small hand-kept file. Every history is labelled "on today's revised data".

## 6. Data

| Data | Primary source | Fallback |
| --- | --- | --- |
| Unemployment rate | ABS Data API, `LF/M13.3.1599.20.AUS.M` | RBA table H5, `GLFSURSA` |
| Real GDP | ABS Data API, `ANA_AGG`, M1 / GPM / 20 | RBA table H1, `GGDPCVGDP` |
| GDP per person | ABS Data API, `ANA_AGG`, M1 / GPM_PCA / 20 | None: keep the last good value |
| Vacancies, labour force | RBA table H5, `GLFOSVT`, `GLFSLFSA` | None |
| Daily job ads | Indeed Hiring Lab, `AU/aggregate_job_postings_AU.csv`, total postings | None |
| RBA forecasts, release dates | Hand-kept files in the repo | None |

All sources responded on 15 December 2026, and the ABS and RBA unemployment histories matched in every month at one decimal.

**Left out at launch [my call]:** the layoffs list, because aussielayoffs.com has given no reuse permission. The jobs chart drops its columns and the footer drops the credit. The list must not be committed to a public repository. NAB and Melbourne Institute data is also not downloaded or published until permission is in writing, even though the RBA site shows it.

## 7. Approaches considered

1. **Static page rebuilt by a scheduled job (chosen).** Fast, close to free, readable by search engines, and the last good page survives a failure. Updates arrive minutes after a release rather than instantly.
2. **Live server and database.** Near-instant, but more to pay for and maintain for data that changes weekly at most.
3. **Data fetched in the visitor's browser.** No update job, but slow to answer, weak for search, and dependent on the ABS and RBA sites on every visit.

Claude recommended the first, matching the spec, and offered Dave the chance to choose otherwise.

## 8. How it is built

```
ABS / RBA / Indeed -> fetch -> check -> calculate -> data files -> Astro build -> Cloudflare Pages
                                 | fails
                                 v
                     keep last good data, email alert
```

- **Pipeline:** Python. One module per job: fetching, checking, each measure, changelog, output. Calculations are pure functions with no network access.
- **Output:** `verdicts.json`, `changelog.json` and one CSV per chart. All are committed to the repo, so every published number has a history.
- **Page:** Astro. Verdicts and charts are in the HTML and work with JavaScript off. Scripts only add chart tooltips, the timed banner and the stale check. Fonts are self-hosted.
- **Schedule (replaced 17 Dec 2026: Dave starts "Update data" himself on release days; no timers and no daily freshness check):** GitHub Actions, daily at 03:00 UTC, plus every 15 minutes from 00:30 to 03:00 UTC on release days. That window covers 11:30am Canberra time with and without daylight saving.
- **Release promise:** GitHub's scheduler can run late, so the banner says "updates soon after", not "within an hour". **[my call]**
- **Publishing:** a run deploys only if checks and tests pass.

**Data checks.** Reject a source if expected columns or series are missing, dates go backwards or have unexpected gaps, values are outside plausible limits, or history shrinks. A revision to old figures is allowed and logged.

**Staleness must not depend on the job.** If the job dies, it can't mark its own page as old. So each source's "stale after" date (expected update plus 7 days) is written into the page, and a small script shows the stale state once that date passes. A separate daily check emails Dave if the live site hasn't been refreshed for 36 hours.

**Release banner.** Uses release times written into the page:

- Before: says when data is due.
- After release, before new data is live: "November jobs data is out. Recalculating…"
- After three hours without an update: the design's "couldn't process" wording.

**Changelog.** Records verdict changes, early warning changes, changes caused by revisions, and each forecast with its result. Entries are only ever added. It is a section of the page, not a separate page.

## 9. Being found

- Title: "Is Australia in a recession? 3 measures, updated 15 Dec 2026".
- The description and first sentence are generated from the verdicts, e.g. "No on all three measures as of 15 Dec 2026…".
- Structured data for the dataset, a sitemap, one canonical address, and a share image showing the three verdicts, all regenerated on each build.
- "Are we in a recession?" appears as the site name and in the opening text, so both phrasings are covered.
- Cookie-free analytics (Cloudflare Web Analytics). **[my call]**
- Register with Google Search Console at launch.

**Expectation:** a matching domain does not guarantee ranking, and news sites hold this search today. Links from the Flat Out Futures essay and from people quoting the page will matter most.

## 10. Done when

- [ ] With the saved 15 December inputs, the pipeline outputs: GDP +0.3%, 0 falls; per-capita −0.008%, 1 fall; Sahm 0.60; jobs and hiring 0.01; November forecast 4.9% (4.7–5.1%).
- [ ] Tests cover readings exactly on a threshold, flat quarters, tiny falls, missing quarters and revised data.
- [ ] The three verdicts and their dates are in the HTML and readable with JavaScript off.
- [ ] On a 390 × 844 phone, the three verdicts and the early warning show without scrolling.
- [ ] YES, stale, release-day, disagreement and Warning states all render from test data.
- [ ] With the scheduled job switched off, the page still marks itself stale.
- [ ] A bad download leaves the last good page live and sends an alert.
- [ ] Every panel has its chart, rule, formula, record, sources and a working CSV.
- [ ] Lighthouse mobile scores are 90+ for performance and accessibility, with WCAG AA contrast.

## 11. What Dave needs to do

None of this blocks starting the build.

1. Register `areweinarecession.au`.
2. Have or create a Cloudflare account, and connect it to the repository when the site is ready to go live.
3. Approve creating the GitHub repository. A public one is recommended, because the spec promises published code.
4. Ask NAB and the Melbourne Institute for written permission. Claude can draft both emails.

## 12. Left to the builder

File layout, chart drawing method, share-image tool, test framework, exact tablet breakpoints, and the plausible limits for each data check.
