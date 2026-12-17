# Launch guide

This is for Dave. The site went live at https://areweinarecession.au/ on 16 December 2026. Steps 1 to 6 are done; steps 7 and 8 are still to do. "Regular jobs" below is what you need from now on.

Do the steps in order. Each says what to click, what you should see, and what to do if you don't. I can't see your accounts or the live services, so where a screen might look different from what I describe, the step says **check this on screen**. Screens change names now and then; trust what you see over my wording.

---

## 1. Register the domain

You want `areweinarecession.au`, at VentraIP.

1. Go to the VentraIP website and search for `areweinarecession.au`.
2. `.au` names need an Australian connection: an ABN, an ACN or another Australian presence. Have yours ready. VentraIP will ask for it at checkout.
3. Buy it and finish the checkout.

What it should look like when it worked: the domain appears in your VentraIP account under your domains, and you get a confirmation email. (**check this on screen**: .au names can take a short while to be approved.)

If it says the name is taken or your details aren't accepted: stop and tell Claude. Don't buy a different name without checking, because the page, the canonical address and the share image all say `areweinarecession.au`.

## 2. Create the GitHub repository (done, 16 December 2026)

It's public at https://github.com/thinkindave/are-we-in-a-recession, under the MIT licence.

### Settings to change on GitHub after the first push

1. **Workflow permissions.** In the repository: Settings, then Actions, then General, then "Workflow permissions". Choose **Read and write permissions** and click Save. The daily update commits new data to `main`, and it can't without this.
2. **Don't require pull requests on main.** Settings, then Branches (or Rules). If there is a rule on `main` that requires a pull request, or blocks pushes, remove it or leave it switched off. The update job pushes straight to `main`.
3. **Failure emails.** Click your profile picture, then Settings, then Notifications, then "Actions" (or "System"). Make sure failed workflow runs are emailed to you. (**check this on screen**: GitHub renames these options from time to time.) This is how you'll hear if the data stops updating.

What it should look like when it worked: the three settings are saved, and the Actions tab loads without a warning that workflows are disabled. If Actions shows a button to enable workflows, click it.

## 3. Connect Cloudflare

Cloudflare now sets up new GitHub projects as Workers rather than Pages. `wrangler.jsonc` in the project tells it which folder to publish.

1. Sign in to Cloudflare and open Workers & Pages.
2. Click Create application, then From Git repository, then Continue with GitHub, and pick `are-we-in-a-recession`.
3. Fill in:
   - Project name: `are-we-in-a-recession` (it must match `wrangler.jsonc`)
   - Build command: `npm --prefix site ci && npm --prefix site run build`
   - Deploy command: `npx wrangler deploy` (the default)
4. No variables are needed. Deploy.

What it should look like when it worked: the build succeeds and you get an address ending in `.workers.dev`. Open it: you should see "Is Australia in a recession?" with the three verdicts. (That address is switched off once the real domain works.)

If the build fails: open the build log and copy the last 20 lines to Claude.

## 4. Point the domain at Cloudflare

1. In Cloudflare, open the project, then Domains, then Add Domain. Enter `areweinarecession.au` and continue. Cloudflare will tell you to add the domain to Cloudflare and will show you **two nameservers** (names like `something.ns.cloudflare.com`). Write both down.
2. In VentraIP, open the domain, find Nameservers (sometimes "DNS"), choose to use custom nameservers, and replace the existing ones with Cloudflare's two. Save.
3. Go back to Cloudflare and click "Check nameservers" (or wait).

What it should look like when it worked: in Cloudflare the domain shows as Active and the custom domain on the project shows "Active" with a padlock. This can take from a few minutes to a day. Then `https://areweinarecession.au/` opens the page.

If it still says pending after a day: check that the two nameservers at VentraIP match Cloudflare's exactly, with no spaces, and that VentraIP's own nameservers are gone. (**check this on screen**: .au domains sometimes need DNSSEC left off at the registrar while you switch.)

`https://www.areweinarecession.au/` won't work yet, because only the plain address is set up. If you want `www` to redirect to it, ask Claude.

## 5. Test the failure alert (before switching the daily checks on)

*Steps 5 and 6 are a record of the launch. The daily runs were removed on 17 December 2026.*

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

What it should look like when it worked: the run turns green after a few minutes. Open it and read the summary at the bottom: it says what the pipeline did. If new data arrived there is also a new commit from "github-actions[bot]" on `main`, and Cloudflare deploys it shortly after (the Cloudflare project shows a new deployment). If nothing had changed, it still finishes green and commits only a fresh timestamp.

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

### Run the update on release days

Nothing runs by itself. On each ABS release day, from about 11:35am Canberra time:

1. On GitHub: Actions, "Update data", Run workflow, branch `main`. Or ask Claude to run it.
2. Wait for it to turn green (two to three minutes), then a minute or so more for Cloudflare.
3. Open the site and check "Updated" shows today's date and the card shows the new month or quarter.

If the run is green but the month hasn't moved, the ABS file wasn't ready: run it again ten minutes later. If it's red, the old figures stay up; send the run's messages to Claude.

The dates are in `config/releases.json`. Each run also refreshes the job ads figure, so one monthly run on the labour force date keeps every card current.

### New ABS release dates

The page only knows about release dates written in `config/releases.json`. When a date is missing, the page falls back to an estimate, and the next update you run reminds you.

**How the reminders work:** for each of the three lists (labour force, GDP, job vacancies) the update checks the last date you have listed. When that date is 45 days away or less (or already past), it adds a reminder to the run page, as a yellow warning (on a Monday, UTC, the run goes red instead). You only see it when you run an update.

**Right now:** the last dates listed are 1 September 2027 for GDP, 1 July 2027 for job vacancies and 20 May 2027 for labour force. So the first reminder is for labour force, from **5 April 2027**.

Where to find the dates: the ABS release calendar on abs.gov.au (**check this on screen**): look up "Labour Force, Australia" (monthly), "Australian National Accounts: National Income, Expenditure and Product" (quarterly GDP) and "Job Vacancies, Australia". The ABS usually publishes the calendar a few months ahead. All releases are at 11:30am Canberra time.

**Worked example, through GitHub's website** (how the 2 June 2027 GDP date was added):

1. On GitHub open the repository, then the `config` folder, then `releases.json`.
2. Click the pencil icon (Edit this file).
3. Find the `gdp` list. Before, it ended like this:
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

What it should look like when it worked: the next "Update data" run goes green and the reminder stops. If the file has a typo (a missing comma is the usual one), the next update run goes red and nothing is published. Fix the file the same way. Labour entries work the same, with `period` the month the data covers (for example `"2027-05"`). Job vacancies work like GDP: the `period` is the last month of a quarter, but of the quarters ending in February, May, August or November (for example `"2027-05"`).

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

- **Overdue releases.** If a release such as the labour force figures doesn't arrive, the page itself says the data is delayed after three hours. No email is sent, so check the site after you run the update.
- **The page marks itself old without any job.** Each source has a "stale after" date written into the page, so even if everything stops, the page greys out old figures. With JavaScript turned off it can't do that.
- **If an update fails,** the last good data stays live. Nothing bad is published.
