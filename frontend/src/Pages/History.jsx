import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import "./History.css";
import {
  HISTORY_RETENTION_DAYS,
  clearHistory as clearSavedHistory,
  daysLeft,
  readHistory,
} from "../utils/historyStore";

function History() {
  const navigate = useNavigate();
  const [records, setRecords] = useState(readHistory);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("ALL");

  useEffect(() => {
    const refreshHistory = () => setRecords(readHistory());

    window.addEventListener("storage", refreshHistory);
    window.addEventListener("focus", refreshHistory);

    return () => {
      window.removeEventListener("storage", refreshHistory);
      window.removeEventListener("focus", refreshHistory);
    };
  }, []);

  const filteredRecords = records.filter((item) => {
    const matchesSearch =
      `${item.name} ${item.company}`.toLowerCase().includes(search.toLowerCase());
    const matchesFilter = filter === "ALL" || item.trend === filter;

    return matchesSearch && matchesFilter;
  });

  const clearHistory = () => {
    if (records.length === 0) return;

    if (window.confirm("Clear all your saved analysis history?")) {
      clearSavedHistory();
      setRecords([]);
    }
  };

  const openAnalysis = (item) => {
    navigate("/ai-analyzer", { state: { historyItem: item } });
  };

  return (
    <main className="history-page">
      <section className="history-heading">
        <span className="history-eyebrow">YOUR RESEARCH ACTIVITY</span>
        <h1>Analysis History</h1>
        <p>Review your previous stock trend and risk analyses.</p>
      </section>

      <section className="history-summary">
        <div className="history-summary-card">
          <span>Total analyses</span>
          <strong>{records.length}</strong>
        </div>
        <div className="history-summary-card">
          <span>Buy signals</span>
          <strong>{records.filter((item) => item.trend === "BUY").length}</strong>
        </div>
        <div className="history-summary-card">
          <span>Hold signals</span>
          <strong>{records.filter((item) => item.trend === "HOLD").length}</strong>
        </div>
      </section>

      <section className="history-panel">
        <div className="history-panel-heading">
          <div>
            <h2>Previous analyses</h2>
            <p>Choose a record to view its saved analysis.</p>
          </div>

          <button
            className="history-clear"
            onClick={clearHistory}
            disabled={records.length === 0}
          >
            Clear history
          </button>
        </div>

        <div className="history-controls">
          <input
            aria-label="Search analysis history"
            placeholder="Search stock or company..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />

          <select
            aria-label="Filter by predicted trend"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          >
            <option value="ALL">All signals</option>
            <option value="BUY">Buy</option>
            <option value="HOLD">Hold</option>
            <option value="SELL">Sell</option>
          </select>
        </div>

        {filteredRecords.length > 0 ? (
          <div className="history-list">
            {filteredRecords.map((item) => (
              <article className="history-row" key={item.id}>
                <div className="history-stock-mark">
                  {item.name.slice(0, 1)}
                </div>

                <div className="history-stock-info">
                  <strong>{item.name}</strong>
                  <span>{item.company}</span>
                  <small>
                    {new Date(item.timestamp).toLocaleString()} · kept for{" "}
                    {daysLeft(item.timestamp)} more day
                    {daysLeft(item.timestamp) === 1 ? "" : "s"}
                  </small>
                </div>

                <div className="history-result">
                  <span className={`history-trend trend-${item.trend.toLowerCase()}`}>
                    {item.trend}
                  </span>
                  <span className="history-risk">
                    {item.risk} risk
                  </span>
                </div>

                <button
                  className="history-open"
                  onClick={() => openAnalysis(item)}
                >
                  View analysis →
                </button>
              </article>
            ))}
          </div>
        ) : (
          <div className="history-empty">
            <div className="history-empty-icon">⌕</div>
            <h3>{records.length === 0 ? "No analyses yet" : "No matching analyses"}</h3>
            <p>
              {records.length === 0
                ? "Analyze a stock to start building your research history."
                : "Try another stock name or change the trend filter."}
            </p>
            {records.length === 0 && (
              <button onClick={() => navigate("/ai-analyzer")}>
                Analyze your first stock →
              </button>
            )}
          </div>
        )}
      </section>

      <p className="history-disclaimer">
        Your history is kept for {HISTORY_RETENTION_DAYS} days, then removed
        automatically. It is stored in this browser on this device. Analysis
        results are for demonstration purposes and are not financial advice.
      </p>
    </main>
  );
}

export default History;