import json
import os
import shutil
import subprocess
import urllib.error
from pathlib import Path

import pytest

from pipeline import run

REPO = Path(__file__).parent.parent
FIX = REPO / "tests" / "fixtures" / "2026-12-15"
NOW = "2026-12-15T06:00:00Z"
URL_TO_FILE = {url: name for name, (url, _) in run.SOURCES.items()}


def text(name):
    return (FIX / name).read_text(encoding="utf-8")


def extend(body, token, old, new):
    """Copy the last row containing token, with old replaced by new."""
    last = [line for line in body.splitlines() if token in line][-1]
    return body.rstrip("\n") + "\n" + last.replace(old, new) + "\n"


class Fetcher:
    def __init__(self, **overrides):
        """overrides: file stem -> replacement text, or None for a download error."""
        self.overrides = overrides
        self.calls = []

    def __call__(self, url, headers):
        name = URL_TO_FILE[url]
        self.calls.append(name)
        body = self.overrides.get(name[:-4], text(name))
        if body is None:
            raise urllib.error.URLError("down")
        return body


@pytest.fixture
def root(tmp_path):
    shutil.copytree(FIX / "config", tmp_path / "config")
    return tmp_path


def go(root, fetch, *flags, now=NOW):
    return run.main(["--now", now, *flags], fetch=fetch, root=root)


def verdicts(root):
    return json.loads((root / "data" / "published" / "verdicts.json").read_text())


def raw(root, name):
    return (root / "data" / "raw" / name).read_bytes()


def test_all_good(root, capsys):
    fetch = Fetcher()
    assert go(root, fetch) == 0
    assert capsys.readouterr().err == ""
    assert "rba_h1.csv" not in fetch.calls
    assert sorted(p.name for p in (root / "data" / "raw").iterdir()) == [
        "abs_gdp.csv", "abs_unemployment.csv", "indeed_au.csv", "rba_h5.csv"]
    assert (root / "data" / "published" / "charts.json").exists()
    assert sorted(p.name for p in root.iterdir() if p.name.startswith(".")) == []
    log = json.loads((root / "data" / "published" / "changelog.json").read_text())
    assert [(e["kind"], e["month"], e["at"]) for e in log] == [("forecast", "2026-11", NOW)]


def test_raw_folder(root):
    fetch = Fetcher()
    assert run.main(["--now", NOW, "--raw", str(FIX)], fetch=fetch, root=root) == 0
    assert fetch.calls == []
    assert verdicts(root)["verdicts"][2]["period"] == "2026-10"


def test_indeed_down_keeps_old_ads(root, capsys):
    assert go(root, Fetcher()) == 0
    before = raw(root, "indeed_au.csv")
    newer = Fetcher(indeed_au=None,
                    abs_unemployment=extend(text("abs_unemployment.csv"), "2026-10,", "2026-10,4.86483265", "2026-11,5.0"),
                    abs_gdp=extend(extend(text("abs_gdp.csv"), "GPM_PCA", "2026-Q3,25664", "2026-Q4,25700"),
                                   "GPM:", "2026-Q3,720867", "2026-Q4,722000"))
    assert go(root, newer, now="2026-12-17T01:00:00Z") == 2
    assert "indeed_au.csv" in capsys.readouterr().err
    v = verdicts(root)
    assert v["sources"]["labour"]["latest"] == "2026-11"
    assert v["sources"]["gdp"]["latest"] == "2026-12"
    assert v["sources"]["job_ads"]["latest"] == "2026-12-04"
    assert raw(root, "indeed_au.csv") == before


def test_abs_down_uses_rba(root, capsys):
    assert go(root, Fetcher(abs_unemployment=None)) == 2
    assert "abs_unemployment.csv" in capsys.readouterr().err
    assert verdicts(root)["verdicts"][2]["reading"] == 0.6
    names = {p.name for p in (root / "data" / "raw").iterdir()}
    assert "abs_unemployment.csv" not in names and "rba_h5.csv" in names


