import { Link, useNavigate } from "react-router-dom";
import "../Dashboard.css";
import Sparkline from "../Components/Sparkline";
import useAsyncData from "../hooks/useAsyncData";
import { getCurrentUser, getFirstName } from "../utils/auth";
import { getHoldings } from "../utils/portfolioStore";
import { getIndices, getStocks } from "../services/marketApi";
import { changeClass, formatINR, formatNumber, formatPercent } from "../utils/format";

function Dashboard() {
  const navigate = useNavigate();
  const firstName = getFirstName(getCurrentUser());

  const currentHour = new Date().getHours();
  const greeting =
    currentHour < 12 ? "Good morning" : currentHour < 17 ? "Good afternoon" : "Good evening";

  const { data: stocks } = useAsyncData(getStocks, [], 15000);
  const { data: indices } = useAsyncData(getIndices, [], 15000);

  // Portfolio numbers are calculated from the user's holdings and current prices.
  const holdings = getHoldings();
  const priceOf = (symbol) => stocks?.find((s) => s.symbol === symbol);

  let value = 0;
  let todayPnL = 0;
  let positiveCount = 0;
  holdings.forEach((holding) => {
    const stock = priceOf(holding.symbol);
    if (!stock) return;
    value += holding.quantity * stock.price;
    todayPnL += holding.quantity * (stock.price - stock.prevClose);
    if (stock.change > 0) positiveCount += 1;
  });
  const previousValue = value - todayPnL;
  const todayPercent = previousValue > 0 ? (todayPnL / previousValue) * 100 : 0;

  const gainers = [...(stocks || [])]
    .sort((a, b) => b.changePercent - a.changePercent)
    .slice(0, 4);

  return (
    <div className="dashboard-page">
      <section className="welcome-section">
        <h1>
          {greeting}, {firstName}
        </h1>
        <p>Here's what's happening with your portfolio today.</p>
      </section>

      <section className="summary-grid">
        <div className="summary-card">
          <span>Portfolio Value</span>
          <h2>{stocks ? formatINR(value) : "—"}</h2>
          <p className={changeClass(todayPercent)}>{formatPercent(todayPercent)} today</p>
        </div>

        <div className="summary-card">
          <span>Today's P&amp;L</span>
          <h2 className={changeClass(todayPnL)}>
            {stocks ? `${todayPnL >= 0 ? "+" : "-"}${formatINR(Math.abs(todayPnL))}` : "—"}
          </h2>
          <p className={changeClass(todayPercent)}>{formatPercent(todayPercent)}</p>
        </div>

        <div className="summary-card">
          <span>Holdings</span>
          <h2>
            {holdings.length} Stock{holdings.length === 1 ? "" : "s"}
          </h2>
          <p>{positiveCount} up today</p>
        </div>
      </section>

      <section className="section">
        <div className="section-heading">
          <h2>
            <Link to="/markets" className="market-overview-link">
              Market Overview
            </Link>
          </h2>
          <Link to="/markets">View markets →</Link>
        </div>

        <div className="market-grid">
          {(indices || []).map((index) => (
            <div
              key={index.name}
              className="market-card"
              role="link"
              tabIndex={0}
              onClick={() => navigate(`/index/${encodeURIComponent(index.name)}`)}
              onKeyDown={(event) => {
                if (event.key === "Enter") navigate(`/index/${encodeURIComponent(index.name)}`);
              }}
              style={{ cursor: "pointer" }}
            >
              <div>
                <span>{index.name}</span>
                <strong>{formatNumber(index.value)}</strong>
                <small className={changeClass(index.changePercent)}>
                  {formatPercent(index.changePercent)}
                </small>
              </div>

              <div className={`mini-chart ${changeClass(index.changePercent)}`}>
                <Sparkline
                  points={index.trend}
                  color={index.changePercent >= 0 ? "#35c995" : "#f0616d"}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="lower-grid">
        <div className="panel">
          <div className="section-heading">
            <h2>Top Gainers</h2>
          </div>

          {gainers.map((stock, position) => (
            <div
              key={stock.symbol}
              className="stock-row"
              onClick={() => navigate(`/stock/${stock.symbol}`)}
              style={{ cursor: "pointer" }}
            >
              <span>{position + 1}</span>
              <div>
                <strong>{stock.symbol}</strong>
                <small>{stock.exchange}</small>
              </div>
              <strong>{formatINR(stock.price)}</strong>
              <span className={changeClass(stock.changePercent)}>
                {formatPercent(stock.changePercent)}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export default Dashboard;
