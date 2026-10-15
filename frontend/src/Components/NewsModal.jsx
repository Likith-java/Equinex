import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import "./NewsModal.css";
import useAsyncData from "../hooks/useAsyncData";
import { getStocks } from "../services/marketApi";
import { timeAgo } from "../utils/format";

// Opens when a news item is clicked (Market Calendar page and Stock Change Intelligence).
function NewsModal({ item, onClose }) {
  const navigate = useNavigate();
  const { data: stocks } = useAsyncData(getStocks, []);

  useEffect(() => {
    const onKey = (event) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Only link to stock pages that really exist in the app.
  const known = new Set((stocks || []).map((s) => s.symbol));
  const related = [...new Set([item.symbol, ...(item.tickers || [])])].filter((s) => known.has(s));

  return (
    <div className="news-modal-overlay" onClick={onClose} role="presentation">
      <section
        className="news-modal"
        role="dialog"
        aria-modal="true"
        aria-label="News details"
        onClick={(event) => event.stopPropagation()}
      >
        <button type="button" className="news-modal-close" onClick={onClose} aria-label="Close">
          ×
        </button>

        <span className="news-modal-tag">{item.category || "News"}</span>
        <h2>{item.title}</h2>
        <p className="news-modal-meta">
          {item.source} · {timeAgo(item.publishedAt)}
        </p>

        {item.summary && (
          <>
            <h3>Why it may matter</h3>
            <p className="news-modal-summary">{item.summary}</p>
          </>
        )}

        <p className="news-modal-note">
          News is shown for context only and is not proof of why a price moved. It is not
          financial advice.
        </p>

        <div className="news-modal-actions">
          {related.map((symbol) => (
            <button
              type="button"
              key={symbol}
              className="news-modal-secondary"
              onClick={() => navigate(`/stock/${symbol}`)}
            >
              View {symbol}
            </button>
          ))}
          {item.url && (
            <a className="news-modal-primary" href={item.url} target="_blank" rel="noreferrer">
              Read full article ↗
            </a>
          )}
        </div>
      </section>
    </div>
  );
}

export default NewsModal;
