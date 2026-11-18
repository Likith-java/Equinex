import { normalizeOhlcCandles } from "./candles.js";
import { detectEngulfingPatterns } from "./engulfing.js";
import { DEFAULT_WICK_RULES, getWickPattern } from "./hammer.js";

export const DEFAULT_PATTERN_RULES = Object.freeze({
    ...DEFAULT_WICK_RULES,
    trendLookback: 3,
    starBodyRatio: 0.5,
    soldierUpperWickToBody: 0.3,
});

const isBullish = (candle) => candle.close > candle.open;
const isBearish = (candle) => candle.close < candle.open;
const bodySize = (candle) => Math.abs(candle.close - candle.open);

function priorTrend(candles, startIndex, lookback, direction) {
    if (startIndex < lookback) return false;
    const start = candles[startIndex - lookback].close;
    const end = candles[startIndex - 1].close;
    return direction === "downtrend" ? end < start : end > start;
}

function detectMultiCandlePattern(candles, index, rules) {
    const signals = [];
    const current = candles[index];

    if (index >= 2) {
        const first = candles[index - 2];
        const middle = candles[index - 1];
        const firstBody = bodySize(first);
        const midpoint = (first.open + first.close) / 2;
        if (
            isBearish(first) &&
            bodySize(middle) <= firstBody * rules.starBodyRatio &&
            isBullish(current) &&
            current.close >= midpoint &&
            priorTrend(candles, index - 2, rules.trendLookback, "downtrend")
        ) {
            signals.push({ pattern: "Morning Star", direction: "bullish", startIndex: index - 2 });
        }

        if (
            isBullish(first) &&
            bodySize(middle) <= firstBody * rules.starBodyRatio &&
            isBearish(current) &&
            current.close <= midpoint &&
            priorTrend(candles, index - 2, rules.trendLookback, "uptrend")
        ) {
            signals.push({ pattern: "Evening Star", direction: "bearish", startIndex: index - 2 });
        }

        const trio = candles.slice(index - 2, index + 1);
        const threeWhiteSoldiers = trio.every(isBullish) &&
            trio[1].close > trio[0].close &&
            trio[2].close > trio[1].close &&
            trio[1].open >= trio[0].open && trio[1].open <= trio[0].close &&
            trio[2].open >= trio[1].open && trio[2].open <= trio[1].close &&
            trio.every((candle) =>
                candle.high - candle.close <= bodySize(candle) * rules.soldierUpperWickToBody
            );
        if (
            threeWhiteSoldiers &&
            priorTrend(candles, index - 2, rules.trendLookback, "downtrend")
        ) {
            signals.push({ pattern: "Three White Soldiers", direction: "bullish", startIndex: index - 2 });
        }

        const threeBlackCrows = trio.every(isBearish) &&
            trio[1].close < trio[0].close &&
            trio[2].close < trio[1].close &&
            trio[1].open <= trio[0].open && trio[1].open >= trio[0].close &&
            trio[2].open <= trio[1].open && trio[2].open >= trio[1].close &&
            trio.every((candle) =>
                candle.close - candle.low <= bodySize(candle) * rules.soldierUpperWickToBody
            );
        if (
            threeBlackCrows &&
            priorTrend(candles, index - 2, rules.trendLookback, "uptrend")
        ) {
            signals.push({ pattern: "Three Black Crows", direction: "bearish", startIndex: index - 2 });
        }
    }

    if (index >= 1) {
        const previous = candles[index - 1];
        const midpoint = (previous.open + previous.close) / 2;

        if (
            isBearish(previous) &&
            isBullish(current) &&
            current.open <= previous.close &&
            current.close > midpoint &&
            current.close < previous.open
        ) {
            signals.push({ pattern: "Piercing Line", direction: "bullish", startIndex: index - 1 });
        }

        if (
            isBullish(previous) &&
            isBearish(current) &&
            current.open >= previous.close &&
            current.close < midpoint &&
            current.close > previous.open
        ) {
            signals.push({ pattern: "Dark Cloud Cover", direction: "bearish", startIndex: index - 1 });
        }

        signals.push(...detectEngulfingPatterns(candles, index));
    }

    return signals;
}

export function detectCandlestickPatterns(rawCandles, options = {}) {
    const candles = normalizeOhlcCandles(rawCandles);
    const rules = { ...DEFAULT_PATTERN_RULES, ...options };
    if (!Number.isInteger(rules.trendLookback) || rules.trendLookback < 1) {
        throw new RangeError("Pattern trend lookback must be a positive integer.");
    }
    if (!Number.isFinite(rules.longWickToBody) || rules.longWickToBody <= 0) {
        throw new RangeError("Long-wick/body ratio must be positive.");
    }
    if ([
        rules.maxBodyToRange,
        rules.minLongWickToRange,
        rules.maxShortWickToRange,
        rules.starBodyRatio,
        rules.soldierUpperWickToBody,
    ].some((ratio) => !Number.isFinite(ratio) || ratio <= 0 || ratio > 1)) {
        throw new RangeError("Candlestick body and wick ratios must be greater than 0 and at most 1.");
    }

    const detected = [];
    candles.forEach((candle, index) => {
        const trend = priorTrend(candles, index, rules.trendLookback, "downtrend")
            ? "downtrend"
            : priorTrend(candles, index, rules.trendLookback, "uptrend")
                ? "uptrend"
                : null;
        const wickPattern = trend ? getWickPattern(candle, trend, rules) : null;
        if (wickPattern) {
            detected.push({
                pattern: wickPattern,
                direction: ["Hammer", "Inverted Hammer"].includes(wickPattern) ? "bullish" : "bearish",
                startIndex: index,
                index,
                time: candle.time,
            });
        }

        detectMultiCandlePattern(candles, index, rules).forEach((signal) => {
            detected.push({ ...signal, index, time: candle.time });
        });
    });

    return detected;
}
