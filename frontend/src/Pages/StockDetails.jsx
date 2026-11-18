
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link, useOutletContext, useParams } from "react-router-dom";
import useAsyncData from "../hooks/useAsyncData";
import useIsLightTheme from "../hooks/useIsLightTheme";
import { getAnalysis, getStock, getStockHistory } from "../services/marketApi";
import { changeClass, formatINR, formatPercent, formatVolume } from "../utils/format";
import "./StockDetails.css";

const ChartAnimation = lazy(() => import("../Components/ChartAnimation.jsx"));
const ThreeCandlestickChart = lazy(() => import("../Components/ThreeCandlestickChart.jsx"));
const TechnicalAnalysis = lazy(() => import("../Components/TechnicalAnalysis.jsx"));

function normalizeOhlcCandle(candle, fallbackTime) {
    if (!candle || typeof candle !== "object") return null;
    const open = Number(candle.open);
    const high = Number(candle.high);
    const low = Number(candle.low);
    const close = Number(candle.close);

    if (
        ![open, high, low, close].every(Number.isFinite) ||
        low <= 0 ||
        high < Math.max(open, close) ||
        low > Math.min(open, close)
    ) {
        return null;
    }

    return {
        time: candle.time ?? candle.timestamp ?? candle.label ?? fallbackTime,
        open,
        high,
        low,
        close,
    };
}

