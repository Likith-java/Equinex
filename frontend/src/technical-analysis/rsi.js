function assertPeriod(period) {
    if (!Number.isInteger(period) || period < 1) {
        throw new RangeError("RSI period must be a positive integer.");
    }
}

export function calculateRsi(closes, period = 14) {
    assertPeriod(period);
    const result = Array(closes.length).fill(null);
    let previousClose = null;
    let averageGain = 0;
    let averageLoss = 0;
    let initialGains = 0;
    let initialLosses = 0;
    let initialChanges = 0;

    closes.forEach((close, index) => {
        if (!Number.isFinite(close)) {
            previousClose = null;
            averageGain = 0;
            averageLoss = 0;
            initialGains = 0;
            initialLosses = 0;
            initialChanges = 0;
            return;
        }

        if (previousClose === null) {
            previousClose = close;
            return;
        }

        const change = close - previousClose;
        previousClose = close;
        const gain = Math.max(change, 0);
        const loss = Math.max(-change, 0);

        if (initialChanges < period) {
            initialGains += gain;
            initialLosses += loss;
            initialChanges += 1;
            if (initialChanges < period) return;
            averageGain = initialGains / period;
            averageLoss = initialLosses / period;
        } else {
            averageGain = ((averageGain * (period - 1)) + gain) / period;
            averageLoss = ((averageLoss * (period - 1)) + loss) / period;
        }

        result[index] = averageLoss === 0
            ? averageGain === 0 ? 50 : 100
            : 100 - (100 / (1 + averageGain / averageLoss));
    });

    return result;
}

export function classifyRsi(value, overbought = 70, oversold = 30) {
    if (!Number.isFinite(value)) return "unavailable";
    if (value >= overbought) return "overbought";
    if (value <= oversold) return "oversold";
    return "neutral";
}
