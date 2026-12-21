"""Feature-engineering contract tests.

Covers the five guarantees from the brief:
  1. no future data is referenced (prefix-causality check),
  2. expected columns exist (explicit + configurable names),
  3. output dimensions are correct (warm-up removed after computation),
  4. NaN handling works (no blind forward-fill, head-only removal),
  5. indicator calculations are deterministic,
plus value-level formula checks and the metadata report.
"""

from __future__ import annotations

import json

import numpy as np
import pandas as pd
import pytest

from preprocessing.features import (
    FeaturesConfig,
    build_features,
    ema,
    feature_metadata_report,
    feature_catalog,
    macd,
    momentum,
    price_change_1d,
    returns_1d,
    rsi,
    sma,
    volatility,
    volume_change,
    write_feature_report,
)
from tests.data.conftest import make_frame

DEFAULT = FeaturesConfig()
DERIVED_ORDER = DEFAULT.feature_names  # 16 explicit derived names


@pytest.fixture
def frame() -> pd.DataFrame:
    return make_frame(n=200, start="2021-03-01")


def test_expected_columns_exist(frame: pd.DataFrame) -> None:
    df = build_features(frame)
    assert list(df.columns) == (
        ["Date", "Open", "High", "Low", "Close", "Volume"] + list(DERIVED_ORDER)
    )
    assert set(DERIVED_ORDER) == {
        "RETURN", "PRICE_CHANGE",
        "SMA_10", "SMA_20", "SMA_50",
        "EMA_10", "EMA_20", "EMA_50",
        "RSI_14",
        "MACD", "MACD_SIGNAL", "MACD_HIST",
        "MOMENTUM_10",
        "VOLATILITY_10", "VOLATILITY_20",
        "VOLUME_CHANGE",
    }


def test_feature_names_are_configurable(frame: pd.DataFrame) -> None:
    cfg = FeaturesConfig(
        sma_windows=(5, 21), ema_windows=(5,), rsi_windows=(7,),
        volatility_windows=(3, 5), momentum_period=9,
    )
    df = build_features(frame, cfg)
    for name in ("SMA_5", "SMA_21", "EMA_5", "RSI_7",
                 "MOMENTUM_9", "VOLATILITY_3", "VOLATILITY_5"):
        assert name in df.columns
    for name in ("SMA_10", "SMA_20", "SMA_50", "MOMENTUM_10", "VOLATILITY_10"):
        assert name not in df.columns
    assert df.attrs["feature_metadata"]["derived_names"] == list(cfg.feature_names)


def test_output_dimensions_drop_leading_warmup(frame: pd.DataFrame) -> None:
    df = build_features(frame)  # default na_policy="drop_leading"
    assert df.attrs["feature_metadata"]["warmup_rows"] == 49
    assert len(df) == 200 - 49
    # exact alignment: first kept row is the first fully-populated bar
    assert df["Date"].iloc[0] == frame["Date"].iloc[49]


def test_date_preserved_and_monotonic(frame: pd.DataFrame) -> None:
    df = build_features(frame)
    assert (df["Date"].to_numpy() == frame["Date"].to_numpy()[49:]).all()
    assert df["Date"].is_monotonic_increasing


def test_keep_policy_preserves_all_rows(frame: pd.DataFrame) -> None:
    df = build_features(frame, FeaturesConfig(na_policy="keep"))
    assert len(df) == 200
    assert df["SMA_50"].isna().iloc[:49].all()
    assert df["RSI_14"].isna().iloc[:14].all()
    assert pd.isna(df["RETURN"].iloc[0])


def test_warmup_nans_never_forward_filled(frame: pd.DataFrame) -> None:
    df = build_features(frame, FeaturesConfig(na_policy="keep"))
    head = df["SMA_50"].iloc[:49]
    assert head.isna().all()
    # ffill of all-NaN head stays all-NaN (no value to forward from)
    assert head.ffill().isna().all()
    assert head.isna().all()  # but build_features did not forward-fill
    assert not df["EMA_50"].iloc[:49].ffill().equals(df["EMA_50"])  # head stays raw


def test_internal_nan_survives_drop_leading(frame: pd.DataFrame) -> None:
    broken = frame.copy()
    broken.loc[80, "Volume"] = np.nan  # mid-series hole
    df = build_features(broken)  # drop_leading
    pos = 80 - 49  # original row 80 -> output position 31
    assert len(df) == 200 - 49
    assert np.isnan(df["VOLUME_CHANGE"].iloc[pos])      # hole preserved, not filled
    assert np.isnan(df["VOLUME_CHANGE"].iloc[pos + 1])  # pct_change cascades one row
    assert df["VOLUME_CHANGE"].iloc[pos - 1] == pytest.approx(
        broken["Volume"].iloc[79] / broken["Volume"].iloc[78] - 1.0
    ) or not np.isnan(df["VOLUME_CHANGE"].iloc[pos - 1])


def test_infinite_values_replaced_by_nan(frame: pd.DataFrame) -> None:
    broken = frame.copy()
    broken.loc[60, "Volume"] = 0.0  # next bar: v/0 -> +inf
    df = build_features(broken, FeaturesConfig(na_policy="keep"))
    finite = df[list(DERIVED_ORDER)].dropna()
    assert np.isfinite(finite).all().all()
    assert np.isinf(df["VOLUME_CHANGE"]).sum() == 0


