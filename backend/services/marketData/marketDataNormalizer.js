export function safeNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    // Strip currency symbols (₹, $), commas, percent signs, and spaces
    const cleaned = value.replace(/[₹$,\s%]/g, "").trim();
    if (!cleaned) return null;
    const parsed = parseFloat(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

const first = (...values) => values.map(safeNumber).find(Number.isFinite) ?? null;

export function normalizeStock(raw, requested, companyNames = {}) {
  if (!raw || typeof raw !== "object" || raw.error) return null;

  // Prefer valid ticker/symbol over internal database IDs (e.g., S0003057, I0001)
  const isInternalId = (val) => /^[A-Z]\d{4,8}$/i.test(String(val || "").trim());
  const candidateSymbol = raw.ticker || raw.symbol || raw.ric || (isInternalId(raw.tickerId || raw.ticker_id) ? "" : (raw.tickerId || raw.ticker_id));
  const rawSymbol = String(candidateSymbol || requested || raw.tickerId || raw.ticker_id || "").trim().toUpperCase().replace(/\.(NS|BO)$/i, "");
  const symbol = rawSymbol || String(requested || "").trim().toUpperCase();

  const ohlc = raw.stockTechnicalData?.ohlc || raw.stockDetailsReusableData?.ohlc || raw.ohlc || {};

  const price = first(
    raw.currentPrice?.NSE,
    raw.currentPrice?.BSE,
    typeof raw.currentPrice !== "object" ? raw.currentPrice : null,
    raw.price,
    raw.last_price,
    raw.lastPrice,
    raw.current_price,
    raw.close,
    raw.stockTechnicalData?.currentPrice,
    raw.stockDetailsReusableData?.currentPrice,
    ohlc.close
  );

  let changePercent = first(
    raw.percentChange,
    raw.percent_change,
    raw.changePercent,
    raw.change_percent,
    raw.pChange,
    raw.p_change,
    raw.stockTechnicalData?.percentChange,
    raw.stockTechnicalData?.percent_change,
    raw.stockDetailsReusableData?.percentChange,
    raw.stockDetailsReusableData?.percent_change
  );

  let change = first(
    raw.netChange,
    raw.net_change,
    raw.change,
    raw.net_change_val,
    raw.stockTechnicalData?.netChange,
    raw.stockTechnicalData?.change,
    raw.stockDetailsReusableData?.netChange,
    raw.stockDetailsReusableData?.change
  );

  let prevClose = first(
    raw.prevClose,
    raw.prev_close,
    raw.previousClose,
    raw.previous_close,
    ohlc.close,
    raw.stockTechnicalData?.prevClose,
    raw.stockTechnicalData?.previousClose
  );

  // If change is present and price is present, compute or verify prevClose and changePercent
  if (change !== null && price !== null) {
    if (prevClose === null) {
      prevClose = Math.round((price - change) * 100) / 100;
    }
    if (changePercent === null && prevClose > 0) {
      changePercent = Math.round(((change / prevClose) * 100) * 100) / 100;
    }
  }

  // If changePercent is present and price is present, compute change and prevClose
  if (changePercent !== null && price !== null) {
    if (prevClose === null && 100 + changePercent !== 0) {
      prevClose = Math.round((price / (1 + changePercent / 100)) * 100) / 100;
    }
    if (change === null && prevClose !== null) {
      change = Math.round((price - prevClose) * 100) / 100;
    } else if (change === null && 100 + changePercent !== 0) {
      change = Math.round(((price * changePercent) / (100 + changePercent)) * 100) / 100;
    }
  }

  // If both change and changePercent are null, but price and prevClose exist
  if (price !== null && prevClose !== null) {
    if (change === null) {
      change = Math.round((price - prevClose) * 100) / 100;
    }
    if (changePercent === null && prevClose > 0) {
      changePercent = Math.round((((price - prevClose) / prevClose) * 100) * 100) / 100;
    }
  }

  const exchange = String(raw.exchange_type || raw.exchange || "NSE").toUpperCase();
  const exchangeCode = exchange.includes("BSE") || exchange === "BO" ? "BSE_EQ" : "NSE_EQ";

  return {
    symbol,
    name: symbol,
    company: raw.companyName || raw.company_name || raw.company || companyNames[symbol] || symbol,
    sector: raw.industry || raw.companyProfile?.mgIndustry || "Other",
    exchange,
    instrumentKey: `${exchangeCode}|${symbol}`,
    price: price !== null ? Math.round(price * 100) / 100 : null,
    prevClose: prevClose !== null ? Math.round(prevClose * 100) / 100 : null,
    change: change !== null ? Math.round(change * 100) / 100 : null,
    netChange: change !== null ? Math.round(change * 100) / 100 : null,
    changePercent: changePercent !== null ? Math.round(changePercent * 100) / 100 : null,
    percentChange: changePercent !== null ? Math.round(changePercent * 100) / 100 : null,
    open: first(raw.open, ohlc.open),
    high: first(raw.high, ohlc.high),
    low: first(raw.low, ohlc.low),
    volume: first(raw.volume, ohlc.volume),
    asOf: [raw.date, raw.time].filter(Boolean).join(" ") || raw.timestamp || null,
    source: "IndianAPI",
    dataStatus: raw.time || raw.timestamp ? "delayed" : "last-available",
  };
}

const validDate = (value) => typeof value === "string" && !Number.isNaN(Date.parse(value));
const numericValue = (value) => value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);

