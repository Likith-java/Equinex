# AI-Based Stock Trend and Risk Analysis System

Deep-learning pipeline (1D CNN, CNN-LSTM, CNN-GRU, probability ensemble) for
classifying **UP / DOWN / SIDEWAYS** from Indian equity OHLCV + engineered
technical indicators.

## Status: Phase 2 — ML repository layer (complete)

The ML codebase is stood up in layers. Everything except the neural networks
themselves is implemented and unit-tested:

* **Config** (`config/config.py`) — single source of truth for acquisition +
  ML settings (window 30, horizon 5, UP/DOWN thresholds, train/val/test ratios,
  batch size, epochs, LR, seed, model weights, risk thresholds, feature list).
* **Preprocessing** — `cleaning` (schema/date/dup/row gates),
  `features` (13 causal indicators incl. Wilder RSI, MACD, annualized vol),
  `labels` (forward-return UP/DOWN/SIDEWAYS), `sequences` (chronological
  split → per-stock windows; cross-stock windows are structurally impossible).
* **Models** — registry (`cnn`, `cnn_lstm`, `cnn_gru`), the
  `BaseSequenceClassifier` contract, and the deterministic ensemble
  (`combine_probabilities`).  Architectures **wire up but raise
  `NotImplementedError`** until the deep-learning stage.
* **Training** (`training/`) — shared seed/logging/snapshot machinery,
  `prepare_sequences` (truthful windowed dataset prep over `data/raw/`), and
  three CLI entry points (`train_cnn.py`, `train_cnn_lstm.py`,
  `train_cnn_gru.py`) that currently prepare data then report "deferred".
* **Evaluation** (`evaluation/`) — pure-NumPy metrics (accuracy, directional
  accuracy, precision/recall/F1, macro-F1, class balance) + optional
  matplotlib plots.
* **Risk** (`risk/risk_engine.py`) — deterministic LOW/MEDIUM/HIGH from
  P(DOWN), P(UP) and annualized volatility with configurable thresholds.
* **Explanation** (`explanation/`) — number-driven, template-based human text.
* **API** (`api/main.py`) — FastAPI app contract (`GET /health`,
  `POST /ai/predict`).  FastAPI is optional; without it the module imports
  cleanly.  `/ai/predict` honestly returns `501 status=deferred` (no
  fabricated numbers) until models are served.
* **Tests** — 116 passing (`python -m pytest tests -q`), all offline.

Deliberate non-goal of this phase: no deep-learning architectures, no fake
metrics, no invented datasets, no random splits.

See `data/README.md` for the acquisition layer's full documentation.

## Quick start

```bash
python -m pytest tests -q                  # all offline unit tests (116)
python data/download_data.py --limit 20    # 20-stock smoke test
python data/download_data.py               # full universe (resumable)
python data/download_data.py --force       # redownload everything
python -m preprocessing.cleaning --input data/raw   # validate + ingest (reports in data/processed/reports/)
python -m preprocessing.cleaning --input data/raw/RELIANCE.NS.csv  # single symbol (exit 0/1/2)
pip install -r requirements.txt            # includes torch, FastAPI, sklearn
python -m training.train_all               # real training on all 260 CSVs
uvicorn api.main:app --reload              # http://127.0.0.1:8000
```

## FastAPI service

Start with `uvicorn api.main:app --reload`. Models, the scaler and artifact
validation are performed **once at startup**; requests only run inference.
The service uses **only genuinely trained artifacts** written by
`python -m training.train_all` into `inference/artifacts/` — there are no
placeholder weights, no synthetic scaler and no random inference-time weights.
If those artifacts are absent or invalid, startup reports `model_loading_failure`
(HTTP 503) instead of silently fabricating predictions.

| Method | Path            | Purpose                                              |
| ------ | --------------- | ---------------------------------------------------- |
| `GET`  | `/health`       | Liveness/readiness summary (always HTTP 200).        |
| `GET`  | `/model-status` | Detailed readiness; HTTP 503 while models unavailable. |
| `POST` | `/predict`      | Run inference for one symbol.                        |

Example:

```bash
curl -X POST http://127.0.0.1:8000/predict \
  -H 'Content-Type: application/json' \
  -d '{"symbol": "RELIANCE.NS"}'
```

Response fields: `symbol`, `trend` (`UP`/`DOWN`/`SIDEWAYS`), `confidence`,
`risk` (`LOW`/`MEDIUM`/`HIGH`), `indicators`, `model_predictions`
(`cnn`, `cnn_lstm`, `cnn_gru`), `ensemble`, `explanation`, `model_version`.

Controlled errors are JSON bodies (`{"error": ..., "message": ...}`) with
appropriate status codes: invalid symbol / insufficient data (422), data-provider
failure (502), model loading / not ready (503), inference failure (500).
Stack traces are logged server-side only and never returned to clients.

Run the API tests with `python -m pytest tests/test_api.py -q`.

## Pipeline roadmap

```text
OHLCV
 ↓
Ingestion & Validation        ← preprocessing/cleaning
 ↓
Feature Engineering           ← preprocessing/features
Target Generation             ← preprocessing/labels
 ↓
Chronological Split        (train → validation → test; never random)
Scalers fit on train only     ← training.common.prepare_training_data
 ↓
30-Day Sequences           (configurable WINDOW_SIZE, per-stock generation only)
 ↓
CNN / CNN-LSTM / CNN-GRU      ← real PyTorch training (training/train_all.py)
 ↓
Probability Ensemble          ← models/ensemble.py
 ↓
Risk Engine                   ← risk/risk_engine.py
 ↓
Explanation Engine            ← explanation/explanation_engine.py
 ↓
FastAPI
```