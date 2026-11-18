import assert from "node:assert/strict";
import test from "node:test";
import { calculateBollingerBands } from "./bollingerBands.js";
import { detectCandlestickPatterns } from "./candlestickPatterns.js";
import { calculateMacd } from "./macd.js";
import {
    calculateMovingAverages,
    exponentialMovingAverage,
    simpleMovingAverage,
} from "./movingAverages.js";
import { calculateRsi, classifyRsi } from "./rsi.js";
import { calculateTechnicalAnalysis } from "./indicatorEngine.js";
import { formatOhlcTime } from "./candles.js";

const candle = (time, open, high, low, close) => ({ time, open, high, low, close });

test("moving averages seed on a full window and preserve unavailable warm-up values", () => {
    assert.deepEqual(simpleMovingAverage([1, 2, 3, 4], 3), [null, null, 2, 3]);
    assert.deepEqual(exponentialMovingAverage([1, 2, 3, 4], 3), [null, null, 2, 3]);
    assert.throws(() => simpleMovingAverage([1], 0), RangeError);
});

test("RSI uses Wilder smoothing and classifies configured thresholds", () => {
    const rising = calculateRsi(Array.from({ length: 15 }, (_, index) => index + 1), 14);
    const falling = calculateRsi(Array.from({ length: 15 }, (_, index) => 15 - index), 14);
    assert.equal(rising[13], null);
    assert.equal(rising[14], 100);
    assert.equal(falling[14], 0);
    assert.equal(classifyRsi(rising[14]), "overbought");
    assert.equal(classifyRsi(null), "unavailable");
});

test("MACD waits for its slow and signal EMA warm-ups", () => {
    const result = calculateMacd(Array(40).fill(100), 12, 26, 9);
    assert.equal(result.macd[24], null);
    assert.equal(result.macd[25], 0);
    assert.equal(result.signal[32], null);
    assert.equal(result.signal[33], 0);
    assert.equal(result.histogram[33], 0);
});

test("Bollinger Bands use the population deviation and expose bandwidth", () => {
    const result = calculateBollingerBands([1, 2, 3], 3, 2);
    assert.equal(result.middle[2], 2);
    assert.ok(Math.abs(result.standardDeviation[2] - Math.sqrt(2 / 3)) < 1e-12);
    assert.ok(Math.abs(result.upper[2] - (2 + 2 * Math.sqrt(2 / 3))) < 1e-12);
    assert.ok(result.bandwidthPercent[2] > 0);
});

test("OHLC validation drops malformed candles without manufacturing timestamps", () => {
    const result = calculateTechnicalAnalysis([
        candle("2026-01-01", 10, 12, 9, 11),
        { time: "2026-01-02", open: 11, high: 10, low: 9, close: 10 },
        { open: null, high: 12, low: 9, close: 11 },
    ]);
    assert.equal(result.candles.length, 1);
    assert.equal(result.candles[0].time, "2026-01-01");
    assert.equal(result.rejectedCount, 2);
});

test("epoch timestamps are formatted for signal histories", () => {
    const formatted = formatOhlcTime(Date.UTC(2025, 0, 1) / 1000, 0);
    assert.match(formatted, /2025/);
    assert.doesNotMatch(formatted, /^\d{10}$/);
    assert.match(formatOhlcTime(null, 2), /timestamp unavailable/);
});

test("pattern detection identifies hammer and bullish engulfing on completed candles", () => {
    const hammerCandles = [
        candle("1", 10, 10.2, 9.8, 10),
        candle("2", 9.8, 10, 9.2, 9.4),
        candle("3", 9.4, 9.6, 8.8, 9),
        candle("4", 8.9, 9, 7, 8.8),
    ];
    const hammer = detectCandlestickPatterns(hammerCandles, { trendLookback: 3 });
    assert.ok(hammer.some((signal) => signal.pattern === "Hammer" && signal.time === "4"));

    const engulfing = detectCandlestickPatterns([
        candle("a", 10, 10.2, 9.7, 9.8),
        candle("b", 9.7, 10.4, 9.6, 10.3),
    ]);
    assert.ok(engulfing.some((signal) => signal.pattern === "Bullish Engulfing" && signal.index === 1));
});

