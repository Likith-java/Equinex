import { Router } from "express";
import Parser from "rss-parser";
import crypto from "crypto";

const router = Router();
const parser = new Parser({ timeout: 10000 });

const feedUrl = (query) =>
  `https://news.google.com/rss/search?q=${encodeURIComponent(query + " when:7d")}&hl=en-IN&gl=IN&ceid=IN:en`;

// One feed per stock, plus one per category
const SOURCES = [
  { query: "Reliance Industries share", category: "Company News", symbol: "RELIANCE", icon: "R", color: "green", limit: 4 },
  { query: "TCS Tata Consultancy Services share", category: "Company News", symbol: "TCS", icon: "T", color: "blue", limit: 4 },
  { query: "Infosys share", category: "Company News", symbol: "INFY", icon: "I", color: "purple", limit: 4 },
  { query: "HDFC Bank share", category: "Company News", symbol: "HDFCBANK", icon: "H", color: "blue", limit: 4 },
  { query: "Tata Power share", category: "Company News", symbol: "TATAPOWER", icon: "P", color: "green", limit: 4 },
  { query: "State Bank of India SBI share", category: "Company News", symbol: "SBIN", icon: "S", color: "blue", limit: 4 },
  { query: "Wipro share", category: "Company News", symbol: "WIPRO", icon: "W", color: "purple", limit: 4 },
  { query: "Sensex Nifty stock market India", category: "Top News", symbol: "MARKET", icon: "↗", color: "red", top: true, limit: 8 },
  { query: "RBI India economy inflation", category: "Economy", symbol: "ECONOMY", icon: "₹", color: "orange", limit: 6 },
  { query: "global stock markets Wall Street Asia", category: "Global Markets", symbol: "GLOBAL", icon: "G", color: "cyan", limit: 6 },
  { query: "IT sector stocks India", category: "Sector News", symbol: "IT SECTOR", icon: "⌁", color: "cyan", limit: 4 },
  { query: "banking sector stocks India", category: "Sector News", symbol: "BANKING", icon: "B", color: "blue", limit: 4 },
];

// Google News titles look like "Headline - Source"
const splitTitle = (raw = "") => {
  const i = raw.lastIndexOf(" - ");
  return i > 0
    ? { title: raw.slice(0, i).trim(), source: raw.slice(i + 3).trim() }
    : { title: raw.trim(), source: "Google News" };
};

async function loadSource(src) {
  const feed = await parser.parseURL(feedUrl(src.query));
  return feed.items.slice(0, src.limit).map((item) => {
    const { title, source } = splitTitle(item.title);
    return {
      id: crypto.createHash("md5").update(item.link || title).digest("hex").slice(0, 12),
      title,
      source,
      publishedAt: new Date(item.isoDate || item.pubDate || Date.now()).toISOString(),
      symbol: src.symbol,
      tickers: src.category === "Company News" ? [src.symbol] : undefined,
      category: src.category,
      icon: src.icon,
      color: src.color,
      top: Boolean(src.top),
      url: item.link,
    };
  });
}

// Keep results for 10 minutes so we don't hit the feeds on every page load
let cache = { at: 0, items: [] };
const TEN_MINUTES = 10 * 60 * 1000;

router.get("/", async (req, res) => {
  if (cache.items.length && Date.now() - cache.at < TEN_MINUTES) {
    return res.json(cache.items);
  }

  const results = await Promise.allSettled(SOURCES.map(loadSource));
  const seen = new Set();
  const items = results
    .filter((r) => r.status === "fulfilled")
    .flatMap((r) => r.value)
    .filter((item) => {
      const key = item.title.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));

  if (items.length) {
    cache = { at: Date.now(), items };
    return res.json(items);
  }
  if (cache.items.length) return res.json(cache.items); // use old results if feeds fail now
  res.status(502).json({ message: "Could not load news right now" });
});

export default router;