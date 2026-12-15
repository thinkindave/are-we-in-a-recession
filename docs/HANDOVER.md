# Handover (for the next Claude session)

Read this first. It is the re-entry point; do not carry old session history.

## Current state

- Branch `feat/launch`, worked in place. Everything in the build plan (Tasks 1 to 21) is built and committed locally. **Nothing is pushed, no repository exists, nothing is deployed, the domain is not registered.** Dave has not yet been asked to approve or test it in a browser.
- What is left of the pipeline in `~/.claude/CLAUDE.md`: smoke-tester, code-reviewer (Opus), ui-reviewer, Dave's browser test, then `finishing-a-development-branch` (local merge only). Pushing needs a separate explicit instruction.
- The owner's steps are in `docs/LAUNCH.md`. Overview in `README.md`.
- Data in `data/published/` was generated on 15 Dec 2026 (all three verdicts NO, jobs and hiring early warning Quiet). The labour force release on 17 Dec 2026 will be the first real change.

## How to verify

```
.venv/bin/python -m pytest                       # 239 tests
npm --prefix site test                           # Vitest, 174 tests
npm --prefix site run check                      # astro check, 0 errors
npm --prefix site run e2e                        # Playwright, 245 pass, 19 skipped by design
grep -rnE "0\.75|0\.35" pipeline site/src --include='*.py' --include='*.ts' --include='*.astro'   # no results
```

Playwright builds each fixture in `site/fixtures/` (live, yes, warning, disagree) on its own port and runs every spec at a fixed clock (`site/e2e/fixtures.ts`). It uses fixtures, not `data/published`, so real data changes cannot break it.

## Lighthouse (run 16 Dec 2026)

Lighthouse 13.8.0 through `npx`, no new dependency. Mobile form factor and default mobile throttling, Playwright's Chromium (Chrome for Testing), against `npm --prefix site run build` of the live data in `data/published`, served by `site/scripts/serve.mjs`.

| Category | Score |
| --- | --- |
| Performance | 100 |
| Accessibility | 100 |
| Best practices | 100 |
| SEO | 100 |

First and largest contentful paint 1.1 s, total blocking time 0 ms, cumulative layout shift 0, speed index 1.1 s, total transfer 203 KiB. The local server doesn't compress, so Cloudflare will send fewer bytes. Real-world scores on Cloudflare are unmeasured: rerun Lighthouse against the live address after launch.

## Done when (design section 10)

| Line | Evidence | Status |
| --- | --- | --- |
| Saved 15 Dec inputs give GDP +0.3%, 0 falls; per-capita -0.008%, 1 fall; Sahm 0.60; jobs and hiring 0.01; forecast 4.9% (4.7-5.1%) | `tests/test_gdp.py:26-27` (GDP +0.3, 0 falls; per-capita -0.008, 1 fall), `tests/test_sahm.py` (18/30 = 0.60), `tests/test_jobs.py:53` (combined 0.01), `tests/test_forecast.py:34` (4.9, 4.7, 5.1); published values in `data/published/verdicts.json` | Met |
| Tests cover readings on a threshold, flat quarters, tiny falls, missing quarters, revised data | `test_sahm.py::test_reaches_is_inclusive_at_threshold`, `test_gdp.py` (flat is not a fall), `test_checks.py::test_missing_middle_month`, `test_checks.py::test_revised_past_value_ok`, `test_changelog.py` revisions, `site/tests/bars.test.ts` (tiny falls) | Met |
| Three verdicts and dates in the HTML, readable with JavaScript off | `site/e2e/top.spec.ts` "headline, count, verdicts, early warning and data dates are in the page" (runs with `javaScriptEnabled: false`) and `panels.spec.ts` no-JS block | Met |
| At 390 x 844 the verdicts and early warning show without scrolling | `top.spec.ts` "at 390 x 844 the early warning row is above the fold, with the release banner in place" | Met |
| YES, stale, release-day, disagreement and Warning states render from test data | fixtures `yes`, `warning`, `disagree`, `live`; `top.spec.ts` (yes cards, warning, disagreement), `live.spec.ts` banner and stale tests | Met |
| With the scheduled job off, the page still marks itself stale | `live.spec.ts` "every card is stale with no rebuild, and the verdict words stay", "only the data past its stale time greys out" | Met in a browser test with a fake clock. Not proven on the real site |
| A bad download leaves the last good page live and sends an alert | Leaves last good data: `tests/test_run.py::test_failed_check_falls_back`, `test_build_failure_changes_nothing`, `test_abs_down_uses_rba`; alert logic: `tests/test_update_decision.py`, `tests/test_check_fresh.py`; the workflow ends in a failed job | Met in tests. The email itself needs a real GitHub run (see below) |
| Every panel has its chart, rule, formula, record, sources and a working CSV | `site/e2e/panels.spec.ts` (all five parts per panel, "each CSV link downloads a file with the expected header") | Met |
| Lighthouse mobile 90+ for performance and accessibility, with WCAG AA contrast | Scores above; `site/tests/contrast.test.ts`; `site/e2e/a11y.spec.ts` (axe, WCAG 2.1 A and AA, zero violations, live/yes/warning, 390 and 1440, panels closed and open) | Met locally |

