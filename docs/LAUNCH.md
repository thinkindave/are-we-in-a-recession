# Launch guide

This is for Dave. Nothing here has been done yet: the site is built and tested on this computer only. It is not registered, pushed, deployed or live.

Do the steps in order. Each says what to click, what you should see, and what to do if you don't. I can't see your accounts or the live services, so where a screen might look different from what I describe, the step says **check this on screen**. Screens change names now and then; trust what you see over my wording.

---

## 1. Register the domain

You want `areweinarecession.au`, at VentraIP.

1. Go to the VentraIP website and search for `areweinarecession.au`.
2. `.au` names need an Australian connection: an ABN, an ACN or another Australian presence. Have yours ready. VentraIP will ask for it at checkout.
3. Buy it and finish the checkout.

What it should look like when it worked: the domain appears in your VentraIP account under your domains, and you get a confirmation email. (**check this on screen**: .au names can take a short while to be approved.)

If it says the name is taken or your details aren't accepted: stop and tell Claude. Don't buy a different name without checking, because the page, the canonical address and the share image all say `areweinarecession.au`.

## 2. Create the GitHub repository (needs your approval)

A **public** repository is recommended, because the design promises published code and data.

1. Decide to go ahead. Tell Claude "create the repository" (Claude will not do this without you saying so).
2. Choose a code licence. This is your decision; none has been chosen. Until you choose one, other people have no permission to reuse the code.
3. On github.com, create a new repository (public, no README, no licence file added by GitHub, since the project has its own files). Copy its address.
4. Tell Claude to push the project, or ask for the two commands. Nothing is pushed until you say so.

What it should look like when it worked: the repository page shows the project files, a `.github/workflows` folder, and an Actions tab with three workflows: one that tests the code, "Update data" and "Freshness check".

If you see an error about permissions or sign-in: sign in to GitHub in the terminal as it asks, then try again.

### Settings to change on GitHub after the first push

1. **Workflow permissions.** In the repository: Settings, then Actions, then General, then "Workflow permissions". Choose **Read and write permissions** and click Save. The daily update commits new data to `main`, and it can't without this.
2. **Don't require pull requests on main.** Settings, then Branches (or Rules). If there is a rule on `main` that requires a pull request, or blocks pushes, remove it or leave it switched off. The update job pushes straight to `main`.
3. **Failure emails.** Click your profile picture, then Settings, then Notifications, then "Actions" (or "System"). Make sure failed workflow runs are emailed to you. (**check this on screen**: GitHub renames these options from time to time.) This is how you'll hear if the data stops updating.

What it should look like when it worked: the three settings are saved, and the Actions tab loads without a warning that workflows are disabled. If Actions shows a button to enable workflows, click it.

## 3. Connect Cloudflare Pages

