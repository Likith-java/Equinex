import { useState } from "react";
import "./StockChangeIntelligence.css";
import NewsModal from "../Components/NewsModal";
import useAsyncData from "../hooks/useAsyncData";
import { getCalendarEvents, getNews, getStock, getStocks } from "../services/marketApi";
import { readUserJSON, writeUserJSON } from "../utils/auth";
import { HISTORY_RETENTION_DAYS, isExpired } from "../utils/historyStore";
import { formatINR, formatPercent, formatVolume, timeAgo, toISODate } from "../utils/format";

const SNAPSHOT_KEY = "equinex-stock-change-history";
const MAX_SNAPSHOTS_PER_STOCK = 60;

// Snapshots and notes are kept per user for 30 days, then removed automatically.
function readSnapshots() {
  const saved = readUserJSON(SNAPSHOT_KEY, {});
  const clean = {};
  if (saved && typeof saved === "object") {
    Object.entries(saved).forEach(([ticker, list]) => {
      const fresh = (Array.isArray(list) ? list : []).filter((item) => !isExpired(item.timestamp));
      if (fresh.length) clean[ticker] = fresh;
    });
  }
  return clean;
}

export default function StockChangeIntelligence() {
  const [symbol, setSymbol] = useState("");
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState(readSnapshots);
  const [openNews, setOpenNews] = useState(null);

  const { data: stocks } = useAsyncData(getStocks, []);
  const { data: allNews } = useAsyncData(getNews, []);
  const { data: allEvents } = useAsyncData(getCalendarEvents, []);
  const tickers = (stocks || []).map((s) => s.symbol);

  const analyzeChanges = async () => {
    const ticker = symbol.trim().toUpperCase();
    if (!ticker) return;

    setBusy(true);
    const stock = await getStock(ticker);
    setBusy(false);

    if (!stock) {
      window.alert(`Stock not available. Try ${tickers.slice(0, 4).join(", ")}.`);
      return;
    }

    const previous = history[ticker]?.[0] || null;
    const snapshot = {
      id: `${Date.now()}`,
      price: stock.price,
      volume: stock.volume,
      timestamp: new Date().toISOString(),
    };

    const updated = {
      ...history,
      [ticker]: [snapshot, ...(history[ticker] || [])].slice(0, MAX_SNAPSHOTS_PER_STOCK),
    };

    writeUserJSON(SNAPSHOT_KEY, updated);
    setHistory(updated);
    setSelected({ ticker, ...stock, previous });
  };

  const previousPrice = selected?.previous?.price ?? null;
  const difference = previousPrice === null ? null : selected.price - previousPrice;
  const percent = previousPrice > 0 ? (difference / previousPrice) * 100 : null;

  // News and events are provided by the app (marketApi), not typed in by the user.
  const relatedNews = selected
    ? (allNews || []).filter(
        (item) =>
          item.symbol === selected.ticker ||
          (item.tickers || []).includes(selected.ticker)
      )
    : [];

  const todayISO = toISODate(new Date());
  const relatedEvents = selected
    ? (allEvents || [])
        .filter((event) => event.symbol === selected.ticker)
        .sort((a, b) => a.date.localeCompare(b.date))
    : [];

  return (
    <div className="sci-page">
      <header className="sci-heading">
        <h1>Stock Change Intelligence</h1>
        <p>Understand what changed since your previous visit.</p>
      </header>

      <section className="sci-search-card">
        <h2>Explore a stock</h2>
        <p>Compare the current price with your last saved snapshot.</p>

        <div className="sci-search">
          <input
            value={symbol}
            onChange={(event) => setSymbol(event.target.value.toUpperCase())}
            onKeyDown={(event) => {
              if (event.key === "Enter") analyzeChanges();
            }}
            placeholder={`Enter a symbol, e.g. ${tickers[0] || "TCS"}`}
            aria-label="Stock symbol"
          />
          <button onClick={analyzeChanges} disabled={busy}>
            {busy ? "Loading..." : "View Changes"}
          </button>
        </div>

        <div className="sci-tickers">
          {tickers.map((ticker) => (
            <button key={ticker} onClick={() => setSymbol(ticker)}>
              {ticker}
            </button>
          ))}
        </div>
      </section>

      {selected && (
        <>
          <section className="sci-summary-card">
            <div className="sci-stock-title">
              <div>
                <h2>{selected.ticker}</h2>
                <p>{selected.company}</p>
              </div>
              <div className="sci-current-price">
                <span>Current price</span>
                <strong>{formatINR(selected.price)}</strong>
              </div>
            </div>

            <h3>What changed since your last visit?</h3>

            {previousPrice === null ? (
              <p className="sci-first-visit">
                This is your first saved snapshot for this stock. Come back later and
                view it again to see how the price changed.
              </p>
            ) : (
              <div className="sci-metrics">
                <article>
                  <span>Previous price</span>
                  <strong>{formatINR(previousPrice)}</strong>
                  <small>{new Date(selected.previous.timestamp).toLocaleString()}</small>
                </article>
                <article>
                  <span>Price change</span>
                  <strong className={difference >= 0 ? "sci-positive" : "sci-negative"}>
                    {difference > 0 ? "+" : difference < 0 ? "−" : ""}
                    {formatINR(Math.abs(difference))}
                  </strong>
                  <small className={percent >= 0 ? "sci-positive" : "sci-negative"}>
                    {formatPercent(percent)}
                  </small>
                </article>
                <article>
                  <span>Volume</span>
                  <strong>{formatVolume(selected.volume)}</strong>
                  <small>Previous session: {formatVolume(selected.previousVolume)}</small>
                </article>
              </div>
            )}
          </section>

          <section className="sci-panel">
            <h2>News and events for {selected.ticker}</h2>
            <p>
              Recent headlines and upcoming events that may be relevant. They are
              shown for context and are not proof of why the price moved.
            </p>

            <h3 className="sci-subhead">Latest news</h3>
            {relatedNews.length > 0 ? (
              relatedNews.map((item) => (
                <article
                  className="sci-news-item news-clickable"
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setOpenNews(item)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setOpenNews(item);
                    }
                  }}
                >
                  <h3>{item.title}</h3>
                  <p>{item.summary}</p>
                  <div className="sci-news-meta">
                    <small>
                      {item.source} · {timeAgo(item.publishedAt)}
                    </small>
                    <span className="news-read">Read more →</span>
                  </div>
                </article>
              ))
            ) : (
              <p className="sci-none">No recent news found for {selected.ticker}.</p>
            )}

            <h3 className="sci-subhead">Events</h3>
            {relatedEvents.length > 0 ? (
              relatedEvents.map((event) => (
                <article className="sci-news-item" key={event.id}>
                  <h3>
                    {event.type}: {event.detail}
                  </h3>
                  <p>{event.description}</p>
                  <div className="sci-news-meta">
                    <small>
                      {new Date(`${event.date}T00:00:00`).toLocaleDateString("en-IN", {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                      })}
                      {event.date >= todayISO ? " · Upcoming" : " · Past"}
                    </small>
                  </div>
                </article>
              ))
            ) : (
              <p className="sci-none">No scheduled events found for {selected.ticker}.</p>
            )}
          </section>

          <section className="sci-panel">
            <h2>Stock timeline</h2>
            {(history[selected.ticker] || []).map((item, index, items) => {
              const older = items[index + 1];
              const change = older ? ((item.price - older.price) / older.price) * 100 : null;

              return (
                <article className="sci-timeline-item" key={item.id}>
                  <span className="sci-timeline-dot" />
                  <div>
                    <strong>{index === 0 ? "Latest snapshot" : "Previous snapshot"}</strong>
                    <p>{formatINR(item.price)}</p>
                    <small>{new Date(item.timestamp).toLocaleString()}</small>
                    {change !== null && (
                      <p className={change >= 0 ? "sci-positive" : "sci-negative"}>
                        Change from older snapshot: {formatPercent(change)}
                      </p>
                    )}
                  </div>
                </article>
              );
            })}
          </section>
        </>
      )}

      <section className="sci-panel">
        <h2>How to use this feature</h2>
        <p>
          Select a stock and save a snapshot. Later, select it again to compare
          against the previous saved price. Repeated visits build the timeline.
          Snapshots are kept for {HISTORY_RETENTION_DAYS} days. News and events for each
          stock are provided automatically.
        </p>
      </section>

      {openNews && <NewsModal item={openNews} onClose={() => setOpenNews(null)} />}
    </div>
  );
}
