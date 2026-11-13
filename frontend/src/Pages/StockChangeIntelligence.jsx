import { useState } from "react";
import "./StockChangeIntelligence.css";
import useAsyncData from "../hooks/useAsyncData";
import { getIndices, getStock, getStocks } from "../services/marketApi";
import { readUserJSON, writeUserJSON } from "../utils/auth";
import { HISTORY_RETENTION_DAYS, isExpired } from "../utils/historyStore";
import { formatINR, formatPercent, formatVolume } from "../utils/format";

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
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const { data: stocks } = useAsyncData(getStocks, []);
  const { data: indices } = useAsyncData(getIndices, []);
  const tickers = (stocks || []).map((s) => s.symbol);

  // Match the AI Analyzer: symbol-prefix matches first, then company-name word matches.
  const query = symbol.trim().toUpperCase();
  const bySymbol = (a, b) => a.symbol.localeCompare(b.symbol);
  const suggestions = query
    ? [
        ...(stocks || []).filter((item) => item.symbol.toUpperCase().startsWith(query)).sort(bySymbol),
        ...(stocks || [])
          .filter(
            (item) =>
              !item.symbol.toUpperCase().startsWith(query) &&
              item.company
                .toUpperCase()
                .split(/[\\s.,&()-]+/)
                .some((word) => word.startsWith(query))
          )
          .sort(bySymbol),
      ].slice(0, 8)
    : [];
  const listOpen = showSuggestions && suggestions.length > 0;

  const chooseSuggestion = (ticker) => {
    setSymbol(ticker);
    setShowSuggestions(false);
    setActiveIndex(-1);
  };

  const analyzeChanges = async () => {
    const ticker = symbol.trim().toUpperCase();
    if (!ticker) return;

    setShowSuggestions(false);
    setActiveIndex(-1);
    setBusy(true);
    const [stock, freshStocks, freshIndices] = await Promise.all([
      getStock(ticker),
      getStocks(),
      getIndices(),
    ]);
    setBusy(false);

    if (!stock) {
      window.alert(`Stock not available. Try ${tickers.slice(0, 4).join(", ")}.`);
      return;
    }

    // Prices of the other stocks in this sector and the market level right now,
    // saved with the visit so the next visit can compare them too.
    const peerNow = {};
    (freshStocks || [])
      .filter((item) => item.sector === stock.sector && item.symbol !== ticker)
      .forEach((item) => {
        peerNow[item.symbol] = item.price;
      });
    const marketIndex =
      (freshIndices || []).find((item) => item.name === "NIFTY 50") || (freshIndices || [])[0];
    const indexNow = marketIndex ? { name: marketIndex.name, value: marketIndex.value } : null;

    const previous = history[ticker]?.[0] || null;
    const snapshot = {
      id: `${Date.now()}`,
      price: stock.price,
      volume: stock.volume,
      peerPrices: peerNow,
      indexName: indexNow?.name ?? null,
      indexValue: indexNow?.value ?? null,
      timestamp: new Date().toISOString(),
    };

    const updated = {
      ...history,
      [ticker]: [snapshot, ...(history[ticker] || [])].slice(0, MAX_SNAPSHOTS_PER_STOCK),
    };

    writeUserJSON(SNAPSHOT_KEY, updated);
    setHistory(updated);
    setSelected({ ticker, ...stock, previous, peerNow, indexNow });
  };

  const handleSearchKeyDown = (event) => {
    if (event.key === "ArrowDown" && suggestions.length) {
      event.preventDefault();
      setShowSuggestions(true);
      setActiveIndex((index) => (index + 1) % suggestions.length);
    } else if (event.key === "ArrowUp" && suggestions.length) {
      event.preventDefault();
      setShowSuggestions(true);
      setActiveIndex((index) => (index <= 0 ? suggestions.length - 1 : index - 1));
    } else if (event.key === "Escape") {
      setShowSuggestions(false);
      setActiveIndex(-1);
    } else if (event.key === "Enter") {
      if (listOpen && activeIndex >= 0) {
        event.preventDefault();
        chooseSuggestion(suggestions[activeIndex].symbol);
      } else {
        setShowSuggestions(false);
        analyzeChanges();
      }
    }
  };

  const previousPrice = selected?.previous?.price ?? null;
  const difference = previousPrice === null ? null : selected.price - previousPrice;
  const percent = previousPrice > 0 ? (difference / previousPrice) * 100 : null;

  // ---- "Why did it move?" -------------------------------------------------
  // Compares now with your LAST VISIT (the snapshot saved when you last opened
  // this stock). On a first visit nothing is saved yet, so it falls back to
  // today's move against yesterday's close. Everything is built from data the app
  // already has; it describes what was happening around the move and does not
  // claim to prove the cause.
  const sinceVisit = Boolean(selected) && previousPrice !== null && percent !== null;
  const moveChange = sinceVisit ? percent : selected?.changePercent ?? null;
  const whenLabel = sinceVisit ? "since your last visit" : "today";
  const baseThan = sinceVisit ? "than at your last visit" : "than the previous session";
  const moveVerb =
    moveChange === null ? "move" : moveChange > 0 ? "rise" : moveChange < 0 ? "fall" : "stay flat";
  const moveTone = moveChange > 0 ? "pos" : moveChange < 0 ? "neg" : "neutral";
  const sign = (value) => (value > 0 ? "+" : "");
  const changeBetween = (now, then) => (then > 0 ? ((now - then) / then) * 100 : null);

  const signals = [];
  // Short phrases collected below and joined into the 1-2 line reason.
  let volumePart = "";
  let peerPart = "";
  let marketPart = "";
  if (selected && moveChange !== null) {
    // 1. Trading volume (vs your last visit, or vs the previous session)
    const volumeBase = sinceVisit ? selected.previous.volume : selected.previousVolume;
    if (selected.volume && volumeBase) {
      const volumeChange = changeBetween(selected.volume, volumeBase);
      let note = `Trading was in line with ${sinceVisit ? "your last visit" : "the previous session"}.`;
      if (volumeChange >= 10) {
        note =
          moveChange >= 0
            ? `Heavier trading ${baseThan} points to strong buying interest.`
            : `Heavier trading ${baseThan} points to active selling.`;
        volumePart = `on heavier trading ${baseThan}`;
      } else if (volumeChange <= -10) {
        note = `Lighter trading ${baseThan}, so fewer investors were behind this move.`;
        volumePart = `on lighter trading ${baseThan}`;
      }
      signals.push({
        label: "Trading volume",
        value: `${sign(volumeChange)}${volumeChange.toFixed(1)}%`,
        tone: "accent",
        note,
      });
    }

    // 2. Sector peers
    let peerSymbols = [];
    let peerAverage = null;
    let peerMissing = false;
    if (sinceVisit) {
      const then = selected.previous.peerPrices;
      if (!then) {
        peerMissing = true; // visit saved before sector prices were recorded
      } else {
        const moves = [];
        Object.entries(then).forEach(([peerSymbol, oldPrice]) => {
          const move = changeBetween(selected.peerNow?.[peerSymbol], oldPrice);
          if (Number.isFinite(move)) {
            peerSymbols.push(peerSymbol);
            moves.push(move);
          }
        });
        if (moves.length) peerAverage = moves.reduce((sum, move) => sum + move, 0) / moves.length;
      }
    } else {
      const peers = (stocks || []).filter(
        (item) => item.sector === selected.sector && item.symbol !== selected.ticker
      );
      if (peers.length > 0) {
        peerSymbols = peers.map((item) => item.symbol);
        peerAverage = peers.reduce((sum, item) => sum + item.changePercent, 0) / peers.length;
      }
    }

    if (peerAverage !== null) {
      const together = peerAverage * moveChange >= 0;
      peerPart = together
        ? "Its sector peers moved the same way, so part of the move looks sector-wide."
        : "Its sector peers moved the other way, which points to company-specific factors.";
      signals.push({
        label: `${selected.sector} sector`,
        value: `${sign(peerAverage)}${peerAverage.toFixed(2)}%`,
        tone: peerAverage >= 0 ? "pos" : "neg",
        note: together
          ? `Peers (${peerSymbols.join(", ")}) moved the same way, so part of this move looks sector-wide.`
          : `Peers (${peerSymbols.join(", ")}) moved the other way, which points to company-specific factors.`,
      });
    } else {
      signals.push({
        label: `${selected.sector} sector`,
        value: "—",
        tone: "neutral",
        note: peerMissing
          ? "Sector prices were not saved at your last visit, so this comparison starts from your next visit."
          : "No other stocks from this sector are tracked, so a sector comparison is not available.",
      });
    }

    // 3. Overall market
    let marketName = null;
    let marketMove = null;
    let marketMissing = false;
    if (sinceVisit) {
      const then = selected.previous;
      const now = selected.indexNow;
      if (!then.indexValue) {
        marketMissing = true; // visit saved before the market level was recorded
      } else if (now && now.name === then.indexName) {
        marketName = now.name;
        marketMove = changeBetween(now.value, then.indexValue);
      }
    } else {
      const marketIndex = (indices || []).find((item) => item.name === "NIFTY 50") || (indices || [])[0];
      if (marketIndex) {
        marketName = marketIndex.name;
        marketMove = marketIndex.changePercent;
      }
    }

    if (marketName && Number.isFinite(marketMove)) {
      const together = marketMove * moveChange >= 0;
      marketPart = `${together ? "moving in line with" : "moving against"} the ${marketName} (${sign(marketMove)}${marketMove.toFixed(2)}%)`;
      signals.push({
        label: marketName,
        value: `${sign(marketMove)}${marketMove.toFixed(2)}%`,
        tone: marketMove >= 0 ? "pos" : "neg",
        note: together
          ? `The overall market moved in the same direction${sinceVisit ? " since your last visit" : ""}, which tends to lift or drag most stocks.`
          : "The overall market moved the other way, so this stock moved against the broader trend.",
      });
    } else if (marketMissing) {
      signals.push({
        label: "NIFTY 50",
        value: "—",
        tone: "neutral",
        note: "The market level was not saved at your last visit, so this comparison starts from your next visit.",
      });
    }

    // 4. Where the price sits in today's range
    if (selected.high > selected.low) {
      const position = ((selected.price - selected.low) / (selected.high - selected.low)) * 100;
      signals.push({
        label: "Position in today's range",
        value: `${position.toFixed(0)}%`,
        tone: "accent",
        note:
          position >= 75
            ? "Trading near today's high."
            : position <= 25
            ? "Trading near today's low."
            : "Trading in the middle of today's range.",
      });
    }
  }

  // The 1-2 line reason shown above the data cards.
  let reason = "";
  if (selected && moveChange !== null) {
    const moved =
      moveChange === 0
        ? "stayed flat"
        : `${moveChange > 0 ? "rose" : "fell"} ${Math.abs(moveChange).toFixed(2)}%`;
    const when = sinceVisit ? "since your last visit" : "today compared with yesterday's close";
    const firstSentence = `${selected.ticker} ${moved} ${when}${marketPart ? `, ${marketPart}` : ""}${volumePart ? ` ${volumePart}` : ""}.`;
    reason = peerPart ? `${firstSentence} ${peerPart}` : firstSentence;
  }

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
          <div className="sci-input-wrap">
            <input
              value={symbol}
              onChange={(event) => {
                setSymbol(event.target.value.toUpperCase());
                setShowSuggestions(true);
                setActiveIndex(-1);
              }}
              onKeyDown={handleSearchKeyDown}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => setShowSuggestions(false)}
              autoComplete="off"
              role="combobox"
              aria-expanded={listOpen}
              aria-controls="sci-suggestions"
              aria-autocomplete="list"
              placeholder={`Enter a symbol, e.g. ${tickers[0] || "TCS"}`}
              aria-label="Stock symbol"
            />

            {listOpen && (
              <ul className="sci-suggestions" id="sci-suggestions" role="listbox">
                {suggestions.map((item, index) => (
                  <li
                    key={item.symbol}
                    role="option"
                    aria-selected={index === activeIndex}
                    className={index === activeIndex ? "is-active" : ""}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      chooseSuggestion(item.symbol);
                    }}
                    onMouseEnter={() => setActiveIndex(index)}
                  >
                    <strong>{item.symbol}</strong>
                    <span>{item.company}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <button onClick={analyzeChanges} disabled={busy}>
            {busy ? "Loading..." : "View Changes"}
          </button>
        </div>

        <div className="sci-tickers">
          {tickers.map((ticker) => (
            <button key={ticker} onClick={() => chooseSuggestion(ticker)}>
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

          <section className="sci-panel sci-why-panel">
            <div className="sci-why-head">
              <div>
                <h2>
                  Why did {selected.ticker} {moveVerb} {whenLabel}?
                </h2>
              </div>
              {moveChange !== null && (
                <div className={`sci-move-pill is-${moveTone}`}>
                  <span aria-hidden="true">{moveChange > 0 ? "▲" : moveChange < 0 ? "▼" : "●"}</span>
                  {formatPercent(moveChange)} {sinceVisit ? "since last visit" : "today"}
                </div>
              )}
            </div>

            {reason && <p className="sci-why-reason">{reason}</p>}

            <h3 className="sci-subhead">What the market data shows</h3>
            {signals.length > 0 ? (
              <div className="sci-signals">
                {signals.map((signal) => (
                  <article className={`sci-signal is-${signal.tone}`} key={signal.label}>
                    <span>{signal.label}</span>
                    <strong>{signal.value}</strong>
                    <p>{signal.note}</p>
                  </article>
                ))}
              </div>
            ) : (
              <p className="sci-none">Market data is still loading.</p>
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

      {/* The guide is only shown until a stock has been selected. */}
      {!selected && (
      <section className="sci-panel">
        <h2>How to use this feature</h2>
        <p>
          Select a stock and save a snapshot. Later, select it again to compare
          against the previous saved price. Repeated visits build the timeline.
          Snapshots are kept for {HISTORY_RETENTION_DAYS} days.
        </p>
      </section>
      )}

    </div>
  );
}