test("all configured bullish and bearish candlestick patterns are detected", () => {
    const downtrend = [
        candle("a", 10, 10.2, 9.8, 10),
        candle("b", 9.8, 10, 9.2, 9.4),
        candle("c", 9.4, 9.6, 8.8, 9),
    ];
    const uptrend = [
        candle("a", 8, 8.2, 7.8, 8),
        candle("b", 8.2, 9.2, 8, 9),
        candle("c", 9.2, 10.2, 9, 10),
    ];
    const cases = [
        ["Hammer", [...downtrend, candle("d", 8.9, 9, 7, 8.8)]],
        ["Inverted Hammer", [...downtrend, candle("d", 8, 10, 7.9, 8.1)]],
        ["Hanging Man", [...uptrend, candle("d", 10, 10.2, 8, 10.1)]],
        ["Shooting Star", [...uptrend, candle("d", 10, 12, 9.8, 9.9)]],
        ["Bullish Engulfing", [candle("a", 10, 10.2, 9.7, 9.8), candle("b", 9.7, 10.4, 9.6, 10.3)]],
        ["Bearish Engulfing", [candle("a", 9, 10.2, 8.8, 10), candle("b", 10.2, 10.3, 8.7, 8.8)]],
        ["Morning Star", [
            ...downtrend,
            candle("d", 8.2, 8.3, 7.1, 7.2),
            candle("e", 7.3, 7.4, 7.15, 7.25),
            candle("f", 7.3, 8.1, 7.2, 8),
        ]],
        ["Evening Star", [
            ...uptrend,
            candle("d", 10, 11.2, 9.9, 11),
            candle("e", 11.1, 11.2, 11, 11.05),
            candle("f", 11, 11.1, 10.1, 10.2),
        ]],
        ["Piercing Line", [candle("a", 10, 10.1, 7.9, 8), candle("b", 7.5, 9.3, 7.4, 9.2)]],
        ["Dark Cloud Cover", [candle("a", 8, 10.1, 7.9, 10), candle("b", 10.5, 10.6, 8.7, 8.8)]],
        ["Three White Soldiers", [
            ...downtrend,
            candle("d", 7, 8, 6.8, 8),
            candle("e", 7.5, 8.5, 7.2, 8.5),
            candle("f", 8, 9, 7.8, 9),
        ]],
        ["Three Black Crows", [
            ...uptrend,
            candle("d", 11, 11.2, 10, 10),
            candle("e", 10.8, 10.9, 9.8, 9.8),
            candle("f", 10.6, 10.7, 9.5, 9.5),
        ]],
    ];

    cases.forEach(([expectedPattern, candles]) => {
        const detected = detectCandlestickPatterns(candles, { trendLookback: 3 });
        assert.ok(
            detected.some((signal) => signal.pattern === expectedPattern),
            `${expectedPattern} should be detected`
        );
    });
});

test("historical pattern results do not depend on later candles", () => {
    const initial = [
        candle("1", 10, 10.2, 9.8, 10),
        candle("2", 9.8, 10, 9.2, 9.4),
        candle("3", 9.4, 9.6, 8.8, 9),
        candle("4", 8.9, 9, 7, 8.8),
    ];
    const initialSignals = detectCandlestickPatterns(initial, { trendLookback: 3 });
    const extendedSignals = detectCandlestickPatterns([
        ...initial,
        candle("5", 8.8, 9.2, 8.5, 9.1),
        candle("6", 9.1, 9.3, 8.9, 9),
    ], { trendLookback: 3 }).filter((signal) => signal.index < initial.length);
    assert.deepEqual(extendedSignals, initialSignals);
});

test("latest-candle signals wait for an explicit closed flag", () => {
    const candles = [
        candle("1", 10, 10.2, 9.8, 10),
        candle("2", 9.8, 10, 9.2, 9.4),
        candle("3", 9.4, 9.6, 8.8, 9),
        candle("4", 8.9, 9, 7, 8.8),
    ];
    const unconfirmed = calculateTechnicalAnalysis(candles);
    const confirmed = calculateTechnicalAnalysis([
        ...candles.slice(0, -1),
        { ...candles.at(-1), closed: true },
    ]);

    assert.equal(unconfirmed.signalCandleCount, 3);
    assert.equal(unconfirmed.patterns.some((signal) => signal.pattern === "Hammer"), false);
    assert.equal(confirmed.signalCandleCount, 4);
    assert.equal(confirmed.patterns.some((signal) => signal.pattern === "Hammer"), true);
});

test("moving-average crossovers are timestamped at the confirming candle", () => {
    const result = calculateMovingAverages([3, 2, 1, 2, 3], {
        smaPeriods: [1, 2],
        emaPeriods: [1],
        crossoverFastPeriod: 1,
        crossoverSlowPeriod: 2,
    });
    assert.ok(result.crossovers.some((signal) => signal.direction === "bullish" && signal.index === 3));
});