def test_bad_gdp_leaves_held_file_alone(root, capsys):
    assert go(root, Fetcher()) == 0
    before = raw(root, "abs_gdp.csv")
    for bad in ("<html>maintenance</html>", None):
        assert go(root, Fetcher(abs_gdp=bad)) == 2
        assert "abs_gdp.csv" in capsys.readouterr().err
        assert raw(root, "abs_gdp.csv") == before
        assert raw(root, "rba_h1.csv") == (FIX / "rba_h1.csv").read_bytes()
        assert verdicts(root)["verdicts"][0]["period"] == "2026-09"


def test_failed_check_falls_back(root, capsys):
    absurd = extend(text("abs_unemployment.csv"), "2026-10,", "2026-10,4.86483265", "2026-11,99")
    assert go(root, Fetcher(abs_unemployment=absurd)) == 2
    assert "outside limits" in capsys.readouterr().err
    assert verdicts(root)["verdicts"][2]["period"] == "2026-10"
    assert not (root / "data" / "raw" / "abs_unemployment.csv").exists()


def test_gdp_and_per_person_stand_or_fall_together(root, capsys):
    assert go(root, Fetcher()) == 0
    before = raw(root, "abs_gdp.csv")
    bad = extend(text("abs_gdp.csv"), "GPM_PCA", "2026-Q3,25664", "2026-Q4,1")
    assert go(root, Fetcher(abs_gdp=bad)) == 2
    assert raw(root, "abs_gdp.csv") == before
    assert verdicts(root)["sources"]["gdp"]["latest"] == "2026-09"


def test_everything_down_with_nothing_held(root, capsys):
    down = Fetcher(**{name[:-4]: None for name in run.SOURCES})
    assert go(root, down) == 1
    err = capsys.readouterr().err
    assert "no usable data" in err
    for name in run.SOURCES:
        if name != "rba_h1.csv":
            assert "source failed: %s" % name in err
    assert [p.name for p in root.iterdir()] == ["config"]


def test_build_failure_changes_nothing(root, monkeypatch, capsys):
    def boom(*args):
        raise ValueError("boom")
    monkeypatch.setattr(run, "build", boom)
    assert go(root, Fetcher()) == 1
    assert "boom" in capsys.readouterr().err
    assert [p.name for p in root.iterdir()] == ["config"]


def test_not_overdue_fifteen_minutes_after_release(root, capsys):
    # the November labour release is 2026-12-17 11:30 Sydney = 00:30 UTC
    assert go(root, Fetcher(), now="2026-12-17T00:45:00Z") == 0
    assert capsys.readouterr().err == ""


def test_overdue_hours_after_release(root, capsys):
    assert go(root, Fetcher(), now="2026-12-17T04:00:00Z") == 2
    assert "overdue: labour" in capsys.readouterr().err


def test_only_release_days_skips_ordinary_day(root):
    fetch = Fetcher()
    assert go(root, fetch, "--only-release-days") == 0
    assert fetch.calls == [] and [p.name for p in root.iterdir()] == ["config"]


def test_only_release_days_runs_on_release_day(root):
    fetch = Fetcher()
    assert go(root, fetch, "--only-release-days", now="2026-12-17T01:00:00Z") in (0, 2)
    assert fetch.calls and (root / "data" / "published" / "verdicts.json").exists()


LATER = "2026-12-17T01:00:00Z"


def snapshot(root):
    data = root / "data"
    return {str(p.relative_to(data)): p.read_bytes() for p in data.rglob("*") if p.is_file()}


def november():
    return extend(text("abs_unemployment.csv"), "2026-10,", "2026-10,4.86483265", "2026-11,5.0")


def kinds(root):
    log = json.loads((root / "data" / "published" / "changelog.json").read_text())
    return [e["kind"] for e in log]


def test_failed_swap_changes_nothing_and_next_run_logs_the_change_once(root, monkeypatch, capsys):
    assert go(root, Fetcher()) == 0
    before = snapshot(root)
    real = run._rename

    def flaky(src, dst):
        if Path(src).name == "data" and Path(src).parent.name.startswith(".data-tmp-"):
            raise OSError("disk full")
        real(src, dst)

    monkeypatch.setattr(run, "_rename", flaky)
    assert go(root, Fetcher(abs_unemployment=november()), now=LATER) == 1
    assert "disk full" in capsys.readouterr().err
    assert snapshot(root) == before
    assert not (root / "data.old").exists()
    assert sorted(p.name for p in root.iterdir()) == ["config", "data"]
    monkeypatch.setattr(run, "_rename", real)
    assert go(root, Fetcher(abs_unemployment=november()), now=LATER) in (0, 2)
    assert kinds(root).count("forecast-result") == 1


