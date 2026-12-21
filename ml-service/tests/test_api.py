"""API tests: contract, validation, readiness and controlled errors."""

from __future__ import annotations

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from api.main import create_app
from inference.exceptions import InferenceFailureError

VALID_SYMBOL = "RELIANCE.NS"


@pytest.fixture(scope="module")
def client() -> TestClient:
    # raise_server_exceptions=False lets us assert on the 500 error body.
    with TestClient(create_app(), raise_server_exceptions=False) as test_client:
        yield test_client


def test_health_reports_ready(client: TestClient) -> None:
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["ready"] is True
    assert body["model_loaded"] is True
    assert body["model_version"] == "v1.0"
    assert body["artifacts"]["all_present"] is True


def test_model_status_is_ready(client: TestClient) -> None:
    response = client.get("/model-status")
    assert response.status_code == 200
    body = response.json()
    assert body["ready"] is True
    assert set(body["models"]) == {"cnn", "cnn_lstm", "cnn_gru"}


def test_predict_returns_documented_contract(client: TestClient) -> None:
    response = client.post("/predict", json={"symbol": VALID_SYMBOL})
    assert response.status_code == 200
    body = response.json()

    assert set(body) == {
        "symbol",
        "trend",
        "confidence",
        "risk",
        "indicators",
        "model_predictions",
        "ensemble",
        "explanation",
        "model_version",
    }
    assert body["symbol"] == VALID_SYMBOL
    assert body["trend"] in {"UP", "DOWN", "SIDEWAYS"}
    assert body["risk"] in {"LOW", "MEDIUM", "HIGH"}
    assert 0.0 <= body["confidence"] <= 1.0

    assert {"rsi", "sma", "ema", "momentum", "volatility"} <= set(body["indicators"])
    assert set(body["model_predictions"]) == {"cnn", "cnn_lstm", "cnn_gru"}
    for prediction in body["model_predictions"].values():
        assert {"probabilities", "trend", "confidence"} <= set(prediction)
    assert {"probabilities", "trend", "confidence", "weights"} <= set(body["ensemble"])
    assert {
        "summary",
        "supporting_factors",
        "risk_explanation",
        "disclaimer",
    } <= set(body["explanation"])
    assert body["model_version"] == "v1.0"


def test_predict_rejects_malformed_symbol(client: TestClient) -> None:
    response = client.post("/predict", json={"symbol": "../etc/passwd"})
    assert response.status_code == 422
    assert response.json()["error"] == "validation_error"
    assert "Traceback" not in response.text


def test_predict_rejects_unknown_symbol(client: TestClient) -> None:
    response = client.post("/predict", json={"symbol": "NO_SUCH_SYMBOL"})
    assert response.status_code == 422
    body = response.json()
    assert body["error"] == "invalid_symbol"
    assert "no historical data" in body["message"].lower()
    assert "Traceback" not in response.text


def test_insufficient_history_is_controlled(
    client: TestClient, tmp_path, monkeypatch: pytest.MonkeyPatch
) -> None:
    dates = pd.date_range("2024-01-01", periods=10, freq="D")
    pd.DataFrame(
        {
            "Date": dates,
            "Open": 100.0,
            "High": 101.0,
            "Low": 99.0,
            "Close": 100.0,
            "Volume": 1000,
        }
    ).to_csv(tmp_path / "SHORT.csv", index=False)
    monkeypatch.setattr("inference.predictor.DATA_RAW_DIR", tmp_path)

    response = client.post("/predict", json={"symbol": "SHORT"})
    assert response.status_code == 422
    assert response.json()["error"] == "insufficient_data"


def test_data_provider_failure_is_controlled(
    client: TestClient, tmp_path, monkeypatch: pytest.MonkeyPatch
) -> None:
    pd.DataFrame({"a": [1], "b": [2]}).to_csv(tmp_path / "BROKEN.csv", index=False)
    monkeypatch.setattr("inference.predictor.DATA_RAW_DIR", tmp_path)

    response = client.post("/predict", json={"symbol": "BROKEN"})
    assert response.status_code == 502
    assert response.json()["error"] == "data_provider_failure"


def test_model_not_ready_returns_503(client: TestClient) -> None:
    app = client.app
    original = app.state.service
    app.state.service = None
    try:
        predict_response = client.post("/predict", json={"symbol": VALID_SYMBOL})
        assert predict_response.status_code == 503
        assert predict_response.json()["error"] == "model_not_ready"

        status_response = client.get("/model-status")
        assert status_response.status_code == 503

        health_response = client.get("/health")
        assert health_response.status_code == 200
        assert health_response.json()["status"] == "degraded"
    finally:
        app.state.service = original


def test_inference_failure_never_exposes_stack_trace(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def explode(_symbol: str):
        raise InferenceFailureError("sensitive internal detail")

    monkeypatch.setattr(client.app.state.service, "predict", explode)
    response = client.post("/predict", json={"symbol": VALID_SYMBOL})
    assert response.status_code == 500
    body = response.json()
    assert body["error"] == "inference_failure"
    assert "Traceback" not in response.text
    assert "sensitive internal detail" in body["message"]  # controlled message only


def test_missing_trained_artifacts_fail_without_fabrication(
    tmp_path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """No synthetic fallback: absent artifacts produce a controlled 503."""
    import inference.artifacts as artifacts

    monkeypatch.setattr(
        artifacts,
        "_MODEL_ARTIFACTS",
        {name: tmp_path / f"{name}.pt" for name in ("cnn", "cnn_lstm", "cnn_gru")},
    )
    monkeypatch.setattr(artifacts, "_SCALER_ARTIFACT", tmp_path / "scaler.joblib")

    with TestClient(create_app(), raise_server_exceptions=False) as fresh_client:
        health = fresh_client.get("/health")
        assert health.status_code == 200
        assert health.json()["status"] == "degraded"

        response = fresh_client.post("/predict", json={"symbol": VALID_SYMBOL})
        assert response.status_code == 503
        assert response.json()["error"] == "model_loading_failure"
        assert "train_all" in response.json()["message"]


def test_unexpected_error_is_generic(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def explode(_symbol: str):
        raise RuntimeError("database password = hunter2")

    monkeypatch.setattr(client.app.state.service, "predict", explode)
    response = client.post("/predict", json={"symbol": VALID_SYMBOL})
    assert response.status_code == 500
    body = response.json()
    assert body == {"error": "internal_error", "message": "An internal error occurred."}
    assert "hunter2" not in response.text
    assert "Traceback" not in response.text
