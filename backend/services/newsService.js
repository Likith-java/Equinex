const TIGZIG_NEWS_URL = "https://api.tigzig.com/v1/news?sort=best&limit=10";

export class NewsServiceError extends Error {
  constructor(message, status = 502, code = "NEWS_PROVIDER_ERROR") {
    super(message);
    this.name = "NewsServiceError";
    this.status = status;
    this.code = code;
  }
}

const categoryFor = (text) => {
  if (/nifty|sensex|bank nifty|indian stock|indian market/i.test(text)) return "Top News";
  if (/earnings|quarter|corporate|company|shares|stock/i.test(text)) return "Company News";
  if (/econom|inflation|gdp|rbi|reserve bank/i.test(text)) return "Economy";
  if (/global|world|international|wall street|market/i.test(text)) return "Global Markets";
  return "Sector News";
};

const symbolFor = (text) => {
  if (/bank nifty/i.test(text)) return "BANK NIFTY";
  if (/sensex/i.test(text)) return "SENSEX";
  if (/nifty/i.test(text)) return "NIFTY 50";
  if (/econom|rbi|gdp/i.test(text)) return "INDIA";
  return "MARKETS";
};

const categoryLabel = (category = "") => {
  if (/india_business|econom/i.test(category)) return "Economy";
  if (/us_markets|world|global|market/i.test(category)) return "Global Markets";
  if (/company|corporate|earnings/i.test(category)) return "Company News";
  return "Top News";
};

export async function getFinancialNews() {
  let response;
  try {
    response = await fetch(TIGZIG_NEWS_URL, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      throw new NewsServiceError("TigZig News timed out. Please retry.", 504, "NEWS_TIMEOUT");
    }
    throw new NewsServiceError("TigZig News is unavailable. Please retry shortly.", 502, "NEWS_PROVIDER_UNAVAILABLE");
  }

  if (!response.ok) {
    if (response.status === 429) {
      throw new NewsServiceError("TigZig News rate limit was reached. Please retry later.", 503, "NEWS_RATE_LIMITED");
    }
    throw new NewsServiceError("TigZig News could not return articles. Please retry.", 502, "NEWS_PROVIDER_ERROR");
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new NewsServiceError("The news provider returned an invalid response.", 502, "NEWS_INVALID_RESPONSE");
  }
  if (!Array.isArray(payload.items)) {
    throw new NewsServiceError("The news provider returned an invalid response.", 502, "NEWS_INVALID_RESPONSE");
  }

  return payload.items
    .filter((article) => article?.title && article.url && article.published_utc && /^https?:\/\//i.test(article.url))
    .map((article) => {
      const text = `${article.title} ${article.summary || article.description || ""}`;
      const category = categoryLabel(article.category || categoryFor(text));
      return {
        id: String(article.id ?? article.url),
        title: article.title,
        summary: article.summary || article.description || "",
        source: article.source || article.publisher || "Unknown source",
        publishedAt: article.published_utc,
        url: article.url,
        imageUrl: article.image_url || article.thumbnail || null,
        category,
        symbol: symbolFor(text),
        top: Number(article.relevance_score) >= 0.95,
      };
    });
}
