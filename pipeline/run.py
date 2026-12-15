"""Download, check and publish. Run daily: python3 -m pipeline.run [--raw DIR] [--now ISO] [--only-release-days]

Exit codes: 0 fine, 2 published but needs attention (reasons on stderr), 1 nothing published.
A bad download never replaces good data: every file is checked, and files are written only after
build() succeeds.
"""
import argparse
import csv
import json
import os
import shutil
import sys
import tempfile
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Dict, List, Optional

from pipeline import checks, releases
from pipeline.periods import month_key, parse_month
from pipeline.publish import Inputs, build
from pipeline.sources import parse_abs, parse_indeed, parse_rba

REPO_ROOT = Path(__file__).resolve().parent.parent
TEMP_PREFIX = ".data-tmp-"
USER_AGENT = "recession-data-updater/1.0"
TIMEOUT = 40
TRIES = 3
PAUSE = 2.0

_ABS = "https://data.api.abs.gov.au/rest/data/"
_RBA = "https://www.rba.gov.au/statistics/tables/csv/"
_SDMX = {"Accept": "application/vnd.sdmx.data+csv;labels=both"}

# file name -> (url, headers)
SOURCES = {
    "abs_gdp.csv": (_ABS + "ABS,ANA_AGG/M1.GPM+GPM_PCA.20.AUS.Q?startPeriod=1973-Q3", _SDMX),
    "abs_unemployment.csv": (_ABS + "ABS,LF/M13.3.1599.20.AUS.M?startPeriod=1978-02", _SDMX),
    "rba_h5.csv": (_RBA + "h5-data.csv", {}),
    "rba_h1.csv": (_RBA + "h1-data.csv", {}),
    "indeed_au.csv": ("https://raw.githubusercontent.com/hiring-lab/job_postings_tracker/master/AU/"
                      "aggregate_job_postings_AU.csv", {}),
}

REMINDER = "reminder: "  # starts every calendar reminder on stderr; scripts/update_decision.py relies on it

RBA_STALE_MONTHS = 3  # remind when the RBA forecast file is older than this: a missed February statement is noticed in March

GDP_START = parse_month("1973-Q3")  # where the ABS series starts; RBA H1 runs back to 1959 at values below the limits


def _from(start: int, series: dict) -> dict:
    return {k: v for k, v in series.items() if k >= start}


# file name -> series name -> parser of the file text
PARSERS = {
    "abs_gdp.csv": {"gdp": lambda t: parse_abs(t, "GPM"), "gdp_per_person": lambda t: parse_abs(t, "GPM_PCA")},
    "rba_h1.csv": {"gdp": lambda t: _from(GDP_START, parse_rba(t, "GGDPCVGDP"))},
    "abs_unemployment.csv": {"unemployment": lambda t: parse_abs(t, "M13")},
    "rba_h5.csv": {"unemployment": lambda t: parse_rba(t, "GLFSURSA"),
                   "vacancies": lambda t: parse_rba(t, "GLFOSVT"),
                   "labour_force": lambda t: parse_rba(t, "GLFSLFSA")},
    "indeed_au.csv": {"job_ads": parse_indeed},
}

# series name -> files that can hold it, in order of preference
HOLDERS = {"gdp": ["abs_gdp.csv", "rba_h1.csv"], "unemployment": ["abs_unemployment.csv", "rba_h5.csv"]}

CONFIG_FILES = (("measures", "measures"), ("releases", "releases"),
                ("rbaForecast", "rba_forecast"), ("labels", "history_labels"))


def http_get(url: str, headers: Dict[str, str], pause: float = PAUSE) -> str:
    request_headers = dict(headers)
    request_headers["User-Agent"] = USER_AGENT
    last = None  # type: Optional[Exception]
    for attempt in range(TRIES):
        if attempt:
            time.sleep(pause)
        try:
            request = urllib.request.Request(url, headers=request_headers)
            with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
                return response.read().decode("utf-8")
        except Exception as error:  # network, HTTP and decode errors all count as a failed try
            last = error
    raise last  # type: ignore[misc]


