
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Line } from "react-chartjs-2";
import useAsyncData from "../hooks/useAsyncData";
import useIsLightTheme from "../hooks/useIsLightTheme";
import { getAnalysis, getStock, getStockHistory } from "../services/marketApi";
import { changeClass, formatINR, formatPercent, formatVolume } from "../utils/format";

import {
    Chart as ChartJS,
    CategoryScale,
    LinearScale,
    PointElement,
    LineElement,
    Tooltip,
    Legend,
} from "chart.js";

import "./StockDetails.css";

ChartJS.register(
    CategoryScale,
    LinearScale,
    PointElement,
    LineElement,
    Tooltip,
    Legend
);


function StockDetails() {
    const { stockName } = useParams();
    const symbol = String(stockName || "").toUpperCase();
    const isLightMode = useIsLightTheme();

    const [period, setPeriod] = useState("1D");

    // Everything below comes from the market data layer (services/marketApi.js).
    const { data: stock, loading } = useAsyncData(() => getStock(symbol), [symbol], 15000);
    const { data: history } = useAsyncData(
        () => getStockHistory(symbol, period),
        [symbol, period],
        15000
    );
    const { data: analysis } = useAsyncData(() => getAnalysis(symbol), [symbol]);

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
                <h1>Stock not found</h1>
                <p>We could not find "{symbol}". Try searching from the Markets page.</p>
                <Link to="/markets">← Back to Markets</Link>
            </div>
        );
    }

    // CHART
    const chartData = {
        labels: history?.labels || [],

        datasets: [
            {
                label: symbol,
                data: history?.data || [],

                borderColor: "#2b8cff",
                backgroundColor: "rgba(43, 140, 255, 0.15)",

                borderWidth: 3,
                tension: 0.3,
                pointRadius: 4,
                pointBackgroundColor: "#2b8cff",
            },
        ],
    };


    // CHART OPTIONS
    // Darker, bold axis labels for better readability.
    const chartOptions = {
        responsive: true,
        maintainAspectRatio: false,

        plugins: {
            legend: {
                display: false,
            },
        },

        scales: {
            x: {
                ticks: {
                    color: isLightMode ? "#334155" : "#cbd5e1",
                    font: {
                        size: 13,
                        weight: "bold",
                    },
                },

                grid: {
                    display: false,
                },
            },

            y: {
                ticks: {
                    color: isLightMode ? "#334155" : "#cbd5e1",
                    font: {
                        size: 13,
                        weight: "bold",
                    },
                },

                grid: {
                    color: isLightMode ? "#d5deea" : "#1d405c",
                },
            },
        },
    };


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
                <div className="chart-tabs">
                    {["1D", "1W", "1M", "1Y", "5Y"].map((item) => (
                        <button
                            key={item}
                            className={period === item ? "active-chart-tab" : ""}
                            onClick={() => setPeriod(item)}
                        >
                            {item}
                        </button>
                    ))}
                </div>

                <div className="real-chart">
                    <Line
                        data={chartData}
                        options={chartOptions}
                    />
                </div>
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

                        <div className="ai-explanation">
                            <span>AI Insight</span>
                            <p>{analysis.insight}</p>
                        </div>
                    </>
                ) : (
                    <p>Loading analysis...</p>
                )}
            </div>

        </div>
    );
}

export default StockDetails;
