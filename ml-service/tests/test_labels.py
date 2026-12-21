"""Label-contract tests: forward returns, thresholds, tail NaN semantics."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from config.config import SUPPORTED_CLASSES
from preprocessing.labels import (
    CLASS_TO_INDEX,
    TargetConfig,
    create_target_labels,
    forward_return,
    label_series,
    index_to_class,
)

UP, DOWN, SIDEWAYS = SUPPORTED_CLASSES
WINDOW = 30

# Close path chosen so every forward return lands on a known side of the
# 0.02 / -0.02 band for horizon 1 and 2.
CLOSE = [100.0, 101.0, 99.0, 102.0, 98.0, 105.0, 90.0, 110.0]


def _make_df(close: list[float]) -> pd.DataFrame:
    return pd.DataFrame(
        {
            "Date": pd.bdate_range(start="2021-01-04", periods=len(close)),
            "Close": close,
            "Volume": [1000 + i for i in range(len(close))],
        }
    )


def _expected(horizon: int, up_threshold: float, down_threshold: float) -> list:
    labels = []
    for t in range(len(CLOSE)):
        if t + horizon >= len(CLOSE):
            labels.append(np.nan)
            continue
        ret = CLOSE[t + horizon] / CLOSE[t] - 1.0
        if ret >= up_threshold:
            labels.append(CLASS_TO_INDEX[UP])
        elif ret <= -down_threshold:
            labels.append(CLASS_TO_INDEX[DOWN])
        else:
            labels.append(CLASS_TO_INDEX[SIDEWAYS])
    return labels


def test_forward_return_matches_lookup() -> None:
    close = pd.Series([100.0, 102.0, 99.0, 101.0, 110.0, 90.0, 105.0, 98.0])
    fr = forward_return(close, horizon=3)
    assert fr.loc[close.index[0]] == pytest.approx(101.0 / 100.0 - 1.0)
    assert fr.loc[close.index[1]] == pytest.approx(110.0 / 102.0 - 1.0)
    assert fr.loc[close.index[3]] == pytest.approx(105.0 / 101.0 - 1.0)
    assert np.isnan(fr.loc[close.index[5]])  # trailing H bars have no truth
    assert np.isnan(fr.loc[close.index[6]])
    assert np.isnan(fr.loc[close.index[7]])


def test_label_series_maps_thresholds() -> None:
    fr = pd.Series([0.02, -0.02, 0.004, -0.004, 0.0, 0.006])
    labels = label_series(fr, up_threshold=0.005, down_threshold=0.005)
    assert labels.iloc[0] == CLASS_TO_INDEX["UP"]          # +2% -> UP
    assert labels.iloc[1] == CLASS_TO_INDEX["DOWN"]        # -2% -> DOWN
    assert labels.iloc[2] == CLASS_TO_INDEX["SIDEWAYS"]    # +0.4% within band
    assert labels.iloc[3] == CLASS_TO_INDEX["SIDEWAYS"]    # -0.4% within band
    assert labels.iloc[4] == CLASS_TO_INDEX["SIDEWAYS"]    # exact zero
    assert labels.iloc[5] == CLASS_TO_INDEX["UP"]          # +0.6% clears threshold
    assert labels.isna().sum() == 0


def test_class_index_roundtrip() -> None:
    for name in SUPPORTED_CLASSES:
        idx = CLASS_TO_INDEX[name]
        assert index_to_class(idx) == name


def test_create_target_labels_known_labels() -> None:
    """Manually verified labels for horizon=1, up=down=0.02.

    forward returns: [+1.0%, -1.98%, +3.03%, -3.92%, +7.14%, -14.29%, +22.2%, NaN]
    -> [SIDEWAYS, SIDEWAYS, UP, DOWN, UP, DOWN, UP, NaN]
    """
    df = _make_df(CLOSE)
    labelled, distribution, metadata = create_target_labels(
        df, TargetConfig(prediction_horizon=1, up_threshold=0.02, down_threshold=0.02)
    )

    expected = _expected(1, 0.02, 0.02)
    got = labelled["target"].tolist()
    for e, g in zip(expected, got):
        if np.isnan(e):
            assert pd.isna(g)
        else:
            assert g == e

    # Input not mutated; only the target column was added.
    assert "target" not in df.columns
    assert "forward_return" not in labelled.columns
    assert set(labelled.columns) == set(df.columns) | {"target"}
    assert metadata["target_is_feature"] is False
    assert metadata["future_return_used_as_feature"] is False

    # Distribution over the 7 labelled rows.
    assert distribution["total_labelled"] == 7
    assert distribution["classes"][UP]["count"] == 3
    assert distribution["classes"][DOWN]["count"] == 2
    assert distribution["classes"][SIDEWAYS]["count"] == 2
    assert distribution["imbalance"]["ratio"] == pytest.approx(3 / 2)
    assert distribution["imbalance"]["majority_class"] == UP
    # DOWN and SIDEWAYS tie at 2; tie-break is deterministic by class order.
    assert distribution["imbalance"]["minority_class"] == SIDEWAYS

    # Metadata.
    assert metadata["prediction_horizon"] == 1
    assert metadata["up_threshold"] == 0.02
    assert metadata["down_threshold"] == 0.02
    assert metadata["n_rows"] == 8
    assert metadata["n_unlabelled"] == 1
    assert metadata["unlabelled_positions"] == [str(df["Date"].iloc[-1])]
    assert "experimental project parameters" in metadata["parameters_note"].lower()
    assert "universal financial rules" in metadata["parameters_note"].lower()


def test_create_target_labels_configurable_horizon_and_thresholds() -> None:
    """horizon=2 with a wider band: only two UP, one DOWN, three SIDEWAYS."""
    df = _make_df(CLOSE)
    labelled, distribution, metadata = create_target_labels(
        df, TargetConfig(prediction_horizon=2, up_threshold=0.03, down_threshold=0.03)
    )

    expected = _expected(2, 0.03, 0.03)
    got = labelled["target"].tolist()
    for e, g in zip(expected, got):
        if np.isnan(e):
            assert pd.isna(g)
        else:
            assert g == e

    assert distribution["total_labelled"] == 6
    assert distribution["classes"][UP]["count"] == 1
    assert distribution["classes"][DOWN]["count"] == 1
    assert distribution["classes"][SIDEWAYS]["count"] == 4
    assert distribution["imbalance"]["ratio"] == pytest.approx(4.0)
    assert distribution["imbalance"]["majority_class"] == SIDEWAYS
    assert metadata["n_unlabelled"] == 2
    assert metadata["prediction_horizon"] == 2


def test_tail_rows_without_future_data_are_nan_never_incorrect() -> None:
    """The final H rows must be NaN, never forced into a class."""
    df = _make_df(CLOSE)
    for horizon in (1, 2, 3):
        labelled, _, metadata = create_target_labels(
            df, TargetConfig(prediction_horizon=horizon, up_threshold=0.005, down_threshold=0.005)
        )
        tail = labelled["target"].iloc[-horizon:]
        assert tail.isna().all(), f"horizon={horizon} tail must be NaN"
        assert metadata["n_unlabelled"] == horizon
        assert len(metadata["unlabelled_positions"]) == horizon
        # Every labelled row holds a valid class index.
        labelled_part = labelled["target"].dropna()
        assert set(labelled_part).issubset({CLASS_TO_INDEX[c] for c in SUPPORTED_CLASSES})


def test_create_target_labels_accepts_settings() -> None:
    """Duck-typed config (config.config.Settings) works end to end."""
    from config.config import Settings

    settings = Settings(prediction_horizon=1, up_threshold=0.02, down_threshold=0.02)
    df = _make_df(CLOSE)
    labelled, distribution, metadata = create_target_labels(df, settings)
    expected = _expected(1, 0.02, 0.02)
    assert labelled["target"].tolist() == pytest.approx(expected, nan_ok=True)
    assert distribution["total_labelled"] == 7


def test_create_target_labels_rejects_bad_config() -> None:
    df = _make_df(CLOSE)
    with pytest.raises(ValueError, match="prediction_horizon must be >= 1"):
        create_target_labels(df, TargetConfig(prediction_horizon=0))
    with pytest.raises(ValueError, match="must be > 0"):
        create_target_labels(df, TargetConfig(up_threshold=0.0))
    with pytest.raises(ValueError, match="requires a 'Close' column"):
        create_target_labels(df.drop(columns=["Close"]), TargetConfig())