function StockDetails() {
    const { stockName } = useParams();
    const symbol = String(stockName || "").toUpperCase();
    const isLightMode = useIsLightTheme();
    const { setCandlestick3DActive } = useOutletContext();

    const [period, setPeriod] = useState("1D");
    const [chartMode, setChartMode] = useState("line");
    const [chartTab, setChartTab] = useState("chart");

    // Everything below comes from the market data layer (services/marketApi.js).
    const { data: stock, loading } = useAsyncData(() => getStock(symbol), [symbol], 15000);
    const { data: history } = useAsyncData(
        () => getStockHistory(symbol, period),
        [symbol, period],
        15000
    );
    const { data: analysis } = useAsyncData(() => getAnalysis(symbol), [symbol]);
    const historyCandles = useMemo(
        () =>
            Array.isArray(history?.ohlc)
                ? history.ohlc
                    .map((candle, index) => normalizeOhlcCandle(candle, index + 1))
                    .filter(Boolean)
                    .slice(-120)
                : [],
        [history]
    );
    const technicalCandles = useMemo(
        () => Array.isArray(history?.ohlc) ? history.ohlc.slice(-1000) : [],
        [history]
    );
    const sessionCandle = useMemo(
        () =>
            stock
                ? normalizeOhlcCandle({
                    time: "Current session",
                    open: stock.open,
                    high: stock.high,
                    low: stock.low,
                    close: stock.price,
                }, "Current session")
                : null,
        [stock]
    );
    const chartCandles = useMemo(
        () => historyCandles.length ? historyCandles : sessionCandle ? [sessionCandle] : [],
        [historyCandles, sessionCandle]
    );
    const ohlcNote = historyCandles.length
        ? `Showing ${historyCandles.length} OHLC candles for ${period}.`
        : sessionCandle
            ? period === "1D"
                ? "Historical OHLC is unavailable; showing the current session candle."
                : `OHLC history is unavailable for ${period}; showing the current session candle.`
            : "OHLC data is unavailable for this stock.";

    useEffect(() => {
        setCandlestick3DActive(
            chartTab === "chart" && chartMode === "3d" && chartCandles.length > 0
        );
    }, [chartCandles.length, chartMode, chartTab, setCandlestick3DActive]);
    useEffect(() => () => setCandlestick3DActive(false), [setCandlestick3DActive]);

    const selectChartMode = (mode) => {
        setChartMode(mode);
    };

    if (loading) {
        return (
            <div className="stock-details">
                <p>Loading {symbol}...</p>
            </div>
        );
    }

    if (!stock) {
        return (
            <div className="stock-details">
                <h1>Live quote unavailable</h1>
                <p>Upstox did not return a current quote for "{symbol}". Check the connection or choose another instrument.</p>
                <Link to="/markets">← Back to Markets</Link>
            </div>
        );
    }

    return (
        <div className="stock-details">
        
            {/* STOCK HEADER */}
            <div className="stock-header">
                <div>
                    <h1>{symbol}</h1>
                    <p>{stock.company}</p>
                </div>

                <div className="stock-price">
                    <h2>{formatINR(stock.price)}</h2>

                    <span className={changeClass(stock.changePercent)}>
                        {formatPercent(stock.changePercent)}
                    </span>
                </div>
            </div>


            {/* PRICE CHART */}
            <div className="chart-card">
                <div className="stock-chart-tabs" role="tablist" aria-label="Stock chart views">
                    <button
                        type="button"
                        role="tab"
                        aria-selected={chartTab === "chart"}
                        className={chartTab === "chart" ? "active" : ""}
                        onClick={() => setChartTab("chart")}
                    >
                        Price chart
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={chartTab === "technical"}
                        className={chartTab === "technical" ? "active" : ""}
                        onClick={() => setChartTab("technical")}
                    >
                        Technical analysis
                    </button>
                </div>

                <div className="chart-toolbar">
                    <div className="chart-tabs" role="group" aria-label="Chart timeframe">
                        {["1D", "1W", "1M", "3M", "6M", "1Y"].map((item) => (
                            <button
                                type="button"
                                key={item}
                                className={period === item ? "active-chart-tab" : ""}
                                aria-pressed={period === item}
                                onClick={() => setPeriod(item)}
                            >
                                {item}
                            </button>
                        ))}
                    </div>
                    {chartTab === "chart" && (
                        <div className="chart-view-toggle" role="group" aria-label="Chart visualization">
                            <button
                                type="button"
                                className={chartMode === "line" ? "active" : ""}
                                aria-pressed={chartMode === "line"}
                                onClick={() => selectChartMode("line")}
                            >
                                Line chart
                            </button>
                            <button
                                type="button"
                                className={chartMode === "3d" ? "active" : ""}
                                aria-pressed={chartMode === "3d"}
                                onClick={() => selectChartMode("3d")}
                            >
                                3D candles
                            </button>
                        </div>
                    )}
                </div>

                {chartTab === "technical" ? (
                    <Suspense fallback={<div className="technical-analysis-loading">Loading indicators…</div>}>
                        <TechnicalAnalysis
                            candles={technicalCandles}
                            symbol={symbol}
                            period={period}
                            light={isLightMode}
                        />
                    </Suspense>
                ) : (
                    chartMode === "line" ? (
                        <Suspense fallback={<div className="real-chart" aria-label="Loading chart" />}>
                            <ChartAnimation
                                labels={history?.labels || []}
                                values={history?.data || []}
                                positive={stock.changePercent >= 0}
                                light={isLightMode}
                                period={period}
                                ohlc={history?.ohlc || []}
                                ariaLabel={`${symbol} ${period} price history`}
                            />
                        </Suspense>
                    ) : (
                        <Suspense fallback={<div className="three-candle-loading">Loading 3D candles…</div>}>
                            <ThreeCandlestickChart
                                candles={chartCandles}
                                symbol={symbol}
                                period={period}
                                note={ohlcNote}
                            />
                        </Suspense>
                    )
                )}
            </div>


            {/* STATISTICS */}
            <h2 className="section-title">
                Today's Statistics
            </h2>

            <div className="statistics-grid">
                <div className="stat-card">
                    <span>Open</span>
                    <strong>{formatINR(stock.open)}</strong>
                </div>

                <div className="stat-card">
                    <span>High</span>
                    <strong>{formatINR(stock.high)}</strong>
                </div>

                <div className="stat-card">
                    <span>Low</span>
                    <strong>{formatINR(stock.low)}</strong>
                </div>

                <div className="stat-card">
                    <span>Volume</span>
                    <strong>{formatVolume(stock.volume)}</strong>
                </div>
            </div>


            {/* AI ANALYSIS */}
            <div className="ai-card">
                <div className="ai-header">
                    <div>
                        <h2>
                            🤖 AI Stock Analysis
                        </h2>

                        <p>
                            AI-powered trend and risk assessment
                        </p>
                    </div>

                    <span className="ai-badge">
                        AI ANALYZER
                    </span>
                </div>

                {analysis ? (
                    <>
                        <div className="ai-results">
                            <div className="ai-result">
                                <span>Predicted Trend</span>
                                <strong
                                    className={
                                        analysis.trend === "BUY"
                                            ? "buy-text"
                                            : analysis.trend === "SELL"
                                                ? "sell-text"
                                                : "hold-text"
                                    }
                                >
                                    {analysis.trend}
                                </strong>
                            </div>

                            <div className="ai-result">
                                <span>Confidence</span>
                                <strong>{analysis.confidence}%</strong>
                            </div>

                            <div className="ai-result">
                                <span>Risk Level</span>
                                <strong
                                    className={
                                        analysis.risk === "Low"
                                            ? "low-risk"
                                            : analysis.risk === "High"
                                                ? "high-risk"
                                                : "medium-risk"
                                    }
                                >
                                    {analysis.risk}
                                </strong>
                            </div>
                        </div>
                    </>
                ) : (
                    <p>AI analysis is unavailable until an analysis service is configured.</p>
                )}
            </div>

        </div>
    );
}

export default StockDetails;
