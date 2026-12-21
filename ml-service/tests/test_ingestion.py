"""Ingestion-layer tests: column normalization, financial-integrity checks,
strict/no-repair policy, processed output, and the ``python -m`` CLI.

All fixtures are offline synthetic data.  Raw files are never modified.
"""

from __future__ import annotations

import json

import numpy as np
import pandas as pd
import pytest

from preprocessing.cleaning import (
    IngestionValidationError,
    ingest_csv,
    ingest_directory,
    main,
    normalize_columns,
    validate_csv,
    validate_frame,
)
from tests.data.conftest import make_frame


@pytest.fixture
def workdir(tmp_path: Path) -> dict[str, Path]:
    return {
        "raw": tmp_path / "raw",
        "processed": tmp_path / "processed",
        "reports": tmp_path / "processed" / "reports",
    }


def _store(frame: pd.DataFrame, path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    frame.to_csv(path, index=False)
    return path


@pytest.fixture
def valid_frame() -> pd.DataFrame:
    return make_frame(n=60)


@pytest.fixture
def valid_csv(valid_frame: pd.DataFrame, workdir: dict[str, Path]) -> Path:
    return _store(valid_frame, workdir["raw"] / "RELIANCE.NS.csv")


# ---------------------------------------------------------------------------
# column normalization
# ---------------------------------------------------------------------------
def test_normalize_aliases_variations(valid_frame: pd.DataFrame) -> None:
    renamed = valid_frame.rename(columns={
        "Date": "TIMESTAMP", "Open": "OPEN", "High": "HIGH",
        "Low": "LOW", "Close": "CLOSE", "Volume": "TOTTRDQTY",
    })
    normalized, meta = normalize_columns(renamed)
    assert "Date" in normalized.columns and "Volume" in normalized.columns
    assert (pd.to_datetime(normalized["Date"]) == pd.to_datetime(valid_frame["Date"])).all()
    assert meta["dropped_columns"] == []


def test_volume_precedence_over_tottrdqty(valid_frame: pd.DataFrame) -> None:
    renamed = valid_frame.rename(columns={"Volume": "VOLUME"})
    renamed["TOTTRDQTY"] = renamed["VOLUME"] * 100
    normalized, meta = normalize_columns(renamed)
    assert meta["column_mapping"]["VOLUME"] == "Volume"
    assert "TOTTRDQTY" in meta["dropped_columns"]
    assert (normalized["Volume"] == valid_frame["Volume"]).all()


def test_mixed_case_and_punctuation_aliases(valid_frame: pd.DataFrame) -> None:
    renamed = valid_frame.rename(columns={
        "Date": "  date ", "Open": "open", "High": "high", "Low": "low",
        "Close": "close", "Volume": "volume",
    })
    normalized, meta = normalize_columns(renamed)
    assert meta["column_mapping"] == {"  date ": "Date", "open": "Open",
                                      "high": "High", "low": "Low",
                                      "close": "Close", "volume": "Volume"}


# ---------------------------------------------------------------------------
# validation checks (no repair)
# ---------------------------------------------------------------------------
def test_valid_frame_passes(valid_frame: pd.DataFrame) -> None:
    report = validate_frame(valid_frame, "RELIANCE.NS")
    assert report.passed
    assert report.row_count == 60
    assert report.trading_days == 60
    assert report.duplicate_count == 0
    assert report.total_missing == 0
    assert report.date_range == {"first": "2020-01-01", "last": valid_frame["Date"].iloc[-1].strftime("%Y-%m-%d")}


def test_duplicate_date_detected(valid_frame: pd.DataFrame) -> None:
    dup = pd.concat([valid_frame, valid_frame.iloc[-1:]], ignore_index=True)
    report = validate_frame(dup, "X.NS")
    assert report.duplicate_count == 1
    assert not report.passed
    codes = {i.code for i in report.issues}
    assert "DUPLICATE_DATE" in codes


def test_missing_ohlcv_detected(valid_frame: pd.DataFrame) -> None:
    broken = valid_frame.copy()
    broken.loc[10, "Close"] = np.nan
    report = validate_frame(broken, "X.NS")
    assert not report.passed
    assert report.missing_values.get("Close") == 1
    assert "MISSING_OHLCV" in {i.code for i in report.issues}


def test_negative_price_detected(valid_frame: pd.DataFrame) -> None:
    broken = valid_frame.copy()
    broken.loc[5, "Low"] = -1.0
    report = validate_frame(broken, "X.NS")
    assert report.negative_prices == 1 and not report.passed
    assert "NEGATIVE_PRICE" in {i.code for i in report.issues}


def test_high_lt_low_detected(valid_frame: pd.DataFrame) -> None:
    broken = valid_frame.copy()
    broken.loc[8, "High"] = broken.loc[8, "Low"] - 1.0
    report = validate_frame(broken, "X.NS")
    assert report.invalid_ohlc_relationships["high_lt_low"] == 1
    assert not report.passed


def test_open_outside_high_low_detected(valid_frame: pd.DataFrame) -> None:
    broken = valid_frame.copy()
    broken.loc[12, "Open"] = broken.loc[12, "High"] + 5.0
    report = validate_frame(broken, "X.NS")
    assert report.invalid_ohlc_relationships["open_outside_high_low"] == 1
    assert not report.passed


def test_negative_and_zero_volume(valid_frame: pd.DataFrame) -> None:
    broken = valid_frame.copy()
    broken.loc[3, "Volume"] = -100
    report = validate_frame(broken, "X.NS")
    assert report.invalid_volume["negative"] == 1 and not report.passed
    assert "NEGATIVE_VOLUME" in {i.code for i in report.issues}
    # a single zero-volume session is suspicious but not fatal
    sparse = valid_frame.copy()
    sparse.loc[4, "Volume"] = 0
    rep2 = validate_frame(sparse, "X.NS")
    assert rep2.invalid_volume["zero"] == 1 and rep2.passed
    # a fully zero-volume series is fatal
    dead = valid_frame.copy()
    dead["Volume"] = 0
    rep3 = validate_frame(dead, "X.NS")
    assert not rep3.passed
    assert any(i.code == "ZERO_VOLUME" and i.severity == "ERROR" for i in rep3.issues)


def test_invalid_numeric_detected(valid_frame: pd.DataFrame) -> None:
    broken = valid_frame.copy()
    broken["Close"] = broken["Close"].astype(object)
    broken.loc[6, "Close"] = "not-a-number"
    report = validate_frame(broken, "X.NS")
    assert not report.passed
    assert report.invalid_numerical_values.get("Close") == 1
    assert "INVALID_NUMERIC" in {i.code for i in report.issues}


def test_float_noise_does_not_trip_ohlc_relationship() -> None:
    # adjusted-price rounding noise: Close/High/Low are identical to 1e-13
    frame = make_frame(n=5)
    frame.loc[2, ["Open", "High", "Low", "Close"]] = 819.740417
    report = validate_frame(frame, "X.NS")
    assert report.passed
    assert report.invalid_ohlc_relationships == {"high_lt_low": 0,
                                                 "open_outside_high_low": 0,
                                                 "close_outside_high_low": 0}


def test_genuine_minor_violation_detected() -> None:
    # a real (>= 1 paise) outside-range close must still fail
    frame = make_frame(n=5)
    frame.loc[2, "Close"] = frame.loc[2, "High"] + 0.01
    report = validate_frame(frame, "X.NS")
    assert not report.passed
    assert report.invalid_ohlc_relationships["close_outside_high_low"] == 1


def test_missing_date_gap_detected() -> None:
    frame = make_frame(n=12, start="2024-02-01")  # Thu .. mid-Feb
    # drop Thu-Fri sessions to force a >4-day calendar hole (Fri->Thu)
    df = frame.drop(index=[2, 3, 4]).reset_index(drop=True)
    report = validate_frame(df, "X.NS")
    assert report.missing_dates >= 1
    assert any(i.code == "MISSING_DATE_GAP" for i in report.issues)


def test_missing_column_detected(valid_frame: pd.DataFrame) -> None:
    report = validate_frame(valid_frame.drop(columns=["Volume"]), "X.NS")
    assert not report.passed
    assert any(i.code == "MISSING_COLUMNS" for i in report.issues)


def test_human_readable_column_variant_timestamp(valid_frame: pd.DataFrame) -> None:
    renamed = valid_frame.rename(columns={"Date": "TIMESTAMP"})
    report = validate_frame(renamed, "X.NS")
    assert report.passed
    assert report.column_mapping["TIMESTAMP"] == "Date"


# ---------------------------------------------------------------------------
# process / output lifecycle
# ---------------------------------------------------------------------------
def test_ingest_csv_writes_clean_output_and_preserves_raw(
    valid_csv: Path, workdir: dict[str, Path]
) -> None:
    raw_before = valid_csv.read_bytes()
    report, out_path = ingest_csv(
        valid_csv, processed_dir=workdir["processed"],
        report_dir=workdir["reports"],
    )
    assert report.passed and out_path is not None
    assert out_path.name == "RELIANCE.NS.csv"
    assert out_path.parent == workdir["processed"]
    assert valid_csv.read_bytes() == raw_before  # raw untouched

    out = pd.read_csv(out_path)
    assert list(out.columns) == ["Date", "Open", "High", "Low", "Close", "Volume"]
    assert pd.to_datetime(out["Date"]).is_monotonic_increasing
    assert (workdir["reports"] / "RELIANCE.NS.ingestion_report.json").exists()


def test_strict_raises_and_writes_no_output(
    valid_frame: pd.DataFrame, workdir: dict[str, Path]
) -> None:
    bad = valid_frame.copy()
    bad.loc[2, "Close"] = -5.0
    raw = _store(bad, workdir["raw"] / "BAD.NS.csv")
    with pytest.raises(IngestionValidationError):
        ingest_csv(raw, processed_dir=workdir["processed"], report_dir=workdir["reports"])
    assert not (workdir["processed"] / "BAD.NS.csv").exists()  # no dirty clean file
    assert (workdir["reports"] / "BAD.NS.ingestion_report.json").exists()  # report yes


def test_force_writes_verbatim_not_repaired(
    valid_frame: pd.DataFrame, workdir: dict[str, Path]
) -> None:
    bad = valid_frame.copy()
    bad.loc[2, "Close"] = -5.0
    raw = _store(bad, workdir["raw"] / "FORCE.NS.csv")
    report, out_path = ingest_csv(raw, processed_dir=workdir["processed"],
                                  report_dir=workdir["reports"], force=True,
                                  strict=False)
    assert out_path is not None and not report.passed
    out = pd.read_csv(out_path)
    assert out.loc[2, "Close"] == -5.0  # copied verbatim, never repaired


def test_nostrict_returns_failed_report_without_raising(
    valid_frame: pd.DataFrame, workdir: dict[str, Path]
) -> None:
    bad = valid_frame.copy()
    bad.loc[2, "Close"] = -5.0
    raw = _store(bad, workdir["raw"] / "NOSTRICT.NS.csv")
    report, out_path = ingest_csv(raw, processed_dir=workdir["processed"],
                                  report_dir=workdir["reports"], strict=False)
    assert not report.passed and out_path is None


def test_bulk_directory_ingest(valid_frame: pd.DataFrame, workdir: dict[str, Path]) -> None:
    _store(valid_frame, workdir["raw"] / "AAA.NS.csv")
    _store(valid_frame, workdir["raw"] / "BBB.NS.csv")
    broken = valid_frame.copy()
    broken.loc[0, "High"] = broken.loc[0, "Low"] - 1.0
    _store(broken, workdir["raw"] / "CCC.NS.csv")

    summary = ingest_directory(workdir["raw"], processed_dir=workdir["processed"],
                               report_dir=workdir["reports"])
    assert summary["total"] == 3
    assert summary["passed"] == 2
    assert summary["failed"] == ["CCC.NS"]
    assert summary["processed_written"] == 2
    assert (workdir["processed"] / "AAA.NS.csv").exists()
    assert not (workdir["processed"] / "CCC.NS.csv").exists()
    reports = list((workdir["reports"]).glob("*.json"))
    assert len(reports) == 3


def test_validation_report_contains_contract_fields(valid_frame: pd.DataFrame) -> None:
    report = validate_frame(valid_frame, "FIELD.NS")
    payload = report.as_dict()
    for key in ("row_count", "date_range", "trading_days", "missing_values",
                "duplicate_count", "invalid_numerical_values",
                "invalid_ohlc_relationships", "issues"):
        assert key in payload
    assert json.loads(report.to_json()) == payload


# ---------------------------------------------------------------------------
# CLI (python -m preprocessing.cleaning)
# ---------------------------------------------------------------------------
def test_cli_success(valid_csv: Path, workdir: dict[str, Path]) -> None:
    code = main(["--input", str(valid_csv), "--processed-dir", str(workdir["processed"]),
                 "--report-dir", str(workdir["reports"])])
    assert code == 0
    assert (workdir["processed"] / "RELIANCE.NS.csv").exists()


def test_cli_failure_exit_1(valid_frame: pd.DataFrame, workdir: dict[str, Path]) -> None:
    bad = valid_frame.copy()
    bad.loc[0, "Volume"] = -1
    raw = _store(bad, workdir["raw"] / "FAIL.NS.csv")
    code = main(["--input", str(raw), "--processed-dir", str(workdir["processed"]),
                 "--report-dir", str(workdir["reports"])])
    assert code == 1
    assert not (workdir["processed"] / "FAIL.NS.csv").exists()


def test_cli_missing_input_exit_2(workdir: dict[str, Path]) -> None:
    assert main(["--input", str(workdir["raw"] / "nope.csv")]) == 2


def test_cli_directory_mode(valid_frame: pd.DataFrame, workdir: dict[str, Path]) -> None:
    _store(valid_frame, workdir["raw"] / "AAA.NS.csv")
    bad = valid_frame.copy()
    bad.loc[0, "Close"] = -1.0
    _store(bad, workdir["raw"] / "BBB.NS.csv")
    code = main(["--input", str(workdir["raw"]), "--processed-dir", str(workdir["processed"]),
                 "--report-dir", str(workdir["reports"])])
    assert code == 1  # one file failed
    assert (workdir["processed"] / "AAA.NS.csv").exists()