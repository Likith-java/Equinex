import { useEffect, useMemo, useRef, useState } from "react";
import gsap from "gsap";
import IndicatorPanel from "./IndicatorPanel.jsx";
import PatternDetection from "./PatternDetection.jsx";
import SignalHistory from "./SignalHistory.jsx";
import { formatOhlcTime } from "../technical-analysis/candles.js";
import {
    calculateTechnicalAnalysis,
    DEFAULT_TECHNICAL_SETTINGS,
} from "../technical-analysis/indicatorEngine.js";
import "./TechnicalAnalysis.css";

const DEFAULT_ENABLED = {
    patterns: true,
    rsi: true,
    macd: true,
    sma20: true,
    sma50: true,
    sma200: false,
    ema20: true,
    ema50: false,
    bollinger: true,
};

const INDICATOR_TOGGLES = [
    ["patterns", "Candlestick patterns"],
    ["rsi", "RSI"],
    ["macd", "MACD"],
    ["sma20", "SMA"],
    ["sma50", "SMA"],
    ["sma200", "SMA"],
    ["ema20", "EMA"],
    ["ema50", "EMA"],
    ["bollinger", "Bollinger Bands"],
];

const SETTINGS_FIELDS = [
    ["rsiPeriod", "RSI period", 2, 1000, 1],
    ["rsiOverbought", "RSI overbought", 1, 100, 1],
    ["rsiOversold", "RSI oversold", 0, 99, 1],
    ["macdFastPeriod", "MACD fast EMA", 1, 1000, 1],
    ["macdSlowPeriod", "MACD slow EMA", 2, 1000, 1],
    ["macdSignalPeriod", "MACD signal EMA", 1, 1000, 1],
    ["sma20Period", "SMA short period", 1, 1000, 1],
    ["sma50Period", "SMA medium period", 1, 1000, 1],
    ["sma200Period", "SMA long period", 1, 1000, 1],
    ["ema20Period", "EMA short period", 1, 1000, 1],
    ["ema50Period", "EMA medium period", 1, 1000, 1],
    ["bollingerPeriod", "Bollinger period", 1, 1000, 1],
    ["bollingerMultiplier", "Deviation multiplier", 0.1, 5, 0.1],
    ["patternTrendLookback", "Pattern trend lookback", 1, 20, 1],
    ["patternMaxBodyToRange", "Max body/range ratio", 0.01, 1, 0.01],
    ["patternLongWickToBody", "Long wick/body ratio", 1, 10, 0.1],
    ["patternMinLongWickToRange", "Min long wick/range ratio", 0.01, 1, 0.01],
    ["patternMaxShortWickToRange", "Max short wick/range ratio", 0.01, 1, 0.01],
    ["patternStarBodyRatio", "Star body ratio", 0.01, 1, 0.01],
    ["patternSoldierUpperWickToBody", "Soldier wick/body ratio", 0.01, 1, 0.01],
];

const COLORS = {
    price: "#f8fafc",
    sma20: "#398bff",
    sma50: "#22d3ee",
    sma200: "#fbbf24",
    ema20: "#a78bfa",
    ema50: "#fb923c",
    bollinger: "#60a5fa",
    rsi: "#22d3ee",
    macd: "#398bff",
    macdSignal: "#fbbf24",
    overbought: "#ff4d6d",
    oversold: "#00c087",
};

function latestFinite(values) {
    return [...values].reverse().find(Number.isFinite) ?? null;
}

function formatValue(value, digits = 2) {
    return Number.isFinite(value)
        ? value.toLocaleString(undefined, { maximumFractionDigits: digits })
        : "Unavailable";
}

