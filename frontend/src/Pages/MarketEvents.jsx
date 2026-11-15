import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import "./MarketCalendar.css";
import NewsModal from "../Components/NewsModal";
import useAsyncData from "../hooks/useAsyncData";
import { getCalendarEvents, getNews } from "../services/marketApi";
import { fetchNotes } from "../services/notesApi";
import { timeAgo, toISODate } from "../utils/format";

const NEWS_FILTERS = ["All", "Top News", "Company News", "Economy", "Global Markets", "Sector News"];
const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];

// "Market Calendar" in the sidebar: news + a compact calendar.
// Clicking the calendar opens the full-page calendar (no news there).
function MarketEvents() {
  const navigate = useNavigate();
  const [filter, setFilter] = useState("All");
  const [openNews, setOpenNews] = useState(null);
  const [search, setSearch] = useState("");

  const { data: news } = useAsyncData(getNews, []);
  const { data: events } = useAsyncData(getCalendarEvents, []);

  const [notes, setNotes] = useState([]);
useEffect(() => {
  fetchNotes().then(setNotes).catch(() => {});
}, []);
  const today = new Date();
  const todayISO = toISODate(today);

  const busyDays = useMemo(() => {
    const set = new Set();
    (events || []).forEach((e) => set.add(e.date));
    (Array.isArray(notes) ? notes : []).forEach((n) => set.add(n.date));
    return set;
  }, [events, notes]);

  const year = today.getFullYear();
  const month = today.getMonth();
  const first = new Date(year, month, 1);
  const cells = Array.from({ length: Math.ceil((first.getDay() + new Date(year, month + 1, 0).getDate()) / 7) * 7 }, (_, i) => {
    const d = new Date(year, month, 1 - first.getDay() + i);
    return { date: d, iso: toISODate(d), dim: d.getMonth() !== month };
  });

  // Next events: market events first, then your own notes, soonest date first.
  const upcoming = [
    ...(events || []).map((e) => ({ ...e, kind: "market" })),
    ...(Array.isArray(notes) ? notes : []).map((n) => ({ ...n, kind: "note" })),
  ]
    .filter((e) => e.date >= todayISO)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.kind === "market" ? -1 : 1))
    .slice(0, 5);

  const visibleNews = (news || []).filter((item) => {
    const okFilter = filter === "All" || (filter === "Top News" && item.top) || item.category === filter;
    return okFilter && `${item.title} ${item.source} ${item.symbol}`.toLowerCase().includes(search.toLowerCase());
  });

  return (
    <div className="gcal-page">
      <div className="gcal-heading">
        <h1>Market Calendar</h1>
        <p>Market news and upcoming events. Click the calendar to open it full screen.</p>
      </div>

      <div className="gcal-split">
        <section className="gcal-news">
          <div className="gcal-news-heading">
            <h2>Latest Market News</h2>
            <input type="search" placeholder="Search news..." value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search news" />
          </div>

          <div className="gcal-news-filters">
            {NEWS_FILTERS.map((name) => (
              <button key={name} type="button" className={filter === name ? "selected" : ""} onClick={() => setFilter(name)}>
                {name}
              </button>
            ))}
          </div>

          <div className="gcal-news-list">
            {visibleNews.length > 0 ? (
              visibleNews.map((item) => (
                <article
                  className="gcal-news-row news-clickable"
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setOpenNews(item)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setOpenNews(item);
                    }
                  }}
                >
                  <div className={`gcal-news-icon ${item.color}`}>{item.icon}</div>
                  <div className="gcal-news-copy">
                    <h3>{item.title}</h3>
                    <p>{item.source} · {timeAgo(item.publishedAt)}</p>
                  </div>
                  <span className="gcal-news-tag">{item.symbol}</span>
                </article>
              ))
            ) : (
              <p className="gcal-empty">No news found. Try another search or category.</p>
            )}
          </div>
        </section>

        <aside className="gcal-side">
          <button type="button" className="gcal-mini" onClick={() => navigate("/market-calendar/full")} aria-label="Open full calendar">
            <div className="gcal-mini-head">
              <strong>{today.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</strong>
              <span>Open full calendar →</span>
            </div>
            <div className="gcal-mini-grid">
              {WEEKDAYS.map((d, i) => <b key={i}>{d}</b>)}
              {cells.map(({ date, iso, dim }) => (
                <span key={iso} className={`${dim ? "dim" : ""} ${iso === todayISO ? "today" : ""} ${busyDays.has(iso) ? "has" : ""}`}>
                  {date.getDate()}
                </span>
              ))}
            </div>
          </button>

          <div className="gcal-upcoming">
            <h2>Upcoming</h2>
            {upcoming.length === 0 ? (
              <p className="gcal-empty">Nothing coming up.</p>
            ) : (
              <ul>
                {upcoming.map((e) => {
                  const d = new Date(`${e.date}T00:00:00`);
                  return (
                    <li key={e.id}>
                      <div className="when">
                        {d.toLocaleDateString("en-IN", { month: "short" })}
                        <br />
                        {d.getDate()}
                      </div>
                      <div>
                        <strong>{e.kind === "market" ? `${e.symbol} · ${e.type}` : e.title}</strong>
                        <small>{e.kind === "market" ? e.detail : "My note"}</small>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>
      </div>


      {openNews && <NewsModal item={openNews} onClose={() => setOpenNews(null)} />}
    </div>
  );
}

export default MarketEvents;