def _utc(text: str) -> datetime:
    moment = datetime.fromisoformat(text.replace("Z", "+00:00"))
    return moment.replace(tzinfo=timezone.utc) if moment.tzinfo is None else moment


def _read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


class _Run:
    def __init__(self, fetch: Callable[[str, Dict[str, str]], str], raw: Optional[Path], held_dir: Path):
        self.fetch = fetch
        self.raw = raw
        self.held_dir = held_dir
        self.failures = {}  # type: Dict[str, List[str]]
        self.saved = {}  # type: Dict[str, str]
        self._text = {}  # type: Dict[str, Optional[str]]
        self._accepted = {}  # type: Dict[tuple, Optional[dict]]

    def fail(self, name: str, reason: str) -> None:
        self.failures.setdefault(name, []).append(reason)

    def fresh_text(self, name: str) -> Optional[str]:
        if name not in self._text:
            try:
                if self.raw is not None:
                    text = (self.raw / name).read_text(encoding="utf-8")
                else:
                    url, headers = SOURCES[name]
                    text = self.fetch(url, dict(headers))
                if not isinstance(text, str):
                    raise TypeError("response was not text")
                self._text[name] = text
            except Exception as error:
                self._text[name] = None
                self.fail(name, "could not read: %s: %s" % (type(error).__name__, error))
        return self._text[name]

    def held(self, name: str, series: str) -> Optional[dict]:
        path = self.held_dir / name
        try:
            return PARSERS[name][series](path.read_text(encoding="utf-8")) if path.exists() else None
        except Exception:
            return None

    def best_held(self, series: str) -> Optional[dict]:
        found = []
        for name in HOLDERS[series]:
            data = self.held(name, series)
            # an RBA file is saved for its vacancies, so its unemployment may never have been checked
            if data and name == "rba_h5.csv" and checks.check(series, data, None):
                data = None
            if data:
                found.append(data)
        return max(found, key=lambda s: max(s)) if found else None

    def accept(self, name: str, wanted: List[str], vs_best: tuple = (), save: bool = True) -> Optional[dict]:
        """Return {series: data} if every wanted series passes its checks, else None. Remembers the
        file to be saved on success unless save is False. vs_best names the series whose old value is the best held file."""
        key = (name, tuple(wanted), save)
        if key in self._accepted:
            return self._accepted[key]
        result = None
        text = self.fresh_text(name)
        if text is not None:
            try:
                parsed = {s: PARSERS[name][s](text) for s in wanted}
                problems = []  # type: List[str]
                for series, data in parsed.items():
                    old = self.best_held(series) if series in vs_best else self.held(name, series)
                    problems += checks.check(series, data, old)
                if problems:
                    self.fail(name, "; ".join(problems))
                else:
                    result = parsed
                    if save:
                        self.saved[name] = text
            except Exception as error:
                self.fail(name, "could not parse: %s: %s" % (type(error).__name__, error))
        self._accepted[key] = result
        return result


