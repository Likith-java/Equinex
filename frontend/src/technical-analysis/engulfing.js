const isBullish = (candle) => candle.close > candle.open;
const isBearish = (candle) => candle.close < candle.open;

export function detectEngulfingPatterns(candles, index) {
    if (index < 1) return [];
    const previous = candles[index - 1];
    const current = candles[index];

    if (
        isBearish(previous) &&
        isBullish(current) &&
        current.open <= previous.close &&
        current.close >= previous.open
    ) {
        return [{ pattern: "Bullish Engulfing", direction: "bullish", startIndex: index - 1 }];
    }

    if (
        isBullish(previous) &&
        isBearish(current) &&
        current.open >= previous.close &&
        current.close <= previous.open
    ) {
        return [{ pattern: "Bearish Engulfing", direction: "bearish", startIndex: index - 1 }];
    }

    return [];
}
