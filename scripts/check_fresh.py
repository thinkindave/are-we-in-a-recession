"""Email-alert check: is the live site's status.json recent? Run: python3 scripts/check_fresh.py URL

Prints one plain sentence. Exit 0 if fresh, 1 if old, unreadable or unreachable. Standard library only.
"""
import json
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from typing import Callable, List, Optional

USER_AGENT = "recession-freshness-check/1.0"
TIMEOUT = 30
TRIES = 3
PAUSE = 5.0
MAX_HOURS = 36
FUTURE_GRACE = timedelta(hours=1)


def _generated_at(status) -> Optional[datetime]:
    if not isinstance(status, dict) or not isinstance(status.get("generatedAt"), str):
        return None
    try:
        moment = datetime.fromisoformat(status["generatedAt"].replace("Z", "+00:00"))
    except ValueError:
        return None
    return moment if moment.tzinfo is not None and moment.utcoffset() is not None else None


def is_fresh(status: dict, now: datetime, max_hours: int = MAX_HOURS) -> bool:
    """True if generatedAt is at most max_hours old. Missing, malformed, zone-less or more than an hour ahead is not fresh."""
    if now.tzinfo is None or now.utcoffset() is None:
        raise ValueError("now must be timezone-aware")
    moment = _generated_at(status)
    if moment is None:
        return False
    age = now - moment
    return -FUTURE_GRACE <= age <= timedelta(hours=max_hours)


def fetch_status(url: str, opener: Callable = urllib.request.urlopen, pause: float = PAUSE):
    """Download and parse the JSON, with three tries. Raises the last error."""
    last = None  # type: Optional[Exception]
    for attempt in range(TRIES):
        if attempt:
            time.sleep(pause)
        try:
            request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with opener(request, timeout=TIMEOUT) as response:
                return json.loads(response.read().decode("utf-8"))
        except Exception as error:  # network, HTTP, decode and JSON errors all count as a failed try
            last = error
    raise last  # type: ignore[misc]


def main(argv: Optional[List[str]] = None, now: Optional[datetime] = None,
         opener: Callable = urllib.request.urlopen, pause: float = PAUSE) -> int:
    args = sys.argv[1:] if argv is None else argv
    if len(args) != 1:
        print("Usage: check_fresh.py URL")
        return 1
    now = now or datetime.now(timezone.utc)
    try:
        status = fetch_status(args[0], opener, pause)
    except (ValueError, UnicodeDecodeError) as error:
        print("The live site's status file could not be read: %s: %s" % (type(error).__name__, error))
        return 1
    except Exception as error:
        print("The live site could not be reached after %d tries: %s: %s" % (TRIES, type(error).__name__, error))
        return 1
    moment = _generated_at(status)
    if moment is None:
        print("The live site's status file has no usable generatedAt, so its age is unknown.")
        return 1
    hours = int((now - moment).total_seconds() // 3600)
    if now - moment < -FUTURE_GRACE:
        print("The live site says it was updated in the future (%s)." % status["generatedAt"])
        return 1
    print("The live site was last updated %d hour%s ago." % (max(hours, 0), "" if hours == 1 else "s"))
    return 0 if is_fresh(status, now) else 1


if __name__ == "__main__":
    sys.exit(main())