def test_run_recovers_data_old_when_data_is_missing(root):
    assert go(root, Fetcher()) == 0
    os.rename(str(root / "data"), str(root / "data.old"))
    assert go(root, Fetcher(abs_unemployment=november()), now=LATER) in (0, 2)
    assert not (root / "data.old").exists()
    assert kinds(root).count("forecast-result") == 1  # it carried on from the recovered changelog


def test_run_clears_leftovers(root):
    assert go(root, Fetcher()) == 0
    (root / "data.old").mkdir()
    (root / "data.old" / "stale.txt").write_text("x")
    (root / ".data-tmp-abc").mkdir()
    assert go(root, Fetcher()) == 0
    assert sorted(p.name for p in root.iterdir()) == ["config", "data"]
    assert (root / "data" / "published" / "verdicts.json").exists()


def test_install_failure_before_swap_returns_one(root, monkeypatch, capsys):
    assert go(root, Fetcher()) == 0
    before = snapshot(root)

    def broken(*args):
        raise OSError("cannot rename")

    monkeypatch.setattr(run, "_rename", broken)
    assert go(root, Fetcher(), now=LATER) == 1
    assert snapshot(root) == before


def test_lagging_rba_unemployment_does_not_block_vacancies_or_beat_held_abs(root, capsys):
    assert go(root, Fetcher(abs_unemployment=november())) in (0, 2)
    assert verdicts(root)["verdicts"][2]["period"] == "2026-11"
    newer_h5 = text("rba_h5.csv") + "\n"
    assert go(root, Fetcher(abs_unemployment=None, rba_h5=newer_h5)) == 2
    err = capsys.readouterr().err
    assert "abs_unemployment.csv" in err and "unemployment: latest period" in err
    assert raw(root, "rba_h5.csv") == newer_h5.encode()  # saved: vacancies and labour force passed
    assert verdicts(root)["verdicts"][2]["period"] == "2026-11"  # still the newer ABS file
    # and a later run with both down still prefers the held ABS file over the held RBA one
    assert go(root, Fetcher(abs_unemployment=None, rba_h5=None)) == 2
    assert verdicts(root)["verdicts"][2]["period"] == "2026-11"


def test_corrupt_held_file_does_not_crash(root):
    assert go(root, Fetcher()) == 0
    (root / "data" / "raw" / "abs_gdp.csv").write_text("garbage\n\x00\xff")
    (root / "data" / "raw" / "rba_h5.csv").write_text("")
    assert go(root, Fetcher()) == 0


def test_both_gdp_sources_down_uses_held_gdp(root, capsys):
    assert go(root, Fetcher()) == 0
    assert go(root, Fetcher(abs_gdp=None, rba_h1=None)) == 2
    err = capsys.readouterr().err
    assert "abs_gdp.csv" in err and "rba_h1.csv" in err
    assert verdicts(root)["verdicts"][0]["period"] == "2026-09"


def test_vacancies_source_down_uses_held_file(root, capsys):
    assert go(root, Fetcher()) == 0
    assert go(root, Fetcher(rba_h5=None)) == 2
    assert "rba_h5.csv" in capsys.readouterr().err
    assert verdicts(root)["verdicts"][0]["period"] == "2026-09"


def test_older_rba_gdp_does_not_replace_newer_held_abs(root, capsys):
    newer = extend(extend(text("abs_gdp.csv"), "GPM_PCA", "2026-Q3,25664", "2026-Q4,25700"),
                   "GPM:", "2026-Q3,720867", "2026-Q4,722000")
    assert go(root, Fetcher(abs_gdp=newer)) in (0, 2)
    assert verdicts(root)["sources"]["gdp"]["latest"] == "2026-12"
    assert go(root, Fetcher(abs_gdp=None)) == 2
    assert verdicts(root)["sources"]["gdp"]["latest"] == "2026-12"
    assert "rba_h1.csv" in capsys.readouterr().err
    assert not (root / "data" / "raw" / "rba_h1.csv").exists()