function formatPrice(value) {
    return value.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function updateSettings(current, key, rawValue) {
    const value = Number(rawValue);
    if (!Number.isFinite(value)) return current;
    const field = SETTINGS_FIELDS.find(([fieldKey]) => fieldKey === key);
    const clamped = Math.max(field[2], Math.min(field[3], value));
    const next = { ...current, [key]: field[4] === 1 ? Math.round(clamped) : clamped };

    if (key === "rsiOverbought") {
        next.rsiOverbought = Math.max(next.rsiOverbought, next.rsiOversold + 1);
    } else if (key === "rsiOversold") {
        next.rsiOversold = Math.min(next.rsiOversold, next.rsiOverbought - 1);
    } else if (key === "macdFastPeriod") {
        next.macdFastPeriod = Math.min(next.macdFastPeriod, next.macdSlowPeriod - 1);
    } else if (key === "macdSlowPeriod") {
        next.macdSlowPeriod = Math.max(next.macdSlowPeriod, next.macdFastPeriod + 1);
    }

    return next;
}

function technicalSignalVisible(signal, enabled) {
    if (signal.pattern) return enabled.patterns;
    if (signal.family === "macd") return enabled.macd;
    if (signal.family === "moving-average") {
        return enabled.sma50 && enabled.sma200;
    }
    return true;
}

export default function TechnicalAnalysis({ candles = [], symbol, period, light = false }) {
    const rootRef = useRef(null);
    const [enabled, setEnabled] = useState(DEFAULT_ENABLED);
    const [settings, setSettings] = useState(DEFAULT_TECHNICAL_SETTINGS);
    const engineSettings = useMemo(() => ({
        ...settings,
        smaPeriods: [settings.sma20Period, settings.sma50Period, settings.sma200Period],
        emaPeriods: [settings.ema20Period, settings.ema50Period],
    }), [settings]);
    const analysis = useMemo(
        () => calculateTechnicalAnalysis(candles, engineSettings),
        [candles, engineSettings]
    );
    const labels = useMemo(
        () => analysis.candles.map((candle) => candle.time),
        [analysis.candles]
    );
    const activeSignals = analysis.signals.filter((signal) =>
        technicalSignalVisible(signal, enabled)
    );
    const bullishCount = activeSignals.filter((signal) => signal.direction === "bullish").length;
    const bearishCount = activeSignals.filter((signal) => signal.direction === "bearish").length;
    const latestMacdCross = analysis.macdCrossovers.at(-1);
    const latestMovingAverageCross = analysis.movingAverageCrossovers.at(-1);
    const latestBandwidth = latestFinite(analysis.bollinger.bandwidthPercent);
    const latestDeviation = latestFinite(analysis.bollinger.standardDeviation);
    const latestMacdHistogram = latestFinite(analysis.macd.histogram);
    const activeRsiCount = analysis.rsi.values.filter(Number.isFinite).length;
    const activeMacdCount = analysis.macd.macd.filter(Number.isFinite).length;
    const priceSeries = useMemo(() => {
        const items = [{
            id: "price",
            name: "Close",
            color: COLORS.price,
            values: analysis.candles.map((candle) => candle.close),
        }];
        [
            ["sma20", settings.sma20Period, COLORS.sma20],
            ["sma50", settings.sma50Period, COLORS.sma50],
            ["sma200", settings.sma200Period, COLORS.sma200],
        ].forEach(([id, averagePeriod, color]) => {
            if (enabled[id]) items.push({
                id,
                name: `SMA ${averagePeriod}`,
                color,
                values: analysis.movingAverages.sma[averagePeriod],
            });
        });
        [
            ["ema20", settings.ema20Period, COLORS.ema20],
            ["ema50", settings.ema50Period, COLORS.ema50],
        ].forEach(([id, averagePeriod, color]) => {
            if (enabled[id]) items.push({
                id,
                name: `EMA ${averagePeriod}`,
                color,
                values: analysis.movingAverages.ema[averagePeriod],
            });
        });
        if (enabled.bollinger) {
            items.push(
                { id: "bollinger-upper", name: "Bollinger upper", color: COLORS.bollinger, lineStyle: "dashed", lineWidth: 1, values: analysis.bollinger.upper },
                { id: "bollinger-middle", name: "Bollinger middle", color: "#a5b4fc", lineWidth: 1, values: analysis.bollinger.middle },
                { id: "bollinger-lower", name: "Bollinger lower", color: COLORS.bollinger, lineStyle: "dashed", lineWidth: 1, values: analysis.bollinger.lower }
            );
        }
        return items;
    }, [analysis, enabled, settings]);

    useEffect(() => {
        const root = rootRef.current;
        if (!root || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            return undefined;
        }

        const context = gsap.context(() => {
            gsap.fromTo(
                ".technical-analysis-card, .technical-summary-card",
                { autoAlpha: 0, y: 8 },
                { autoAlpha: 1, y: 0, duration: 0.32, stagger: 0.035, ease: "power2.out" }
            );
            gsap.fromTo(
                ".technical-pattern-item",
                { autoAlpha: 0, x: -5 },
                { autoAlpha: 1, x: 0, duration: 0.22, stagger: 0.025, delay: 0.12 }
            );
        }, root);

        return () => context.revert();
    }, []);

    return (
        <div className={`technical-analysis ${light ? "light" : ""}`} ref={rootRef}>
            <header className="technical-analysis-header">
                <div>
                    <span className="technical-eyebrow">TECHNICAL ANALYSIS</span>
                    <h2>{symbol} indicator dashboard</h2>
                    <p>Historical signals from validated OHLC candles · {period} timeframe</p>
                </div>
                <span className="technical-data-count">
                    {analysis.candles.length} valid / {analysis.inputCount} supplied candles
                </span>
            </header>

            <div className="technical-disclaimer" role="note">
                Indicators and chart patterns describe historical price behavior; they are not forecasts,
                guaranteed outcomes, or trading instructions. No orders are placed.
            </div>

            <section className="technical-analysis-card technical-controls-card">
                <div className="technical-card-heading">
                    <div>
                        <h3>Indicators</h3>
                        <p>Choose the overlays and panels to display.</p>
                    </div>
                </div>
                <div className="technical-toggle-list">
                    {INDICATOR_TOGGLES.map(([id, label]) => (
                        <label className="technical-toggle" key={id}>
                            <input
                                type="checkbox"
                                checked={enabled[id]}
                                onChange={(event) => setEnabled((current) => ({
                                    ...current,
                                    [id]: event.target.checked,
                                }))}
                            />
                            <span>{label}{id.startsWith("sma") || id.startsWith("ema")
                                ? ` ${settings[`${id}Period`]}`
                                : ""}</span>
                        </label>
                    ))}
                </div>

                <details className="technical-settings">
                    <summary>Indicator parameters</summary>
                    <div className="technical-settings-grid">
                        {SETTINGS_FIELDS.map(([key, label, min, max, step]) => (
                            <label key={key}>
                                <span>{label}</span>
                                <input
                                    type="number"
                                    min={min}
                                    max={max}
                                    step={step}
                                    value={settings[key]}
                                    onChange={(event) =>
                                        setSettings((current) => updateSettings(current, key, event.target.value))
                                    }
                                />
                            </label>
                        ))}
                    </div>
                </details>
            </section>

            {analysis.rejectedCount > 0 && (
                <p className="technical-data-warning" role="status">
                    {analysis.rejectedCount} malformed or incomplete OHLC row(s) were excluded.
                </p>
            )}
            {analysis.signalCandleCount < analysis.candles.length && (
                <p className="technical-data-warning" role="status">
                    The newest candle is excluded from signal detection until the API marks it closed.
                    Indicators still include its latest values.
                </p>
            )}

            {!analysis.candles.length ? (
                <section className="technical-analysis-card technical-unavailable" role="status">
                    <h3>Historical OHLC unavailable</h3>
                    <p>
                        The current market response did not include valid historical open, high, low,
                        and close values. Technical indicators are withheld rather than inferred from
                        price-only data. Configure the existing history endpoint to return timestamped
                        OHLC candles to enable this dashboard.
                    </p>
                </section>
            ) : (
                <>
                    <div className="technical-summary-grid">
                        <article className="technical-summary-card">
                            <span>Bullish signals in loaded history</span>
                            <strong className="bullish-text">{bullishCount}</strong>
                        </article>
                        <article className="technical-summary-card">
                            <span>Bearish signals in loaded history</span>
                            <strong className="bearish-text">{bearishCount}</strong>
                        </article>
                        <article className="technical-summary-card">
                            <span>RSI ({settings.rsiPeriod})</span>
                            <strong className={`rsi-status ${analysis.rsi.status}`}>
                                {analysis.rsi.latestValue === null
                                    ? "Unavailable"
                                    : `${formatValue(analysis.rsi.latestValue)} · ${analysis.rsi.status}`}
                            </strong>
                        </article>
                        <article className="technical-summary-card">
                            <span>Latest MACD crossover</span>
                            <strong>
                                {latestMacdCross
                                    ? `${latestMacdCross.direction} · ${formatOhlcTime(latestMacdCross.time, latestMacdCross.index)}`
                                    : "None in loaded history"}
                            </strong>
                        </article>
                    </div>

                    <section className="technical-analysis-card technical-summary-card technical-ma-summary">
                        <h3>Moving averages</h3>
                        <div className="technical-value-grid">
                            {[
                                ["SMA", settings.sma20Period, analysis.movingAverages.sma[settings.sma20Period]],
                                ["SMA", settings.sma50Period, analysis.movingAverages.sma[settings.sma50Period]],
                                ["SMA", settings.sma200Period, analysis.movingAverages.sma[settings.sma200Period]],
                                ["EMA", settings.ema20Period, analysis.movingAverages.ema[settings.ema20Period]],
                                ["EMA", settings.ema50Period, analysis.movingAverages.ema[settings.ema50Period]],
                            ].map(([kind, periodValue, values], index) => (
                                <div key={`${kind}-${periodValue}-${index}`}>
                                    <span>{kind} {periodValue}</span>
                                    <strong>{formatValue(latestFinite(values))}</strong>
                                </div>
                            ))}
                        </div>
                        <p className="technical-subtle-note">
                            {latestMovingAverageCross
                                ? `${latestMovingAverageCross.type} · ${formatOhlcTime(latestMovingAverageCross.time, latestMovingAverageCross.index)}`
                                : `No SMA ${settings.sma50Period}/${settings.sma200Period} crossover in the loaded history.`}
                        </p>
                    </section>

                    {enabled.bollinger && (
                        <section className="technical-analysis-card technical-summary-card technical-bollinger-summary">
                            <div>
                                <h3>Bollinger Bands ({settings.bollingerPeriod}, {settings.bollingerMultiplier}σ)</h3>
                                <p>
                                    Middle: SMA {settings.bollingerPeriod} · latest standard deviation: {formatValue(latestDeviation)}
                                    {" · "}bandwidth: {latestBandwidth === null ? "Unavailable" : `${formatValue(latestBandwidth)}%`}
                                </p>
                            </div>
                        </section>
                    )}

                    <IndicatorPanel
                        title={`${symbol} price and enabled overlays`}
                        labels={labels}
                        light={light}
                        valueFormatter={formatPrice}
                        series={priceSeries}
                        markers={enabled.patterns ? analysis.patterns.slice(-120) : []}
                    />

                    {enabled.rsi && (
                        <section className="technical-analysis-card">
                            <div className="technical-card-heading">
                                <div>
                                    <h3>Relative Strength Index</h3>
                                    <p>
                                        Wilder RSI ({settings.rsiPeriod}) · thresholds {settings.rsiOversold}/{settings.rsiOverbought}
                                    </p>
                                </div>
                                <span className={`technical-pill ${analysis.rsi.status}`}>
                                    {analysis.rsi.status}
                                </span>
                            </div>
                            {activeRsiCount ? (
                                <IndicatorPanel
                                    title="RSI history"
                                    labels={labels}
                                    light={light}
                                    series={[
                                        { id: "rsi", name: "RSI", color: COLORS.rsi, values: analysis.rsi.values },
                                        { id: "rsi-overbought", name: "Overbought", color: COLORS.overbought, lineStyle: "dashed", lineWidth: 1, values: labels.map(() => settings.rsiOverbought) },
                                        { id: "rsi-oversold", name: "Oversold", color: COLORS.oversold, lineStyle: "dashed", lineWidth: 1, values: labels.map(() => settings.rsiOversold) },
                                    ]}
                                    height={220}
                                />
                            ) : (
                                <p className="technical-empty-note">
                                    RSI requires {settings.rsiPeriod + 1} consecutive valid closes; {analysis.candles.length} supplied.
                                </p>
                            )}
                        </section>
                    )}

                    {enabled.macd && (
                        <section className="technical-analysis-card">
                            <div className="technical-card-heading">
                                <div>
                                    <h3>Moving Average Convergence / Divergence</h3>
                                    <p>
                                        MACD ({settings.macdFastPeriod}, {settings.macdSlowPeriod}, {settings.macdSignalPeriod})
                                        {" · "}latest histogram: {formatValue(latestMacdHistogram)}
                                    </p>
                                </div>
                            </div>
                            {activeMacdCount ? (
                                <IndicatorPanel
                                    title="MACD line, signal line and histogram"
                                    labels={labels}
                                    light={light}
                                    series={[
                                        { id: "macd-histogram", name: "Histogram", type: "histogram", color: COLORS.macd, values: analysis.macd.histogram },
                                        { id: "macd-line", name: "MACD", color: COLORS.macd, values: analysis.macd.macd },
                                        { id: "macd-signal", name: "Signal", color: COLORS.macdSignal, values: analysis.macd.signal },
                                    ]}
                                    height={240}
                                />
                            ) : (
                                <p className="technical-empty-note">
                                    MACD requires at least {settings.macdSlowPeriod + settings.macdSignalPeriod - 1} consecutive closes.
                                </p>
                            )}
                        </section>
                    )}

                    {enabled.patterns && <PatternDetection patterns={analysis.patterns} />}
                    <SignalHistory signals={activeSignals} />
                </>
            )}

            <section className="technical-analysis-card technical-explanations">
                <details>
                    <summary>Indicator explanations</summary>
                    <dl>
                        <div>
                            <dt>RSI</dt>
                            <dd>Wilder-smoothed average gains versus losses. The default 70/30 levels describe historical momentum; they do not predict a reversal.</dd>
                        </div>
                        <div>
                            <dt>MACD</dt>
                            <dd>Fast EMA minus slow EMA; the signal is an EMA of MACD, and the histogram is their difference. Crossovers are dated on the confirming candle.</dd>
                        </div>
                        <div>
                            <dt>Moving averages</dt>
                            <dd>SMA is the rolling arithmetic mean. EMA weights recent closes more heavily. A 50/200 SMA crossover is commonly called a Golden Cross or Death Cross.</dd>
                        </div>
                        <div>
                            <dt>Bollinger Bands</dt>
                            <dd>Middle SMA plus or minus the configured multiple of population standard deviation. Bandwidth is (upper − lower) / middle × 100 and describes relative volatility.</dd>
                        </div>
                        <div>
                            <dt>Candlestick patterns</dt>
                            <dd>Rules use only the pattern candle and preceding candles. Names indicate potential historical bias, not guaranteed direction.</dd>
                        </div>
                    </dl>
                </details>
            </section>
        </div>
    );
}
