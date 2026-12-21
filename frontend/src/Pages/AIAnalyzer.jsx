import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useLocation, useOutletContext } from "react-router-dom";
import { useReducedMotion } from "framer-motion";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import "./AIAnalyzer.css";
import useAsyncData from "../hooks/useAsyncData";
import { getAnalysis, getAnalysisSymbols, getStock, getStockHistory } from "../services/marketApi";
import { addHistoryRecord, HISTORY_RETENTION_DAYS } from "../utils/historyStore";
import { formatINR } from "../utils/format";

const ChartAnimation = lazy(() => import("../Components/ChartAnimation.jsx"));

gsap.registerPlugin(useGSAP);

const PROCESSING_STAGES = [
  "Collecting market data",
  "Analysing stock trends",
  "Evaluating indicators",
  "Generating market insights",
  "Displaying analysis results",
];

// These tickers are all present in the 260-stock ML dataset. They are shown
// before the dataset request resolves and used as the default "Try:" chips.
const PREFERRED_EXAMPLES = ["IDEA", "YESBANK", "TATAPOWER", "RELIANCE"];

const nextPaint = () => new Promise((resolve) => requestAnimationFrame(resolve));

function AIAnalyzer() {
  const location = useLocation();
  const pageRef = useRef(null);
  const reduceMotion = useReducedMotion();
  const { setAiAnalysisStage } = useOutletContext();

  // Opened from the History page: start with the saved result already in place.
  const historyItem = location.state?.historyItem;

  const [stock, setStock] = useState(historyItem?.name ?? "");
  const [analyzedStock, setAnalyzedStock] = useState(historyItem ?? null);
  const [series, setSeries] = useState({ labels: [], data: [] });
  const [busy, setBusy] = useState(false);
  const [processingStage, setProcessingStage] = useState(historyItem ? 4 : -1);
  const [analysisError, setAnalysisError] = useState("");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [chartUnavailable, setChartUnavailable] = useState(false);

  useGSAP(() => {
    if (reduceMotion) return;
    const entrance = gsap.timeline({ defaults: { ease: "power3.out" } });
    entrance
      .from(".ai-heading h1", { opacity: 0.82, y: 18, duration: 0.5 })
      .from(".ai-heading p", { opacity: 0.82, y: 12, duration: 0.38 }, "-=0.2")
      .from(".analyzer-search-card", { opacity: 0.86, y: 18, duration: 0.48 }, "-=0.12");
  }, { scope: pageRef, dependencies: [reduceMotion], revertOnUpdate: true });

  useGSAP(() => {
    if (reduceMotion || !analyzedStock) return;
    const results = gsap.timeline({ defaults: { ease: "power2.out" } });
    results
      .from(".analyzed-stock-header", { opacity: 0.84, y: 14, duration: 0.4 })
      .from(".ai-result-card", { opacity: 0.84, y: 16, duration: 0.38, stagger: 0.09 }, "-=0.16")
      .from(".ai-chart-card", { opacity: 0.84, y: 14, duration: 0.4 }, "-=0.12");
  }, { scope: pageRef, dependencies: [analyzedStock, reduceMotion], revertOnUpdate: true });

  const { data: datasetSymbols } = useAsyncData(getAnalysisSymbols, []);
  const symbols = Array.isArray(datasetSymbols) ? datasetSymbols : [];

  // Chips and suggestions come from the ML dataset, never from live quotes.
  // Until the dataset loads, use the preferred symbols (all present in it).
  const available = new Set(symbols.map((item) => item.symbol));
  const preferred = available.size ? PREFERRED_EXAMPLES.filter((symbol) => available.has(symbol)) : [];
  const rest = symbols.map((item) => item.symbol).filter((symbol) => !preferred.includes(symbol));
  const examples = available.size ? [...preferred, ...rest].slice(0, 4) : PREFERRED_EXAMPLES;

  // Suggestions follow what the user has typed: symbols that start with the typed
  // letters come first (A-Z), then stocks whose company name has a word starting
  // with them. Nothing is suggested until the user types a letter.
  const query = stock.trim().toUpperCase();
  const bySymbol = (a, b) => a.symbol.localeCompare(b.symbol);
  const suggestions = query
    ? [
        ...symbols.filter((item) => item.symbol.toUpperCase().startsWith(query)).sort(bySymbol),
        ...symbols
          .filter(
            (item) =>
              !item.symbol.toUpperCase().startsWith(query) &&
              String(item.company || "")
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
    setAiAnalysisStage(historyItem ? 4 : -1);
    if (!historyItem) return () => setAiAnalysisStage(-1);
    getStockHistory(historyItem.name, "1M")
      .then((series) => {
        setSeries(series);
        setChartUnavailable(!series?.data?.length);
      })
      .catch(() => setChartUnavailable(true));
    window.history.replaceState({}, document.title);
    return () => setAiAnalysisStage(-1);
  }, [historyItem, setAiAnalysisStage]);

  const handleAnalyze = async () => {
    const symbol = stock.trim().toUpperCase();
    if (!symbol) return;

    setShowSuggestions(false);
    setAnalysisError("");
    setBusy(true);
    setProcessingStage(0);
    setAiAnalysisStage(0);
    try {
      // A prediction comes from the ML dataset. Live quote/chart data is only
      // presentation, so a missing provider quote must never block the result.
      const [quoteResult, historyResult, analysisResult] = await Promise.allSettled([
        getStock(symbol),
        getStockHistory(symbol, "1M"),
        getAnalysis(symbol),
      ]);

      setProcessingStage(1);
      setAiAnalysisStage(1);

      if (analysisResult.status === "rejected") {
        const error = analysisResult.reason;
        console.error("Could not complete stock analysis:", error);
        setAnalyzedStock(null);
        setProcessingStage(-1);
        setAiAnalysisStage(-1);
        // Controlled backend errors carry a status and a safe, user-facing message.
        setAnalysisError(error?.status
          ? error.message
          : "The AI analysis service did not return a result. Please try again.");
        return;
      }

      const analysis = analysisResult.value;
      if (!analysis) {
        setAnalyzedStock(null);
        setProcessingStage(-1);
        setAiAnalysisStage(-1);
        setAnalysisError("The AI analysis service did not return a result. Please try again.");
        return;
      }

      setProcessingStage(2);
      setAiAnalysisStage(2);
      await nextPaint();

      const quote = quoteResult.status === "fulfilled" ? quoteResult.value : null;
      const history = historyResult.status === "fulfilled" ? historyResult.value : { labels: [], data: [] };
      const datasetMatch = symbols.find((item) => item.symbol === symbol);
      const result = {
        name: quote?.symbol || datasetMatch?.symbol || symbol,
        company: quote?.company || datasetMatch?.company || "AI dataset stock",
        price: Number.isFinite(quote?.price) ? formatINR(quote.price) : "—",
        trend: analysis.trend,
        confidence: `${analysis.confidence}%`,
        risk: analysis.risk,
      };

      setProcessingStage(3);
      setAiAnalysisStage(3);
      await nextPaint();

      setStock(symbol);
      setAnalyzedStock(result);
      setSeries(history);
      setChartUnavailable(!history?.data?.length);
      try {
        addHistoryRecord(result);
      } catch (error) {
        console.error("Could not save analysis history:", error);
        window.alert("The analysis completed, but its history could not be saved.");
      }
      setProcessingStage(4);
      setAiAnalysisStage(4);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ai-page" ref={pageRef}>
      <div className="ai-heading">
        <div>
          <h1>AI Stock Analyzer</h1>
          <p>Analyze stocks using AI-powered trend and risk assessment.</p>
          <p className="ai-network-note">
            The network visualization is decorative; analysis results come from the market analysis service.
          </p>
          <p className="ai-network-note">
            Predictions are generated using the latest historical data available in the ML dataset.
          </p>
        </div>
        <span className="ai-heading-badge">AI-POWERED ANALYSIS</span>
      </div>

      <div className="analyzer-search-card">
        <h2>Analyze a Stock</h2>
        <p>Enter a stock to generate an AI-based analysis.</p>
        <p className="analyzer-dataset-note">
          Suggestions are limited to stocks available in the ML dataset.
        </p>

        <div className="analyzer-search">
          <div className="analyzer-input-wrap">
            <input
              type="text"
              placeholder={`Enter stock  e.g. ${examples[0] || "IDEA"}`}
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
          <button onClick={handleAnalyze} disabled={busy} aria-busy={busy}>
            {busy ? (
              <>
                <span className="ai-processing-indicator" aria-hidden="true" />
                Analyzing...
              </>
            ) : "Analyze"}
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

        {processingStage >= 0 && (
          <div
            className={`analysis-pipeline ${busy ? "is-processing" : "is-complete"}`}
            aria-live="polite"
            aria-busy={busy}
          >
            <div className="analysis-pipeline-heading">
              <span className="pipeline-pulse" aria-hidden="true" />
              <strong>{busy ? PROCESSING_STAGES[processingStage] : "Analysis complete"}</strong>
              <span>{busy ? "IN PROGRESS" : "COMPLETE"}</span>
            </div>
            <ol>
              {PROCESSING_STAGES.map((stage, index) => {
                const complete = index < processingStage || (!busy && index === processingStage);
                const active = busy && index === processingStage;
                return (
                  <li
                    key={stage}
                    className={complete ? "is-complete" : active ? "is-active" : ""}
                    aria-current={active ? "step" : undefined}
                  >
                    <span>{complete ? "✓" : index + 1}</span>
                    {stage}
                  </li>
                );
              })}
            </ol>
            <p>
              Progress follows the data and API workflow. The visualization is decorative;
              analysis results come from the market analysis service.
            </p>
          </div>
        )}

        {analysisError && <p className="analysis-error" role="alert">{analysisError}</p>}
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
              <strong>{analyzedStock.price === "—" ? "Not available" : analyzedStock.price}</strong>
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
            {chartUnavailable ? (
              <p className="ai-chart-unavailable">
                Live price history is not available for this stock from the market provider.
                The prediction above uses the ML dataset, not this chart.
              </p>
            ) : (
              <Suspense fallback={<div className="real-chart" aria-label="Loading chart" />}>
                <ChartAnimation
                  labels={series.labels}
                  values={series.data}
                  positive={(series.data[series.data.length - 1] ?? 0) >= (series.data[0] ?? 0)}
                  period="1M"
                  ariaLabel={`${analyzedStock.name} recent market movement`}
                />
              </Suspense>
            )}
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