Anything unmet: none of the lines is failed. The three "met locally" lines above only prove the page; they need a real run (below). The page-JavaScript limit (under 100 KB) is checked by `live.spec.ts` ("the page's JavaScript, inline included, is under 100 KB"); the built bundle is about 8 KB.

Accessibility: axe passed on the first run with no component changes and no rules switched off. The test was shown to bite (injected image without alt text and low-contrast text were both caught).

## What only a real GitHub or Cloudflare run can prove

- That the "Update data" workflow runs on schedule, pushes to `main` with the workflow permissions set, and that the pinned action versions resolve.
- That a failed run really emails the owner (depends on his GitHub notification settings), for both "Update data" and "Freshness check".
- That the Cloudflare build works with `npm --prefix site ci && npm --prefix site run build`, output `site/dist`, `NODE_VERSION=24`.
- That `status.json` is reachable at the live address for the freshness check, and `sitemap.xml` is accepted by Search Console.
- Real-world Lighthouse and WCAG results on the live site; the cron timing around 11:30am Canberra time on release days.
- Release-day polling (00:30 to 02:45 UTC) has only been unit-tested, never run against real releases. The first real one is 17 Dec 2026, 11:30am AEDT.

## Key decisions and why

- Thresholds only in `config/measures.json`; decisions use levels, never rounded growth. Verdicts are YES or NO only; early warnings Warning or Quiet, never counted.
- Falls need two in a row: `FALLS_NEEDED = 2` is a definition, not a threshold.
- No next release date listed: `nextRelease` is null and `staleAfter` is estimated (next period's month end + 25 days for labour, + 65 for GDP and vacancies, plus 7). No forecast is logged in that case (it couldn't be shown to be made beforehand).
- `history.json` holds the three verdict measures only; jobs-hiring is not in it because its scores move with each refit. Warning changes are still logged as `warning` entries.
- A verdict that flips without a new period is logged as `revision`, not `verdict`.
- Whole-folder swap of `data/` when installing a run, because ordered moves would duplicate changelog entries on a retry.
- Overdue alerts arrive at the next day's 03:00 UTC run; the page itself says "delayed" after three hours. No extra cron.
- Red means YES only: falls in charts use the data blue, the delayed banner is amber, the early-warning meter fills grey (Quiet) or amber (Warning).
- Tiny falls are labelled "down less than 0.1%". Phones show a shorter release banner.
- The hero has one direct answer sentence; "it depends" is banned from the page.
- Sources are described as the ABS with the RBA copy as fallback, without a provider field in the pipeline.
- Playwright tests read `site/fixtures/`, not `data/published`.
- Code licence not chosen: a decision for Dave.

## Deferred minors

- `periods.py` month names depend on locale.
- `parse_abs` silently overwrites if a file holds one item under several dimensions.
- `test_missing_month_leaves_no_entry` is a weak test of the 12-previous-sums rule.
- RBA path untested when the latest month is the 2nd or 3rd of its quarter (correct by reading).
- Run: held files are parsed but not re-checked against limits; an ABS file could be accepted while older than a newer held RBA file; a corrupt published JSON gives exit 1 until fixed by hand; `_recover` is outside its try; no test for `best_held` ignoring a bad saved H5 unemployment series.
- Charts: duplicate ids if two charts share a title; an old tiny fall on the first bar could overlap the y-axis labels; a comment in `bars.test.ts` about its width factor is wrong; NaN values unhandled (`loadSite` blocks them).
- Early warnings strip prints the jobs record under every entry and uses one test id per entry; the "read out once" test runs only at desktop size; `recordLine` has no no-catches test. All matter when a second warning is added.
- With JavaScript off the page cannot mark itself stale; the daily freshness check covers it.
- Task 5 carry-forward (latest labour release after the last ads date) is covered by `tests/test_publish.py::test_carry_forward`.

## Known calendar facts

- GDP after 3 March 2027 isn't in `config/releases.json`, so reminders (exit code 2) start on 17 January 2027 until the date is added; on their own they turn the daily run red only on Mondays (UTC), and job vacancies and labour force have the same reminders from 15 February and 5 April 2027. Explained in `docs/LAUNCH.md`.
- Labour force dates are listed to 20 May 2027; vacancies to 1 April 2027.
- `config/rba_forecast.json` needs updating after each quarterly RBA Statement on Monetary Policy.

## Rules that bind future work

- Never commit or push without explicit instruction; local merge only after Dave's browser confirmation.
- Never edit an expectation to match output; report the mismatch.
- No NAB, Melbourne Institute or aussielayoffs data anywhere. Three early warnings at most, uncounted.
- Python 3.9, standard library only. Page JavaScript under 100 KB. Light theme only.
