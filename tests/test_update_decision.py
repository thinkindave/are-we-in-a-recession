import json
from datetime import datetime, timezone
from pathlib import Path

import pytest

from pipeline.releases import load_calendar, overdue
from pipeline.periods import parse_month
from scripts import update_decision as ud

REPO = Path(__file__).resolve().parent.parent
FULL_CRON = "0 3 * * *"
POLLING_CRONS = ["30,45 0 * * *", "*/15 1-2 * * *"]


# ---- which kind of run -------------------------------------------------------------------------------------------
def test_the_03_00_cron_is_a_full_run():
    assert ud.run_kind("schedule", FULL_CRON) == "full"


@pytest.mark.parametrize("cron", POLLING_CRONS)
def test_the_release_day_crons_are_polling_runs(cron):
    assert ud.run_kind("schedule", cron) == "polling"


@pytest.mark.parametrize("event", ["workflow_dispatch", "push", ""])
def test_manual_runs_are_full_even_if_a_schedule_is_present(event):
    assert ud.run_kind(event, POLLING_CRONS[0]) == "full"
    assert ud.run_kind(event, "") == "full"


def test_an_unknown_schedule_is_a_full_run():
    assert ud.run_kind("schedule", "5 5 * * *") == "full"
    assert ud.run_kind("schedule", "") == "full"


def test_the_workflow_crons_are_the_ones_this_script_knows():
    text = (REPO / ".github" / "workflows" / "update.yml").read_text()
    for cron in [FULL_CRON] + POLLING_CRONS:
        assert 'cron: "%s"' % cron in text
    assert ud.POLLING_SCHEDULES == frozenset(POLLING_CRONS)


# ---- what changed ------------------------------------------------------------------------------------------------
V = "data/published/verdicts.json"


def verdicts(generated, count=0):
    return json.dumps({"generatedAt": generated, "yesCount": count, "verdicts": [{"id": "sahm", "verdict": "NO"}]})


def test_nothing_changed():
    assert ud.classify([], None, None) == "none"


def test_only_generated_at_changed():
    old, new = verdicts("2026-12-15T12:00:00Z"), verdicts("2026-12-16T03:00:07Z")
    assert ud.classify([V], old, new) == "generated_at_only"


def test_a_verdict_count_change_is_a_real_change():
    assert ud.classify([V], verdicts("a"), verdicts("b", count=1)) == "changed"


def test_another_file_changing_is_a_real_change_even_with_verdicts():
    old, new = verdicts("a"), verdicts("b")
    assert ud.classify([V, "data/published/history.json"], old, new) == "changed"
    assert ud.classify(["data/raw/indeed_au.csv"], None, None) == "changed"


def test_a_new_or_unreadable_verdicts_file_is_a_real_change():
    assert ud.classify([V], None, verdicts("b")) == "changed"
    assert ud.classify([V], verdicts("a"), None) == "changed"
    assert ud.classify([V], "not json", verdicts("b")) == "changed"
    assert ud.classify([V], "[]", "[]x") == "changed"


# ---- what to do: every exit code x kind x change -----------------------------------------------------------------
CHANGES = ["none", "generated_at_only", "changed"]
KINDS = ["full", "polling"]


@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize("change", CHANGES)
@pytest.mark.parametrize("code", [1, 3, 4, 126, 127, 130, 137, -1])
def test_exit_code_1_or_anything_unexpected_fails_at_once_and_commits_nothing(code, kind, change):
    d = ud.decide(code, kind, change)
    assert (d.fail_now, d.proceed, d.fail_last, d.warn) == (True, False, False, False)


@pytest.mark.parametrize("code,kind,change,proceed,fail_last,warn", [
    (0, "full", "none", False, False, False),
    (0, "full", "generated_at_only", True, False, False),
    (0, "full", "changed", True, False, False),
    (0, "polling", "none", False, False, False),
    (0, "polling", "generated_at_only", False, False, False),
    (0, "polling", "changed", True, False, False),
    (2, "full", "none", False, True, False),
    (2, "full", "generated_at_only", True, True, False),
    (2, "full", "changed", True, True, False),
    (2, "polling", "none", False, False, True),
    (2, "polling", "generated_at_only", False, False, True),
    (2, "polling", "changed", True, False, True),
])
def test_published_runs(code, kind, change, proceed, fail_last, warn):
    d = ud.decide(code, kind, change)
    assert (d.fail_now, d.proceed, d.fail_last, d.warn) == (False, proceed, fail_last, warn)