def _gather(run: _Run) -> Optional[Inputs]:
    """Choose each series: fresh, then fallback, then held. None if any series has nothing."""
    gdp = per_person = unemployment = None

    got = run.accept("abs_gdp.csv", ["gdp", "gdp_per_person"], vs_best=("gdp",))
    if got:
        gdp, per_person = got["gdp"], got["gdp_per_person"]
    else:
        per_person = run.held("abs_gdp.csv", "gdp_per_person")
        fallback = run.accept("rba_h1.csv", ["gdp"], vs_best=("gdp",))
        gdp = fallback["gdp"] if fallback else run.best_held("gdp")

    got = run.accept("abs_unemployment.csv", ["unemployment"], vs_best=("unemployment",))
    if got:
        unemployment = got["unemployment"]
        h5 = run.accept("rba_h5.csv", ["vacancies", "labour_force"])
    else:
        h5 = run.accept("rba_h5.csv", ["vacancies", "labour_force"])
        rate = run.accept("rba_h5.csv", ["unemployment"], vs_best=("unemployment",), save=False)
        unemployment = rate["unemployment"] if rate else run.best_held("unemployment")
    vacancies = h5["vacancies"] if h5 else run.held("rba_h5.csv", "vacancies")
    labour_force = h5["labour_force"] if h5 else run.held("rba_h5.csv", "labour_force")

    ads = run.accept("indeed_au.csv", ["job_ads"])
    job_ads = ads["job_ads"] if ads else run.held("indeed_au.csv", "job_ads")

    series = {"gdp": gdp, "gdp_per_person": per_person, "unemployment": unemployment,
              "vacancies": vacancies, "labour_force": labour_force, "job_ads": job_ads}
    missing = [name for name, data in series.items() if not data]
    if missing:
        print("no usable data for: %s" % ", ".join(missing), file=sys.stderr)
        _print_failures(run)
        return None
    return Inputs(gdp=gdp, gdp_per_person=per_person, unemployment=unemployment,  # type: ignore[arg-type]
                  vacancies=vacancies, labour_force=labour_force, job_ads=job_ads)  # type: ignore[arg-type]


def _published_inputs(published: Path) -> Optional[Inputs]:
    """The three series behind the verdicts as the last run published them, read back from its CSV files, so
    dataUpdatedAt compares with what visitors were shown and not with whichever raw file is preferred.
    None if any is missing."""
    series = {}  # type: Dict[str, dict]
    for name, key, column in (("technical.csv", "gdp", "real_gdp_millions"),
                              ("per-capita.csv", "gdp_per_person", "gdp_per_person_dollars"),
                              ("sahm.csv", "unemployment", "unemployment_rate")):
        try:
            with open(str(published / name), encoding="utf-8", newline="") as handle:
                rows = list(csv.DictReader(handle))
            series[key] = {parse_month(row[next(iter(row))]): float(row[column]) for row in rows}
        except (OSError, ValueError, KeyError, TypeError, StopIteration):
            return None
        if not series[key]:
            return None
    return Inputs(gdp=series["gdp"], gdp_per_person=series["gdp_per_person"], unemployment=series["unemployment"],
                  vacancies={}, labour_force={}, job_ads={})


def _rba_reminder(now: datetime, rba: dict) -> List[str]:
    published = parse_month(rba["published"])
    if parse_month(now.astimezone(timezone.utc).strftime("%Y-%m")) - published > RBA_STALE_MONTHS:
        return [REMINDER + "The RBA forecast in config/rba_forecast.json is from %s. Add the latest from the RBA's "
                "Statement on Monetary Policy (https://www.rba.gov.au/publications/smp/) to config/rba_forecast.json."
                % rba["published"]]
    return []


def _failure_lines(run: _Run) -> List[str]:
    return ["source failed: %s: %s" % (name, "; ".join(why).replace("\n", " "))
            for name, why in run.failures.items()]


def _print_failures(run: _Run) -> None:
    for line in _failure_lines(run):
        print(line, file=sys.stderr)


def _previous(published: Path):
    """The last published files for build(), and a reason to report if they were not all there to read.

    Nothing published yet is normal: (None, None). If only some can be read, the changelog is kept whenever it
    can be read, so its history is not lost; build() then has nothing to compare the other files with."""
    names = ("verdicts", "history", "changelog")
    present = [n for n in names if (published / (n + ".json")).exists()]
    if not present:
        return None, None
    loaded = {}  # type: Dict[str, object]
    for name in present:
        try:
            data = _read_json(published / (name + ".json"))
        except (OSError, ValueError):
            continue
        if isinstance(data, list if name == "changelog" else dict):
            loaded[name] = data
    if len(loaded) == len(names):
        return loaded, None
    lost = [n + ".json" for n in names if n not in loaded]
    if "changelog" in loaded:
        return ({"changelog": loaded["changelog"]},
                "%s could not be read; the changelog was kept, but a change since the last run may be missing from it"
                % " and ".join(lost))
    return None, "changelog could not be read; its history may have restarted (%s could not be read)" % ", ".join(lost)


