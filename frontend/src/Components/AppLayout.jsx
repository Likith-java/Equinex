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
    SunIcon,
    MoonIcon,
    BellIcon,
    UserIcon,
    LogoutIcon,
} from "./SidebarIcons";
import { AUTH_EVENT, getCurrentUser, logout } from "../utils/auth";
import {
    fetchNotifications,
    markNotificationRead,
    markAllNotificationsRead,
} from "../services/notificationsApi";
import { timeAgo } from "../utils/format";

import "../Dashboard.css";
import "./AppLayout.css";
import "./PageLayout.css";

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
    const [notifications, setNotifications] = useState([]);

    // Load this user's notifications from the backend.
    const refreshNotifications = () =>
        fetchNotifications()
            .then((items) =>
                setNotifications(
                    items.map((n) => ({
                        ...n,
                        time: timeAgo(n.createdAt),
                        detail: n.message,
                    }))
                )
            )
            .catch(() => {});

    // The account that is logged in right now (name shown in the navbar).
    const [user, setUser] = useState(getCurrentUser);
    const profileName = user?.fullName || "";

    // In-app notification switch (edited on the Settings page).
    const [notificationsEnabled, setNotificationsEnabled] = useState(
        () => localStorage.getItem("equinex-notifications-enabled") !== "false"
    );

    // Load notifications from the backend, and check for new ones every 30 seconds.
    useEffect(() => {
        refreshNotifications();
        const timer = window.setInterval(refreshNotifications, 30000);
        return () => window.clearInterval(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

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
        document.addEventListener("mousedown", onClick);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("mousedown", onClick);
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

    // Opening a notification marks it as read and goes to its page.
    const openNotification = (notification) => {
        setNotifications((current) =>
            current.map((item) =>
                item.id === notification.id ? { ...item, read: true } : item
            )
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
            refreshNotifications();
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

                {/* Profile: avatar circle only, opens a small menu */}
                <div className="profile-menu" ref={menuRef}>
                    <button
                        type="button"
                        className={`profile-menu-trigger ${menuOpen ? "open" : ""}`}
                        onClick={() => setMenuOpen((open) => !open)}
                        aria-haspopup="menu"
                        aria-expanded={menuOpen}
                        aria-label="Account menu"
                    >
                        <span className="profile-avatar">
                            {profileName.trim().charAt(0).toUpperCase() || "?"}
                        </span>
                    </button>

                    {menuOpen && (
                        <div className="profile-menu-panel" role="menu">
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
                                <span>View my profile</span>
                            </button>

                            <div className="profile-menu-divider" />

                            <button
                                type="button"
                                role="menuitem"
                                className="profile-menu-item danger"
                                onClick={handleLogout}
                            >
                                <span className="profile-menu-icon"><LogoutIcon /></span>
                                <span>Log out</span>
                            </button>
                        </div>
                    )}
                </div>
            </header>

            <div className="dashboard-body">
                <aside className="dashboard-dashboard-sidebar">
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