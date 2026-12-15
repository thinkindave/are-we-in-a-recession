"""Write the site's fixtures to site/fixtures/{live,yes,warning,disagree}.

`changelog-long` (kept by hand, with a long changelog.json) gets every other file from `live`.
`live` is the pipeline's output for tests/fixtures/2026-12-15 at 2026-12-15T06:00:00Z. The other three change
verdicts.json only; every other file is copied from `live`, so the fixtures cannot drift from the real shapes.
Run: .venv/bin/python scripts/make_fixtures.py
"""
import copy
import json
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from pipeline.publish import Inputs, build  # noqa: E402
from pipeline.sources import parse_abs, parse_indeed, parse_rba  # noqa: E402

RAW = ROOT / "tests" / "fixtures" / "2026-12-15"
OUT = ROOT / "site" / "fixtures"
NOW = datetime(2026, 12, 15, 6, 0, 0, tzinfo=timezone.utc)


def read(name):
    return (RAW / name).read_text(encoding="utf-8")


def live_files():
    config = {name: json.loads((ROOT / "tests" / "fixtures" / "2026-12-15" / "config" / (file + ".json")).read_text(encoding="utf-8"))
              for name, file in (("measures", "measures"), ("releases", "releases"),
                                 ("rbaForecast", "rba_forecast"), ("labels", "history_labels"))}
    inputs = Inputs(
        gdp=parse_abs(read("abs_gdp.csv"), "GPM"),
        gdp_per_person=parse_abs(read("abs_gdp.csv"), "GPM_PCA"),
        unemployment=parse_abs(read("abs_unemployment.csv"), "M13"),
        vacancies=parse_rba(read("rba_h5.csv"), "GLFOSVT"),
        labour_force=parse_rba(read("rba_h5.csv"), "GLFSLFSA"),
        job_ads=parse_indeed(read("indeed_au.csv")),
    )
    return build(inputs, NOW, config, None)


def by_id(items, key):
    return next(item for item in items if item["id"] == key)


def set_sahm_yes(verdicts):
    sahm = by_id(verdicts["verdicts"], "sahm")
    sahm.update(verdict="YES", reading=0.81, progress=1, rate=5.2)


def make_yes(verdicts):
    for key, reading in (("technical", -0.4), ("per-capita", -0.5)):
        item = by_id(verdicts["verdicts"], key)
        item.update(verdict="YES", reading=reading, falls=2, progress=1)
    set_sahm_yes(verdicts)
    verdicts["yesCount"] = 3


def make_disagree(verdicts):
    set_sahm_yes(verdicts)
    verdicts["yesCount"] = 1


def make_warning(verdicts):
    jobs = by_id(verdicts["warnings"], "jobs-hiring")
    jobs.update(state="Warning", reading=0.41, adsLeg=0.41, unemploymentLeg=0.6, adsYearChange=-12.4)
    verdicts["yesCount"] = 0


def dump(data):
    return json.dumps(data, indent=1) + "\n"


def main():
    files = live_files()
    live = json.loads(files["verdicts.json"])
    variants = {"live": None, "yes": make_yes, "warning": make_warning, "disagree": make_disagree}
    for name, change in variants.items():
        folder = OUT / name
        if folder.exists():
            shutil.rmtree(folder)
        folder.mkdir(parents=True)
        for filename, text in files.items():
            if filename in ("verdicts.json", "history.json"):
                continue
            (folder / filename).write_text(text, encoding="utf-8")
        verdicts = copy.deepcopy(live)
        if change:
            change(verdicts)
        (folder / "verdicts.json").write_text(files["verdicts.json"] if not change else dump(verdicts),
                                              encoding="utf-8")
        (folder / "history.json").write_text(files["history.json"], encoding="utf-8")
    long_log = OUT / "changelog-long"
    if long_log.exists():
        for filename in files:
            if filename != "changelog.json":
                (long_log / filename).write_text(files[filename], encoding="utf-8")
    print("wrote", ", ".join(variants), "to", OUT)


if __name__ == "__main__":
    main()
