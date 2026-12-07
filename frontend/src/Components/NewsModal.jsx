import { useEffect } from "react";
import "./NewsModal.css";
import { timeAgo } from "../utils/format";

// Opens when a news item is clicked on the Market Calendar page.
function NewsModal({ item, onClose }) {
  useEffect(() => {
    const onKey = (event) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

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
          <a
            className="news-modal-primary"
            href={item.url}
            target="_blank"
            rel="noreferrer"
          >
            Go to article ↗
          </a>
        </div>
      </section>
    </div>
  );
}

export default NewsModal;
