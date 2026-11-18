import "./Markets.css";
import { lazy, Suspense, useState } from "react";
import { useNavigate } from "react-router-dom";
import Sparkline from "../Components/Sparkline";
import useAsyncData from "../hooks/useAsyncData";
import { getIndices, getStocks } from "../services/marketApi";
import { changeClass, formatINR, formatNumber, formatPercent } from "../utils/format";
import AnimatedStockCard from "../Components/AnimatedStockCard";

const GlobalMarketsGlobe = lazy(() => import("../Components/GlobalMarketsGlobe.jsx"));

function Markets() {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");

  const { data: stocks, loading } = useAsyncData(getStocks, [], 15000);
  const { data: indices } = useAsyncData(getIndices, [], 15000);

  const query = search.trim().toLowerCase();
  const filteredStocks = (stocks || []).filter(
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
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>

      <section className="popular-section">
        <h2>Popular Stocks</h2>

        <div className="stock-list">
          {loading ? (
            <div className="no-results">Loading stocks...</div>
          ) : filteredStocks.length > 0 ? (
            filteredStocks.map((stock, index) => (
              <AnimatedStockCard className="stock-row" key={stock.symbol} delay={index * 0.02}>
                <div>
                  <strong>{stock.symbol}</strong>
                  <span>{stock.exchange}</span>
                </div>

                <div>{formatINR(stock.price)}</div>

                <div className={changeClass(stock.changePercent)}>
                  {formatPercent(stock.changePercent)}
                </div>

                <button onClick={() => navigate(`/stock/${stock.symbol}`)}>View</button>
              </AnimatedStockCard>
            ))
          ) : (
            <div className="no-results">No stocks found.</div>
          )}
        </div>
      </section>

      <section className="indices-section">
        <h2>Market Indices</h2>
        <div className="indices-grid">
          {(indices || []).map((index) => (
            <AnimatedStockCard key={index.name}>
              <button
                type="button"
                className="index-card"
                onClick={() => navigate(`/index/${encodeURIComponent(index.name)}`)}
                aria-label={`View ${index.name} details`}
              >
                <div>
                  <span className="index-name">{index.name}</span>
                  <h3>{formatNumber(index.value)}</h3>
                  <p className={changeClass(index.changePercent)}>
                    {formatPercent(index.changePercent)}
                  </p>
                </div>

                <div className="mini-chart" aria-hidden="true">
                  <Sparkline
                    points={index.trend}
                    color={index.changePercent >= 0 ? "#35c995" : "#f0616d"}
                  />
                </div>
              </button>
            </AnimatedStockCard>
          ))}
        </div>
      </section>
    </div>
  );
}

export default Markets;
