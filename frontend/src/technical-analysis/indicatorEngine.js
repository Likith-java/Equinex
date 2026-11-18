import { calculateBollingerBands } from "./bollingerBands.js";
import { normalizeOhlcCandles } from "./candles.js";
import { detectCandlestickPatterns, DEFAULT_PATTERN_RULES } from "./candlestickPatterns.js";
import { calculateMacd } from "./macd.js";
import { calculateMovingAverages } from "./movingAverages.js";
import { calculateRsi, classifyRsi } from "./rsi.js";

export const DEFAULT_TECHNICAL_SETTINGS = Object.freeze({
    rsiPeriod: 14,
    rsiOverbought: 70,
    rsiOversold: 30,
    macdFastPeriod: 12,
    macdSlowPeriod: 26,
    macdSignalPeriod: 9,
    sma20Period: 20,
    sma50Period: 50,
    sma200Period: 200,
    ema20Period: 20,
    ema50Period: 50,
    bollingerPeriod: 20,
    bollingerMultiplier: 2,
    patternTrendLookback: DEFAULT_PATTERN_RULES.trendLookback,
    patternMaxBodyToRange: DEFAULT_PATTERN_RULES.maxBodyToRange,
    patternLongWickToBody: DEFAULT_PATTERN_RULES.longWickToBody,
    patternMinLongWickToRange: DEFAULT_PATTERN_RULES.minLongWickToRange,
    patternMaxShortWickToRange: DEFAULT_PATTERN_RULES.maxShortWickToRange,
    patternStarBodyRatio: DEFAULT_PATTERN_RULES.starBodyRatio,
    patternSoldierUpperWickToBody: DEFAULT_PATTERN_RULES.soldierUpperWickToBody,
});

function positiveInteger(value, name) {
    if (!Number.isInteger(value) || value < 1) {
        throw new RangeError(`${name} must be a positive integer.`);
    }
    return value;
}

export function calculateTechnicalAnalysis(rawCandles, overrides = {}) {
    const settings = { ...DEFAULT_TECHNICAL_SETTINGS, ...overrides };
    positiveInteger(settings.rsiPeriod, "RSI period");
    positiveInteger(settings.macdFastPeriod, "MACD fast period");
    positiveInteger(settings.macdSlowPeriod, "MACD slow period");
    positiveInteger(settings.macdSignalPeriod, "MACD signal period");
    positiveInteger(settings.bollingerPeriod, "Bollinger Band period");
    positiveInteger(settings.patternTrendLookback, "Pattern trend lookback");
    if (settings.macdFastPeriod >= settings.macdSlowPeriod) {
        throw new RangeError("MACD fast period must be shorter than its slow period.");
    }
    if (
        !Number.isFinite(settings.rsiOverbought) ||
        !Number.isFinite(settings.rsiOversold) ||
        settings.rsiOversold < 0 ||
        settings.rsiOverbought > 100 ||
        settings.rsiOversold >= settings.rsiOverbought
    ) {
        throw new RangeError("RSI thresholds must be ordered within the 0–100 range.");
    }
    if (!Number.isFinite(settings.bollingerMultiplier) || settings.bollingerMultiplier <= 0) {
        throw new RangeError("Bollinger Band deviation multiplier must be positive.");
    }
    if (
        !Number.isFinite(settings.patternLongWickToBody) ||
        settings.patternLongWickToBody <= 0
    ) {
        throw new RangeError("Long-wick/body ratio must be positive.");
    }
    const patternRatios = [
        settings.patternMaxBodyToRange,
        settings.patternMinLongWickToRange,
        settings.patternMaxShortWickToRange,
        settings.patternStarBodyRatio,
        settings.patternSoldierUpperWickToBody,
    ];
    if (patternRatios.some((value) => !Number.isFinite(value) || value <= 0 || value > 1)) {
        throw new RangeError("Candlestick body and wick ratios must be greater than 0 and at most 1.");
    }

    const inputCount = Array.isArray(rawCandles) ? rawCandles.length : 0;
    const candles = normalizeOhlcCandles(rawCandles);
    const closes = candles.map((candle) => candle.close);
    const signalCandleCount = candles.length > 0 && candles.at(-1).closed !== true
        ? candles.length - 1
        : candles.length;
    const rsiValues = calculateRsi(closes, settings.rsiPeriod);
    const macd = calculateMacd(
        closes,
        settings.macdFastPeriod,
        settings.macdSlowPeriod,
        settings.macdSignalPeriod
    );
    const movingAverages = calculateMovingAverages(closes, {
        smaPeriods: [
            positiveInteger(settings.sma20Period, "SMA 20 period"),
            positiveInteger(settings.sma50Period, "SMA 50 period"),
            positiveInteger(settings.sma200Period, "SMA 200 period"),
        ],
        emaPeriods: [
            positiveInteger(settings.ema20Period, "EMA 20 period"),
            positiveInteger(settings.ema50Period, "EMA 50 period"),
        ],
        crossoverFastPeriod: settings.sma50Period,
        crossoverSlowPeriod: settings.sma200Period,
    });
    const bollinger = calculateBollingerBands(
        closes,
        settings.bollingerPeriod,
        settings.bollingerMultiplier
    );
    const patterns = detectCandlestickPatterns(candles.slice(0, signalCandleCount), {
        ...DEFAULT_PATTERN_RULES,
        trendLookback: settings.patternTrendLookback,
        maxBodyToRange: settings.patternMaxBodyToRange,
        longWickToBody: settings.patternLongWickToBody,
        minLongWickToRange: settings.patternMinLongWickToRange,
        maxShortWickToRange: settings.patternMaxShortWickToRange,
        starBodyRatio: settings.patternStarBodyRatio,
        soldierUpperWickToBody: settings.patternSoldierUpperWickToBody,
    });
    const macdCrossovers = macd.crossovers
        .filter((signal) => signal.index < signalCandleCount)
        .map((signal) => ({
        ...signal,
        family: "macd",
        type: signal.direction === "bullish" ? "MACD Bullish Crossover" : "MACD Bearish Crossover",
        time: candles[signal.index]?.time ?? null,
    }));
    const movingAverageCrossovers = movingAverages.crossovers
        .filter((signal) => signal.index < signalCandleCount)
        .map((signal) => ({
        ...signal,
        family: "moving-average",
        type: settings.sma50Period === 50 && settings.sma200Period === 200
            ? signal.direction === "bullish" ? "Golden Cross" : "Death Cross"
            : `SMA ${settings.sma50Period} crossed ${signal.direction === "bullish" ? "above" : "below"} SMA ${settings.sma200Period}`,
        time: candles[signal.index]?.time ?? null,
    }));
    const signals = [...patterns, ...macdCrossovers, ...movingAverageCrossovers]
        .sort((left, right) => left.index - right.index);
    const lastRsi = [...rsiValues].reverse().find(Number.isFinite) ?? null;

    return {
        candles,
        inputCount,
        rejectedCount: inputCount - candles.length,
        signalCandleCount,
        settings,
        rsi: {
            values: rsiValues,
            latestValue: lastRsi,
            status: classifyRsi(lastRsi, settings.rsiOverbought, settings.rsiOversold),
        },
        macd,
        movingAverages,
        bollinger,
        patterns,
        macdCrossovers,
        movingAverageCrossovers,
        signals,
    };
}
