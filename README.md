# Equinex

**Equinex** is a full-stack decision-support dashboard for Indian equities (NSE/BSE, ₹). It combines live/cached market data, a MongoDB-backed portfolio, and a private deep-learning service that produces a directional call, a confidence score and a risk level for stocks in a fixed historical dataset.

> **Design rule:** the product never fabricates financial data. Quotes that cannot be verified are labelled unavailable/delayed, and the AI service returns an explicit error instead of invented predictions.

---

## 1. Problem

A retail investor looking at an Indian stock faces three separate problems:

1. **Fragmented data.** Live quotes, historical candles, indices and portfolio records come from different systems. A dashboard that mixes them needs one stable contract, not page-level `fetch` calls scattered across UI components.
2. **Untrustworthy "AI" signals.** Many tools emit plausible-looking BUY/SELL cards without a reproducible model, a real dataset, or an explanation. A prediction that cannot be traced to data is worse than no prediction.
3. **Interface / model gap.** Even when a model exists, its output (probability vectors, scalers, thresholds) is not directly consumable by a portfolio UI. Something must validate symbols, translate classes, and degrade gracefully when the model is not ready.

**Equinex's concrete task:** given the historical OHLCV series of a stock in a 260-symbol NSE dataset, predict a **5-trading-day-ahead** direction (`UP` / `DOWN` / `SIDEWAYS`), a calibrated confidence, a deterministic **LOW / MEDIUM / HIGH** risk, and a short explanation — then show it in a dashboard alongside real portfolio and market data, without ever claiming a result that the pipeline did not produce.

---

## 2. Solution at a glance

Three independently deployable services, one browser client:

```mermaid
flowchart LR
  B[Browser<br/>React 19 + Vite :5173] -->|/api/*| A[Express API :5000]
  A --> M[(MongoDB)]
  A -->|Quotes / candles| P[IndianAPI or Upstox]
  A -->|POST /predict| ML[FastAPI ML service :8000]
  ML --> D[(Dataset<br/>260 CSVs)] --> ML
  ML --> AR[(Trained artifacts<br/>CNN / LSTM / GRU / scaler)] --> ML
```

**Trust boundary:** the browser never talks to the FastAPI service. All ML calls go through the Express adapter, which owns symbol validation, timeouts, error translation and response normalisation. The ML service is intended to stay private/internal.

---

## 3. System architecture

| Layer | Technology | Responsibility |
|---|---|---|
| `frontend/` | React 19, Vite 8, React Router 7, Chart.js, TradingView Lightweight Charts, GSAP, Three.js | UI, routing, theming, browser-stored preferences; one API module (`services/marketApi.js`) for all backend calls |
| `backend/` | Node, Express 4, Mongoose 8, JWT, bcrypt, `ws`, `node-cron` | Auth, portfolio transactions, market-data aggregation, WebSocket tickets, ML adapter, rate limiting, security headers, CORS allowlist |
| `ml-service/` | Python 3, FastAPI, PyTorch, pandas/NumPy, scikit-learn | Dataset ingestion, features, labels, training, inference, risk, explanation |
| MongoDB | Atlas or local | Users, holdings, transactions, notes, notifications, encrypted Upstox credentials |
| `start-all.ps1` | PowerShell | Launches all three services in separate windows |

### Analyze-a-Stock request flow

1. The AI Analyzer loads `GET /api/analysis/symbols` — the dataset's `stock_universe.csv` intersected with `data/raw/*.csv`. The autocomplete and **Try:** chips are built **only** from this list, so every suggestion is analysable.
2. Typing filters symbols by prefix, then by company-name word prefix (same keyboard behaviour: arrow keys, Enter, Escape).
3. On **Analyze**, the browser issues three independent requests: a live quote, a 1-month chart, and `POST /api/analysis { symbol }`.
4. Express validates and suffixes the ticker (`IDEA` → `IDEA.NS`), calls the private FastAPI `/predict` with an 8-second timeout, and normalises the response.
5. FastAPI loads models **once at startup**; each request reuses them, builds the 30-day window, runs the three networks, averages their probabilities, computes risk and explanation.
6. Quote and chart are presentation-only: if the market provider has no data for a dataset ticker, the prediction still renders with "Not available" price and an explicit chart note.
7. The result is saved to per-user History (30-day retention).

