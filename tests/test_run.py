import json
import shutil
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
    shutil.copytree(REPO / "config", tmp_path / "config")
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
    assert "no usable data" in capsys.readouterr().err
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
