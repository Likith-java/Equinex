function assertPeriod(period) {
    if (!Number.isInteger(period) || period < 1) {
        throw new RangeError("Moving-average periods must be positive integers.");
    }
}

export function simpleMovingAverage(values, period) {
    assertPeriod(period);
    const result = Array(values.length).fill(null);
    let sum = 0;
    let validCount = 0;
    const window = [];

    values.forEach((value, index) => {
        const valid = Number.isFinite(value);
        window.push(valid ? value : null);
        if (valid) {
            sum += value;
            validCount += 1;
        }

        if (window.length > period) {
            const removed = window.shift();
            if (removed !== null) {
                sum -= removed;
                validCount -= 1;
            }
        }

        if (window.length === period && validCount === period) {
            result[index] = sum / period;
        }
    });

    return result;
}

export function exponentialMovingAverage(values, period) {
    assertPeriod(period);
    const result = Array(values.length).fill(null);
    const seed = [];
    const multiplier = 2 / (period + 1);
    let previous = null;

    values.forEach((value, index) => {
        if (!Number.isFinite(value)) {
            seed.length = 0;
            previous = null;
            return;
        }

        if (previous === null) {
            seed.push(value);
            if (seed.length === period) {
                previous = seed.reduce((total, item) => total + item, 0) / period;
                result[index] = previous;
            }
            return;
        }

        previous = (value - previous) * multiplier + previous;
        result[index] = previous;
    });

    return result;
}

export function calculateMovingAverages(
    values,
    {
        smaPeriods = [20, 50, 200],
        emaPeriods = [20, 50],
        crossoverFastPeriod = 50,
        crossoverSlowPeriod = 200,
    } = {}
) {
    const sma = Object.fromEntries(
        [...new Set(smaPeriods)].map((period) => [period, simpleMovingAverage(values, period)])
    );
    const ema = Object.fromEntries(
        [...new Set(emaPeriods)].map((period) => [period, exponentialMovingAverage(values, period)])
    );
    const fast = sma[crossoverFastPeriod] || simpleMovingAverage(values, crossoverFastPeriod);
    const slow = sma[crossoverSlowPeriod] || simpleMovingAverage(values, crossoverSlowPeriod);
    const crossovers = [];

    for (let index = 1; index < values.length; index += 1) {
        if (![fast[index - 1], fast[index], slow[index - 1], slow[index]].every(Number.isFinite)) {
            continue;
        }

        if (fast[index - 1] <= slow[index - 1] && fast[index] > slow[index]) {
            crossovers.push({ index, direction: "bullish" });
        } else if (fast[index - 1] >= slow[index - 1] && fast[index] < slow[index]) {
            crossovers.push({ index, direction: "bearish" });
        }
    }

    return { sma, ema, crossovers, crossoverFastPeriod, crossoverSlowPeriod };
}
