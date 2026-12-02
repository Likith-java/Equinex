# Equinex

**Equinex** is a stock market dashboard for Indian markets (NSE / BSE, prices in ₹). It combines Upstox market data, portfolio tracking backed by MongoDB, market charts, and analytical tools.

> **Market data:** Stock and index quotes and historical candles come from Upstox when the backend is authorized. If Upstox is not connected or a quote is missing, Equinex shows that data as unavailable. Portfolio holdings and trades require MongoDB. AI analysis, news, and calendar event providers are not connected.

---

## Table of contents

- [Features](#features)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Environment variables and the backend](#environment-variables-and-the-backend)
- [Backend contract](#backend-contract)
- [Pages and routes](#pages-and-routes)
- [Project structure](#project-structure)
- [How data is stored](#how-data-is-stored)
- [Password rules](#password-rules)
- [Notes for the backend team](#notes-for-the-backend-team)
- [Known limitations](#known-limitations)

---

## Features

### Accounts
- **Sign up** with name, email, optional phone, date of birth, optional gender, city and password.
- **Log in** with email and password, with an optional **Remember me** (keeps you signed in after the browser closes).
- **Show / hide password** button on the login and signup forms.
- **Password rules** are checked on signup and when changing a password (see [Password rules](#password-rules)).
- Each account has its own portfolio, history, notes, notifications and settings.
- A **Welcome to Equinex** notification is created for every new account.

### Dashboard
A market overview with summary cards, the major indices, and Top Gainers.

### Markets
- Search and browse popular stocks (RELIANCE, TCS, INFY, HDFCBANK, TATAPOWER, SBIN, WIPRO).
- Market indices: NIFTY 50, SENSEX and BANK NIFTY, each with its own details page.
- **Stock details** page with the current price and an interactive chart for **1D, 1W, 1M, 1Y and 5Y**, plus a shortcut to the AI Analyzer.

### Portfolio
- **Add holdings** by choosing a stock, quantity and buy price. Buying a stock you already hold merges it into one row and recalculates the weighted-average buy price.
- **Record sells** with a quantity and execution price; partial and full sales update shares and realized P/L while preserving transaction history.
- A **"Personalised for you"** section based on your holdings and investor profile:
  - **Portfolio risk**: the AI risk labels (Low / Medium / High) weighted by each holding's share of your portfolio.
  - **Sector mix**: a breakdown of your holdings by sector.
  - **Highlights**: your best and weakest performer, plus a tip based on your investment horizon.
  - **Ideas to explore**: up to three stocks you don't own that currently have a BUY trend, with sectors you don't hold ranked slightly higher.

### AI Analyzer
Enter a stock to get a **trend (BUY / HOLD / SELL)**, a **confidence score**, a **risk level** and a short **insight**, shown with a 1-month chart. Results are saved to History.

### History
Every analysis you run is saved and can be reopened. Records are kept for **30 days**.

### Stock Change Intelligence
Pick a stock to see how it has changed **since your last visit**. Every time you open a stock here, a snapshot is saved (price, volume, the prices of other stocks in its sector, and the NIFTY 50 level). The next time you open it, Equinex compares against that snapshot.

- **What changed since your last visit?**: previous price, price change (₹ and %), and volume.
- **"Why did X rise / fall since your last visit?"**:
  - A **1–2 line summary** of the move, written from the signals below.
  - Four **market signals**: trading volume compared with your last visit, sector peers since your last visit, the NIFTY 50 since your last visit, and where the price sits in today's high–low range.
  - A single combined list of **news and events that may be linked** to the stock: past items newest first, then upcoming ones soonest first. Events can show a **✓ Verified** badge and a link to the source.
- **First visit:** there is nothing saved to compare with yet, so the panel falls back to today's move against **yesterday's close**, and says so in the sentence.
- Visits saved before sector and market levels were recorded show a "—" for those two signals until your next visit.
- Snapshots are kept for 30 days.

The explanation describes what was happening around the move. It does not claim to prove the cause.

### Market Calendar
- **Market Events** page: upcoming events and the latest market news, with filters (All, Top News and categories) and search.
- **Full calendar** page: a monthly calendar of market events where you can also add **your own notes** to any day.

### Notifications
A notifications list in the top bar and a full Notifications page. Open a notification for details, or use **Mark all as read**. Price alerts and AI analysis update alerts can be switched on or off in Settings.

### Profile and Settings
- **Profile**: personal details plus your investor profile (**experience level** and **investment horizon**), which the Portfolio page uses for its tips.
- **Settings**: light / dark theme, default sidebar state, notification preferences and **change password**.

### Everywhere
- Light and dark themes.
- Collapsible sidebar.
- The browser tab title shows where you are, for example `Equinex | Dashboard`.

---

## Tech stack

| Area | Tools |
|---|---|
| UI | React 19 |
| Build tool | Vite |
| Routing | React Router 7 |
| Charts | TradingView Lightweight Charts for stock history, plus custom SVG sparklines |
| Linting | ESLint (with the React Hooks and React Refresh plugins) |
| Styling | Plain CSS, one stylesheet per page or component |

---

## Getting started

### Prerequisites
- A recent version of [Node.js](https://nodejs.org/) (LTS recommended) and npm.

### Install and run

```bash
# In one terminal: start the backend
cd backend
npm install
npm run dev
```

```bash
# In a second terminal: start the frontend
cd frontend
npm install
npm run dev
```

Copy `backend/.env.example` to `backend/.env`, then set `MONGO_URI` and a random
`JWT_SECRET` of at least 32 characters. Local MongoDB or MongoDB Atlas works;
portfolio transactions use replica-set transactions when supported.

For Upstox, create an API app and register the exact redirect URI from
`UPSTOX_REDIRECT_URI` (default `http://localhost:8080/api/market/upstox/callback`).
Set `UPSTOX_CLIENT_ID`, `UPSTOX_CLIENT_SECRET`, and `UPSTOX_TOKEN_ENCRYPTION_KEY`
in `backend/.env`; generate the encryption key with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Start Equinex, sign in, and choose **Connect Upstox** on the Dashboard. Upstox
access tokens expire at 3:30 AM the next day, so reconnect after expiry. API
behavior and current data access depend on Upstox account permissions.

Run the frontend checks with `npm test`, `npm run build`, and `npm run lint` from
`frontend/`. With MongoDB connected and the backend running, `npm run test:api`
from `backend/` runs the API integration checks; it creates temporary test
accounts and cleans them up. Set `API_BASE_URL` if the backend is not on port
8080.

Open the address printed in the terminal (usually `http://localhost:5173`).

### Available scripts

| Command | What it does |
|---|---|
| `npm run dev` | Starts the development server with hot reload |
| `npm run build` | Creates a production build in `dist/` |
| `npm run preview` | Serves the production build locally |
| `npm run lint` | Checks the code with ESLint |

---

## Environment variables and the backend

The frontend and backend read separate environment files:

| Variable | Purpose |
|---|---|
| `VITE_API_BASE_URL` | Optional backend origin for a separately hosted frontend (do not add `/api`) |

Local development uses the Vite `/api` proxy to reach the backend on port 8080. For a separately hosted frontend, set `VITE_API_BASE_URL` to the backend origin in `frontend/.env`.

Copy `backend/.env.example` to `backend/.env`, then configure MongoDB and Upstox values there. Keep the file private; `.env` is ignored by Git.

The backend accepts UPSTOX_ACCESS_TOKEN for a server-only legacy token, or UPSTOX_CLIENT_ID, UPSTOX_CLIENT_SECRET, and UPSTOX_REDIRECT_URI for OAuth. Register the exact callback URL for the backend port. Set UPSTOX_TOKEN_ENCRYPTION_KEY to a separate 64-character hex-encoded random key. OAuth tokens are encrypted with AES-256-GCM and persisted in MongoDB. Keep the encryption key stable across restarts. A persisted expired or rejected credential blocks fallback to the legacy .env token. Upstox tokens expire at 3:30 AM the following day.

All market-data calls live in one file, `src/services/marketApi.js`. Pages never hold prices themselves.

---

## Backend contract

The frontend calls these endpoints on `VITE_API_BASE_URL`:

| Endpoint | Returns |
|---|---|
| `GET /api/market/status` | Upstox authorization status without credentials |
| `GET /api/market/stocks` | Live quotes for featured instruments |
| `GET /api/market/stocks/search?q=` or `/api/market/search?q=` | Search current instruments and live quotes |
| `GET /api/market/quotes?instrumentKeys=` / `POST /api/market/quotes` | Quotes for verified instrument keys |
| `GET /api/market/gainers` / `GET /api/market/losers` | Featured instruments sorted by live daily change |
| `GET /api/market/stocks/:symbol` | One live quote |
| `GET /api/market/stocks/:symbol/history?period=` | Historical candles (`1D`, `1W`, `1M`, `3M`, `6M`, `1Y`) |
| `GET /api/market/history/:instrumentKey?period=` | Historical candles by verified instrument key |
| `GET /api/market/indices` | NIFTY 50, SENSEX, BANK NIFTY matched against the daily instrument master |
| `GET /api/market/upstox/auth-url` | Authenticated OAuth start URL |
| `GET /api/market/upstox/token-status` | Safe token connection, expiry, storage, and auth method status |
| `GET /api/market/upstox/callback` | OAuth code exchange callback |
| `POST /api/market/stream-ticket` | Authenticated, one-use WebSocket ticket |
| `GET /api/portfolio/holdings` | Authenticated user's MongoDB holdings |
| `GET /api/portfolio/summary` | Authenticated portfolio value, daily, realized, and unrealized P/L |
| `GET /api/portfolio/allocation` | Authenticated allocation from current quotes |
| `GET /api/portfolio/performance` | One-year portfolio history from transactions and market candles |
| `GET /api/portfolio/transactions` | Authenticated user's recent MongoDB transactions |
| `POST /api/portfolio/transactions`, `/buy`, `/sell` | Record a transaction and update weighted-average cost and realized P/L |

Portfolio requests use the existing JWT and ignore any frontend-supplied user ID. Provide an `Idempotency-Key` header on transaction writes to make retries safe. Mongo replica sets use native sessions; standalone MongoDB deployments use a per-process serialized fallback with rollback, so use a replica set for multi-instance deployments.

Response shapes:

```text
Stock          { symbol, company, exchange, instrumentKey, price, prevClose, change,
                 changePercent, open, high, low, volume, asOf }

Index          { name, value, prevClose, change, changePercent, description,
                 trend: [numbers], asOf?: ISO timestamp }

Global market  Array of { id, indexName, value, changePercent?, asOf?,
                 sourceUrl? }; id is one of mumbai, london, new-york, tokyo,
                 singapore or hong-kong. Only return verified provider data.

History        { labels: [string], data: [number], ohlc: [{ time, open, high,
                 low, close, volume }] }

Holding        { userId, symbol, instrumentKey, quantity, averagePrice }
Transaction    { userId, symbol, instrumentKey, transactionType, quantity,
                 price, totalAmount, realizedProfitLoss, timestamp }

CalendarEvent  { id, date: "YYYY-MM-DD", symbol, company, type, detail,
                 description, color,
                 verificationStatus?: "confirmed",
                 sourceUrl?: "official company or exchange source URL" }

NewsItem       { id, title, source, publishedAt (ISO), symbol, tickers?: [symbol],
                 summary, url? (link to the full article), category, icon,
                 color, top }
```

`previousVolume` powers the "trading volume" signal on a first visit to Stock Change Intelligence (later visits compare with the saved snapshot). `verificationStatus` and `sourceUrl` power the ✓ Verified badge and source link on events.

The Markets page globe uses a locally bundled 2048px Earth texture from the [Three.js examples](https://threejs.org/examples/textures/planets/earth_atmos_2048.jpg) and accurate city coordinates. It does not generate demo index values or trading statuses. If `/global-markets` is not configured or a market has no verified quote, the page labels its market data as unavailable.

---

## Pages and routes

The public header keeps **About** and **Collaboration** centered as scroll links
to the Login landing page sections. **More** opens `/more`, which contains
Features, Future Goals, Contact Us and FAQs. Login continues to use `/login`;
Create Account continues to use `/signup`.

| Route | Page |
|---|---|
| `/` and `/login` | Login |
| `/signup` | Sign up |
| `/more` | Features, future goals, contact placeholder and FAQs |
| `/dashboard` | Dashboard |
| `/markets` | Markets |
| `/about` | Public About page |
| `/collaboration` | Team profiles and collaboration details; unverified information remains editable placeholders |
| `/collaborators` | Legacy redirect to `/collaboration` |
| `/stock/:stockName` | Stock details |
| `/index/:indexName` | Index details |
| `/portfolio` | Portfolio |
| `/ai-analyzer` | AI Analyzer |
| `/history` | Analysis History |
| `/stock-change-intelligence` | Stock Change Intelligence |
| `/market-calendar` | Market Events and news |
| `/market-calendar/full` | Full calendar with your notes |
| `/notifications` | Notifications |
| `/profile` | Profile |
| `/settings` | Settings |

Dashboard and account pages require being signed in. Login, Signup, About,
Collaboration and More are public. Unknown URLs redirect to the dashboard.

---

## Project structure

```text
.
├── public/                    Static files (logo / favicon)
├── src/
│   ├── App.jsx                Routes
│   ├── main.jsx               App entry point
│   ├── Components/            Shared pieces: AppLayout (navbar, sidebar,
│   │                          notifications), Logo, Sparkline, NewsModal,
│   │                          PublicHeader, PageTitle, ScrollToTop, styles
│   ├── Pages/                 One file (and stylesheet) per page
│   ├── services/
│   │   └── marketApi.js       Upstox market data calls, with no synthetic quotes
│   ├── hooks/                 useAsyncData, useIsLightTheme
│   └── utils/
│       ├── auth.js            Accounts, login, password rules, per-user storage
│       ├── portfolioStore.js  Authenticated MongoDB holdings and transactions
│       ├── historyStore.js    Analysis history (30-day retention)
│       └── format.js          Currency, number, percent and date helpers
├── .env.example               Template for environment variables
├── eslint.config.js
├── vite.config.js
└── package.json
```

---

## How data is stored

Portfolio holdings and transactions are stored in MongoDB and scoped to the authenticated user. Theme, watchlist, history, notifications, and calendar notes continue to use browser storage:

| Data | Storage key |
|---|---|
| Accounts | `equinex-users` |
| Signed-in session | `equinex-session` |
| Watchlist | `equinex-watchlist` |
| Analysis history | `equinex-analysis-history` |
| Stock Change visit snapshots | `equinex-stock-change-history` |
| Calendar notes | `equinex-calendar-notes` |
| Notifications | `equinex-notifications` |
| Theme and sidebar preferences | `equinex-theme`, `equinex-sidebar-default` |

Per-user data is stored separately for every account. Clearing the browser's site data removes it.

---

## Password rules

A password must:

- be at least **8 characters** long
- **start with a capital letter**
- contain at least **one number**
- contain at least **one special character**

The rules are applied when a password is created or changed (Sign up and Settings). Login only compares the password, so accounts created before the rules existed can still sign in.

---

## Notes for the backend team

- **Google sign-in** buttons are on the Login and Signup pages but are placeholders. They are intended to be connected by the backend.
- Authentication and accounts use the Express backend, MongoDB, bcrypt, and JWT.
- **Enforce the password rules on the server too.** The browser checks help users, but they are not a security control.
- Portfolio operations require a live MongoDB connection and a valid Equinex JWT.
- Market APIs return unavailable errors when Upstox is not authorized; they never invent prices.

---

## Known limitations

- AI analysis, news, and calendar event providers are not connected.
- OAuth authorization codes are single-use; exchanged access tokens are encrypted and persisted in MongoDB.
- Google sign-in is not connected yet.
- Frontend unit tests cover the technical-analysis engine. The backend `npm run test:api` script covers authentication and portfolio transactions and requires a running MongoDB-backed API plus network access to Upstox instruments.
