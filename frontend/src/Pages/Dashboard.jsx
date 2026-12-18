import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import "../Dashboard.css";
import useAsyncData from "../hooks/useAsyncData";
import { getCurrentUser, getFirstName } from "../utils/auth";
import { getHoldings, getPortfolioSummary } from "../utils/portfolioStore";
import { addToWatchlist, getWatchlist, removeFromWatchlist } from "../utils/watchlistStore";
import { getMovers, getQuotes, getStocks } from "../services/marketApi";
import { changeClass, formatINR, formatPercent } from "../utils/format";
import AnimatedStockCard from "../Components/AnimatedStockCard";
import { useMarketData } from "../hooks/useMarketData";
import useMarketStream from "../hooks/useMarketStream";

const ALLOCATION_COLORS = ["#4c9fff", "#36c99a", "#a78bfa", "#f4b65f", "#f17882", "#57c6d9"];
const ALLOCATION_RADIUS = 48;
const ALLOCATION_CIRCUMFERENCE = 2 * Math.PI * ALLOCATION_RADIUS;
const EMPTY_HOLDINGS = Object.freeze([]);

function Dashboard() {
  const navigate = useNavigate();
  const firstName = getFirstName(getCurrentUser());
  const reduceMotion = useReducedMotion();
  const [watchlist, setWatchlist] = useState(getWatchlist);

  const currentHour = new Date().getHours();
  const greeting =
    currentHour < 12 ? "Good morning" : currentHour < 17 ? "Good afternoon" : "Good evening";

  const { data: fetchedStocks } = useAsyncData(getStocks, [], 15000);
  const { data: marketMovers, error: marketMoversError } = useAsyncData(getMovers, [], 60000);
  const { data: savedHoldings } = useAsyncData(getHoldings, [], 30000);
  const { data: portfolioSummary } = useAsyncData(getPortfolioSummary, [], 15000);
  const holdings = savedHoldings || EMPTY_HOLDINGS;
  const watchlistKeys = useMemo(() => watchlist.map((symbol) => `NSE_EQ|${symbol}`), [watchlist]);
  const { data: watchlistQuotes } = useAsyncData(() => watchlistKeys.length ? getQuotes(watchlistKeys) : Promise.resolve([]), [watchlistKeys.join(",")], 15000);
  const { indices: fetchedIndices, marketStatus } = useMarketData();
  const streamKeys = useMemo(() => [...new Set([
    ...(fetchedStocks || []).map((stock) => stock.upstoxInstrumentKey || stock.instrumentKey),
    ...(watchlistQuotes || []).map((stock) => stock.upstoxInstrumentKey || stock.instrumentKey),
    ...(fetchedIndices || []).map((index) => index.instrumentKey),
    ...holdings.map((holding) => holding.marketData?.upstoxInstrumentKey || holding.instrumentKey),
  ].filter(Boolean))], [fetchedStocks, fetchedIndices, holdings, watchlistQuotes]);
  const liveQuotes = useMarketStream(streamKeys, marketStatus.connected);
  const stocks = [...new Map([
    ...(fetchedStocks || []), ...(watchlistQuotes || []), ...holdings.map((holding) => holding.marketData).filter(Boolean),
  ].map((stock) => [stock.instrumentKey, stock])).values()]
    .map((stock) => ({ ...stock, ...(liveQuotes[stock.upstoxInstrumentKey || stock.instrumentKey] || {}) }));
  const indices = fetchedIndices.map((index) => ({ ...index, ...(liveQuotes[index.instrumentKey] || {}) }));
  const priceOf = (symbol) => stocks?.find((stock) => stock.symbol === symbol);
  const priceOfHolding = (holding) => stocks.find((stock) => stock.instrumentKey === holding.instrumentKey) || priceOf(holding.symbol);
  const portfolioPositions = holdings
    .map((holding) => {
      const stock = priceOfHolding(holding);
      const price = Number.isFinite(stock?.price) ? stock.price : (holding.averagePrice || 0);
      const effectiveStock = stock ? { ...stock, price } : { symbol: holding.symbol, price, change: 0, percentChange: 0, prevClose: price };
      return {
        ...holding,
        stock: effectiveStock,
        marketValue: holding.quantity * price,
      };
    });
  const hasPreviousClose = holdings.length > 0 && portfolioPositions.every((position) => Number.isFinite(position.stock?.prevClose));

  const isPortfolioEmpty = holdings.length === 0;
  const fallbackMarketValue = portfolioPositions.reduce((sum, position) => sum + (position.marketValue || 0), 0);
  const value = isPortfolioEmpty
    ? 0
    : Number.isFinite(portfolioSummary?.currentValue)
    ? portfolioSummary.currentValue
    : fallbackMarketValue > 0
    ? fallbackMarketValue
    : holdings.reduce((sum, h) => sum + (h.quantity * (h.averagePrice || 0)), 0);

  const fallbackTodayPnL = hasPreviousClose
    ? portfolioPositions.reduce((sum, position) => sum + position.quantity * (position.stock.price - position.stock.prevClose), 0)
    : 0;
  const todayPnL = isPortfolioEmpty
    ? 0
    : Number.isFinite(portfolioSummary?.todayProfitLoss)
    ? portfolioSummary.todayProfitLoss
    : fallbackTodayPnL;

  const positiveCount = portfolioPositions.filter((position) => ((position.stock?.change ?? position.stock?.percentChange) || 0) > 0).length;
  const previousValue = value - todayPnL;
  const todayPercent = isPortfolioEmpty
    ? 0
    : Number.isFinite(portfolioSummary?.returnPercent)
    ? portfolioSummary.returnPercent
    : previousValue > 0
    ? (todayPnL / previousValue) * 100
    : 0;

  const allocation = portfolioPositions.map((position, index) => {
    const precedingValue = portfolioPositions
      .slice(0, index)
      .reduce((sum, previous) => sum + previous.marketValue, 0);
    const dashLength = value > 0
      ? (position.marketValue / value) * ALLOCATION_CIRCUMFERENCE
      : 0;
    const segment = {
      ...position,
      color: ALLOCATION_COLORS[index % ALLOCATION_COLORS.length],
      dashLength,
      dashOffset: value > 0
        ? -(precedingValue / value) * ALLOCATION_CIRCUMFERENCE
        : 0,
      share: value > 0 ? (position.marketValue / value) * 100 : 0,
    };
    return segment;
  });

  const gainers = marketMovers?.gainers || [];
  const losers = marketMovers?.losers || [];
  const moversAsOf = gainers[0]?.asOf || losers[0]?.asOf || null;
  const watchlistStocks = watchlist
    .map((symbol) => stocks?.find((stock) => stock.symbol === symbol))
    .filter(Boolean);

  const openStock = (event, symbol) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      navigate(`/stock/${encodeURIComponent(symbol)}`);
    }
  };

  const toggleWatchlist = (event, symbol) => {
    event.stopPropagation();
    const next = watchlist.includes(symbol)
      ? removeFromWatchlist(symbol)
      : addToWatchlist(symbol);
    setWatchlist(next);
  };

  const stockLinkProps = (stock) => ({
    role: "link",
    tabIndex: 0,
    "aria-label": `View ${stock.symbol} stock details`,
    onClick: () => navigate(`/stock/${encodeURIComponent(stock.symbol)}`),
    onKeyDown: (event) => openStock(event, stock.symbol),
  });

  return (
    <div className="dashboard-page">
      <section className="welcome-section">
        <div>
          <span className="dashboard-eyebrow"><i /> EQUINEX MARKET DESK</span>
          <h1>
            {greeting}, {firstName}
          </h1>
          <p>Here's what's happening with your portfolio today.</p>
        </div>
        <div className="market-refresh-indicator">
          <span className={`refresh-pulse${marketStatus.configured ? "" : " is-unavailable"}`} />
          {marketStatus.configured ? "IndianAPI · latest available provider data" : marketStatus.message}
        </div>
      </section>

      <section className="dashboard-index-strip" aria-label="Indian market indices">
        {indices.map((index) => (
          <Link className="dashboard-index-tile" to={`/index/${encodeURIComponent(index.name)}`} key={index.name}>
            <span>{index.name}</span>
            <strong>{Number.isFinite(index.value) ? formatINR(index.value, 2) : "Unavailable"}</strong>
            <small className={Number.isFinite(index.changePercent ?? index.percentChange) ? changeClass(index.changePercent ?? index.percentChange) : ""}>
              {Number.isFinite(index.change ?? index.netChange) && Number.isFinite(index.changePercent ?? index.percentChange)
                ? `${formatINR(index.change ?? index.netChange, 2)} (${formatPercent(index.changePercent ?? index.percentChange)})`
                : Number.isFinite(index.changePercent ?? index.percentChange)
                ? formatPercent(index.changePercent ?? index.percentChange)
                : (index.unavailableReason || "Index data unavailable")}
            </small>
            <small>{Number.isFinite(index.prevClose) ? `Previous close ${formatINR(index.prevClose, 2)}` : "Previous close unavailable"}</small>
          </Link>
        ))}
      </section>

      <section className="summary-grid">
        <AnimatedStockCard className="summary-card summary-card-value">
          <span>Portfolio Value</span>
          <h2>{formatINR(value)}</h2>
          <p className={changeClass(todayPercent)}>{formatPercent(todayPercent)} today</p>
        </AnimatedStockCard>

        <AnimatedStockCard className="summary-card summary-card-pnl" delay={0.04}>
          <span>Today's P&amp;L</span>
          <h2 className={changeClass(todayPnL)}>
            {todayPnL >= 0 ? "+" : "-"}{formatINR(Math.abs(todayPnL))}
          </h2>
          <p className={changeClass(todayPercent)}>{formatPercent(todayPercent)}</p>
        </AnimatedStockCard>

        <AnimatedStockCard className="summary-card summary-card-holdings" delay={0.08}>
          <span>Holdings</span>
          <h2>
            {holdings.length} Stock{holdings.length === 1 ? "" : "s"}
          </h2>
          <p>{positiveCount} up today</p>
        </AnimatedStockCard>
      </section>

      <section className="portfolio-visual panel">
        <div className="section-heading">
          <div>
            <span className="dashboard-section-label">PORTFOLIO BREAKDOWN</span>
            <h2>Allocation</h2>
          </div>
          <Link to="/portfolio">Open portfolio <span aria-hidden="true">→</span></Link>
        </div>

        {!holdings.length ? (
          <p className="portfolio-empty">No stocks in your portfolio yet. Add holdings to see your breakdown.</p>
        ) : allocation.length ? (
          <div className="allocation-layout">
            <div className="allocation-donut">
              <svg viewBox="0 0 120 120" role="img" aria-label="Portfolio allocation by holding">
                <circle
                  className="allocation-track"
                  cx="60"
                  cy="60"
                  r={ALLOCATION_RADIUS}
                  fill="none"
                  strokeWidth="12"
                />
                {allocation.map((position) => (
                  <circle
      key={position.instrumentKey || position.symbol}
                    className="allocation-segment"
                    cx="60"
                    cy="60"
                    r={ALLOCATION_RADIUS}
                    fill="none"
                    stroke={position.color}
                    strokeWidth="12"
                    strokeDasharray={`${position.dashLength} ${ALLOCATION_CIRCUMFERENCE - position.dashLength}`}
                    strokeDashoffset={position.dashOffset}
                  />
                ))}
              </svg>
              <div className="allocation-center">
                <span>Portfolio value</span>
                <strong>{formatINR(value, 0)}</strong>
              </div>
            </div>
            <div className="allocation-legend">
              {allocation.map((position) => (
                <div className="allocation-item" key={position.symbol}>
                  <span className="allocation-dot" style={{ "--allocation-color": position.color }} />
                  <strong>{position.symbol}</strong>
                  <span className="allocation-share">{position.share.toFixed(1)}%</span>
                  <span className="allocation-value">{formatINR(position.marketValue, 0)}</span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="portfolio-empty">
            <span>Your portfolio will take shape here.</span>
            <Link to="/markets">Explore stocks <span aria-hidden="true">→</span></Link>
          </div>
        )}
      </section>

      <section className="lower-grid">
        <div className="panel">
          <div className="section-heading">
            <div>
              <h2>Top Gainers</h2>
            <p className="panel-hint">{moversAsOf ? `IndianAPI snapshot · ${moversAsOf}` : "Provider-reported market gainers."}</p>
            </div>
            <Link to="/markets">All stocks →</Link>
          </div>

          {gainers.length ? gainers.map((stock, position) => {
            const isWatched = watchlist.includes(stock.symbol);
            return (
              <AnimatedStockCard
                key={stock.symbol}
                className="stock-row gainer-row"
                {...stockLinkProps(stock)}
              >
                <span className="stock-rank">{String(position + 1).padStart(2, "0")}</span>
                <div>
                  <strong>{stock.symbol}</strong>
                  <small>{stock.exchange}</small>
                </div>
                <motion.strong
                  key={stock.price}
                  className="quote-price"
                  initial={reduceMotion ? false : { opacity: 0.5, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: reduceMotion ? 0 : 0.32 }}
                >
                  {Number.isFinite(stock.price) ? formatINR(stock.price) : "—"}
                </motion.strong>
                <span className={Number.isFinite(stock.changePercent ?? stock.percentChange) ? changeClass(stock.changePercent ?? stock.percentChange) : ""}>
                  {Number.isFinite(stock.changePercent ?? stock.percentChange) ? formatPercent(stock.changePercent ?? stock.percentChange) : "—"}
                </span>
                <button
                  type="button"
                  className={`watch-toggle ${isWatched ? "is-watched" : ""}`}
                  aria-label={`${isWatched ? "Remove" : "Add"} ${stock.symbol} ${isWatched ? "from" : "to"} watchlist`}
                  aria-pressed={isWatched}
                  title={`${isWatched ? "Remove from" : "Add to"} watchlist`}
                  onClick={(event) => toggleWatchlist(event, stock.symbol)}
                >
                  <svg viewBox="0 0 20 20" aria-hidden="true">
                    <path
                      d="m10 2.2 2.35 4.76 5.25.76-3.8 3.7.9 5.23L10 14.18l-4.7 2.47.9-5.23-3.8-3.7 5.25-.76L10 2.2Z"
                      fill={isWatched ? "#398bff" : "none"}
                      stroke={isWatched ? "#398bff" : "currentColor"}
                      strokeWidth="1.5"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              </AnimatedStockCard>
            );
          }) : (
            <p className="empty-market-list">{marketMoversError ? "Market movers are temporarily unavailable." : marketMovers ? "No gainers were returned for the current market snapshot." : "Loading market movers…"}</p>
          )}

          <div className="market-movers-losers">
            <div className="section-heading">
              <div>
                <h2>Top Losers</h2>
                <p className="panel-hint">{moversAsOf ? `IndianAPI snapshot · ${moversAsOf}` : "Provider-reported market losers."}</p>
              </div>
            </div>
            {losers.length ? losers.map((stock, position) => {
  const isWatched = watchlist.includes(stock.symbol);
  return (
    <AnimatedStockCard
      key={stock.symbol}
      className="stock-row loser-row"
      {...stockLinkProps(stock)}
    >
      <span className="stock-rank">{String(position + 1).padStart(2, "0")}</span>
      <div>
        <strong>{stock.symbol}</strong>
        <small>{stock.exchange}</small>
      </div>
      <motion.strong
        key={stock.price}
        className="quote-price"
        initial={reduceMotion ? false : { opacity: 0.5, y: -4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reduceMotion ? 0 : 0.32 }}
      >
        {Number.isFinite(stock.price) ? formatINR(stock.price) : "—"}
      </motion.strong>
      <span className={Number.isFinite(stock.changePercent ?? stock.percentChange) ? changeClass(stock.changePercent ?? stock.percentChange) : ""}>
        {Number.isFinite(stock.changePercent ?? stock.percentChange) ? formatPercent(stock.changePercent ?? stock.percentChange) : "—"}
      </span>
      <button
        type="button"
        className={`watch-toggle ${isWatched ? "is-watched" : ""}`}
        aria-label={`${isWatched ? "Remove" : "Add"} ${stock.symbol} ${isWatched ? "from" : "to"} watchlist`}
        aria-pressed={isWatched}
        title={`${isWatched ? "Remove from" : "Add to"} watchlist`}
        onClick={(event) => toggleWatchlist(event, stock.symbol)}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path
            d="m10 2.2 2.35 4.76 5.25.76-3.8 3.7.9 5.23L10 14.18l-4.7 2.47.9-5.23-3.8-3.7 5.25-.76L10 2.2Z"
            fill={isWatched ? "#398bff" : "none"}
            stroke={isWatched ? "#398bff" : "currentColor"}
            strokeWidth="1.5"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </svg>
      </button>
    </AnimatedStockCard>
  );
}) : <p className="empty-market-list">{marketMoversError ? "Market movers are temporarily unavailable." : marketMovers ? "No losers were returned for the current market snapshot." : "Loading market movers…"}</p>}
            </div>
        </div>

        <div className="panel watchlist-panel">
          <div className="section-heading">
            <div>
              <h2>Watchlist</h2>
              <p className="panel-hint">Your saved stocks, updated automatically.</p>
            </div>
            <Link to="/markets">Browse →</Link>
          </div>

          {watchlistStocks.length ? watchlistStocks.map((stock) => (
            <AnimatedStockCard
              key={stock.symbol}
              className="watchlist-row"
              {...stockLinkProps(stock)}
            >
              <span className="watchlist-symbol">{stock.symbol.slice(0, 1)}</span>
              <div className="watchlist-company">
                <strong>{stock.symbol}</strong>
                <small>{stock.exchange}</small>
              </div>
              <motion.strong
                key={stock.price}
                className="quote-price"
                initial={reduceMotion ? false : { opacity: 0.5, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: reduceMotion ? 0 : 0.32 }}
              >
                {formatINR(stock.price)}
              </motion.strong>
              <span className={changeClass(stock.changePercent ?? stock.percentChange ?? 0)}>
                {Number.isFinite(stock.changePercent ?? stock.percentChange) ? formatPercent(stock.changePercent ?? stock.percentChange) : "—"}
              </span>
              <button
                type="button"
                className="watch-toggle is-watched"
                aria-label={`Remove ${stock.symbol} from watchlist`}
                title="Remove from watchlist"
                onClick={(event) => toggleWatchlist(event, stock.symbol)}
              >
                <svg viewBox="0 0 20 20" aria-hidden="true">
                  <path
                    d="m10 2.2 2.35 4.76 5.25.76-3.8 3.7.9 5.23L10 14.18l-4.7 2.47.9-5.23-3.8-3.7 5.25-.76L10 2.2Z"
                    fill="#398bff"
                    stroke="#398bff"
                    strokeWidth="1.5"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            </AnimatedStockCard>
          )) : (
            <div className="watchlist-empty">
              <span className="watchlist-empty-icon" aria-hidden="true">☆</span>
              <p>Your watchlist is empty.</p>
              <span>Star a stock in Top Gainers to follow its price here.</span>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

export default Dashboard;
