import { Router } from "express";
import YahooFinance from "yahoo-finance2";

const router = Router();
const yahooFinance = new YahooFinance({ suppressNotices: ["yahooSurvey"] });

const STOCKS = [
  { symbol: "RELIANCE", company: "Reliance Industries" },
  { symbol: "TCS", company: "Tata Consultancy Services" },
  { symbol: "INFY", company: "Infosys" },
  { symbol: "HDFCBANK", company: "HDFC Bank" },
  { symbol: "TATAPOWER", company: "Tata Power" },
  { symbol: "SBIN", company: "State Bank of India" },
  { symbol: "WIPRO", company: "Wipro" },
];

// Yahoo gives UTC timestamps; use the Indian calendar date (YYYY-MM-DD)
const istDate = (d) =>
  new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

async function loadStock({ symbol, company }) {
  const r = await yahooFinance.quoteSummary(`${symbol}.NS`, { modules: ["calendarEvents"] });
  const cal = r.calendarEvents || {};
  const sourceUrl = `https://finance.yahoo.com/quote/${symbol}.NS`;
  const events = [];

  const earningsDate = cal.earnings?.earningsDate?.[0];
  if (earningsDate) {
    const estimate = Boolean(cal.earnings.isEarningsDateEstimate);
    events.push({
      id: `${symbol}-earnings`,
      date: istDate(earningsDate),
      symbol,
      company,
      type: "Earnings",
      color: "blue",
      detail: estimate ? "Quarterly results (estimated date)" : "Quarterly results announcement",
      description: estimate
        ? "Estimated date for the next quarterly results, from Yahoo Finance. The company has not confirmed it yet."
        : "Quarterly financial results date, from Yahoo Finance.",
      sourceUrl,
    });
  }

  if (cal.exDividendDate) {
    events.push({
      id: `${symbol}-dividend`,
      date: istDate(cal.exDividendDate),
      symbol,
      company,
      type: "Dividend",
      color: "green",
      detail: "Ex-dividend date",
      description:
        "From this date, new buyers of the share are not eligible for the latest dividend. Check the amount and payment dates in official announcements.",
      sourceUrl,
    });
  }

  return events;
}

// Cache for 6 hours so we don't call Yahoo on every page load
let cache = { at: 0, items: [] };
const SIX_HOURS = 6 * 60 * 60 * 1000;

router.get("/", async (req, res) => {
  if (cache.items.length && Date.now() - cache.at < SIX_HOURS) {
    return res.json(cache.items);
  }

  const results = await Promise.allSettled(STOCKS.map(loadStock));
  const items = results
    .filter((r) => r.status === "fulfilled")
    .flatMap((r) => r.value)
    .sort((a, b) => a.date.localeCompare(b.date));

  if (items.length) {
    cache = { at: Date.now(), items };
    return res.json(items);
  }
  res.json(cache.items); // old results, or an empty list (never fake events)
});

export default router;