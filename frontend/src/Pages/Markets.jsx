import "./Markets.css";
import { lazy, Suspense, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import Sparkline from "../Components/Sparkline";
import useAsyncData from "../hooks/useAsyncData";
import { getIndices, getUpstoxStocks, searchUpstoxStocks } from "../services/marketApi";
import { changeClass, formatINR, formatNumber, formatPercent } from "../utils/format";
import AnimatedStockCard from "../Components/AnimatedStockCard";

const GlobalMarketsGlobe = lazy(() => import("../Components/GlobalMarketsGlobe.jsx"));

function Markets() {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");

  const { data: stocks, loading, error: stocksError } = useAsyncData(getUpstoxStocks, [], 15000);
  const { data: indices } = useAsyncData(getIndices, [], 15000);

  useEffect(() => {
    const query = search.trim();
    if (query.length < 2) return undefined;
    let active = true;
    const timer = window.setTimeout(() => {
      setSearching(true);
      searchUpstoxStocks(query)
        .then((results) => { if (active) { setSearchResults(results); setSearchError(""); } })
        .catch((error) => { if (active) { setSearchResults([]); setSearchError(error.message); } })
        .finally(() => { if (active) setSearching(false); });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [search]);

  const query = search.trim().toLowerCase();
  const updateSearch = (event) => {
    const value = event.target.value;
    setSearch(value);
    if (value.trim().length < 2) {
      setSearchResults(null);
      setSearching(false);
      setSearchError("");
    }
  };
  const filteredStocks = (searchResults || (stocks || [])).filter(
    (stock) =>
      stock.symbol.toLowerCase().includes(query) ||
      stock.company.toLowerCase().includes(query)
  );

  return (
    <div className="markets-page">
      <h1>Markets</h1>
      <p className="markets-subtitle">Explore stocks, indices and market movements.</p>

      <Suspense fallback={<div className="global-markets-loading">Loading global markets…</div>}>
        <GlobalMarketsGlobe />
      </Suspense>

      <div className="market-search">
        🔍
        <input
          type="text"
          placeholder="Search stocks, companies..."
          value={search}
          onChange={updateSearch}
        />
      </div>

      <section className="popular-section">
        <h2>Popular Stocks</h2>

        <div className="stock-list">
          {loading || searching ? (
            <div className="no-results">Loading market quotes...</div>
          ) : filteredStocks.length > 0 ? (
            filteredStocks.map((stock, index) => (
              <AnimatedStockCard className="stock-row" key={stock.instrumentKey || stock.symbol} delay={index * 0.02}>
                <div>
                  <strong>{stock.symbol}</strong>
                  <span>{stock.exchange}</span>
                </div>

                <div>{Number.isFinite(stock.price) ? formatINR(stock.price) : "Unavailable"}</div>

                {(() => {
                  const pct = Number.isFinite(stock.percentChange)
                    ? stock.percentChange
                    : Number.isFinite(stock.changePercent)
                    ? stock.changePercent
                    : null;
                  const chg = Number.isFinite(stock.change)
                    ? stock.change
                    : Number.isFinite(stock.netChange)
                    ? stock.netChange
                    : null;
                  const hasPct = pct !== null;
                  const hasChg = chg !== null;

                  return (
                    <div className={hasPct ? changeClass(pct) : hasChg ? changeClass(chg) : ""}>
                      {hasPct
                        ? formatPercent(pct)
                        : hasChg
                        ? `${chg >= 0 ? "+" : ""}${formatINR(chg)}`
                        : "Change unavailable"}
                    </div>
                  );
                })()}

                <button onClick={() => navigate(`/stock/${encodeURIComponent(stock.symbol)}?instrumentKey=${encodeURIComponent(stock.instrumentKey || "")}`)}>View</button>
              </AnimatedStockCard>
            ))
          ) : (
            <div className="no-results">{searchError || stocksError?.message || (stocks ? "No live quotes are available for this search." : "Upstox stock quotes are unavailable. Connect Upstox to view prices.")}</div>
          )}
        </div>
      </section>

      <section className="indices-section">
        <h2>Market Indices</h2>
        <div className="indices-grid">
          {(indices || []).map((index) => {
            const indexPct = Number.isFinite(index.percentChange)
              ? index.percentChange
              : Number.isFinite(index.changePercent)
              ? index.changePercent
              : null;
            return (
              <AnimatedStockCard key={index.name}>
                <button
                  type="button"
                  className="index-card"
                  onClick={() => navigate(`/index/${encodeURIComponent(index.name)}`)}
                  aria-label={`View ${index.name} details`}
                >
                  <div>
                    <span className="index-name">{index.name}</span>
                    <h3>{Number.isFinite(index.value) ? formatNumber(index.value) : "Unavailable"}</h3>
                    <p className={indexPct !== null ? changeClass(indexPct) : ""}>
                      {indexPct !== null ? formatPercent(indexPct) : "Index data unavailable"}
                    </p>
                  </div>

                  <div className="mini-chart" aria-hidden="true">
                    <Sparkline
                      points={index.trend}
                      color={(indexPct ?? 0) >= 0 ? "#35c995" : "#f0616d"}
                    />
                  </div>
                </button>
              </AnimatedStockCard>
            );
          })}
        </div>
      </section>
    </div>
  );
}

export default Markets;
