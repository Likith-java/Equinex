import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import "./MarketCalendar.css";
import useAsyncData from "../hooks/useAsyncData";
import { getCalendarEvents } from "../services/marketApi";
import { fetchNotes, createNote, updateNote, removeNote } from "../services/notesApi";
import { toISODate } from "../utils/format";


const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MAX_CHIPS = 3;

const fromISO = (iso) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
};

const addDays = (date, amount) => {
    const copy = new Date(date);
    copy.setDate(copy.getDate() + amount);
    return copy;
};

const startOfWeek = (date) => addDays(date, -date.getDay());

const longDate = (iso) =>
    fromISO(iso).toLocaleDateString("en-IN", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
    });

const newId = () =>
    typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

function MarketCalendar() {
    const navigate = useNavigate();
    const todayISO = toISODate(new Date());

    const [view, setView] = useState("month"); // "month" | "week"
    const [cursor, setCursor] = useState(() => new Date());
    const [dayModal, setDayModal] = useState(null); // ISO date whose day panel is open
    const [eventModal, setEventModal] = useState(null); // an event being viewed/edited
    const [notes, setNotes] = useState([]);

    const [toast, setToast] = useState("");
    const showToast = (message) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 2200);
};

    const { data: builtIn } = useAsyncData(getCalendarEvents, []);

    useEffect(() => {
    fetchNotes().then(setNotes).catch((err) => showToast(err.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
}, []);

    // Close pop-ups with the Escape key.
    useEffect(() => {
        const onKey = (event) => {
            if (event.key !== "Escape") return;
            setEventModal(null);
            setDayModal(null);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);

    // Everything on one day: built-in market events FIRST, then the user's own notes.
    const eventsByDate = useMemo(() => {
        const map = {};
        const push = (item) => {
            (map[item.date] = map[item.date] || []).push(item);
        };
        (builtIn || []).forEach((event) => push({ ...event, kind: "market" }));
        [...notes]
            .sort((a, b) => (a.time || "99:99").localeCompare(b.time || "99:99"))
            .forEach((note) => push({ ...note, kind: "note" }));
        return map;
    }, [builtIn, notes]);

    const eventsOn = (iso) => eventsByDate[iso] || [];

    // ----- which days are shown -----
    const year = cursor.getFullYear();
    const month = cursor.getMonth();

    const days = useMemo(() => {
        if (view === "week") {
            const start = startOfWeek(cursor);
            return Array.from({ length: 7 }, (_, i) => addDays(start, i));
        }
        const start = startOfWeek(new Date(year, month, 1));
        const lastDay = new Date(year, month + 1, 0);
        const weeks = Math.ceil((new Date(year, month, 1).getDay() + lastDay.getDate()) / 7);
        return Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
    }, [view, cursor, year, month]);

    const title =
        view === "month"
            ? cursor.toLocaleDateString("en-IN", { month: "long", year: "numeric" })
            : `${days[0].toLocaleDateString("en-IN", { day: "numeric", month: "short" })} – ${days[6].toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`;

    const responsiveEvents = days.flatMap((date) => {
        const iso = toISODate(date);
        return eventsOn(iso).map((item) => ({ ...item, displayDate: iso }));
    });

    const move = (direction) => {
        setCursor((current) =>
            view === "month"
                ? new Date(current.getFullYear(), current.getMonth() + direction, 1)
                : addDays(current, direction * 7)
        );
    };

    // ----- notes -----
    const saveNote = async (note) => {
    try {
        const exists = notes.some((item) => item.id === note.id);
        const saved = exists ? await updateNote(note.id, note) : await createNote(note);
        setNotes((current) =>
            exists
                ? current.map((item) => (item.id === saved.id ? saved : item))
                : [...current, saved]
        );
        showToast("Note saved");
    } catch (err) {
        showToast(err.message);
    }
};

const deleteNote = async (id) => {
    try {
        await removeNote(id);
        setNotes((current) => current.filter((item) => item.id !== id));
    } catch (err) {
        showToast(err.message);
    }
};
    return (
        <div className="gcal-page">
            <div className="gcal-heading">
                <Link to="/market-calendar" className="gcal-back">← Back to news &amp; events</Link>
                <h1>Market Calendar</h1>
                <p>Corporate events and your own reminders, all in one calendar. Click any day to add a note.</p>
            </div>

            <section className="gcal" aria-label="Calendar">
                <div className="gcal-toolbar">
                    <div className="gcal-nav">
                        <button type="button" className="gcal-today" onClick={() => setCursor(new Date())}>
                            Today
                        </button>
                        <button type="button" className="gcal-icon" onClick={() => move(-1)} aria-label="Previous">
                            ‹
                        </button>
                        <button type="button" className="gcal-icon" onClick={() => move(1)} aria-label="Next">
                            ›
                        </button>
                        <h2>{title}</h2>
                    </div>

                    <div className="gcal-actions">
                        <div className="gcal-views" role="tablist" aria-label="Calendar view">
                            {["month", "week"].map((item) => (
                                <button
                                    key={item}
                                    type="button"
                                    role="tab"
                                    aria-selected={view === item}
                                    className={view === item ? "selected" : ""}
                                    onClick={() => setView(item)}
                                >
                                    {item === "month" ? "Month" : "Week"}
                                </button>
                            ))}
                        </div>
                        <button type="button" className="gcal-add" onClick={() => setDayModal(todayISO)}>
                            + Add note
                        </button>
                    </div>
                </div>

                <div className="gcal-weekdays">
                    {WEEKDAYS.map((name) => (
                        <span key={name}>{name}</span>
                    ))}
                </div>

                <div className={`gcal-grid ${view}`}>
                    {days.map((date) => {
                        const iso = toISODate(date);
                        const items = eventsOn(iso);
                        const outside = view === "month" && date.getMonth() !== month;
                        const limit = view === "week" ? items.length : MAX_CHIPS;
                        const hidden = items.length - limit;

                        return (
                            <div
                                key={iso}
                                className={`gcal-cell ${outside ? "outside" : ""} ${iso === todayISO ? "today" : ""}`}
                                onClick={() => setDayModal(iso)}
                                role="button"
                                tabIndex={0}
                                aria-label={`${longDate(iso)}, ${items.length} item${items.length === 1 ? "" : "s"}`}
                                onKeyDown={(event) => {
                                    if (event.key === "Enter" || event.key === " ") {
                                        event.preventDefault();
                                        setDayModal(iso);
                                    }
                                }}
                            >
                                <span className="gcal-date">
                                    {date.getDate() === 1 && view === "month"
                                        ? `${date.getDate()} ${date.toLocaleDateString("en-IN", { month: "short" })}`
                                        : date.getDate()}
                                </span>

                                <div className="gcal-chips">
                                    {items.slice(0, limit).map((item) => (
                                        <button
                                            key={item.id}
                                            type="button"
                                            className={`gcal-chip ${item.kind === "market" ? item.color : "note"}`}
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                setEventModal(item);
                                            }}
                                            title={item.kind === "market" ? `${item.symbol} · ${item.type}` : item.title}
                                        >
                                            {item.kind === "market" ? `${item.symbol} · ${item.type}` : item.title}
                                        </button>
                                    ))}
                                    {hidden > 0 && (
                                        <button
                                            type="button"
                                            className="gcal-more"
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                setDayModal(iso);
                                            }}
                                        >
                                            +{hidden} more
                                        </button>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>

                <section className="gcal-agenda" aria-label="Events in this calendar view">
                    <h2>Events in this view</h2>
                    {responsiveEvents.length ? (
                        <ul>
                            {responsiveEvents.map((item) => (
                                <li key={`${item.kind}-${item.id}-${item.displayDate}`}>
                                    <time dateTime={item.displayDate}>{longDate(item.displayDate)}</time>
                                    <button type="button" onClick={() => setEventModal(item)}>
                                        <strong>{item.kind === "market" ? `${item.symbol} - ${item.type}` : item.title}</strong>
                                        <span>{item.kind === "market" ? item.detail : item.details || "Personal reminder"}</span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p>No events in this view. Tap a date to add a note.</p>
                    )}
                </section>

                <div className="gcal-legend">
                    <span><i className="blue" /> Earnings</span>
                    <span><i className="green" /> Dividend</span>
                    
                    <span><i className="note" /> My notes</span>
                </div>
            </section>

            {toast && (
                <div className="gcal-toast" role="status">
                    ✓ {toast}
                </div>
            )}

            {dayModal && (
                <DayPanel
                    date={dayModal}
                    items={eventsOn(dayModal)}
                    onClose={() => setDayModal(null)}
                    onOpenEvent={(item) => setEventModal(item)}
                    onSave={saveNote} // panel stays open so you can add more notes to the same day
                />
            )}

            {eventModal && (
                <EventDetails
                    key={eventModal.id}
                    item={eventModal}
                    onClose={() => setEventModal(null)}
                    onSave={(note) => {
                        saveNote(note);
                        setEventModal(null);
                    }}
                    onDelete={(id) => {
                        deleteNote(id);
                        setEventModal(null);
                    }}
                    onViewStock={(symbol) => navigate(`/stock/${symbol}`)}
                />
            )}
        </div>
    );
}

// ---------------------------------------------------------------------------
// Click on a day: list everything on it (market events first) + add a note.
// ---------------------------------------------------------------------------
function DayPanel({ date, items, onClose, onOpenEvent, onSave }) {
    const [title, setTitle] = useState("");
    const [time, setTime] = useState("");
    const [details, setDetails] = useState("");
    const [addedCount, setAddedCount] = useState(0);
    const titleRef = useRef(null);

    const marketItems = items.filter((item) => item.kind === "market");
    const noteItems = items.filter((item) => item.kind === "note");

    const submit = (event) => {
        event.preventDefault();
        if (!title.trim()) return;
        onSave({
            id: newId(),
            date,
            title: title.trim(),
            time,
            details: details.trim(),
            createdAt: new Date().toISOString(),
        });
        setTitle("");
        setTime("");
        setDetails("");
        setAddedCount((count) => count + 1);
        titleRef.current?.focus();
    };

    return (
        <div className="gcal-overlay" onClick={onClose} role="presentation">
            <section
                className="gcal-modal"
                role="dialog"
                aria-modal="true"
                aria-label={longDate(date)}
                onClick={(event) => event.stopPropagation()}
            >
                <button className="gcal-close" type="button" onClick={onClose} aria-label="Close">
                    ×
                </button>

                <h2>{longDate(date)}</h2>

                {items.length === 0 && <p className="gcal-muted">Nothing planned for this day yet.</p>}

                {marketItems.length > 0 && (
                    <>
                        <h3 className="gcal-subhead">Market events</h3>
                        <ul className="gcal-day-list">
                            {marketItems.map((item) => (
                                <li key={item.id}>
                                    <button type="button" onClick={() => onOpenEvent(item)}>
                                        <i className={`gcal-dot ${item.color}`} />
                                        <span>
                                            <strong>{item.symbol} · {item.type}</strong>
                                            <small>{item.detail}</small>
                                        </span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </>
                )}

                {noteItems.length > 0 && (
                    <>
                        <h3 className="gcal-subhead">My notes</h3>
                        <ul className="gcal-day-list">
                            {noteItems.map((item) => (
                                <li key={item.id}>
                                    <button type="button" onClick={() => onOpenEvent(item)}>
                                        <i className="gcal-dot note" />
                                        <span>
                                            <strong>{item.title}</strong>
                                            {item.details && <small>{item.details}</small>}
                                        </span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </>
                )}

                <form className="gcal-form" onSubmit={submit}>
                    <h3 className="gcal-subhead">Add a note for this day</h3>
                    <input
                        type="text"
                        placeholder="What do you want to remember?"
                        value={title}
                        onChange={(event) => setTitle(event.target.value)}
                        maxLength={120}
                        required
                        autoFocus
                        ref={titleRef}
                    />
                    <div className="gcal-form-row">
                        <input
                            type="time"
                            value={time}
                            onChange={(event) => setTime(event.target.value)}
                            aria-label="Remind me at (optional)"
                            title="Remind me at (optional)"
                        />
                        <input
                            type="text"
                            placeholder="Extra details (optional)"
                            value={details}
                            onChange={(event) => setDetails(event.target.value)}
                            maxLength={300}
                        />
                    </div>
                    <small className="gcal-remind-note">
                        Optional: pick a time to get a reminder in your notifications.
                    </small>
                    <button type="submit" className="gcal-save">Add note</button>
                    {addedCount > 0 && (
                        <p className="gcal-added" role="status">
                            ✓ Added. You can add another note for this day.
                        </p>
                    )}
                </form>
            </section>
        </div>
    );
}

// ---------------------------------------------------------------------------
// Click on one event: read a market event, or edit / delete your own note.
// ---------------------------------------------------------------------------
function EventDetails({ item, onClose, onSave, onDelete, onViewStock }) {
    const [title, setTitle] = useState(item.title || "");
    const [time, setTime] = useState(item.time || "");
    const [details, setDetails] = useState(item.details || "");

    const isNote = item.kind === "note";

    return (
        <div className="gcal-overlay" onClick={onClose} role="presentation">
            <section
                className="gcal-modal"
                role="dialog"
                aria-modal="true"
                aria-label="Event details"
                onClick={(event) => event.stopPropagation()}
            >
                <button className="gcal-close" type="button" onClick={onClose} aria-label="Close">
                    ×
                </button>

                <span className={`gcal-badge ${isNote ? "note" : item.color}`}>
                    {isNote ? "My note" : item.type}
                </span>
                <p className="gcal-muted">{longDate(item.date)}</p>

                {isNote ? (
                    <form
                        className="gcal-form"
                        onSubmit={(event) => {
                            event.preventDefault();
                            if (!title.trim()) return;
                            onSave({ ...item, kind: undefined, title: title.trim(), time, details: details.trim() });
                        }}
                    >
                        <input
                            type="text"
                            value={title}
                            onChange={(event) => setTitle(event.target.value)}
                            maxLength={120}
                            required
                            aria-label="Title"
                        />
                        <div className="gcal-form-row">
                            <input
                                type="time"
                                value={time}
                                onChange={(event) => setTime(event.target.value)}
                                aria-label="Remind me at"
                                title="Remind me at"
                            />
                            <input
                                type="text"
                                placeholder="Extra details"
                                value={details}
                                onChange={(event) => setDetails(event.target.value)}
                                maxLength={300}
                            />
                        </div>
                        <small className="gcal-remind-note">
                            A time set here sends you a reminder in your notifications.
                        </small>
                        <div className="gcal-form-actions">
                            <button type="button" className="gcal-delete" onClick={() => onDelete(item.id)}>
                                Delete
                            </button>
                            <button type="submit" className="gcal-save">Save changes</button>
                        </div>
                    </form>
                ) : (
                    <>
                        <h2>{item.company}</h2>
                        <h3 className="gcal-event-detail">{item.detail}</h3>
                        <p className="gcal-description">{item.description}</p>
                        <p className="gcal-disclaimer">
                            Confirm event details with official company or exchange announcements before relying on them.
                        </p>
                        <div className="gcal-form-actions">
                            <button type="button" className="gcal-secondary" onClick={onClose}>Close</button>
                            {item.symbol && (
                                <button type="button" className="gcal-save" onClick={() => onViewStock(item.symbol)}>
                                    View stock →
                                </button>
                            )}
                        </div>
                    </>
                )}
            </section>
        </div>
    );
}

export default MarketCalendar;