1. Sign in to Cloudflare (create a free account if you don't have one).
2. Go to Workers and Pages, then Create, then the **Pages** tab, then "Connect to Git". Allow Cloudflare to see the repository when GitHub asks. (**check this on screen**: Cloudflare sometimes shows Workers first; you want Pages.)
3. Pick the repository and click Begin setup.
4. Fill in:
   - Production branch: `main`
   - Framework preset: None
   - Build command: `npm --prefix site ci && npm --prefix site run build`
   - Build output directory: `site/dist`
5. Under Environment variables (Production), add `NODE_VERSION` with the value `24`. This is how Cloudflare is told to use Node 24.
6. Click Save and Deploy.

What it should look like when it worked: Cloudflare builds for a minute or two and shows a green "Success", with an address ending in `.pages.dev`. Open it: you should see "Is Australia in a recession?" with the three verdicts.

If the build fails: open the build log and read the last red lines. The usual causes are the Node version (check step 5 spelling, then Retry deployment) or a typo in the build command. Copy the last 20 lines of the log to Claude.

## 4. Point the domain at Cloudflare

1. In Cloudflare, open your Pages project, then Custom domains, then Set up a custom domain. Enter `areweinarecession.au` and continue. Cloudflare will tell you to add the domain to Cloudflare and will show you **two nameservers** (names like `something.ns.cloudflare.com`). Write both down.
2. In VentraIP, open the domain, find Nameservers (sometimes "DNS"), choose to use custom nameservers, and replace the existing ones with Cloudflare's two. Save.
3. Go back to Cloudflare and click "Check nameservers" (or wait).

What it should look like when it worked: in Cloudflare the domain shows as Active and the custom domain on the Pages project shows "Active" with a padlock. This can take from a few minutes to a day. Then `https://areweinarecession.au/` opens the page.

If it still says pending after a day: check that the two nameservers at VentraIP match Cloudflare's exactly, with no spaces, and that VentraIP's own nameservers are gone. (**check this on screen**: .au domains sometimes need DNSSEC left off at the registrar while you switch.)

`https://www.areweinarecession.au/` won't work yet, because only the plain address is set up. If you want `www` to redirect to it, ask Claude.

## 5. Test the failure alert (before switching the daily checks on)

Two things email you when something goes wrong: the "Update data" job (it goes red if the data can't be fetched or fails its checks) and the "Freshness check" (it goes red if the live page hasn't been refreshed for 36 hours). Test that an email really arrives.

The safe way, changing no code and no settings:

1. Do this **before** you set `SITE_LIVE` in step 6. On GitHub open the Actions tab, click "Freshness check" on the left, click "Run workflow", and run it on `main`.
2. A manual run always checks, whether or not the site is live. If the site isn't live yet, or the domain isn't answering, the check can't read `status.json` and the run turns **red**. That is the test.
3. Within a few minutes you should get an email from GitHub saying the run failed.

What it should look like when it worked: a red cross on the run, and the email. Undoing it needs nothing: the failed run is only a record.

This proves emails work for runs you start yourself. GitHub emails failures of the *scheduled* runs to whoever last changed the schedule in the workflow file, so the project must be pushed from your own GitHub account.

If the site is already live, so the check goes green: that proves the site is fresh, not that alerts work. In that case, to test alerts with no code change, open Actions, "Update data", Run workflow on `main`, and watch that it finishes green; then rely on the first genuine failure to prove the email, and check your notification settings in step 2 again.

If the run is red but no email arrives in 15 minutes: check your spam folder, then the GitHub notification settings from step 2. Fix that before going on, because this is the only way you'll hear about a problem.

## 6. Switch on the daily checks and run the first update

1. On GitHub: Settings, then Secrets and variables, then Actions, then the **Variables** tab, then New repository variable. Name `SITE_LIVE`, value `true`. Save. This turns on the daily freshness check at 06:00 UTC. Do it only once the site is really reachable at `https://areweinarecession.au/`.
2. Run one update by hand: Actions, "Update data", Run workflow, branch `main`.

What it should look like when it worked: the run turns green after a few minutes. Open it and read the summary at the bottom: it says what the pipeline did. If new data arrived there is also a new commit from "github-actions[bot]" on `main`, and Cloudflare deploys it shortly after (the Pages project shows a new deployment). If nothing had changed, it still finishes green and commits only a fresh timestamp.

If the run is red: open it and read the "Pipeline messages" in the summary. A red run means no bad data was published, so the live page is still showing the last good data. Send the messages to Claude.

If it fails on pushing to `main`: go back to the settings in step 2 (read and write permission, no pull-request rule).

## 7. Cloudflare Web Analytics (optional, no cookies)

1. In Cloudflare, open Web Analytics (under Analytics and Logs, **check this on screen**), then Add a site, and choose `areweinarecession.au`.
2. Choose the automatic option that switches it on from the Cloudflare dashboard, rather than pasting a script into the site's code. Save.

What it should look like when it worked: the dashboard starts counting visits within a day. The site sets no cookies and shows no cookie banner.

If it asks you to paste a snippet: don't. Tell Claude, because the site has a size limit on its JavaScript and a snippet needs adding properly.

## 8. Google Search Console

1. Go to Google Search Console and click Add property.
2. Choose "Domain" and enter `areweinarecession.au`. Google gives you a text record to add. Add it in Cloudflare (DNS, then Add record, type TXT, paste the value). Go back and click Verify.
3. Open Sitemaps in the left menu and submit `https://areweinarecession.au/sitemap.xml`.

What it should look like when it worked: the property verifies and the sitemap shows "Success", with one page found.

Ranking isn't guaranteed. A matching domain helps, but news sites hold this search today. Links from the Flat Out Futures essay and from people quoting the page will matter most. Don't expect to appear on the first page of results quickly.

If verification fails: wait ten minutes and retry; the record must be on the domain's DNS in Cloudflare, not at VentraIP.

---

## Regular jobs

### New ABS release dates

The page only knows about release dates written in `config/releases.json`. When a date is missing, the page falls back to an estimate, and the daily job reminds you by going red.

**How the reminders work:** for each of the three lists (labour force, GDP, job vacancies) the job checks the last date you have listed. When that date is 45 days away or less (or already past), it adds a reminder to the run. A reminder on its own turns the run red (and so emails you) **once a week, on Mondays (UTC)**; on other days the run stays green and shows only a yellow warning on the run page. Any other problem still turns the run red every day.

**The RBA forecast has a reminder too.** When the `published` month in `config/rba_forecast.json` is more than 3 months old, the run adds a reminder to update it (it behaves like the date reminders above). The statements come out in February, May, August and November, so a missed February statement is noticed in March, not April. **Right now** `published` is `2026-11`, so there is no RBA reminder today; it would start in March 2027 if the February statement has not been added by then.

**Right now:** the last dates listed are 3 March 2027 for GDP, 1 April 2027 for job vacancies and 20 May 2027 for labour force. So the reminders start on **17 January 2027** (GDP), **15 February 2027** (vacancies) and **5 April 2027** (labour force), and the emails then come on each Monday after that until you add the next date. That's expected.

Where to find the dates: the ABS release calendar on abs.gov.au (**check this on screen**): look up "Labour Force, Australia" (monthly), "Australian National Accounts: National Income, Expenditure and Product" (quarterly GDP) and "Job Vacancies, Australia". The ABS usually publishes the calendar a few months ahead. All releases are at 11:30am Canberra time.

**Worked example, through GitHub's website** (adding the next GDP date; here, pretend the ABS says the March 2027 quarter is released on 2 June 2027):

1. On GitHub open the repository, then the `config` folder, then `releases.json`.
2. Click the pencil icon (Edit this file).
3. Find the `gdp` list. It currently ends like this:
   ```
   "gdp": [
     {"date": "2027-03-03", "period": "2026-12"}
   ],
   ```
   Add a comma after the last entry and a new line, so it becomes:
   ```
   "gdp": [
     {"date": "2027-03-03", "period": "2026-12"},
     {"date": "2027-06-02", "period": "2027-03"}
   ],
   ```
   `date` is the release day. `period` is the **last month of the quarter the data covers**: the December 2026 quarter is `2026-12`, the March 2027 quarter is `2027-03`.
4. Click Commit changes, keep "Commit directly to the main branch", and click Commit.

What it should look like when it worked: the next "Update data" run goes green and the reminder emails stop. If the file has a typo (a missing comma is the usual one), the next update run goes red and nothing is published. Fix the file the same way. Labour entries work the same, with `period` the month the data covers (for example `"2027-05"`). Job vacancies work like GDP: the `period` is the last month of a quarter, but of the quarters ending in February, May, August or November (for example `"2027-05"`).

### After each quarterly RBA Statement on Monetary Policy

The RBA publishes this four times a year (February, May, August, November). It contains the unemployment forecast. Copy the new numbers into `config/rba_forecast.json`. If you are more than 3 months behind, the daily run reminds you (see "How the reminders work" above): a statement missed in February shows up in March.

**Worked example** (a new statement; the figures are made up):

1. Find the statement on rba.gov.au and its table of forecasts, the "unemployment rate" row (**check this on screen**). Note the June and December figures for each year.
2. On GitHub open `config/rba_forecast.json` and click the pencil icon. It looks like:
   ```
   {"published": "2026-11", "quarters": {"2026-06": 4.4, "2026-12": 4.7, "2027-06": 4.8, "2027-12": 4.9, "2028-06": 5.0, "2028-12": 5.1}}
   ```
3. Change `published` to the month of the new statement (for example `"2027-02"`), and update the values to the new table. Keep the same shape: quarter label, then the number with no quotes. Add the new far-end half-year when the table has one.
4. Commit directly to `main`.

What it should look like when it worked: the next update run is green and, a day later, the "how we got it" panels on the page show the new forecast. A typo makes the update run red and publishes nothing.

---

## Adding more early warnings later (NAB, Westpac-Melbourne Institute)

The design allows up to **three** early warnings in all: jobs and hiring plus business conditions (NAB) and consumer confidence (Westpac-Melbourne Institute). They would stay uncounted: they must never change the verdict count, title or description.

1. Get **written permission** from NAB and the Melbourne Institute first. No data from either is in the repository, and none must be added before permission arrives. Claude can draft both emails.
2. Then ask a developer or a new Claude session to add it. Give them `docs/HANDOVER.md`.

Places that currently assume exactly one warning, and need changing together:

- `site/src/lib/data.ts` rejects a verdicts file unless `warnings` has exactly one entry and it is `jobs-hiring`.
- The early warnings strip (`site/src/components/EarlyWarnings.astro`) prints the jobs record under every entry and uses one test id for all entries.
- The test that says each verdict is read out once only runs at desktop size.
- The record line in `site/src/lib/record.ts` has no test for "no catches".
- The panels list (`site/src/lib/panels.ts`, and `site/e2e/panels.spec.ts`) expects four panels, the last being jobs and hiring.
- The pipeline publishes one warning in `verdicts.json`, and the changelog logs warning changes for it.

Search the code for `jobs-hiring` to find the rest.

---

## Things to know

- **Overdue releases.** If a release such as the labour force figures doesn't arrive, the page itself says the data is delayed after three hours. The alert email, though, comes from the daily 03:00 UTC run, so it arrives the next day.
- **The page marks itself old without any job.** Each source has a "stale after" date written into the page, so even if everything stops, the page greys out old figures. With JavaScript turned off it can't do that; the daily freshness check emails you instead.
- **If an update fails,** the last good data stays live. Nothing bad is published.
