export function normalizeOhlcCandle(candle) {
    if (!candle || typeof candle !== "object") return null;

    const rawValues = [candle.open, candle.high, candle.low, candle.close];
    if (rawValues.some((value) => value === null || value === undefined || value === "")) {
        return null;
    }

    const [open, high, low, close] = rawValues.map(Number);
    if (
        ![open, high, low, close].every(Number.isFinite) ||
        low <= 0 ||
        high < Math.max(open, close, low) ||
        low > Math.min(open, close, high)
    ) {
        return null;
    }

    const rawTime = candle.time ?? candle.timestamp ?? candle.date ?? candle.label ?? null;
    const rawClosed = candle.closed ?? candle.isClosed;
    const time = rawTime instanceof Date
        ? (Number.isNaN(rawTime.getTime()) ? null : rawTime.toISOString())
        : typeof rawTime === "string"
            ? rawTime.trim() || null
            : typeof rawTime === "number" && Number.isFinite(rawTime)
                ? rawTime
                : null;

    return {
        time,
        open,
        high,
        low,
        close,
        closed: typeof rawClosed === "boolean" ? rawClosed : null,
    };
}

export function normalizeOhlcCandles(candles) {
    if (!Array.isArray(candles)) return [];
    return candles.map(normalizeOhlcCandle).filter(Boolean);
}

export function formatOhlcTime(time, index) {
    if (time === null || time === undefined || time === "") {
        return index === undefined ? "timestamp unavailable" : `Bar ${index + 1} · timestamp unavailable`;
    }
    if (typeof time === "number") {
        const milliseconds = time < 100000000000 ? time * 1000 : time;
        const date = new Date(milliseconds);
        return Number.isNaN(date.getTime()) ? String(time) : date.toLocaleString();
    }
    return String(time);
}