---

## 4. Repository layout

```text
.
├── start-all.ps1              # Windows: launch ML + backend + frontend
├── api/main.py                # optional root-level uvicorn wrapper for the ML app
├── backend/
│   ├── server.js              # Express bootstrap, routes, health, shutdown
│   ├── config/db.js           # MongoDB connection
│   ├── routes/                # auth, market, portfolio, analysis, stocks, notes, news, ...
│   ├── controllers/           # request handlers
│   ├── services/
│   │   ├── mlAnalysisService.js       # private ML adapter (validation, errors, mapping)
│   │   ├── analysisUniverseService.js # dataset symbol list for autocomplete
│   │   ├── marketData/                # Upstox provider + IndianAPI fallback
│   │   └── marketSocketService.js     # authenticated WebSocket stream
│   ├── models/                # User, Holding, Transaction, Note, Notification, UpstoxCredential
│   ├── jobs/reminders.js      # node-cron reminder scheduler
│   └── tests/                 # ML adapter, dataset universe, API integration
├── frontend/src/
│   ├── App.jsx                # routes + layout
│   ├── Pages/                 # one JSX + CSS pair per page
│   ├── services/              # marketApi.js is the single backend client
│   ├── utils/                 # auth, portfolioStore, historyStore, format
│   └── technical-analysis/    # indicator engine + unit tests
└── ml-service/
    ├── config/config.py       # single source of truth for all ML settings
    ├── data/
    │   ├── stock_universe.csv # 260 tickers + company names
    │   ├── raw/               # 260 per-stock OHLCV CSVs (source of truth for inference)
    │   └── processed/         # validated/ingested data + reports
    ├── preprocessing/         # cleaning, features, labels, sequences
    ├── models/                # cnn, cnn_lstm, cnn_gru, equal-weight ensemble
    ├── training/              # chronological split + CLI entry points
    ├── inference/             # predictor, artifact loading, controlled exceptions
    ├── risk/risk_engine.py    # volatility + uncertainty -> LOW/MEDIUM/HIGH
    ├── explanation/           # deterministic, number-driven text
    ├── api/                   # FastAPI app, schemas, prediction service
    └── tests/                 # 116 offline unit tests
```

---

## 5. ML pipeline

```text
Yahoo Finance (yfinance)
  → stock_universe.csv → data/raw/<SYMBOL>.ns.csv
  → validation & cleaning (schema, dates, duplicates, minimum rows)
  → 13 causal indicators (Wilder RSI, MACD, annualised volatility, ...)
  → forward-return labels (±0.5% → UP / DOWN / SIDEWAYS)
  → chronological per-stock split: train → validation → test (never shuffled)
  → scaler fit on training rows only
  → 30-trading-day windows (5-day prediction horizon)
  → CNN | CNN-LSTM | CNN-GRU
  → equal-weight probability ensemble
  → risk engine + explanation engine
  → FastAPI /predict
```

**Key configuration** (all overridable through `ML_*` environment variables, see `ml-service/config/config.py`):

| Setting | Default | Meaning |
|---|---|---|
| `WINDOW_SIZE` | 30 | trading days per input window |
| `PREDICTION_HORIZON` | 5 | days ahead the label describes |
| `UP_THRESHOLD` / `DOWN_THRESHOLD` | 0.005 | forward-return band for UP/DOWN |
| `BATCH_SIZE` / `EPOCHS` | 128 / 60 | training hyperparameters |
| `PRICE_MODE` | `adjusted` | split/dividend-adjusted OHLC, consistent across the series |
| `DATASET_VERSION` | `v1.0` | traced with every result |

