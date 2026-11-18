import { exponentialMovingAverage } from "./movingAverages.js";

export function calculateMacd(
    closes,
    fastPeriod = 12,
    slowPeriod = 26,
    signalPeriod = 9
) {
    if (fastPeriod >= slowPeriod) {
        throw new RangeError("MACD fast period must be shorter than its slow period.");
    }

    const fast = exponentialMovingAverage(closes, fastPeriod);
    const slow = exponentialMovingAverage(closes, slowPeriod);
    const macd = closes.map((_, index) =>
        Number.isFinite(fast[index]) && Number.isFinite(slow[index])
            ? fast[index] - slow[index]
            : null
    );
    const signal = exponentialMovingAverage(macd, signalPeriod);
    const histogram = macd.map((value, index) =>
        Number.isFinite(value) && Number.isFinite(signal[index])
            ? value - signal[index]
            : null
    );
    const crossovers = [];

    for (let index = 1; index < macd.length; index += 1) {
        if (![macd[index - 1], macd[index], signal[index - 1], signal[index]].every(Number.isFinite)) {
            continue;
        }

        if (macd[index - 1] <= signal[index - 1] && macd[index] > signal[index]) {
            crossovers.push({ index, direction: "bullish" });
        } else if (macd[index - 1] >= signal[index - 1] && macd[index] < signal[index]) {
            crossovers.push({ index, direction: "bearish" });
        }
    }

    return { macd, signal, histogram, crossovers };
}