def test_bad_inputs_raise_so_the_job_fails():
    with pytest.raises(ValueError):
        ud.decide(0, "sometimes", "none")
    with pytest.raises(ValueError):
        ud.decide(0, "full", "maybe")


def test_outputs_are_key_value_lines():
    lines = ud.decide(2, "polling", "changed").as_outputs()
    assert "proceed=true" in lines and "fail_last=false" in lines and "warn=true" in lines and "fail_now=false" in lines


# ---- the checks on the built page --------------------------------------------------------------------------------
PAGE = ('<h1 data-astro-cid-x>Is Australia in a recession?</h1>'
        + ''.join('<div data-verdict-card><span class="verdict" data-verdict data-astro-cid-y>%s</span></div>' % w
                  for w in ("NO", "NO", "YES")))


def build(tmp_path, page=PAGE, status='{"generatedAt": "2026-12-17T03:00:00Z"}'):
    dist, pub = tmp_path / "dist", tmp_path / "published"
    dist.mkdir()
    pub.mkdir()
    if page is not None:
        (dist / "index.html").write_text(page)
    if status is not None:
        (dist / "status.json").write_text(status)
    (pub / "verdicts.json").write_text(verdicts("2026-12-17T03:00:00Z"))
    return dist, pub


def test_a_good_build_passes(tmp_path):
    assert ud.check_build(*build(tmp_path)) == []


@pytest.mark.parametrize("page", [
    None,
    PAGE.replace("Is Australia in a recession?", "Is Australia in a slump?"),
    PAGE.replace('data-astro-cid-y>YES', 'data-astro-cid-y>MAYBE'),
    PAGE.replace('<span class="verdict" data-verdict data-astro-cid-y>NO</span>', '', 1),
])
def test_a_bad_page_is_reported(tmp_path, page):
    assert ud.check_build(*build(tmp_path, page=page))


@pytest.mark.parametrize("status", [None, "{}", "nonsense", '{"generatedAt": "2026-12-01T00:00:00Z"}'])
def test_a_status_file_that_does_not_match_the_data_is_reported(tmp_path, status):
    assert ud.check_build(*build(tmp_path, status=status))


# ---- the claim the polling rule rests on -------------------------------------------------------------------------
def test_no_release_can_be_overdue_during_the_polling_window():
    """Releases are at 11:30 Canberra time (00:30 or 01:30 UTC); overdue is 3 hours later; polling ends 02:45 UTC."""
    calendar = load_calendar(json.loads((REPO / "tests" / "fixtures" / "2026-12-15" / "config" / "releases.json").read_text()))
    held = {"labour": parse_month("2026-10"), "gdp": parse_month("2026-09"), "vacancies": parse_month("2026-08")}
    last_poll = datetime(2026, 12, 17, 2, 45, tzinfo=timezone.utc)
    full_run = datetime(2026, 12, 17, 3, 0, tzinfo=timezone.utc)
    next_day = datetime(2026, 12, 18, 3, 0, tzinfo=timezone.utc)
    assert overdue(last_poll, held, calendar) == []
    assert overdue(full_run, held, calendar) == []
    assert overdue(next_day, held, calendar) == ["labour"]


def test_pipeline_messages_cannot_become_workflow_commands():
    """The runner trims leading spaces before looking for "::", so logged text needs a visible marker."""
    lines = (REPO / ".github" / "workflows" / "update.yml").read_text().splitlines()
    printed = [line.strip() for line in lines if "pipeline.err" in line and line.strip().startswith(("sed", "cat"))]
    assert len(printed) == 2
    assert all(line.startswith("sed 's/^/    | /'") for line in printed)
