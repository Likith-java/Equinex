import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import "./AIAnalyzer.css";
import Sparkline from "../Components/Sparkline";
import useAsyncData from "../hooks/useAsyncData";
import { getAnalysis, getStock, getStockHistory, getStocks } from "../services/marketApi";
import { addHistoryRecord, HISTORY_RETENTION_DAYS } from "../utils/historyStore";
import { formatINR } from "../utils/format";

function AIAnalyzer() {
  const location = useLocation();

  // Opened from the History page: start with the saved result already in place.
  const historyItem = location.state?.historyItem;

  const [stock, setStock] = useState(historyItem?.name ?? "");
  const [analyzedStock, setAnalyzedStock] = useState(historyItem ?? null);
  const [series, setSeries] = useState([]);
  const [busy, setBusy] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const { data: stocks } = useAsyncData(getStocks, []);
  const popular = (stocks || []).slice(0, 4).map((s) => s.symbol);
  const examples = popular.length ? popular : ["RELIANCE", "TCS", "INFY", "HDFCBANK"];

  // Suggestions follow what the user has typed: symbols that start with the typed
  // letters come first (A-Z), then stocks whose company name has a word starting
  // with them. Nothing is suggested until the user types a letter.
  const query = stock.trim().toUpperCase();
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
                .split(/[\s.,&()-]+/)
                .some((word) => word.startsWith(query))
          )
          .sort(bySymbol),
      ].slice(0, 8)
    : [];
  const listOpen = showSuggestions && suggestions.length > 0;

  const chooseSuggestion = (symbol) => {
    setStock(symbol);
    setShowSuggestions(false);
    setActiveIndex(-1);
  };

  const handleKeyDown = (event) => {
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
        handleAnalyze();
      }
    }
  };

  // Load the chart for the saved result, then clear the navigation state.
  useEffect(() => {
    if (!historyItem) return;
    getStockHistory(historyItem.name, "1M").then((h) => setSeries(h.data));
    window.history.replaceState({}, document.title);
  }, [historyItem]);

  const handleAnalyze = async () => {
    const symbol = stock.trim().toUpperCase();
    if (!symbol) return;

    setShowSuggestions(false);
    setBusy(true);
    const [quote, analysis, history] = await Promise.all([
      getStock(symbol),
      getAnalysis(symbol),
      getStockHistory(symbol, "1M"),
    ]);
    setBusy(false);

    if (!quote || !analysis) {
      setAnalyzedStock(null);
      window.alert(`Stock not available. Try ${examples.join(", ")}.`);
      return;
    }

    const result = {
      name: quote.symbol,
      company: quote.company,
      price: formatINR(quote.price),
      trend: analysis.trend,
      confidence: `${analysis.confidence}%`,
      risk: analysis.risk,
    };

    setStock(symbol);
    setAnalyzedStock(result);
    setSeries(history.data);

    try {
      addHistoryRecord(result);
    } catch (error) {
      console.error("Could not save analysis history:", error);
      window.alert("The analysis completed, but its history could not be saved.");
    }
  };

  return (
    <div className="ai-page">
      <div className="ai-heading">
        <div>
          <h1>AI Stock Analyzer</h1>
          <p>Analyze stocks using AI-powered trend and risk assessment.</p>
        </div>
      </div>

      <div className="analyzer-search-card">
        <h2>Analyze a Stock</h2>
        <p>Enter a stock to generate an AI-based analysis.</p>

        <div className="analyzer-search">
          <div className="analyzer-input-wrap">
            <input
              type="text"
              placeholder={`Enter stock  e.g. ${examples[0]}`}
              value={stock}
              autoComplete="off"
              role="combobox"
              aria-expanded={listOpen}
              aria-controls="analyzer-suggestions"
              aria-autocomplete="list"
              onChange={(event) => {
                setStock(event.target.value.toUpperCase());
                setShowSuggestions(true);
                setActiveIndex(-1);
              }}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => setShowSuggestions(false)}
              onKeyDown={handleKeyDown}
            />

            {listOpen && (
              <ul className="analyzer-suggestions" id="analyzer-suggestions" role="listbox">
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
          <button onClick={handleAnalyze} disabled={busy}>
            {busy ? "Analyzing..." : "Analyze"}
          </button>
        </div>

        <div className="popular-stocks">
          <span>Try:</span>
          {examples.map((symbol) => (
            <button key={symbol} onClick={() => chooseSuggestion(symbol)}>
              {symbol}
            </button>
          ))}
        </div>
      </div>

      {analyzedStock && (
        <div className="analysis-results">
          <div className="analyzed-stock-header">
            <div>
              <h2>{analyzedStock.name}</h2>
              <p>{analyzedStock.company}</p>
            </div>
            <div className="analyzed-price">
              <span>Price at analysis</span>
              <strong>{analyzedStock.price}</strong>
            </div>
          </div>

          <div className="ai-result-grid">
            <div className="ai-result-card">
              <span>Predicted Trend</span>
              <strong
                className={
                  analyzedStock.trend === "BUY"
                    ? "buy-value"
                    : analyzedStock.trend === "SELL"
                      ? "sell-value"
                      : "hold-value"
                }
              >
                {analyzedStock.trend}
              </strong>
              <p>AI prediction</p>
            </div>

            <div className="ai-result-card">
              <span>Confidence</span>
              <strong>{analyzedStock.confidence}</strong>
              <p>Model confidence</p>
            </div>

            <div className="ai-result-card">
              <span>Risk Level</span>
              <strong
                className={
                  analyzedStock.risk === "Low"
                    ? "low-risk"
                    : analyzedStock.risk === "High"
                      ? "high-risk"
                      : "medium-risk"
                }
              >
                {analyzedStock.risk}
              </strong>
              <p>Estimated risk</p>
            </div>
          </div>

          <div className="ai-chart-card">
            <div>
              <h2>Trend Analysis</h2>
              <p>Recent market movement (last month)</p>
            </div>
            <div className="fake-chart">
              <div className="chart-line" style={{ color: "#35c995" }}>
                <Sparkline points={series} width={600} height={120} color="#35c995" fill />
              </div>
              <div className="chart-labels">
                <span>Recent</span>
                <span>Market Movement</span>
                <span>Latest</span>
              </div>
            </div>
          </div>

          <p className="ai-save-note" style={{ fontSize: 12, opacity: 0.7 }}>
            Saved to your History for {HISTORY_RETENTION_DAYS} days.
          </p>
        </div>
      )}

      {!analyzedStock && (
        <div className="ai-empty-state">
          <div className="empty-icon"></div>
          <h2>Ready to Analyze</h2>
          <p>
            Search for a stock above to see its AI-powered trend, confidence and
            risk assessment.
          </p>
        </div>
      )}
    </div>
  );
}

export default AIAnalyzer;
