import { useEffect, useState, useRef, useCallback } from "react";
import { NavLink, Link, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import Logo from "./Logo";
import {
    DashboardIcon,
    MarketsIcon,
    PortfolioIcon,
    AIIcon,
    CalendarIcon,
    HistoryIcon,
    IntelligenceIcon,
    SettingsIcon,
    SunIcon,
    MoonIcon,
    BellIcon,
    UserIcon,
    LogoutIcon,
} from "./SidebarIcons";
import {
    AUTH_EVENT,
    getCurrentUser,
    getFirstName,
    getToken,
    logout,
    fetchUserProfile,
    readUserJSON,
    writeUserJSON,
} from "../utils/auth";
import MarketScene from "./MarketScene";
import PageTransition from "./PageTransition";
import { fetchNotifications, markNotificationRead, markAllNotificationsRead } from "../services/notificationsApi";
import { timeAgo } from "../utils/format";
import "../Dashboard.css";
import "./AppLayout.css";
import "./PageLayout.css";

const NOTIFICATIONS_KEY = "equinex-notifications";
const CALENDAR_NOTES_KEY = "equinex-calendar-notes";
const REMINDERS_SENT_KEY = "equinex-reminders-sent";

// Starter notification created for every new account.
const getDefaultNotifications = () => [
    {
        id: 1,
        title: `Welcome to Equinex, ${getFirstName(getCurrentUser())}`,
        message: "Explore stock insights and AI analysis.",
        time: "Just now",
        read: false,
        destination: "/dashboard",
        detail: "Welcome to Equinex! Explore your dashboard for an overview of the stock market and your analysis tools.",
    },
];

// Notifications are saved separately for every account.
const loadNotifications = () => {
    const saved = readUserJSON(NOTIFICATIONS_KEY, null);
    // Only accept a real list.
    if (Array.isArray(saved)) return saved;
    return getDefaultNotifications();
};

// Guard: only logged-in users can see the app.
function AppLayout() {
    const location = useLocation();
    const [authStatus, setAuthStatus] = useState(() => getToken() ? "checking" : "signed-out");

    useEffect(() => {
        let active = true;
        if (!getToken()) return () => { active = false; };
        fetchUserProfile().then((result) => {
            if (active) setAuthStatus(result.ok ? "signed-in" : "signed-out");
        }).catch(() => {
            if (active) setAuthStatus("signed-out");
        });
        return () => { active = false; };
    }, []);

    if (authStatus === "checking") {
        return <div className="auth-session-check" role="status">Checking your session…</div>;
    }
    if (authStatus !== "signed-in" || !getCurrentUser()) {
        return (
            <Navigate
                to="/login"
                replace
                state={{
                    from: {
                        pathname: location.pathname,
                        search: location.search,
                        hash: location.hash,
                    },
                }}
            />
        );
    }
    return <AppShell />;
}

function AppShell() {
    const [sidebarOpen, setSidebarOpen] = useState(
        () => localStorage.getItem("equinex-sidebar-default") !== "collapsed"
    );
    const navigate = useNavigate();
    const location = useLocation();
    const [candlestick3DActive, setCandlestick3DActive] = useState(false);
    const [aiAnalysisStage, setAiAnalysisStage] = useState(-1);
    const [lightMode, setLightMode] = useState(
        () => localStorage.getItem("equinex-theme") === "light"
    );

    const [notificationsOpen, setNotificationsOpen] = useState(false);
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
    const [notifications, setNotifications] = useState(loadNotifications);
    const refreshNotifications = useCallback(() => fetchNotifications()
        .then((items) => setNotifications(items.map((item) => ({
            ...item,
            id: item.id || item._id,
            time: item.createdAt ? timeAgo(item.createdAt) : "Just now",
            destination: item.destination || "/market-calendar/full",
        }))))
        .catch(() => {}), []);

    // The account that is logged in right now (name shown in the navbar).
    const [user, setUser] = useState(getCurrentUser);
    const profileName =
        String(user?.fullName || user?.username || user?.email || "Account").trim() || "Account";
    const profileInitial = profileName.charAt(0).toUpperCase();

    // In-app notification switch (edited on the Settings page).
    const [notificationsEnabled, setNotificationsEnabled] = useState(
        () => localStorage.getItem("equinex-notifications-enabled") !== "false"
    );

    useEffect(() => {
        writeUserJSON(NOTIFICATIONS_KEY, notifications);
    }, [notifications]);

    useEffect(() => {
        const frame = window.requestAnimationFrame(() => setMobileMenuOpen(false));
        return () => window.cancelAnimationFrame(frame);
    }, [location.pathname]);

    useEffect(() => {
        if (!mobileMenuOpen) return undefined;
        const closeOnEscape = (event) => {
            if (event.key === "Escape") setMobileMenuOpen(false);
        };
        document.addEventListener("keydown", closeOnEscape);
        document.body.classList.add("mobile-menu-open");
        return () => {
            document.removeEventListener("keydown", closeOnEscape);
            document.body.classList.remove("mobile-menu-open");
        };
    }, [mobileMenuOpen]);

    // Calendar notes that have a time become a notification when that time arrives.
    // (Reminders are checked while Equinex is open in the browser.)
    useEffect(() => {
        const checkReminders = () => {
            const notes = readUserJSON(CALENDAR_NOTES_KEY, []);
            if (!Array.isArray(notes)) return;
            const sentRaw = readUserJSON(REMINDERS_SENT_KEY, []);
            const sent = Array.isArray(sentRaw) ? sentRaw : [];
            const now = Date.now();
            const newlySent = [];
            const fresh = [];

            notes.forEach((note) => {
                if (!note.date || !note.time) return;
                const stamp = `${note.id}|${note.date}|${note.time}`;
                if (sent.includes(stamp)) return;

                const due = new Date(`${note.date}T${note.time}`).getTime();
                if (Number.isNaN(due) || due > now) return;

                newlySent.push(stamp);
                // Skip reminders that were already in the past when the note was made, or very old.
                const created = new Date(note.createdAt || 0).getTime();
                if (due < created || now - due > 24 * 60 * 60 * 1000) return;

                fresh.push({
                    id: `reminder-${stamp}`,
                    title: `Reminder: ${note.title}`,
                    message: note.details || "Your calendar reminder is due now.",
                    time: "Just now",
                    read: false,
                    destination: "/market-calendar/full",
                    detail: note.details || note.title,
                });
            });

            if (newlySent.length) {
                writeUserJSON(REMINDERS_SENT_KEY, [...sent, ...newlySent].slice(-300));
            }
            if (fresh.length) {
                setNotifications((current) => [...fresh, ...current]);
            }
        };

        checkReminders();
        const timer = window.setInterval(checkReminders, 15000);
        refreshNotifications();
        const notificationTimer = window.setInterval(refreshNotifications, 30000);
        return () => {
            window.clearInterval(timer);
            window.clearInterval(notificationTimer);
        };
    }, [refreshNotifications]);

    // Lock the browser window itself (the app scrolls inside the content area).
    // This is what stops the coloured strip showing above/below when scrolling.
    useEffect(() => {
        document.documentElement.classList.add("app-shell-active");
        return () => {
            document.documentElement.classList.remove("app-shell-active");
            delete document.documentElement.dataset.theme;
        };
    }, []);

    const notificationRef = useRef(null);

    // Avatar menu (view profile / log out).
    const [menuOpen, setMenuOpen] = useState(false);
    const menuRef = useRef(null);

    useEffect(() => {
        if (!menuOpen) return undefined;
        const onClick = (event) => {
            if (menuRef.current && !menuRef.current.contains(event.target)) setMenuOpen(false);
        };
        const onKey = (event) => event.key === "Escape" && setMenuOpen(false);
        document.addEventListener("pointerdown", onClick);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("pointerdown", onClick);
            document.removeEventListener("keydown", onKey);
        };
    }, [menuOpen]);

    const handleLogout = () => {
        setMenuOpen(false);
        logout();
        navigate("/login", { replace: true });
    };

    const unreadCount = notifications.filter(
        (notification) => !notification.read
    ).length;


    const markAllAsRead = () => {
        setNotifications((current) => current.map((item) => ({ ...item, read: true })));
        markAllNotificationsRead().catch(() => {});
    };


    // Opening a notification marks it as read before navigating.
    const openNotification = (notification) => {
        setNotifications((current) =>
            current.map((item) => item.id === notification.id ? { ...item, read: true } : item)
        );
        markNotificationRead(notification.id).catch(() => {});

        localStorage.setItem(
            "equinex-selected-notification",
            JSON.stringify(notification)
        );

        setNotificationsOpen(false);
        navigate(notification.destination);
    };

    // Save the selected theme.
    useEffect(() => {
        localStorage.setItem(
            "equinex-theme",
            lightMode ? "light" : "dark"
        );
        // Lets the page background and charts follow the theme too.
        document.documentElement.dataset.theme = lightMode ? "light" : "dark";
        window.dispatchEvent(new Event("equinex-theme-applied"));
    }, [lightMode]);

    // Keep the layout in sync with changes made on Profile / Settings.
    useEffect(() => {
        const syncTheme = () => {
            setLightMode(
                localStorage.getItem("equinex-theme") === "light"
            );
        };
        const syncUser = () => {
            const current = getCurrentUser();
            setUser(current);
            if (!current) navigate("/login", { replace: true });
        };
        const syncSettings = () => {
            setNotificationsEnabled(
                localStorage.getItem("equinex-notifications-enabled") !== "false"
            );
        };
        const resetNotifications = () => {
            setNotifications(getDefaultNotifications());
        };

        window.addEventListener("equinex-theme-change", syncTheme);
        window.addEventListener(AUTH_EVENT, syncUser);
        window.addEventListener("storage", syncUser);
        window.addEventListener("equinex-settings-change", syncSettings);
        window.addEventListener(
            "equinex-notifications-reset",
            resetNotifications
        );

        return () => {
            window.removeEventListener("equinex-theme-change", syncTheme);
            window.removeEventListener(AUTH_EVENT, syncUser);
            window.removeEventListener("storage", syncUser);
            window.removeEventListener("equinex-settings-change", syncSettings);
            window.removeEventListener(
                "equinex-notifications-reset",
                resetNotifications
            );
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Close notifications when clicking outside the panel.
    useEffect(() => {
        const handleOutsideClick = (event) => {
            if (
                notificationRef.current &&
                !notificationRef.current.contains(event.target)
            ) {
                setNotificationsOpen(false);
            }
        };

        document.addEventListener("mousedown", handleOutsideClick);

        return () => {
            document.removeEventListener(
                "mousedown",
                handleOutsideClick
            );
        };
    }, []);

    const navItems = [
        { to: "/dashboard", label: "Dashboard", tone: "dashboard", Icon: DashboardIcon, end: true },
        { to: "/markets", label: "Markets", tone: "markets", Icon: MarketsIcon },
        { to: "/portfolio", label: "Portfolio", tone: "portfolio", Icon: PortfolioIcon },
        { to: "/ai-analyzer", label: "AI Analyzer", tone: "ai", Icon: AIIcon },
        { to: "/market-calendar", label: "Market Calendar", tone: "calendar", Icon: CalendarIcon },
        { to: "/stock-change-intelligence", label: "Stock Change Intelligence", tone: "intel", Icon: IntelligenceIcon },
        { to: "/history", label: "History", tone: "history", Icon: HistoryIcon },
    ];

    return (
        <div
            className={`dashboard app-layout ${sidebarOpen ? "" : "sidebar-collapsed"
                } ${mobileMenuOpen ? "mobile-nav-open" : ""
                } ${lightMode ? "theme-light" : "theme-dark"}`}
        >
            {!candlestick3DActive && (
                <MarketScene
                    mode={location.pathname === "/ai-analyzer" ? "ai" : "market"}
                    analysisStage={aiAnalysisStage}
                />
            )}
            <header className="dashboard-navbar">
                <button
                    type="button"
                    className="mobile-menu-toggle"
                    onClick={() => setMobileMenuOpen((open) => !open)}
                    aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
                    aria-expanded={mobileMenuOpen}
                    aria-controls="app-navigation"
                >
                    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                        {mobileMenuOpen ? <path d="m6 6 12 12M18 6 6 18" /> : <path d="M4 6h16M4 12h16M4 18h16" />}
                    </svg>
                </button>
                <Link
                    to="/dashboard"
                    className="app-layout-logo navbar-brand"
                >
                    <Logo />
                </Link>

                {/* Dark mode / Light mode button */}
                <button
                    type="button"
                    className="theme-toggle"
                    onClick={() =>
                        setLightMode((current) => !current)
                    }
                    aria-label={
                        lightMode
                            ? "Switch to dark mode"
                            : "Switch to light mode"
                    }
                    title={
                        lightMode
                            ? "Switch to dark mode"
                            : "Switch to light mode"
                    }
                >
                    {lightMode ? <MoonIcon /> : <SunIcon />}
                </button>

                {/* Notifications */}
                <div
                    className="notification-wrapper"
                    ref={notificationRef}
                >
                    <button
                        type="button"
                        className="notification-button"
                        onClick={() => navigate("/notifications")}
                        aria-label={`Notifications, ${unreadCount} unread`}
                        aria-expanded={notificationsOpen}
                    >
                        <span aria-hidden="true"><BellIcon /></span>

                        {notificationsEnabled && unreadCount > 0 && (
                            <span className="notification-badge">
                                {unreadCount}
                            </span>
                        )}
                    </button>

                    {notificationsOpen && (
                        <div className="notification-panel">
                            <div className="notification-panel-header">
                                <strong>Notifications</strong>

                                {unreadCount > 0 && (
                                    <button
                                        type="button"
                                        onClick={markAllAsRead}
                                    >
                                        Mark all as read
                                    </button>
                                )}
                            </div>

                            {notifications.map((notification) => (
                                <button
                                    type="button"
                                    key={notification.id}
                                    className={`notification-item ${notification.read ? "read" : "unread"
                                        }`}
                                    onClick={() =>
                                        openNotification(notification)
                                    }
                                >
                                    <strong>{notification.title}</strong>
                                    <p>{notification.message}</p>
                                    <small>{notification.time}</small>
                                </button>
                            ))}

                            {unreadCount === 0 && (
                                <p className="notifications-empty">
                                    You're all caught up!
                                </p>
                            )}
                        </div>
                    )}
                </div>

                {/* Profile menu: account identity, profile access and sign-out. */}
                <div className="profile-menu" ref={menuRef}>
                    <button
                        type="button"
                        className={`profile-menu-trigger ${menuOpen ? "open" : ""}`}
                        onClick={() => setMenuOpen((open) => !open)}
                        aria-haspopup="menu"
                        aria-expanded={menuOpen}
                        aria-controls="profile-menu-panel"
                        aria-label={`Account menu for ${profileName}`}
                    >
                        <span className="profile-avatar">
                            {profileInitial}
                        </span>
                        <span className="profile-menu-trigger-name">{profileName}</span>
                    </button>

                    {menuOpen && (
                        <div
                            className="profile-menu-panel"
                            id="profile-menu-panel"
                            role="menu"
                            aria-label="Account options"
                        >
                            <div className="profile-menu-summary">
                                <span className="profile-menu-summary-avatar" aria-hidden="true">
                                    {profileInitial}
                                </span>
                                <span className="profile-menu-summary-copy">
                                    <strong>{profileName}</strong>
                                    {user?.email && <small>{user.email}</small>}
                                </span>
                            </div>
                            <div className="profile-menu-divider" />
                            <button
                                type="button"
                                role="menuitem"
                                className="profile-menu-item"
                                onClick={() => {
                                    setMenuOpen(false);
                                    navigate("/profile");
                                }}
                            >
                                <span className="profile-menu-icon"><UserIcon /></span>
                                <span>View Profile</span>
                            </button>

                            <div className="profile-menu-divider" />

                            <button
                                type="button"
                                role="menuitem"
                                className="profile-menu-item danger"
                                onClick={handleLogout}
                            >
                                <span className="profile-menu-icon"><LogoutIcon /></span>
                                <span>Logout</span>
                            </button>
                        </div>
                    )}
                </div>
            </header>

            <button
                type="button"
                className="mobile-nav-backdrop"
                aria-label="Close navigation menu"
                tabIndex={mobileMenuOpen ? 0 : -1}
                onClick={() => setMobileMenuOpen(false)}
            />

            <div className="dashboard-body">
                <aside className="dashboard-dashboard-sidebar" id="app-navigation" aria-label="Main navigation">
                    {/* Collapse button - left side of the sidebar */}
                    <button
                        type="button"
                        className="sidebar-toggle"
                        onClick={() =>
                            setSidebarOpen((open) => !open)
                        }
                        aria-label={
                            sidebarOpen
                                ? "Collapse sidebar"
                                : "Expand sidebar"
                        }
                        aria-expanded={sidebarOpen}
                        title={
                            sidebarOpen
                                ? "Collapse sidebar"
                                : "Expand sidebar"
                        }
                    >
                        ☰
                    </button>

                    {/* Sidebar navigation */}
                    <nav className="sidebar-navigation">
                        {navItems.map(({ to, label, tone, Icon, end }) => (
                            <NavLink
                                key={to}
                                to={to}
                                end={end}
                                title={label}
                                onClick={() => setMobileMenuOpen(false)}
                            >
                                <span
                                    className={`sidebar-nav-icon nav-tone-${tone}`}
                                >
                                    <Icon />
                                </span>
                                <span className="sidebar-link-label">
                                    {label}
                                </span>
                            </NavLink>
                        ))}
                    </nav>

                    {/* Settings - pinned to the very bottom */}
                    <div className="dashboard-dashboard-sidebar-bottom">
                        <NavLink to="/settings" title="Settings" onClick={() => setMobileMenuOpen(false)}>
                            <span className="sidebar-nav-icon nav-tone-settings">
                                <SettingsIcon />
                            </span>
                            <span className="sidebar-link-label">
                                Settings
                            </span>
                        </NavLink>
                    </div>
                </aside>

                <main className="dashboard-content app-layout-content">
                    <PageTransition>
                        <div className="page-container">
                            <Outlet
                                context={{
                                    notifications,
                                    markAllAsRead,
                                    openNotification,
                                    setCandlestick3DActive,
                                    setAiAnalysisStage,
                                    user,
                                }}
                            />
                        </div>
                    </PageTransition>
                </main>
            </div>
        </div>
    );
}

export default AppLayout;
