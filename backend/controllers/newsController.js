import { getFinancialNews, NewsServiceError } from "../services/newsService.js";

export async function getNews(_req, res, next) {
  try {
    const articles = await getFinancialNews();
    return res.json({ success: true, data: articles });
  } catch (error) {
    if (error instanceof NewsServiceError) {
      return res.status(error.status).json({ success: false, data: null, error: error.message, code: error.code });
    }
    return next(error);
  }
}
