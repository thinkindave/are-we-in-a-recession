# Are we in a recession? — project guide

> The standard change pipeline lives in `~/.claude/CLAUDE.md` and applies automatically.
> This file holds the **project-specific** bits the global agents read: stack, architecture rules, and smoke checks.

## Project overview
A self-updating public page answering "Is Australia in a recession?" with three YES/NO verdicts and one uncounted early warning. A Python pipeline fetches, checks and calculates, then writes JSON and CSV to `data/published/`; an Astro site reads those at build time. GitHub Actions runs the pipeline when Dave starts it on release days (no timers, his call, 17 Dec 2026) and commits accepted data; Cloudflare Workers (static files, `wrangler.jsonc`) builds and deploys `main`. Pytest settings live in `pytest.ini`: a `pyproject.toml` makes Cloudflare attempt a Python install and fail.

**Stack:** Python 3.9+ (standard library only; pytest for tests), Node 24, Astro, TypeScript strict, Vitest, Playwright, satori + resvg
**Design spec:** `docs/superpowers/specs/2026-12-15-are-we-in-a-recession-design.md`
**Plans:** `docs/superpowers/plans/`

**Python setup:** `python3 -m venv .venv && .venv/bin/python -m pip install pytest`
**Python tests:** `.venv/bin/python -m pytest`

## Architecture & standards
- Verdicts are only `YES` or `NO`. Early warnings are only `Warning` or `Quiet`. Early warnings never change the count, title or description.
- No combined answer: the three cards answer the question, directly under it, with the count and dates below (Dave, 16 Dec 2026). The page calls them "indicators".
- Site name "Are we in a recession?"; H1 "Is Australia in a recession?"; canonical URL `https://areweinarecession.au/`.
- Thresholds exist only in `config/measures.json` (Sahm, Sahm US reference, jobs, jobs US reference). Never hard-code them in `pipeline/` or `site/src`.
- No forecasts or projections anywhere: the page reports published figures only (Dave, 16 Dec 2026).
- Decide on published levels, never on rounded growth. Equal levels are not a fall.
- Never print "0.0%" or "−0.0%" for a real fall or rise; print "less than 0.1%".
- All calculation modules are pure: no network, clock or file access. Pass `now` in as an aware UTC `datetime`.
- No NAB, Melbourne Institute or aussielayoffs data anywhere in the repo, including inside the handoff zip. `Design/`, `Code/` and `.DS_Store` are gitignored.
- Light theme only. Colours come from the handoff's `tokens.css`, except jobs and hiring, which is plum `#6A5A8C` (Dave asked for a calmer colour). Red `#B4361F` means YES only; Warning uses `#A15C00`.
- Page JavaScript under 100 KB. Verdicts, charts and dates work with JavaScript off. Fonts (Inter, Newsreader) are self-hosted.
- If a figure doesn't match the plan, stop and report it. Never edit an expectation to match output.
- Python must run on 3.9 with the standard library only.

## Smoke checks
- Python tests: `.venv/bin/python -m pytest`
- Once `site/` exists: `npm --prefix site run check`
- Once `site/` exists: `npm --prefix site test`
- `grep -rnE "0\.75|0\.35" pipeline site/src --include=*.py --include=*.ts --include=*.astro` → expect no results

## Tracking
GitHub Issues via the `github-liaison` agent. Status labels: `status:todo`, `status:in-dev`, `status:in-review`, `status:po-review`; closed = done.
Repo: https://github.com/thinkindave/are-we-in-a-recession
Commits use the GitHub no-reply address (set in this repo's git config), never a personal email.
