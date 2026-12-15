from datetime import date, timedelta
from pathlib import Path

import pytest

from pipeline.jobs import ads_leg, combined, fit, quarterly_record, vacancy_rate
from pipeline.periods import month_end, parse_month
from pipeline.sahm import sahm, to_tenths
from pipeline.sources import parse_abs, parse_indeed, parse_rba

FIX = Path(__file__).parent / "fixtures" / "2026-12-15"


def months(a, b):
    return list(range(parse_month(a), parse_month(b) + 1))


def peak(q, y1, y2):
    vals = [q[m] for m in months("%d-01" % y1, "%d-12" % y2) if m in q]
    return round(max(vals), 2)


def value_on(points, day):
    return next(p for p in points if p.day == day)


@pytest.fixture(scope="module")
def data():
    abs_ur = parse_abs((FIX / "abs_unemployment.csv").read_text(encoding="utf-8"), "M13")
    rba = (FIX / "rba_h5.csv").read_text(encoding="utf-8")
    vac = parse_rba(rba, "GLFOSVT")
    lf = parse_rba(rba, "GLFSLFSA")
    ads = parse_indeed((FIX / "indeed_au.csv").read_text(encoding="utf-8"))
    s = sahm(to_tenths(abs_ur))
    return vacancy_rate(vac, lf), ads, s


def releases(s):
    out = []
    for m in sorted(s):
        d = date(2026, 11, 19) if m == parse_month("2026-10") else month_end(m) + timedelta(days=20)
        out.append((d, s[m] / 30))
    return out


def test_fit_and_latest(data):
    vr, ads, s = data
    f = fit(vr, ads)
    assert (round(f.a, 3), round(f.b, 4), f.n) == (0.620, 0.0115, 25)
    assert f.resid_sd > 0
    leg = ads_leg(ads, f)
    points = combined(leg, releases(s))
    assert round(points[-1].ads, 4) == 0.0068 and round(points[-1].combined, 2) == 0.01
    assert points[-1].unemployment == 0.6


def test_quarterly_record(data):
    vr, ads, s = data
    q = quarterly_record(vr, s)
    assert all(m not in q for m in months("2008-08", "2010-02"))  # ABS survey gap
    assert peak(q, 1981, 1983) == 0.26 and peak(q, 1989, 1991) == 0.46
    assert peak(q, 2020, 2020) == 0.71 and peak(q, 2023, 2024) == 0.50


def test_release_date_step(data):
    vr, ads, s = data
    points = combined(ads_leg(ads, fit(vr, ads)), releases(s))
    # A release on 19 Nov must not affect 18 Nov
    assert (value_on(points, date(2026, 11, 18)).unemployment
            < value_on(points, date(2026, 11, 19)).unemployment)