def test_missing_raw_file_is_a_failed_source(root, tmp_path_factory, capsys):
    assert go(root, Fetcher()) == 0
    folder = tmp_path_factory.mktemp("raw")
    for name in run.SOURCES:
        if name != "indeed_au.csv":
            shutil.copy(str(FIX / name), str(folder / name))
    assert run.main(["--now", NOW, "--raw", str(folder)], fetch=Fetcher(), root=root) == 2
    assert "indeed_au.csv" in capsys.readouterr().err
    assert verdicts(root)["sources"]["job_ads"]["latest"] == "2026-12-04"


def test_previous_needs_all_three_published_files(root, capsys):
    assert go(root, Fetcher()) == 0
    changed = Fetcher(abs_unemployment=november())
    assert go(root, changed, now=LATER) in (0, 2)
    assert "forecast-result" in kinds(root)
    capsys.readouterr()
    for missing in ("verdicts", "history", "changelog"):
        # start again from the first run, then remove one file
        shutil.rmtree(str(root / "data"))
        assert go(root, Fetcher()) == 0
        (root / "data" / "published" / (missing + ".json")).unlink()
        capsys.readouterr()
        assert go(root, changed, now=LATER) == 2
        err = capsys.readouterr().err
        assert "changelog could not be read" not in err or missing == "changelog"
        assert "%s.json" % missing in err
        # a readable changelog is kept even when the other files are not there to compare with
        assert ("forecast-result" in kinds(root)) == (missing != "changelog")


def test_unreadable_changelog_restarts_and_says_so(root, capsys):
    assert go(root, Fetcher()) == 0
    (root / "data" / "published" / "changelog.json").write_text("{not json")
    assert go(root, Fetcher(abs_unemployment=november()), now=LATER) == 2
    assert "changelog could not be read; its history may have restarted" in capsys.readouterr().err
    assert kinds(root) == ["forecast"]  # started again, and the file is readable again


def test_unreadable_verdicts_keep_the_changelog(root, capsys):
    assert go(root, Fetcher()) == 0
    (root / "data" / "published" / "verdicts.json").write_text("")
    assert go(root, Fetcher(abs_unemployment=november()), now=LATER) == 2
    assert "verdicts.json could not be read" in capsys.readouterr().err
    assert "forecast-result" in kinds(root)


def test_first_run_with_no_published_files_is_quiet(root, capsys):
    assert go(root, Fetcher()) == 0
    assert capsys.readouterr().err == ""


def test_calendar_reminders_have_a_fixed_prefix(root, capsys):
    assert go(root, Fetcher()) == 0
    capsys.readouterr()
    go(root, Fetcher(), now="2027-04-10T06:00:00Z")
    lines = [line for line in capsys.readouterr().err.splitlines() if "Release calendar" in line]
    assert len(lines) == 3 and all(line.startswith("reminder: ") for line in lines)


def with_value(body, day, series, value):
    """Set one RBA cell: the row for day (dd/mm/yyyy) in the column of series."""
    lines = body.splitlines(keepends=True)
    head = next(line for line in lines if line.lstrip("\ufeff").startswith("Series ID"))
    col = [c.strip() for c in head.split(",")].index(series)
    for i, line in enumerate(lines):
        if line.rstrip("\r\n").split(",")[0] == day:
            cells = line.rstrip("\r\n").split(",")
            cells += [""] * (col + 1 - len(cells))
            cells[col] = value
            lines[i] = ",".join(cells) + line[len(line.rstrip("\r\n")):]
            return "".join(lines)
    raise AssertionError("no row for " + day)


def test_older_abs_gdp_does_not_replace_a_newer_saved_rba_file(root, capsys):
    newer = with_value(text("rba_h1.csv"), "31/12/2026", "GGDPCVGDP", "720867")
    assert go(root, Fetcher()) == 0
    held_abs = raw(root, "abs_gdp.csv")
    assert go(root, Fetcher(abs_gdp=None, rba_h1=newer)) == 2
    assert verdicts(root)["sources"]["gdp"]["latest"] == "2026-12"
    assert raw(root, "rba_h1.csv") == newer.encode()
    capsys.readouterr()
    assert go(root, Fetcher(rba_h1=newer)) == 2  # the ABS file is fine in itself, but older than the saved RBA one
    assert "abs_gdp.csv" in capsys.readouterr().err
    assert verdicts(root)["sources"]["gdp"]["latest"] == "2026-12"
    assert raw(root, "abs_gdp.csv") == held_abs  # the held ABS file is left alone


