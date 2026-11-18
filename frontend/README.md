# Equinex

**Equinex** is a stock market dashboard for Indian markets (NSE / BSE, prices in ₹). It combines live-style market data, AI-style trend and risk analysis, a personal portfolio tracker, a market calendar with news, and a tool that explains *why* a stock moved today.

> **Demo project.** Equinex currently runs on built-in demo data. Prices, AI analysis, news and events are not real market data, and nothing in the app is financial advice.

---

## Table of contents

- [Features](#features)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Environment variables and the backend](#environment-variables-and-the-backend)
- [Backend contract](#backend-contract)
- [Pages and routes](#pages-and-routes)
- [Project structure](#project-structure)
- [How data is stored (demo mode)](#how-data-is-stored-demo-mode)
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
- **Remove holdings** at any time.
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
# 1. Clone the repository
git clone <your-repository-url>
cd <repository-folder>

# 2. Install dependencies
npm install

# 3. (Optional) create your local environment file
cp .env.example .env

# 4. Start the development server
npm run dev
```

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

Equinex reads one environment variable:

| Variable | Purpose |
|---|---|
| `VITE_API_BASE_URL` | Address of the backend API, for example `http://localhost:8000/api` |

- **Leave it empty** (the default) and Equinex uses its built-in demo data. This is the normal setup for development today.
- **Set it** and every market-data call goes to that backend instead.
- If the backend is set but a request fails, the app logs a warning and falls back to demo data, so the UI never breaks.
- The Login page's **Market Glance** uses only successfully fetched `/indices` data; it shows an unavailable state rather than demo quotes when the API is missing or fails.

Copy `.env.example` to `.env` and edit it. The `.env` file is ignored by Git, so it will never be committed.

All market-data calls live in one file, `src/services/marketApi.js`. Pages never hold prices themselves.

---

## Backend contract

When `VITE_API_BASE_URL` is set, the frontend expects these endpoints:

| Endpoint | Returns |
|---|---|
| `GET /stocks` | List of stocks |
| `GET /stocks/:symbol` | One stock |
| `GET /stocks/:symbol/history?period=` | Chart data (`period` is `1D`, `1W`, `1M`, `1Y` or `5Y`) |
| `GET /stocks/:symbol/analysis` | AI analysis for a stock |
| `GET /indices` | List of indices |
| `GET /market/indices` | Live indices as `{ success: true, data: [{ symbol, value, change, changePercent, lastUpdated }] }` |
| `GET /indices/:name` | One index |
| `GET /global-markets` | Optional verified exchange data for the global markets globe |
| `GET /events` | Market calendar events |
| `GET /news` | News items |

Response shapes:

```text
Stock          { symbol, company, exchange, sector, price, prevClose, change,
                 changePercent, open, high, low, volume, previousVolume }

Analysis       { trend: "BUY" | "HOLD" | "SELL", confidence: 0-100,
                 risk: "Low" | "Medium" | "High", insight }

Index          { name, value, prevClose, change, changePercent, description,
                 trend: [numbers], asOf?: ISO timestamp }

Global market  Array of { id, indexName, value, changePercent?, asOf?,
                 sourceUrl? }; id is one of mumbai, london, new-york, tokyo,
                 singapore or hong-kong. Only return verified provider data.

History        { labels: [string], data: [number] }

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
│   │   └── marketApi.js       All market data: demo data + backend calls
│   ├── hooks/                 useAsyncData, useIsLightTheme
│   └── utils/
│       ├── auth.js            Accounts, login, password rules, per-user storage
│       ├── portfolioStore.js  Add / remove / read holdings
│       ├── historyStore.js    Analysis history (30-day retention)
│       └── format.js          Currency, number, percent and date helpers
├── .env.example               Template for environment variables
├── eslint.config.js
├── vite.config.js
└── package.json
```

---

## How data is stored (demo mode)

There is no backend yet, so everything a user creates is saved in the **browser's storage** on their own device:

| Data | Storage key |
|---|---|
| Accounts | `equinex-users` |
| Signed-in session | `equinex-session` |
| Portfolio holdings | `equinex-holdings` |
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
- **Authentication here is demo-only.** Passwords are hashed in the browser with SHA-256 and stored in local storage. A real backend must store accounts server-side and hash passwords with **bcrypt or argon2**.
- **Enforce the password rules on the server too.** The browser checks help users, but they are not a security control.
- Accounts, portfolio holdings, analysis history, notifications and calendar notes are all stored locally today and would need real endpoints and database tables.
- Keep the response shapes above, so the frontend works without changes.

---

## Known limitations

- All market data, AI analysis, news and events are **demo data**.
- Accounts and user data live in the browser, so they are not shared across devices.
- Google sign-in is not connected yet.
- There are no automated tests yet.
