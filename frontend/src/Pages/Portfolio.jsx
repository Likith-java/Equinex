import "./Portfolio.css";
import useAsyncData from "../hooks/useAsyncData";
import { getStocks } from "../services/marketApi";
import { getHoldings } from "../utils/portfolioStore";
import { changeClass, formatINR, formatPercent } from "../utils/format";

function Portfolio() {
  const { data: stocks, loading } = useAsyncData(getStocks, [], 15000);
  const savedHoldings = getHoldings();

  // Current price comes from the market data layer, not from this file.
  const holdings = savedHoldings
    .map((holding) => {
      const stock = stocks?.find((s) => s.symbol === holding.symbol);
      return stock
        ? { ...holding, name: holding.symbol, company: stock.company, currentPrice: stock.price }
        : null;
    })
    .filter(Boolean);

  const totalInvested = holdings.reduce((t, s) => t + s.quantity * s.avgPrice, 0);
  const currentValue = holdings.reduce((t, s) => t + s.quantity * s.currentPrice, 0);
  const totalPnL = currentValue - totalInvested;
  const pnlPercentage = totalInvested > 0 ? (totalPnL / totalInvested) * 100 : 0;

  return (
    <div className="portfolio-page">
      <div className="portfolio-header">
        <div>
          <h1>Portfolio</h1>
          <p>Track your investments and overall performance</p>
        </div>
      </div>

      <div className="portfolio-summary">
        <div className="portfolio-card">
          <span>Total Invested</span>
          <strong>{formatINR(totalInvested)}</strong>
        </div>

        <div className="portfolio-card">
          <span>Current Value</span>
          <strong>{formatINR(currentValue)}</strong>
        </div>

        <div className="portfolio-card">
          <span>Total P&amp;L</span>
          <strong className={changeClass(totalPnL)}>
            {totalPnL >= 0 ? "+" : "-"}
            {formatINR(Math.abs(totalPnL))}
          </strong>
        </div>

        <div className="portfolio-card">
          <span>Returns</span>
          <strong className={changeClass(pnlPercentage)}>{formatPercent(pnlPercentage)}</strong>
        </div>
      </div>

      <h2 className="portfolio-section-title">Your Holdings</h2>

      <div className="holdings-card">
        <div className="holdings-header">
          <span>Stock</span>
          <span>Qty</span>
          <span>Avg. Price</span>
          <span>Current Price</span>
          <span>Invested</span>
          <span>P&amp;L</span>
        </div>

        {loading && <p style={{ padding: 16 }}>Loading holdings...</p>}

        {holdings.map((stock) => {
          const invested = stock.quantity * stock.avgPrice;
          const pnl = stock.quantity * stock.currentPrice - invested;
          const pnlPercent = (pnl / invested) * 100;

          return (
            <div className="holding-row" key={stock.name}>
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
            </div>
          );
        })}
      </div>

      <p className="portfolio-note" style={{ marginTop: 14, fontSize: 12, opacity: 0.7 }}>
        Holdings shown here are sample data until the backend portfolio service is connected.
      </p>
    </div>
  );
}

export default Portfolio;
