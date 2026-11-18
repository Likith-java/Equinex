import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Link, useNavigate } from "react-router-dom";
import "./Portfolio.css";
import useAsyncData from "../hooks/useAsyncData";
import { getAnalysis, getStocks } from "../services/marketApi";
import { addHolding, getHoldings, removeHolding } from "../utils/portfolioStore";
import { getCurrentUser, getFirstName } from "../utils/auth";
import { changeClass, formatINR, formatPercent } from "../utils/format";

// ----- personalisation helpers ----------------------------------------------

const RISK_SCORE = { Low: 1, Medium: 2, High: 3 };

const riskLabel = (score) => (score < 1.34 ? "Low" : score < 2.34 ? "Medium" : "High");

function Portfolio() {
  const reduceMotion = useReducedMotion();
  const navigate = useNavigate();
  const user = getCurrentUser();
  const firstName = getFirstName(user);
  const horizon = user?.horizon || "Medium term";
  const experience = user?.experience || "Beginner";

  const { data: stocks, loading } = useAsyncData(getStocks, [], 15000);

  // AI analysis (risk level, trend, confidence) for every stock we know about.
  const { data: analyses } = useAsyncData(async () => {
    const list = await getStocks();
    const entries = await Promise.all(
      list.map(async (stock) => [stock.symbol, await getAnalysis(stock.symbol)])
    );
    return Object.fromEntries(entries);
  }, []);

  const [savedHoldings, setSavedHoldings] = useState(getHoldings);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ symbol: "", quantity: "", avgPrice: "" });
  const [formError, setFormError] = useState("");

  // Current price comes from the market data layer, not from this file.
  const holdings = savedHoldings
    .map((holding) => {
      const stock = stocks?.find((s) => s.symbol === holding.symbol);
      return stock
        ? {
            ...holding,
            name: holding.symbol,
            company: stock.company,
            sector: stock.sector,
            currentPrice: stock.price,
          }
        : null;
    })
    .filter(Boolean);

  const totalInvested = holdings.reduce((t, s) => t + s.quantity * s.avgPrice, 0);
  const currentValue = holdings.reduce((t, s) => t + s.quantity * s.currentPrice, 0);
  const totalPnL = currentValue - totalInvested;
  const pnlPercentage = totalInvested > 0 ? (totalPnL / totalInvested) * 100 : 0;

  // ----- add / remove ------------------------------------------------------

  const updateForm = (field) => (event) =>
    setForm((current) => ({ ...current, [field]: event.target.value }));

  const handleAdd = (event) => {
    event.preventDefault();
    const quantity = Number(form.quantity);
    const avgPrice = Number(form.avgPrice);

    if (!form.symbol) {
      setFormError("Please choose a stock.");
      return;
    }
    if (!Number.isInteger(quantity) || quantity < 1) {
      setFormError("Quantity must be a whole number of at least 1.");
      return;
    }
    if (!(avgPrice > 0)) {
      setFormError("Please enter the average price you paid per share.");
      return;
    }

    setSavedHoldings(addHolding({ symbol: form.symbol, quantity, avgPrice }));
    setForm({ symbol: "", quantity: "", avgPrice: "" });
    setFormError("");
    setShowForm(false);
  };

  const handleRemove = (symbol) => setSavedHoldings(removeHolding(symbol));

  // ----- personalised insights --------------------------------------------

  const withShare = holdings.map((holding) => ({
    ...holding,
    value: holding.quantity * holding.currentPrice,
    share: currentValue > 0 ? ((holding.quantity * holding.currentPrice) / currentValue) * 100 : 0,
    returnPercent:
      holding.avgPrice > 0 ? ((holding.currentPrice - holding.avgPrice) / holding.avgPrice) * 100 : 0,
  }));
  const allocations = Object.values(
    withShare.reduce((sectors, holding) => {
      const sector = holding.sector || "Other";
      sectors[sector] = sectors[sector] || { name: sector, value: 0, share: 0 };
      sectors[sector].value += holding.value;
      sectors[sector].share += holding.share;
      return sectors;
    }, {})
  ).sort((a, b) => b.value - a.value);

  // Overall portfolio risk is calculated from the AI risk labels of current holdings.
  let portfolioRisk = null;
  if (analyses && withShare.length > 0) {
    const weighted = withShare.reduce(
      (sum, holding) =>
        sum + (RISK_SCORE[analyses[holding.symbol]?.risk] || 2) * (holding.share / 100),
      0
    );
    portfolioRisk = riskLabel(weighted);
  }

  // Ideas that fit the investor profile (not already owned, positive AI trend)
  const ownedSymbols = new Set(savedHoldings.map((h) => h.symbol));
  const ownedSectors = new Set(withShare.map((h) => h.sector));

  const ideas = (stocks || [])
    .filter((stock) => {
      const analysis = analyses?.[stock.symbol];
      return (
        !ownedSymbols.has(stock.symbol) &&
        analysis?.trend === "BUY"
      );
    })
    .map((stock) => ({
      ...stock,
      analysis: analyses[stock.symbol],
      score: analyses[stock.symbol].confidence + (ownedSectors.has(stock.sector) ? 0 : 5),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const hasHoldings = withShare.length > 0;

  return (
    <div className="portfolio-page">
      <div className="portfolio-header">
        <div>
          <h1>Portfolio</h1>
          <p>{firstName}, here's how your investments are performing</p>
        </div>
      </div>

      <div className="portfolio-profile" aria-label="Your investor profile">
        <span className="portfolio-chip">
          Horizon <strong>{horizon}</strong>
        </span>
        <span className="portfolio-chip">
          Experience <strong>{experience}</strong>
        </span>
        <Link to="/profile" className="portfolio-profile-edit">
          Edit profile
        </Link>
      </div>

      <div className="portfolio-summary">
        <motion.div className="portfolio-card" layout whileHover={reduceMotion ? undefined : { y: -3 }}>
          <span>Total Invested</span>
          <strong>{formatINR(totalInvested)}</strong>
        </motion.div>

        <motion.div className="portfolio-card" layout whileHover={reduceMotion ? undefined : { y: -3 }}>
          <span>Current Value</span>
          <strong>{formatINR(currentValue)}</strong>
        </motion.div>

        <motion.div className="portfolio-card" layout whileHover={reduceMotion ? undefined : { y: -3 }}>
          <span>Total P&amp;L</span>
          <strong className={changeClass(totalPnL)}>
            {totalPnL >= 0 ? "+" : "-"}
            {formatINR(Math.abs(totalPnL))}
          </strong>
        </motion.div>

        <motion.div className="portfolio-card" layout whileHover={reduceMotion ? undefined : { y: -3 }}>
          <span>Returns</span>
          <strong className={changeClass(pnlPercentage)}>{formatPercent(pnlPercentage)}</strong>
        </motion.div>
      </div>

      <div className="portfolio-section-row">
        <h2 className="portfolio-section-title">Your Holdings</h2>
        <button
          type="button"
          className="portfolio-add-toggle"
          onClick={() => setShowForm((open) => !open)}
          aria-expanded={showForm}
        >
          {showForm ? "Cancel" : "+ Add holding"}
        </button>
      </div>

      {showForm && (
        <form className="portfolio-add-form" onSubmit={handleAdd}>
          <div className="portfolio-field">
            <label htmlFor="holding-symbol">Stock</label>
            <select id="holding-symbol" value={form.symbol} onChange={updateForm("symbol")}>
              <option value="">Select a stock</option>
              {(stocks || []).map((stock) => (
                <option key={stock.symbol} value={stock.symbol}>
                  {stock.symbol} - {stock.company}
                </option>
              ))}
            </select>
          </div>

          <div className="portfolio-field">
            <label htmlFor="holding-qty">Quantity</label>
            <input
              id="holding-qty"
              type="number"
              min="1"
              step="1"
              placeholder="e.g. 10"
              value={form.quantity}
              onChange={updateForm("quantity")}
            />
          </div>

          <div className="portfolio-field">
            <label htmlFor="holding-price">Avg. buy price (₹)</label>
            <input
              id="holding-price"
              type="number"
              min="0"
              step="0.01"
              placeholder={
                stocks?.find((s) => s.symbol === form.symbol)
                  ? String(stocks.find((s) => s.symbol === form.symbol).price)
                  : "e.g. 1500"
              }
              value={form.avgPrice}
              onChange={updateForm("avgPrice")}
            />
          </div>

          <button type="submit" className="portfolio-add-submit">
            Add to portfolio
          </button>

          {formError && (
            <p role="alert" className="portfolio-form-error">
              {formError}
            </p>
          )}
        </form>
      )}

      <div className="holdings-card">
        <div className="holdings-header">
          <span>Stock</span>
          <span>Qty</span>
          <span>Avg. Price</span>
          <span>Current Price</span>
          <span>Invested</span>
          <span>P&amp;L</span>
          <span aria-hidden="true" />
        </div>

        {loading && <p style={{ padding: 16 }}>Loading holdings...</p>}

        {!loading && holdings.length === 0 && (
          <p className="portfolio-empty">
            No holdings yet, {firstName}. Use "+ Add holding" to build your own portfolio.
          </p>
        )}

        <AnimatePresence initial={false}>
        {holdings.map((stock) => {
          const invested = stock.quantity * stock.avgPrice;
          const pnl = stock.quantity * stock.currentPrice - invested;
          const pnlPercent = (pnl / invested) * 100;

          return (
            <motion.div
              className="holding-row"
              key={stock.name}
              layout
              initial={{ opacity: 0, x: reduceMotion ? 0 : 10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: reduceMotion ? 0 : -10 }}
              transition={{ duration: reduceMotion ? 0 : 0.2 }}
            >
              <div className="holding-stock">
                <strong>{stock.name}</strong>
                <span>{stock.company}</span>
              </div>

              <span>{stock.quantity}</span>
              <span>{formatINR(stock.avgPrice)}</span>
              <span>{formatINR(stock.currentPrice)}</span>
              <span>{formatINR(invested)}</span>

              <div className={`holding-pnl ${changeClass(pnl)}`}>
                <strong>
                  {pnl >= 0 ? "+" : "-"}
                  {formatINR(Math.abs(pnl))}
                </strong>
                <span>{formatPercent(pnlPercent)}</span>
              </div>

              <button
                type="button"
                className="holding-remove"
                onClick={() => handleRemove(stock.symbol)}
                aria-label={`Remove ${stock.symbol} from portfolio`}
                title="Remove"
              >
                ✕
              </button>
            </motion.div>
          );
        })}
        </AnimatePresence>
      </div>

      <h2 className="portfolio-section-title">Personalised for {firstName}</h2>

      <div className="portfolio-insights">
        <div className="portfolio-insight-card">
          <h3>Investment allocation</h3>
          {allocations.length ? (
            <div className="portfolio-sector-list">
              {allocations.map((allocation) => (
                <div key={allocation.name}>
                  <div className="portfolio-sector-label">
                    <span>{allocation.name}</span>
                    <span>{allocation.share.toFixed(1)}%</span>
                  </div>
                  <div
                    className="portfolio-sector-track"
                    role="img"
                    aria-label={`${allocation.name}: ${allocation.share.toFixed(1)}% of portfolio`}
                  >
                    <motion.div
                      className="portfolio-sector-fill"
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ duration: reduceMotion ? 0 : 0.5 }}
                      style={{ width: `${allocation.share}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p>Add holdings to see your sector allocation.</p>
          )}
        </div>

        <div className="portfolio-insight-card">
          <h3>Portfolio risk</h3>
          {hasHoldings && portfolioRisk ? (
            <p className="portfolio-insight-big">
              {portfolioRisk} <small>overall risk</small>
            </p>
          ) : (
            <p>Add a holding to see the combined risk level of your portfolio.</p>
          )}
        </div>

        <div className="portfolio-insight-card">
          <h3>Ideas to explore</h3>
          {ideas.length > 0 ? (
            <div className="portfolio-ideas">
              {ideas.map((idea) => (
                <button
                  type="button"
                  key={idea.symbol}
                  className="portfolio-idea"
                  onClick={() => navigate(`/stock/${idea.symbol}`)}
                >
                  <span className="portfolio-idea-top">
                    <strong>{idea.symbol}</strong>
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p>No new positive-trend ideas are available right now.</p>
          )}
        </div>
      </div>
    </div>
  );
}

export default Portfolio;
