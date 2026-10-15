import { useOutletContext } from "react-router-dom";
import "./Notifications.css";

function Notifications() {
    const {
        notifications,
        markAllAsRead,
        openNotification,
    } = useOutletContext();

    const unreadCount = notifications.filter(
        (notification) => !notification.read
    ).length;

    return (
        <div className="notifications-page">
            <div className="notifications-page-header">
                <div>
                    <p className="notifications-eyebrow">
                        EQUINEX UPDATES
                    </p>
                    <h1>Notifications</h1>
                    <p>
                        Stay updated with your stock analysis workspace.
                    </p>
                </div>

                {unreadCount > 0 && (
                    <button
                        type="button"
                        className="notifications-mark-all"
                        onClick={markAllAsRead}
                    >
                        Mark all as read
                    </button>
                )}
            </div>

            <div className="notifications-list">
                {notifications.length === 0 ? (
                    <div className="notifications-empty-state">
                        <span>🔔</span>
                        <h3>You're all caught up!</h3>
                        <p>New notifications will appear here.</p>
                    </div>
                ) : (
                    notifications.map((notification) => (
                        <button
                            type="button"
                            key={notification.id}
                            className={`notifications-page-item ${notification.read ? "read" : "unread"
                                }`}
                            onClick={() =>
                                openNotification(notification)
                            }
                        >
                            <span className="notifications-item-icon">
                                {notification.title.includes("AI")
                                    ? "🤖"
                                    : "🔔"}
                            </span>

                            <span className="notifications-item-content">
                                <strong>{notification.title}</strong>
                                <span>{notification.message}</span>
                                <small>{notification.time}</small>
                            </span>

                            {!notification.read && (
                                <span
                                    className="notifications-unread-dot"
                                    aria-label="Unread"
                                />
                            )}
                        </button>
                    ))
                )}
            </div>
        </div>
    );
}

export default Notifications;