def _rename(src: Path, dst: Path) -> None:
    os.rename(str(src), str(dst))


def _recover(root: Path) -> None:
    """Undo an interrupted swap and clear our leftovers. Runs before anything is read."""
    data, old = root / "data", root / "data.old"
    if old.exists():
        if data.exists():
            shutil.rmtree(str(old), ignore_errors=True)
        else:
            _rename(old, data)
    for path in root.glob(TEMP_PREFIX + "*"):
        shutil.rmtree(str(path), ignore_errors=True)


def _install(root: Path, raw: Dict[str, str], published: Dict[str, str]) -> None:
    """Replace data/ with a complete new copy, all at once. data/ is unchanged if this raises."""
    tmp = Path(tempfile.mkdtemp(prefix=TEMP_PREFIX, dir=str(root)))
    data, old = root / "data", root / "data.old"
    try:
        new = tmp / "data"
        if data.is_dir():
            shutil.copytree(str(data), str(new))
        else:
            new.mkdir()
        for folder, contents in (("raw", raw), ("published", published)):
            for name, text in contents.items():
                target = new / folder / name
                target.parent.mkdir(parents=True, exist_ok=True)
                with open(str(target), "w", encoding="utf-8", newline="") as handle:
                    handle.write(text)
        had_data = data.exists()
        if had_data:
            _rename(data, old)
        try:
            _rename(new, data)
        except BaseException:
            if had_data:
                _rename(old, data)
            raise
        shutil.rmtree(str(old), ignore_errors=True)
    finally:
        shutil.rmtree(str(tmp), ignore_errors=True)


def main(argv: Optional[List[str]] = None, fetch: Callable[[str, Dict[str, str]], str] = http_get,
         root: Path = REPO_ROOT) -> int:
    parser = argparse.ArgumentParser(prog="pipeline.run")
    parser.add_argument("--raw", help="read the source files from this folder instead of downloading")
    parser.add_argument("--now", help="ISO time to use instead of the clock")
    parser.add_argument("--only-release-days", action="store_true",
                        help="do nothing unless today has a labour or GDP release")
    args = parser.parse_args(argv)
    root = Path(root)
    _recover(root)

    now = _utc(args.now) if args.now else datetime.now(timezone.utc)
    config = {name: _read_json(root / "config" / (file + ".json")) for name, file in CONFIG_FILES}
    calendar = releases.load_calendar(config["releases"])
    if args.only_release_days and not releases.is_release_day(now, calendar):
        return 0

    run = _Run(fetch, Path(args.raw) if args.raw else None, root / "data" / "raw")
    inputs = _gather(run)
    if inputs is None:
        return 1
    try:
        previous, previous_problem = _previous(root / "data" / "published")
        files = build(inputs, now, config, previous, _published_inputs(root / "data" / "published"))
    except Exception as error:
        print("build failed: %s: %s" % (type(error).__name__, error), file=sys.stderr)
        _print_failures(run)
        return 1

    try:
        _install(root, run.saved, files)
    except Exception as error:
        print("install failed, data/ left as it was: %s: %s" % (type(error).__name__, error), file=sys.stderr)
        return 1

    reasons = _failure_lines(run)
    if previous_problem:
        reasons.append(previous_problem)
    if max(inputs.gdp_per_person) != max(inputs.gdp):
        reasons.append("GDP per person ends in %s but GDP ends in %s"
                       % (month_key(max(inputs.gdp_per_person)), month_key(max(inputs.gdp))))
    latest = {"gdp": max(inputs.gdp), "gdp_per_person": max(inputs.gdp_per_person), "labour": max(inputs.unemployment), "vacancies": max(inputs.vacancies)}
    reasons += ["overdue: %s" % source for source in releases.overdue(now, latest, calendar)]
    reasons += [REMINDER + line for line in releases.calendar_warnings(now, calendar)]
    reasons += _rba_reminder(now, config["rbaForecast"])
    for line in reasons:
        print(line, file=sys.stderr)
    return 2 if reasons else 0


if __name__ == "__main__":
    sys.exit(main())