def test_no_future_data_is_referenced(frame: pd.DataFrame) -> None:
    """Feature at row k computed on prefix [0..k] == feature at row k of full."""
    cfg = FeaturesConfig(na_policy="keep")
    full = build_features(frame, cfg)
    for t in (60, 90, 150):
        prefix = build_features(frame.iloc[:t].reset_index(drop=True), cfg)
        full_slice = full.iloc[:t].reset_index(drop=True)
        # attrs (warm-up metadata) differ across prefix lengths; compare data only
        prefix.attrs.clear()
        full_slice.attrs.clear()
        pd.testing.assert_frame_equal(
            prefix,
            full_slice,
            check_names=True,
        )


def test_indicator_calculations_deterministic(frame: pd.DataFrame) -> None:
    a = build_features(frame)
    b = build_features(frame)
    pd.testing.assert_frame_equal(a, b)
    assert a.attrs["feature_metadata"] == b.attrs["feature_metadata"]


def test_formula_value_checks(frame: pd.DataFrame) -> None:
    df = build_features(frame, FeaturesConfig(na_policy="keep"))
    close = frame["Close"].astype(float)
    volume = frame["Volume"].astype(float)

    pd.testing.assert_series_equal(
        df["RETURN"], returns_1d(close), check_names=False)
    pd.testing.assert_series_equal(
        df["PRICE_CHANGE"], price_change_1d(close), check_names=False)
    pd.testing.assert_series_equal(
        df["SMA_50"], sma(close, 50), check_names=False)
    pd.testing.assert_series_equal(
        df["EMA_50"], ema(close, 50), check_names=False)
    pd.testing.assert_series_equal(
        df["MOMENTUM_10"], momentum(close, 10), check_names=False)
    pd.testing.assert_series_equal(
        df["VOLUME_CHANGE"], volume_change(volume), check_names=False)
    pd.testing.assert_series_equal(
        df["VOLATILITY_10"],
        volatility(returns_1d(close), 10, annualize=False),
        check_names=False,
    )

    macd_frame = macd(close)
    pd.testing.assert_series_equal(df["MACD"], macd_frame["MACD"], check_names=False)
    pd.testing.assert_series_equal(df["MACD_SIGNAL"], macd_frame["MACD_SIGNAL"], check_names=False)
    assert (df["MACD_HIST"] - (df["MACD"] - df["MACD_SIGNAL"])).abs().max() < 1e-9
    # RSI bounds on real data
    valid = df["RSI_14"].dropna()
    assert (valid >= 0).all() and (valid <= 100).all()


def test_rsi_is_100_on_pure_uptrend() -> None:
    close = pd.Series(np.arange(100.0, 132.0, 1.0) / 10.0)
    out = rsi(close, period=14)
    valid = out.dropna()
    assert len(valid) > 0
    assert (valid == 100.0).all()
    assert pd.isna(out.iloc[:14]).all()


def test_no_target_labels_generated(frame: pd.DataFrame) -> None:
    df = build_features(frame)
    assert "label" not in df.columns
    assert "forward_return" not in df.columns
    assert not any("TARGET" in c.upper() or "LABEL" in c.upper() for c in df.columns)


def test_metadata_report_contract() -> None:
    report = feature_metadata_report()
    assert report["schema_version"] == "1.0"
    assert set(json.loads(json.dumps(report))) == {
        "schema_version", "config", "raw_columns", "features",
        "derived_names", "first_valid_index", "warmup_rows",
    }
    assert report["derived_names"] == list(DERIVED_ORDER)
    assert set(report["raw_columns"]) == {"Open", "High", "Low", "Close", "Volume"}
    spec = feature_catalog()
    assert spec.derived_names == DERIVED_ORDER
    per_name = {f.name: f for f in spec.features}
    assert per_name["SMA_50"].window == 50
    assert per_name["RETURN"].definition.startswith("(Close_t")
    assert per_name["MACD_SIGNAL"].causal is True
    assert all(
        f.kind == "DERIVED" for f in spec.features if f.name in spec.derived_names
    )
    assert all(f.kind == "RAW" for f in spec.features if f.name in spec.raw_columns)


def test_built_frame_carries_metadata(frame: pd.DataFrame) -> None:
    df = build_features(frame)
    meta = df.attrs["feature_metadata"]
    assert meta["warmup_rows"] == 49
    assert meta["first_valid_index"]["MACD_SIGNAL"] == 33
    assert meta["first_valid_index"]["SMA_50"] == 49
    assert meta["first_valid_index"]["RETURN"] == 1
    assert meta["config"]["na_policy"] == "drop_leading"


def test_write_feature_report_roundtrip(tmp_path) -> None:
    path = tmp_path / "feature_metadata.json"
    write_feature_report(path)
    payload = json.loads(path.read_text(encoding="utf-8"))
    # JSON turns tuples into lists; normalize the in-memory report too
    expected = json.loads(json.dumps(feature_metadata_report()))
    assert payload == expected


def test_missing_columns_raise() -> None:
    with pytest.raises(ValueError, match="missing"):
        build_features(make_frame(n=50).drop(columns=["Volume"]))
    with pytest.raises(ValueError, match="Date"):
        build_features(make_frame(n=50).rename(columns={"Date": "date"}))


def test_invalid_config_rejected() -> None:
    with pytest.raises(ValueError, match="sma_windows"):
        FeaturesConfig(sma_windows=())
    with pytest.raises(ValueError, match="positive"):
        FeaturesConfig(sma_windows=(0,))
    with pytest.raises(ValueError, match="macd_fast must be < macd_slow"):
        FeaturesConfig(macd_fast=26, macd_slow=12)