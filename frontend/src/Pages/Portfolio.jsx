import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Link, useNavigate } from "react-router-dom";
import { lazy, Suspense } from "react";
import "./Portfolio.css";
import useAsyncData from "../hooks/useAsyncData";
import { getAnalysis, getStocks, searchStocks } from "../services/marketApi";
import { addHolding, getHoldings, getPortfolioPerformance, getPortfolioSummary, getTransactions } from "../utils/portfolioStore";
import { getCurrentUser, getFirstName } from "../utils/auth";
import { changeClass, formatINR, formatPercent } from "../utils/format";

const ChartAnimation = lazy(() => import("../Components/ChartAnimation.jsx"));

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

  const { data: stocks, loading: stocksLoading } = useAsyncData(getStocks, [], 15000);

  // AI analysis (risk level, trend, confidence) for every stock we know about.
  const { data: analyses } = useAsyncData(async () => {
    const list = await getStocks();
    const entries = await Promise.all(
      list.map(async (stock) => [stock.symbol, await getAnalysis(stock.symbol)])
    );
    return Object.fromEntries(entries);
  }, []);

  const [savedHoldings, setSavedHoldings] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [portfolioSummary, setPortfolioSummary] = useState(null);
  const [performance, setPerformance] = useState([]);
  const [holdingsLoading, setHoldingsLoading] = useState(true);
  const [transactionBusy, setTransactionBusy] = useState(false);
  const [instrumentQuery, setInstrumentQuery] = useState("");
  const [instrumentResults, setInstrumentResults] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ symbol: "", instrumentKey: "", quantity: "", price: "", transactionType: "BUY" });
  const [formError, setFormError] = useState("");

  const refreshPortfolio = useCallback(async () => {
    setHoldingsLoading(true);
    try {
      const [nextHoldings, nextTransactions, nextSummary, nextPerformance] = await Promise.all([
        getHoldings(), getTransactions(), getPortfolioSummary().catch(() => null),
        getPortfolioPerformance().then((result) => result.points || []).catch(() => []),
      ]);
      setSavedHoldings(nextHoldings);
      setTransactions(nextTransactions);
      setPortfolioSummary(nextSummary);
      setPerformance(nextPerformance);
    } catch (error) {
      setFormError(error.message);
    } finally {
      setHoldingsLoading(false);
    }
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => refreshPortfolio());
    return () => window.cancelAnimationFrame(frame);
  }, [refreshPortfolio]);

  useEffect(() => {
    const query = instrumentQuery.trim();
    if (query.length < 2) return undefined;
    let active = true;
    const timer = window.setTimeout(() => {
      searchStocks(query).then((results) => { if (active) setInstrumentResults(results); }).catch(() => { if (active) setInstrumentResults([]); });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [instrumentQuery]);

  // Current price comes from the market data layer, not from this file.
  const holdings = savedHoldings
    .map((holding) => {
      const stock = stocks?.find((s) => s.instrumentKey === holding.instrumentKey) || holding.marketData;
      return {
        ...holding,
        avgPrice: holding.averagePrice,
        name: holding.symbol,
        company: stock?.company || holding.symbol,
        sector: stock?.sector || "Other",
        currentPrice: stock?.price ?? null,
      };
    })
    .filter((holding) => holding.quantity > 0);
  const stockOptions = useMemo(() => [...new Map([
    ...(stocks || []), ...instrumentResults,
    ...holdings.map((holding) => holding.marketData || { symbol: holding.symbol, company: holding.symbol, instrumentKey: holding.instrumentKey }),
  ].filter((stock) => stock?.instrumentKey).map((stock) => [stock.instrumentKey, stock])).values()], [holdings, instrumentResults, stocks]);

  const isEmpty = holdings.length === 0;
  const totalInvested = portfolioSummary?.totalInvested ?? holdings.reduce((t, s) => t + s.quantity * s.avgPrice, 0);
  const hasCurrentPrices = holdings.every((holding) => Number.isFinite(holding.currentPrice));
  const pricedValue = holdings.filter((holding) => Number.isFinite(holding.currentPrice)).reduce((sum, holding) => sum + holding.quantity * holding.currentPrice, 0);
  const currentValue = isEmpty
    ? 0
    : (portfolioSummary?.currentValue ?? (hasCurrentPrices ? holdings.reduce((t, s) => t + s.quantity * s.currentPrice, 0) : (pricedValue > 0 ? pricedValue : totalInvested)));
  const realizedPnL = portfolioSummary?.realizedProfitLoss ?? transactions.reduce((sum, transaction) => sum + (transaction.realizedProfitLoss || 0), 0);
  const unrealizedPnL = isEmpty
    ? 0
    : (portfolioSummary?.unrealizedProfitLoss ?? (currentValue === null ? 0 : currentValue - totalInvested));
  const totalPnL = isEmpty
    ? 0
    : (portfolioSummary?.totalProfitLoss ?? (realizedPnL + (unrealizedPnL || 0)));
  const pnlPercentage = isEmpty
    ? 0
    : (portfolioSummary?.returnPercent ?? (totalInvested > 0 && totalPnL !== null ? (totalPnL / totalInvested) * 100 : 0));
  const todayPnL = isEmpty
    ? 0
    : (portfolioSummary?.todayProfitLoss ?? 0);

  // ----- add / remove ------------------------------------------------------

  const updateForm = (field) => (event) =>
    setForm((current) => ({ ...current, [field]: event.target.value }));
  const updateInstrumentQuery = (event) => {
    const value = event.target.value;
    setInstrumentQuery(value);
    if (value.trim().length < 2) setInstrumentResults([]);
  };
  const selectInstrument = (event) => {
    const instrumentKey = event.target.value;
    const quote = stockOptions.find((stock) => stock.instrumentKey === instrumentKey);
    setForm((current) => ({ ...current, symbol: quote?.symbol || "", instrumentKey, price: Number.isFinite(quote?.price) ? String(quote.price) : "" }));
  };

  const handleAdd = async (event) => {
    event.preventDefault();
    const quantity = Number(form.quantity);
    const price = Number(form.price);
    const stock = stockOptions.find((item) => item.instrumentKey === form.instrumentKey);

    if (!form.symbol) {
      setFormError("Please choose a stock.");
      return;
    }
    if (!Number.isInteger(quantity) || quantity < 1) {
      setFormError("Quantity must be a whole number of at least 1.");
      return;
    }
    if (!(price > 0)) {
      setFormError("Enter the transaction price per share.");
      return;
    }
    if (!stock?.instrumentKey) {
      setFormError("A valid NSE stock is not available for this selection.");
      return;
    }
    setTransactionBusy(true);
    try {
      await addHolding({ symbol: stock.symbol, instrumentKey: stock.instrumentKey, quantity, price, transactionType: form.transactionType });
      await refreshPortfolio();
      setForm({ symbol: "", instrumentKey: "", quantity: "", price: "", transactionType: "BUY" });
      setInstrumentQuery("");
      setFormError("");
      setShowForm(false);
    } catch (error) {
      setFormError(error.message);
    } finally {
      setTransactionBusy(false);
    }
  };

  const startSell = (holding) => {
    setForm({ symbol: holding.symbol, instrumentKey: holding.instrumentKey, quantity: "", price: Number.isFinite(holding.currentPrice) ? String(holding.currentPrice) : "", transactionType: "SELL" });
    setFormError("");
    setShowForm(true);
  };

  // ----- personalised insights --------------------------------------------

  const pricedHoldings = holdings.filter((holding) => Number.isFinite(holding.currentPrice));
  const withShare = pricedHoldings.map((holding) => ({
    ...holding,
    value: holding.quantity * holding.currentPrice,
    share: pricedValue > 0 ? ((holding.quantity * holding.currentPrice) / pricedValue) * 100 : 0,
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
  const hasCompleteRiskAnalysis = hasCurrentPrices && holdings.length > 0 && holdings.every((holding) => RISK_SCORE[analyses?.[holding.symbol]?.risk]);
  if (hasCompleteRiskAnalysis) {
    const weighted = withShare.reduce(
      (sum, holding) =>
        sum + RISK_SCORE[analyses[holding.symbol].risk] * (holding.share / 100),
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
          <strong>{Number.isFinite(currentValue) ? formatINR(currentValue) : "Unavailable"}</strong>
        </motion.div>

        <motion.div className="portfolio-card" layout whileHover={reduceMotion ? undefined : { y: -3 }}>
          <span>Unrealized P&amp;L</span>
          <strong className={Number.isFinite(unrealizedPnL) ? changeClass(unrealizedPnL) : ""}>
            {Number.isFinite(unrealizedPnL) ? `${unrealizedPnL >= 0 ? "+" : "-"}${formatINR(Math.abs(unrealizedPnL))}` : "Unavailable"}
          </strong>
        </motion.div>

        <motion.div className="portfolio-card" layout whileHover={reduceMotion ? undefined : { y: -3 }}>
          <span>Realized P&amp;L</span>
          <strong className={changeClass(realizedPnL)}>{`${realizedPnL >= 0 ? "+" : "-"}${formatINR(Math.abs(realizedPnL))}`}</strong>
        </motion.div>

        <motion.div className="portfolio-card" layout whileHover={reduceMotion ? undefined : { y: -3 }}>
          <span>Today's P&amp;L</span>
          <strong className={Number.isFinite(todayPnL) ? changeClass(todayPnL) : ""}>
            {Number.isFinite(todayPnL) ? `${todayPnL >= 0 ? "+" : "-"}${formatINR(Math.abs(todayPnL))}` : "Unavailable"}
          </strong>
        </motion.div>

        <motion.div className="portfolio-card" layout whileHover={reduceMotion ? undefined : { y: -3 }}>
          <span>Total P&amp;L</span>
          <strong className={Number.isFinite(totalPnL) ? changeClass(totalPnL) : ""}>
            {Number.isFinite(totalPnL) ? `${totalPnL >= 0 ? "+" : "-"}${formatINR(Math.abs(totalPnL))}` : "Unavailable"}
          </strong>
        </motion.div>

        <motion.div className="portfolio-card" layout whileHover={reduceMotion ? undefined : { y: -3 }}>
          <span>Returns</span>
          <strong className={Number.isFinite(pnlPercentage) ? changeClass(pnlPercentage) : ""}>
            {Number.isFinite(pnlPercentage) ? formatPercent(pnlPercentage) : "Unavailable"}
          </strong>
        </motion.div>
      </div>

      {!stocksLoading && !stocks && (
        <p className="portfolio-empty" role="status">Live market quotes are unavailable. Holdings remain saved, but current value and profit/loss cannot be calculated.</p>
      )}
      {formError && !showForm && <p className="portfolio-form-error" role="alert">{formError}</p>}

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
            <label htmlFor="instrument-search">Search NSE stocks</label>
            <input id="instrument-search" type="search" placeholder="Search by symbol or company" value={instrumentQuery} onChange={updateInstrumentQuery} />
          </div>
          <div className="portfolio-field">
            <label htmlFor="holding-symbol">Stock</label>
            <select id="holding-symbol" value={form.instrumentKey} onChange={selectInstrument}>
              <option value="">Select a stock</option>
              {stockOptions.map((stock) => (
                <option key={stock.instrumentKey} value={stock.instrumentKey}>
                  {stock.symbol} ({stock.exchange || "NSE"}) - {stock.company}
                </option>
              ))}
            </select>
          </div>

          <div className="portfolio-field">
            <label htmlFor="transaction-type">Transaction</label>
            <select id="transaction-type" value={form.transactionType} onChange={updateForm("transactionType")}>
              <option value="BUY">Buy</option>
              <option value="SELL">Sell</option>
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
            <label htmlFor="holding-price">Transaction price (₹)</label>
            <input
              id="holding-price"
              type="number"
              min="0"
              step="0.01"
              placeholder={Number.isFinite(stockOptions.find((s) => s.instrumentKey === form.instrumentKey)?.price) ? String(stockOptions.find((s) => s.instrumentKey === form.instrumentKey).price) : "Enter transaction price"}
              value={form.price}
              onChange={updateForm("price")}
            />
          </div>

          <button type="submit" className="portfolio-add-submit">
            {transactionBusy ? "Saving…" : form.transactionType === "BUY" ? "Record buy" : "Record sell"}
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
          <span>Current Value</span>
          <span>P&amp;L</span>
          <span aria-hidden="true" />
        </div>

        {holdingsLoading && <p style={{ padding: 16 }}>Loading holdings...</p>}

        {!holdingsLoading && holdings.length === 0 && (
          <p className="portfolio-empty">
            No holdings yet, {firstName}. Use "+ Add holding" to build your own portfolio.
          </p>
        )}

        <AnimatePresence initial={false}>
        {holdings.map((stock) => {
          const invested = stock.quantity * stock.avgPrice;
          const pnl = Number.isFinite(stock.currentPrice) ? stock.quantity * stock.currentPrice - invested : null;
          const pnlPercent = pnl !== null && invested > 0 ? (pnl / invested) * 100 : null;

          return (
            <motion.div
              className="holding-row"
              key={stock.instrumentKey}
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
              <span>{Number.isFinite(stock.currentPrice) ? formatINR(stock.currentPrice) : "Unavailable"}</span>
              <span>{formatINR(invested)}</span>
              <span>{Number.isFinite(stock.currentPrice) ? formatINR(stock.quantity * stock.currentPrice) : "Unavailable"}</span>

              <div className={`holding-pnl ${pnl === null ? "" : changeClass(pnl)}`}>
                <strong>{pnl === null ? "Unavailable" : `${pnl >= 0 ? "+" : "-"}${formatINR(Math.abs(pnl))}`}</strong>
                <span>{pnlPercent === null ? "—" : formatPercent(pnlPercent)}</span>
              </div>

              <button
                type="button"
                className="holding-remove"
                onClick={() => startSell(stock)}
                aria-label={`Sell ${stock.symbol}`}
                title="Record a sell transaction"
              >
                ✕
              </button>
            </motion.div>
          );
        })}
        </AnimatePresence>
      </div>

      <section className="portfolio-insight-card portfolio-performance">
        <h3>Portfolio performance</h3>
        {performance.some((point) => Number.isFinite(point.value)) ? (
          <Suspense fallback={<p>Loading portfolio chart…</p>}>
            <ChartAnimation
              labels={performance.filter((point) => Number.isFinite(point.value)).map((point) => point.date)}
              values={performance.filter((point) => Number.isFinite(point.value)).map((point) => point.value)}
              positive={(performance.filter((point) => Number.isFinite(point.value)).at(-1)?.value || 0) >= (performance.filter((point) => Number.isFinite(point.value))[0]?.value || 0)}
              period="1Y"
              ariaLabel="Portfolio value over the last year, calculated from transaction history and historical market candles"
            />
          </Suspense>
        ) : <p>Historical portfolio performance is unavailable until both transaction history and market candles are available.</p>}
      </section>

      <section className="portfolio-transactions">
        <h2 className="portfolio-section-title">Recent transactions</h2>
        {transactions.length ? transactions.slice(0, 10).map((transaction) => (
          <div className="portfolio-transaction-row" key={transaction._id}>
            <strong className={transaction.transactionType === "BUY" ? "positive" : "negative"}>{transaction.transactionType}</strong>
            <span>{transaction.symbol} · {transaction.quantity} shares</span>
            <span>{formatINR(transaction.price)} each</span>
            <span>{formatINR(transaction.totalAmount)}</span>
            <time dateTime={transaction.timestamp}>{new Date(transaction.timestamp).toLocaleString()}</time>
          </div>
        )) : <p className="portfolio-empty">Your MongoDB transaction history will appear here.</p>}
      </section>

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
          ) : hasHoldings ? (
            <p>AI risk analysis is unavailable until an analysis service is configured.</p>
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
            <p>AI trend ideas are unavailable until an analysis service is configured.</p>
          )}
        </div>
      </div>
    </div>
  );
}

export default Portfolio;
