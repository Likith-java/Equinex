import { useEffect, useState, useRef } from "react";
import { NavLink, Link, Navigate, Outlet, useNavigate } from "react-router-dom";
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
} from "./SidebarIcons";
import {
    AUTH_EVENT,
    getCurrentUser,
    getFirstName,
    readUserJSON,
    writeUserJSON,
} from "../utils/auth";
import "../Dashboard.css";
import "./AppLayout.css";
import "./PageLayout.css";

const NOTIFICATIONS_KEY = "equinex-notifications";

// Starter notifications (also used by "Restore sample notifications" in Settings).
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
    {
        id: 2,
        title: "AI Analyzer",
        message: "AI Analyzer is ready to explore.",
        time: "Today",
        read: false,
        destination: "/ai-analyzer",
        detail: "Open AI Analyzer to explore the available stock trend, confidence, and risk analysis features. Results may be demo data.",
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
    if (!getCurrentUser()) return <Navigate to="/login" replace />;
    return <AppShell />;
}

function AppShell() {
    const [sidebarOpen, setSidebarOpen] = useState(
        () => localStorage.getItem("equinex-sidebar-default") !== "collapsed"
    );
    const navigate = useNavigate();
    const [lightMode, setLightMode] = useState(
        () => localStorage.getItem("equinex-theme") === "light"
    );

    const [notificationsOpen, setNotificationsOpen] = useState(false);
    const [notifications, setNotifications] = useState(loadNotifications);

    // The account that is logged in right now (name shown in the navbar).
    const [user, setUser] = useState(getCurrentUser);
    const profileName = user?.fullName || "";

    // In-app notification switch (edited on the Settings page).
    const [notificationsEnabled, setNotificationsEnabled] = useState(
        () => localStorage.getItem("equinex-notifications-enabled") !== "false"
    );

    useEffect(() => {
        writeUserJSON(NOTIFICATIONS_KEY, notifications);
    }, [notifications]);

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

    const unreadCount = notifications.filter(
        (notification) => !notification.read
    ).length;


    const markAllAsRead = () => {
        setNotifications([]);
    };


    // Opening a notification removes it from the list.
    const openNotification = (notification) => {
        setNotifications((current) =>
            current.filter((item) => item.id !== notification.id)
        );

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
                } ${lightMode ? "theme-light" : "theme-dark"}`}
        >
            <header className="dashboard-navbar">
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
                    {lightMode ? "🌙 Dark Mode" : "☀️ Light Mode"}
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
                        <span aria-hidden="true">🔔</span>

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

                {/* Profile */}
                <Link to="/profile" className="profile">
                    <div className="profile-avatar">
                        {profileName.trim().charAt(0).toUpperCase() || "?"}
                    </div>
                    <span className="profile-name">{profileName}</span>
                </Link>
            </header>

            <div className="dashboard-body">
                <aside className="dashboard-dashboard-sidebar">
                    {/* Collapse button - right side of the sidebar */}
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
                        <NavLink to="/settings" title="Settings">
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
                    <div className="page-container">
                        <Outlet
                            context={{
                                notifications,
                                markAllAsRead,
                                openNotification,
                                user,
                            }}
                        />
                    </div>
                </main>
            </div>
        </div>
    );
}

export default AppLayout;
