"""Decisions for .github/workflows/update.yml, kept here so they can be tested without GitHub.

  update_decision.py kind  EVENT_NAME SCHEDULE   -> full | polling
  update_decision.py change ROOT                 -> none | generated_at_only | changed   (reads git)
  update_decision.py decide CODE KIND CHANGE [REASONS_FILE [YYYY-MM-DD]]
                                                 -> key=value lines for $GITHUB_OUTPUT
  update_decision.py check-build DIST PUBLISHED  -> exit 1 and say why if the built page looks wrong

Exit codes of the pipeline: 0 fine, 2 published but needs attention, 1 nothing published. Standard library only.
"""
import json
import re
import subprocess
import sys
from datetime import date, datetime, timezone
from dataclasses import dataclass
from pathlib import Path
from typing import List, Optional

POLLING_SCHEDULES = frozenset({"30,45 0 * * *", "*/15 1-2 * * *"})
VERDICTS = "data/published/verdicts.json"
KINDS = ("full", "polling")
CHANGES = ("none", "generated_at_only", "changed")
H1 = "Is Australia in a recession?"
REMINDER = "reminder: "  # pipeline/run.py starts every calendar reminder with this
MONDAY = 0


def run_kind(event_name: str, schedule: str) -> str:
    """Only the release-day crons are polling runs. Manual and unknown triggers are full runs, which are stricter."""
    return "polling" if event_name == "schedule" and schedule in POLLING_SCHEDULES else "full"


def _without_generated_at(text: Optional[str]):
    try:
        data = json.loads(text) if text is not None else None
    except ValueError:
        return None
    if not isinstance(data, dict):
        return None
    return {k: v for k, v in data.items() if k != "generatedAt"}


def classify(paths: List[str], old_verdicts: Optional[str], new_verdicts: Optional[str]) -> str:
    """none, generated_at_only (verdicts.json differs only in generatedAt) or changed."""
    if not paths:
        return "none"
    if list(paths) == [VERDICTS]:
        old, new = _without_generated_at(old_verdicts), _without_generated_at(new_verdicts)
        if old is not None and old == new:
            return "generated_at_only"
    return "changed"


def git_change(root: Path) -> str:
    def git(*args: str) -> subprocess.CompletedProcess:
        return subprocess.run(["git", "-C", str(root)] + list(args), capture_output=True, text=True)

    tracked = git("diff", "--name-only", "HEAD", "--", "data")
    untracked = git("ls-files", "--others", "--exclude-standard", "--", "data")
    if tracked.returncode or untracked.returncode:
        raise RuntimeError("git failed: %s" % (tracked.stderr or untracked.stderr).strip())
    paths = sorted(set(tracked.stdout.split("\n") + untracked.stdout.split("\n")) - {""})
    old = git("show", "HEAD:" + VERDICTS)
    try:
        new = (Path(root) / VERDICTS).read_text(encoding="utf-8")
    except OSError:
        new = None
    return classify(paths, old.stdout if old.returncode == 0 else None, new)


@dataclass(frozen=True)
class Decision:
    fail_now: bool    # stop before building or committing anything
    proceed: bool     # build, test and commit data/
    fail_last: bool   # after committing, fail the job so GitHub emails the owner
    warn: bool        # show a warning annotation only (polling runs)

    def as_outputs(self) -> List[str]:
        return ["%s=%s" % (name, str(getattr(self, name)).lower()) for name in ("fail_now", "proceed", "fail_last", "warn")]


def only_reminders(reasons: Optional[List[str]]) -> bool:
    """True only for a non-empty list in which every line is a calendar reminder. Anything else is a real problem."""
    lines = [line for line in (reasons or []) if line.strip()]
    return bool(lines) and len(lines) == len(reasons) and all(line.startswith(REMINDER) for line in lines)


def read_reasons(path: Optional[str]) -> Optional[List[str]]:
    """The pipeline's stderr lines, or None if there is no readable file."""
    if not path:
        return None
    try:
        return Path(path).read_text(encoding="utf-8").splitlines()
    except (OSError, ValueError):
        return None


def decide(code: int, kind: str, change: str, reasons: Optional[List[str]] = None,
           today: Optional[date] = None) -> Decision:
    """reasons are the pipeline's stderr lines. A full run that only has calendar reminders to report fails
    on Mondays (UTC) and shows a warning on other days; every other reason fails every day."""
    if kind not in KINDS or change not in CHANGES:
        raise ValueError("unknown kind %r or change %r" % (kind, change))
    if code not in (0, 2):  # 1 means nothing was published; anything else is unexpected
        return Decision(fail_now=True, proceed=False, fail_last=False, warn=False)
    proceed = change == "changed" or (change == "generated_at_only" and kind == "full")
    if today is None:
        today = datetime.now(timezone.utc).date()
    quiet = code == 2 and kind == "full" and only_reminders(reasons) and today.weekday() != MONDAY
    return Decision(fail_now=False, proceed=proceed, fail_last=code == 2 and kind == "full" and not quiet,
                    warn=code == 2 and (kind == "polling" or quiet))


def check_build(dist: Path, published: Path) -> List[str]:
    """Problems with the built site: the H1, three YES/NO verdicts and a status.json that matches the data."""
    problems = []  # type: List[str]
    dist, published = Path(dist), Path(published)
    try:
        html = (dist / "index.html").read_text(encoding="utf-8")
    except OSError as error:
        return ["index.html is missing: %s" % error]
    if not re.search(r"<h1[^>]*>\s*%s\s*</h1>" % re.escape(H1), html):
        problems.append("index.html has no H1 %r" % H1)
    words = re.findall(r"data-verdict(?=[\s>])[^>]*>\s*([A-Za-z]+)\s*<", html)
    if len(words) != 3 or any(w not in ("YES", "NO") for w in words):
        problems.append("expected three YES/NO verdicts in index.html, found %r" % words)
    try:
        built = json.loads((dist / "status.json").read_text(encoding="utf-8")).get("generatedAt")
        held = json.loads((published / "verdicts.json").read_text(encoding="utf-8")).get("generatedAt")
        if not built or built != held:
            problems.append("status.json generatedAt %r does not match verdicts.json %r" % (built, held))
    except (OSError, ValueError, AttributeError) as error:
        problems.append("status.json could not be checked: %s" % error)
    return problems


def main(argv: Optional[List[str]] = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    try:
        if args[0] == "kind" and len(args) == 3:
            print(run_kind(args[1], args[2]))
        elif args[0] == "change" and len(args) == 2:
            print(git_change(Path(args[1])))
        elif args[0] == "decide" and 4 <= len(args) <= 6:
            reasons = read_reasons(args[4] if len(args) > 4 else None)
            today = date.fromisoformat(args[5]) if len(args) > 5 else None
            print("\n".join(decide(int(args[1]), args[2], args[3], reasons, today).as_outputs()))
        elif args[0] == "check-build" and len(args) == 3:
            problems = check_build(Path(args[1]), Path(args[2]))
            for problem in problems:
                print("build check failed: " + problem)
            return 1 if problems else 0
        else:
            raise ValueError("bad arguments")
    except Exception as error:
        print("update_decision: %s: %s" % (type(error).__name__, error), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