def test_older_abs_unemployment_does_not_replace_a_newer_saved_rba_file(root, capsys):
    newer = with_value(text("rba_h5.csv"), "30/11/2026", "GLFSURSA", "5.0")
    assert go(root, Fetcher(abs_unemployment=None, rba_h5=newer)) == 2
    assert verdicts(root)["verdicts"][2]["period"] == "2026-11"
    capsys.readouterr()
    assert go(root, Fetcher(rba_h5=newer)) == 2
    assert "abs_unemployment.csv" in capsys.readouterr().err
    assert verdicts(root)["verdicts"][2]["period"] == "2026-11"
    assert not (root / "data" / "raw" / "abs_unemployment.csv").exists()


class FakeResponse:
    def __init__(self, body):
        self.body = body

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def read(self):
        return self.body


def test_http_get_retries_three_times(monkeypatch):
    seen = []

    def urlopen(request, timeout):
        seen.append((request.get_header("User-agent"), timeout))
        if len(seen) < 3:
            raise urllib.error.URLError("flaky")
        return FakeResponse("héllo".encode("utf-8"))

    monkeypatch.setattr(run.urllib.request, "urlopen", urlopen)
    assert run.http_get("https://example.test/x", {}, pause=0) == "héllo"
    assert seen == [("recession-data-updater/1.0", 40)] * 3


def test_http_get_gives_up_after_three_tries(monkeypatch):
    calls = []

    def urlopen(request, timeout):
        calls.append(1)
        raise urllib.error.URLError("down")

    monkeypatch.setattr(run.urllib.request, "urlopen", urlopen)
    with pytest.raises(urllib.error.URLError):
        run.http_get("https://example.test/x", {}, pause=0)
    assert len(calls) == 3


def test_per_person_behind_when_abs_fails_and_rba_has_a_newer_quarter(root, capsys):
    newer = with_value(text("rba_h1.csv"), "31/12/2026", "GGDPCVGDP", "720867")
    assert go(root, Fetcher()) == 0
    capsys.readouterr()
    assert go(root, Fetcher(abs_gdp=None, rba_h1=newer)) == 2
    err = capsys.readouterr().err
    assert "GDP per person ends in 2026-09 but GDP ends in 2026-12" in err
    v = verdicts(root)
    assert v["sources"]["gdp"]["latest"] == "2026-12"
    assert v["sources"]["gdp_per_person"]["latest"] == "2026-09"
    assert v["verdicts"][1]["period"] == "2026-09" and v["verdicts"][0]["period"] == "2026-12"


def test_per_person_blank_in_a_new_abs_file(root, capsys):
    blank = extend(extend(text("abs_gdp.csv"), "GPM_PCA", "2026-Q3,25664", "2026-Q4,"),
                   "GPM:", "2026-Q3,720867", "2026-Q4,722000")
    assert go(root, Fetcher(abs_gdp=blank)) == 2
    err = capsys.readouterr().err
    assert "GDP per person ends in 2026-09 but GDP ends in 2026-12" in err
    v = verdicts(root)
    assert v["sources"]["gdp"]["latest"] == "2026-12"
    assert v["sources"]["gdp_per_person"]["latest"] == "2026-09"
    assert v["verdicts"][1]["period"] == "2026-09"


def test_data_updated_at_follows_the_saved_files(root):
    assert go(root, Fetcher()) == 0
    first = verdicts(root)["dataUpdatedAt"]
    assert first == NOW
    jobs_only = extend(text("indeed_au.csv"), "2026-12-04", "2026-12-04", "2026-12-05")
    assert go(root, Fetcher(indeed_au=jobs_only), now="2026-12-16T01:00:00Z") == 0
    v = verdicts(root)
    assert v["generatedAt"] == "2026-12-16T01:00:00Z" and v["dataUpdatedAt"] == first
    newer = extend(text("abs_unemployment.csv"), "2026-10,", "2026-10,4.86483265", "2026-11,5.0")
    assert go(root, Fetcher(abs_unemployment=newer), now="2026-12-17T01:00:00Z") == 0
    assert verdicts(root)["dataUpdatedAt"] == "2026-12-17T01:00:00Z"


