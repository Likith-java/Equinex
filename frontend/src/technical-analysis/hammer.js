export const DEFAULT_WICK_RULES = Object.freeze({
    maxBodyToRange: 0.35,
    longWickToBody: 2,
    minLongWickToRange: 0.4,
    maxShortWickToRange: 0.15,
});

export function getWickPattern(candle, direction, rules = DEFAULT_WICK_RULES) {
    const range = candle.high - candle.low;
    const body = Math.abs(candle.close - candle.open);
    if (range <= 0 || body < range * 0.01 || body / range > rules.maxBodyToRange) {
        return null;
    }

    const upperWick = candle.high - Math.max(candle.open, candle.close);
    const lowerWick = Math.min(candle.open, candle.close) - candle.low;
    const isHammerShape =
        lowerWick >= body * rules.longWickToBody &&
        lowerWick / range >= rules.minLongWickToRange &&
        upperWick / range <= rules.maxShortWickToRange;
    const isInvertedShape =
        upperWick >= body * rules.longWickToBody &&
        upperWick / range >= rules.minLongWickToRange &&
        lowerWick / range <= rules.maxShortWickToRange;

    if (direction === "downtrend" && isHammerShape) return "Hammer";
    if (direction === "downtrend" && isInvertedShape) return "Inverted Hammer";
    if (direction === "uptrend" && isHammerShape) return "Hanging Man";
    if (direction === "uptrend" && isInvertedShape) return "Shooting Star";
    return null;
}
