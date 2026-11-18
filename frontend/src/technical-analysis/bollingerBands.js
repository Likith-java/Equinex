import { simpleMovingAverage } from "./movingAverages.js";

function assertParameters(period, multiplier) {
    if (!Number.isInteger(period) || period < 1) {
        throw new RangeError("Bollinger Band period must be a positive integer.");
    }
    if (!Number.isFinite(multiplier) || multiplier <= 0) {
        throw new RangeError("Bollinger Band deviation multiplier must be positive.");
    }
}

export function calculateBollingerBands(closes, period = 20, multiplier = 2) {
    assertParameters(period, multiplier);
    const middle = simpleMovingAverage(closes, period);
    const upper = Array(closes.length).fill(null);
    const lower = Array(closes.length).fill(null);
    const standardDeviation = Array(closes.length).fill(null);
    const bandwidthPercent = Array(closes.length).fill(null);

    for (let index = period - 1; index < closes.length; index += 1) {
        const window = closes.slice(index - period + 1, index + 1);
        if (!window.every(Number.isFinite) || !Number.isFinite(middle[index])) continue;
        const variance = window.reduce(
            (total, value) => total + ((value - middle[index]) ** 2),
            0
        ) / period;
        const deviation = Math.sqrt(variance);
        standardDeviation[index] = deviation;
        upper[index] = middle[index] + multiplier * deviation;
        lower[index] = middle[index] - multiplier * deviation;
        bandwidthPercent[index] = middle[index] === 0
            ? null
            : ((upper[index] - lower[index]) / middle[index]) * 100;
    }

    return { middle, upper, lower, standardDeviation, bandwidthPercent };
}
