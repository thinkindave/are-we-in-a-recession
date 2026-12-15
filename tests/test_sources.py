from datetime import date
from pathlib import Path

import pytest

from pipeline.periods import parse_month
from pipeline.sources import SourceError, parse_abs, parse_indeed, parse_rba

FIX = Path(__file__).parent / "fixtures" / "2026-12-15"
Q2_2026 = parse_month("2026-Q2")
Q3_2026 = parse_month("2026-Q3")
AUG_2026 = parse_month("2026-08")
OCT_2026 = parse_month("2026-10")


def read(name):
    return (FIX / name).read_text(encoding="utf-8")


@pytest.fixture(scope="module")
def gdp():
    return read("abs_gdp.csv")


@pytest.fixture(scope="module")
def ur():
    return read("abs_unemployment.csv")


@pytest.fixture(scope="module")
def h5():
    return read("rba_h5.csv")


@pytest.fixture(scope="module")
def h1():
    return read("rba_h1.csv")


@pytest.fixture(scope="module")
def ind():
    return read("indeed_au.csv")


def test_parse_abs_exact_code_match(gdp):
    assert parse_abs(gdp, "GPM")[Q3_2026] == 720867
    assert parse_abs(gdp, "GPM_PCA")[Q3_2026] == 25664
    assert parse_abs(gdp, "GPM_PCA")[Q2_2026] == 25666


def test_parse_abs_measure_column(ur):
    assert parse_abs(ur, "M13")[OCT_2026] == 4.86483265


def test_parse_abs_missing_item_and_column(gdp):
    with pytest.raises(SourceError, match="NOPE"):
        parse_abs(gdp, "NOPE")
    with pytest.raises(SourceError, match="TIME_PERIOD"):
        parse_abs("A,B\n1,2\n", "GPM")


def test_parse_abs_skips_blank_values_and_empty_series():
    head = "DATAFLOW,MEASURE: Measure,DATA_ITEM: Data Item,TIME_PERIOD: Time Period,OBS_VALUE\n"
    ok = head + "x,M1: a,GPM: g,2026-Q3,5\nx,M1: a,GPM: g,2026-Q2,\n"
    assert parse_abs(ok, "GPM") == {parse_month("2026-Q3"): 5.0}
    with pytest.raises(SourceError, match="GPM"):
        parse_abs(head + "x,M1: a,GPM: g,2026-Q2,\n", "GPM")


def test_parse_rba(h5, h1):
    assert parse_rba(h5, "GLFSURSA")[OCT_2026] == 4.9
    assert parse_rba(h5, "GLFOSVT")[AUG_2026] == 325.0
    assert parse_rba(h1, "GGDPCVGDP")[Q3_2026] == 720867


def test_parse_rba_missing_series(h5):
    with pytest.raises(SourceError, match="GLFOSVT"):
        parse_rba(h5.replace("GLFOSVT", "X"), "GLFOSVT")


def test_parse_rba_short_rows_and_empty_series():
    text = "﻿Title\nSeries ID,A,B\n31/10/2026,1.5\n30/09/2026,2.5,3.5\n"
    assert parse_rba(text, "A") == {parse_month("2026-10"): 1.5, parse_month("2026-09"): 2.5}
    assert parse_rba(text, "B") == {parse_month("2026-09"): 3.5}
    with pytest.raises(SourceError, match="C"):
        parse_rba("Series ID,A,C\n31/10/2026,1.5\n", "C")


def test_parse_indeed(ind):
    s = parse_indeed(ind)
    assert s[date(2026, 12, 4)] == 156.77
    assert s[date(2020, 2, 1)] == 100.0


def test_parse_indeed_missing_column():
    with pytest.raises(SourceError, match="indeed_job_postings_index_SA"):
        parse_indeed("date,variable\n2026-01-01,total postings\n")


def test_parse_abs_rejects_the_same_series_and_period_twice():
    text = "DATA_ITEM,TIME_PERIOD,OBS_VALUE\nGPM: Gross,2026-Q2,100\nGPM: Gross,2026-Q3,101\nGPM: Gross,2026-Q3,102\n"
    with pytest.raises(ValueError, match="2026-Q3"):
        parse_abs(text, "GPM")
    # another series sharing the period is fine
    ok = text.replace("GPM: Gross,2026-Q3,102", "GPM_PCA: Per person,2026-Q3,102")
    assert parse_abs(ok, "GPM") == {parse_month("2026-Q2"): 100.0, parse_month("2026-Q3"): 101.0}
