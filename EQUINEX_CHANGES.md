# Equinex Platform Updates

### 1. Market Overview Removal from Dashboard
- Removed `#market-overview` section from [`frontend/src/Pages/Dashboard.jsx`](file:///c:/Users/hp/OneDrive/Desktop/equinex/Equinex/frontend/src/Pages/Dashboard.jsx).
- Cleaned up unused `useMarketData`, indices state, selected index details, sparklines, and `ChartAnimation` from Dashboard.
- Removed dead CSS in [`frontend/src/Dashboard.css`](file:///c:/Users/hp/OneDrive/Desktop/equinex/Equinex/frontend/src/Dashboard.css).
- Stopped live indices polling on `/dashboard` in [`frontend/src/Components/MarketDataProvider.jsx`](file:///c:/Users/hp/OneDrive/Desktop/equinex/Equinex/frontend/src/Components/MarketDataProvider.jsx) while preserving Market Glance on the Login page (`/` and `/login`).

### 2. Top Gainers Star Icon Design & Alignment
- Removed square button borders, padding, and backgrounds.
- Converted each stock row into a unified 5-column layout:
  `[01] | [TATAPOWER / NSE] | [₹411.99] | [+4.05%] | [☆]`
- Default state: clean outlined star (`fill="none"`, `stroke="currentColor"`).
- Selected/watched state: filled Equinex electric blue `#398BFF` star.
- Smooth scale animation on click and hover effect.
- Prevented star clicks from bubbling to row navigation.
- Scoped `.stock-row button` in [`frontend/src/Pages/Markets.css`](file:///c:/Users/hp/OneDrive/Desktop/equinex/Equinex/frontend/src/Pages/Markets.css).

### 3. Market Calendar Instruction Text Removal
- Removed `"Click the calendar to open it full screen."` from [`frontend/src/Pages/MarketEvents.jsx`](file:///c:/Users/hp/OneDrive/Desktop/equinex/Equinex/frontend/src/Pages/MarketEvents.jsx).
- Header cleaned up to `"Market news and upcoming events."` without empty spacing or broken layouts.
- Preserved full-screen navigation to `/market-calendar/full`.