def test_stale_rba_forecast_gets_a_reminder(root, capsys):
    assert go(root, Fetcher()) == 0
    assert capsys.readouterr().err == ""  # published 2026-11, now 2026-12
    path = root / "config" / "rba_forecast.json"
    data = json.loads(path.read_text())
    data["published"] = "2026-09"
    path.write_text(json.dumps(data))
    assert go(root, Fetcher()) == 0
    assert capsys.readouterr().err == ""  # exactly three months back is not more than three
    go(root, Fetcher(), now="2027-01-05T06:00:00Z")
    err = capsys.readouterr().err
    lines = [line for line in err.splitlines() if "forecast" in line and line.startswith("reminder: ")]
    assert len(lines) == 1
    assert "Statement on Monetary Policy" in lines[0] and "config/rba_forecast.json" in lines[0]


def test_a_missed_february_statement_is_noticed_in_march(root, capsys):
    path = root / "config" / "rba_forecast.json"
    data = json.loads(path.read_text())
    data["published"] = "2026-11"
    path.write_text(json.dumps(data))
    go(root, Fetcher(), now="2027-02-20T06:00:00Z")
    assert "reminder: The RBA forecast" not in capsys.readouterr().err
    go(root, Fetcher(), now="2027-03-02T06:00:00Z")
    assert capsys.readouterr().err.count("reminder: The RBA forecast") == 1


PUBLISHED_NAMES = ("verdicts.json", "history.json", "changelog.json", "charts.json", "track_record.json",
                   "technical.csv", "per-capita.csv", "sahm.csv", "jobs-hiring.csv")


def published_text(root):
    return {n: (root / "data" / "published" / n).read_text() for n in PUBLISHED_NAMES}


def git(root, *args):
    return subprocess.run(["git", "-C", str(root), "-c", "user.name=t", "-c", "user.email=t@example.com", *args],
                          capture_output=True, text=True, check=True).stdout


def test_an_abs_outage_does_not_move_data_updated_at(root, capsys):
    from scripts import update_decision as ud
    down = Fetcher(abs_unemployment=None)
    assert go(root, Fetcher()) == 0
    assert verdicts(root)["dataUpdatedAt"] == NOW
    git(root, "init", "-q")
    git(root, "add", "-A")
    git(root, "commit", "-q", "-m", "first")
    # the ABS is down: the RBA copy gives 4.9 where the ABS gave 4.86483265, the same to a tenth
    assert go(root, down, now="2026-12-16T01:00:00Z") == 2
    assert verdicts(root)["dataUpdatedAt"] == NOW
    day_one = published_text(root)
    git(root, "add", "-A")
    git(root, "commit", "-q", "-m", "outage day one")
    assert go(root, down, now="2026-12-17T01:00:00Z") == 2
    v = verdicts(root)
    assert v["generatedAt"] == "2026-12-17T01:00:00Z" and v["dataUpdatedAt"] == NOW
    day_two = published_text(root)
    assert day_two["verdicts.json"].replace("2026-12-17T01:00:00Z", "2026-12-16T01:00:00Z") == day_one["verdicts.json"]
    assert {n: t for n, t in day_two.items() if n != "verdicts.json"} == {n: t for n, t in day_one.items() if n != "verdicts.json"}
    assert ud.git_change(root) == "generated_at_only"
    # the ABS comes back with the same figures: still nothing new
    assert go(root, Fetcher(), now="2026-12-18T01:00:00Z") in (0, 2)  # 2: a labour release is overdue that day
    assert verdicts(root)["dataUpdatedAt"] == NOW
    # and with a new month: the data really did change
    newer = extend(text("abs_unemployment.csv"), "2026-10,", "2026-10,4.86483265", "2026-11,5.0")
    assert go(root, Fetcher(abs_unemployment=newer), now="2026-12-19T01:00:00Z") in (0, 2)
    assert verdicts(root)["dataUpdatedAt"] == "2026-12-19T01:00:00Z"