**Risk model:** `score = (0.6·rolling_vol + 0.4·recent_vol) + (1 − confidence)·(1 − concentration)`; score `< 0.5` → LOW, `< 1.0` → MEDIUM, otherwise HIGH. Risk is independent of direction.

**Serving guarantees:** models/scaler are loaded and validated once in the FastAPI lifespan. If artifacts are missing or invalid, `/model-status` and `/predict` return HTTP 503 — no random weights, no synthetic scaler, no fabricated prediction at request time. Stack traces are logged server-side; clients receive controlled JSON errors.

---

## 6. API contracts

### ML service (private, port 8000)

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/health` | Liveness/readiness summary (always 200) |
| `GET` | `/model-status` | Detailed artifact readiness (503 while unavailable) |
| `POST` | `/predict` | `{ "symbol": "RELIANCE.NS" }` → trend, confidence, risk, indicators, per-model predictions, ensemble, explanation, model version |

Controlled errors: `invalid_symbol`/`insufficient_data` → 422, data-provider failure → 502, model not ready → 503, inference failure → 500.

### Express backend (port 5000)

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | 200 only when MongoDB is connected, otherwise 503 |
| `POST` | `/api/auth/register`, `/api/auth/login` | JWT auth (bcrypt password hashing) |
| `GET`/`PUT` | `/api/auth/profile`, `PUT /api/auth/change-password` | JWT-protected profile |
| `GET` | `/api/analysis/symbols` | `{ success, data: [{ symbol, company, exchange }], count }` — dataset-backed suggestions |
| `POST` | `/api/analysis` | `{ symbol }` → `{ success, data: { trend: BUY\|SELL\|HOLD, confidence, risk, modelTrend, indicators, model_predictions, ensemble, explanation, model_version } }` |
| `GET` | `/api/market/*` | status, stocks, search, quotes, gainers/losers, indices, history, stream-ticket |
| `GET`/`POST` | `/api/portfolio/*` | holdings, summary, allocation, performance, transactions/buy/sell |
| `GET`/`POST` | `/api/notes`, `/api/news`, `/api/notifications`, `/api/events` | per-user notes, news, notifications, calendar events |

Market requests are rate-limited per IP; auth endpoints have a 30-attempt / 15-minute limiter. Portfolio writes accept an `Idempotency-Key` header for safe retries. CORS allows only configured localhost origins plus `FRONTEND_ORIGIN`.

---

## 7. Data storage

| Data | Store |
|---|---|
| Users, holdings, transactions, notes, notifications, Upstox credentials | MongoDB (JWT-scoped; credentials AES-256-GCM encrypted) |
| Theme, watchlist, history (30 days), stock-change snapshots (30 days), calendar notes | browser `localStorage`, keyed per user (`<base>:<userId>`) |
| Session token + user | `sessionStorage`, or `localStorage` with **Remember me** |
| OHLCV dataset, trained artifacts | `ml-service/data/*`, `ml-service/inference/artifacts/` |

Portfolio operations use MongoDB replica-set transactions when available, with a per-process serialised fallback on standalone deployments.

---

## 8. Running locally

### Prerequisites

- Node.js + npm, Python 3 + pip
- MongoDB (Atlas or local) and a valid `backend/.env`
- Python packages: `pip install -r ml-service/requirements.txt`
- Node packages: `npm install` in `backend/` and `frontend/`
- Trained artifacts in `ml-service/inference/artifacts/` (produced by `python -m training.train_all`)

### One command (Windows)

```powershell
powershell -ExecutionPolicy Bypass -File .\start-all.ps1
```

This opens three windows: ML service `:8000`, backend `:5000`, frontend `:5173`. Open **http://localhost:5173**. Close the windows (or Ctrl+C) to stop.

### Manual launch

```bash
cd backend  && npm run dev     # hot reload, :5000
cd ml-service && python -m uvicorn api.main:app --host 127.0.0.1 --port 8000
cd frontend && npm run dev     # :5173
```

### Configuration

| File | Variable | Purpose |
|---|---|---|
| `backend/.env` | `PORT`, `MONGO_URI`, `JWT_SECRET` (≥32 chars), `FRONTEND_ORIGIN` | server, database, auth, CORS |
| | `INDIANAPI_KEY`, `INDIANAPI_BASE_URL`, `INDIANAPI_INDICES_BASE_URL` | market-data fallback provider |
| | `UPSTOX_CLIENT_ID/SECRET/REDIRECT_URI`, `UPSTOX_TOKEN_ENCRYPTION_KEY` | optional OAuth quotes, encrypted token storage |
| | `ML_SERVICE_URL`, `ML_SERVICE_TIMEOUT_MS`, `ML_SYMBOL_SUFFIX` | private ML adapter settings |
| | `ML_UNIVERSE_CSV`, `ML_DATASET_RAW_DIR` | optional overrides for dataset symbol discovery |
| `frontend/.env` | `VITE_API_BASE_URL` | backend origin for a separately hosted frontend (must not end in `/api`) |
| ML service | `ML_WINDOW_SIZE`, `ML_PREDICTION_HORIZON`, `ML_UP_THRESHOLD`, `ML_EPOCHS`, ... | reproducible pipeline settings |

> If `MONGO_URI` has no database name after the host, Mongoose uses a database called `test`. Append `/equinex?retryWrites=true&w=majority` to use a dedicated database.

---

## 9. Verification

```bash
# Frontend
npm test          # indicator engine unit tests
npm run lint
npm run build

# Backend
npm run test:ml           # ML adapter (mocked, no Python needed)
npm run test:universe     # dataset symbol discovery
npm run test:ml:e2e       # end-to-end analysis path
npm run test:api          # auth + portfolio integration (needs MongoDB + network)

# ML service
python -m pytest tests -q # 116 offline tests
```

Health probes: `GET http://localhost:5000/api/health`, `GET http://127.0.0.1:8000/health`, `GET http://127.0.0.1:8000/model-status`.

---

## 10. Notable design decisions

- **Dataset-driven suggestions.** The AI Analyzer's autocomplete and chips read the dataset manifest, so no chip can lead to a 422 "unsupported symbol". `PRISMOYO` and `PCJEWELLER` are deliberately absent: they are not among the 260 downloaded tickers.
- **Presentation is optional.** A missing live quote/chart never suppresses a valid ML prediction; the UI states exactly which data is unavailable.
- **One market-data boundary.** Pages call `marketApi.js`, which normalises provider envelopes and marks unavailability instead of inventing fallback prices.
- **Symbol normalisation in one place.** `mlAnalysisService.js` appends `.NS` exactly once and rejects malformed tickers before the private service sees them.
- **Cached symbol manifest.** The universe is read once per backend process, not on every keystroke.
- **Security by default:** security headers, CORS allowlist, bcrypt, short-lived JWTs, rate limits, controlled upstream errors, no stack traces to clients.

---

## 11. Known limitations & roadmap

- AI predictions are trained on **historical** dataset data, not live ticks; they are decision support, not financial advice.
- News, calendar-event and AI-explanation enrichment providers are not connected; Google sign-in is a placeholder.
- Upstox access tokens expire at 3:30 AM IST and must be reconnected.
- Adding a new analysable stock requires adding it to `stock_universe.csv`, downloading its CSV, and regenerating/training artifacts.
- `npm audit` reports driver/bundler advisories; review before production deployment. The production bundle emits chunk-size warnings (Three.js / indicator engine).
- The frontend README (`frontend/README.md`) documents the UI-only layer in more detail; this document is the system-level reference.