export function normalizeHistoricalData(payload) {
  const datasets = Array.isArray(payload?.datasets) ? payload.datasets : [];
  const priceSet = datasets.find((set) => String(set?.metric || "").trim().toLowerCase() === "price");
  if (!Array.isArray(priceSet?.values)) return [];
  const volumes = new Map();
  const volumeSet = datasets.find((set) => String(set?.metric || "").trim().toLowerCase() === "volume");
  for (const row of volumeSet?.values || []) {
    if (validDate(row?.[0])) volumes.set(row[0], numericValue(row[1]));
  }
  const pointsByDate = new Map();
  for (const row of priceSet.values) {
    const date = row?.[0];
    const price = numericValue(row?.[1]);
    if (!validDate(date) || price === null) continue;
    pointsByDate.set(date, { date, price, volume: volumes.get(date) ?? null });
  }
  return [...pointsByDate.values()].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
}

export const MARKET_INDEX_NAMES = ["NIFTY 50", "SENSEX", "BANK NIFTY"];
const normalizedIndexName = (value) => String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

export function normalizeIndices(rows) {
  const availableRows = Array.isArray(rows) ? rows : [];
  return MARKET_INDEX_NAMES.map((name) => {
    const row = availableRows.find((item) => {
      const candidate = normalizedIndexName(item?.name || item?.indexName || item?.index_name);
      if (name === "BANK NIFTY") return candidate.includes("BANKNIFTY") || candidate.includes("NIFTYBANK");
      if (name === "SENSEX") return candidate.includes("SENSEX");
      return candidate === "NIFTY" || candidate.includes("NIFTY50");
    });
    if (!row) {
      return {
        name,
        value: null,
        price: null,
        prevClose: null,
        change: null,
        netChange: null,
        changePercent: null,
        percentChange: null,
        high: null,
        low: null,
        timestamp: null,
        asOf: null,
        exchange: name === "SENSEX" ? "BSE" : "NSE",
        available: false,
        status: "unavailable",
        dataStatus: "unavailable",
        source: "IndianAPI",
        unavailableReason: "No quote was returned for this index.",
      };
    }

    const value = safeNumber(row.price ?? row.value ?? row.currentPrice ?? row.current_price ?? row.last_price);
    let change = safeNumber(row.netChange ?? row.net_change ?? row.change);
    let changePercent = safeNumber(row.percentChange ?? row.percent_change ?? row.changePercent ?? row.change_percent);
    let prevClose = safeNumber(row.prevClose ?? row.prev_close ?? row.previousClose ?? row.previous_close);

    if (value !== null) {
      if (change === null && prevClose !== null) {
        change = Math.round((value - prevClose) * 100) / 100;
      }
      if (changePercent === null && prevClose !== null && prevClose > 0) {
        changePercent = Math.round((((value - prevClose) / prevClose) * 100) * 100) / 100;
      } else if (changePercent === null && change !== null && value - change > 0) {
        changePercent = Math.round(((change / (value - change)) * 100) * 100) / 100;
      }
      if (prevClose === null && change !== null) {
        prevClose = Math.round((value - change) * 100) / 100;
      }
    }

    const timestamp = [row.date, row.time].filter(Boolean).join(" ") || null;

    return {
      name,
      value,
      price: value,
      prevClose,
      change,
      netChange: change,
      changePercent,
      percentChange: changePercent,
      high: safeNumber(row.high),
      low: safeNumber(row.low),
      timestamp,
      asOf: timestamp,
      exchange: String(row.exchangeType || row.exchange_type || row.exchange || "").toUpperCase() === "BSE" ? "BSE" : name === "SENSEX" ? "BSE" : "NSE",
      available: value !== null,
      status: value !== null ? "available" : "unavailable",
      dataStatus: value !== null ? "delayed" : "unavailable",
      source: "IndianAPI",
      unavailableReason: value === null ? "No market data available for this index." : null,
    };
  });
}
