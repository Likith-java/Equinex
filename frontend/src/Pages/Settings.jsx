import { useState } from "react";
import { useNavigate } from "react-router-dom";
import "./Profile.css";
import "./Extrastyle.css";
import { changePassword, logout } from "../utils/auth";

// Small helpers for the on/off switches saved in localStorage.
const readFlag = (key, fallback = true) => {
  const value = localStorage.getItem(key);
  return value === null ? fallback : value === "true";
};

function Settings() {
  const navigate = useNavigate();

  // Appearance
  const [lightMode, setLightMode] = useState(
    () => localStorage.getItem("equinex-theme") === "light"
  );
  const [startCollapsed, setStartCollapsed] = useState(
    () => localStorage.getItem("equinex-sidebar-default") === "collapsed"
  );

  // Notification preferences
  const [notifyEnabled, setNotifyEnabled] = useState(() =>
    readFlag("equinex-notifications-enabled")
  );
  const [priceAlerts, setPriceAlerts] = useState(() =>
    readFlag("equinex-alerts-price")
  );
  const [aiAlerts, setAiAlerts] = useState(() =>
    readFlag("equinex-alerts-ai")
  );
  const [notificationsRestored, setNotificationsRestored] = useState(false);

  // Password form
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [passwordSaved, setPasswordSaved] = useState(false);

  const saveFlag = (key, value, setter) => {
    setter(value);
    localStorage.setItem(key, String(value));
    window.dispatchEvent(new Event("equinex-settings-change"));
  };

  const toggleTheme = () => {
    const nextTheme = lightMode ? "dark" : "light";
    localStorage.setItem("equinex-theme", nextTheme);
    setLightMode(nextTheme === "light");
    window.dispatchEvent(new Event("equinex-theme-change"));
  };

  const toggleSidebarDefault = () => {
    const next = !startCollapsed;
    setStartCollapsed(next);
    localStorage.setItem(
      "equinex-sidebar-default",
      next ? "collapsed" : "expanded"
    );
  };

  const restoreNotifications = () => {
    window.dispatchEvent(new Event("equinex-notifications-reset"));
    setNotificationsRestored(true);
    window.setTimeout(() => setNotificationsRestored(false), 2500);
  };

  const handlePasswordSubmit = async (event) => {
    event.preventDefault();
    setPasswordSaved(false);

    if (newPassword.length < 8) {
      setPasswordError("New password must be at least 8 characters long.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("New password and confirmation do not match.");
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError("New password must be different from the current one.");
      return;
    }

    const result = await changePassword(currentPassword, newPassword);
    if (!result.ok) {
      setPasswordError(result.error);
      return;
    }

    setPasswordError("");
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setPasswordSaved(true);
    window.setTimeout(() => setPasswordSaved(false), 3000);
  };

  const handleLogout = () => {
    logout();
    navigate("/login", { replace: true });
  };

  // One reusable row so every switch looks the same.
  const SwitchRow = ({ icon, title, text, checked, onChange, label }) => (
    <div className="setting-item">
      <div className="setting-icon" aria-hidden="true">{icon}</div>
      <div className="setting-copy">
        <strong>{title}</strong>
        <p>{text}</p>
      </div>
      <button
        type="button"
        className={`toggle ${checked ? "toggle-on" : ""}`}
        role="switch"
        aria-label={label}
        aria-checked={checked}
        onClick={onChange}
      >
        <span />
      </button>
    </div>
  );

  return (
    <main className="profile-page">
      <section className="profile-heading">
        <div>
          <div className="profile-eyebrow">
            <span className="profile-status-dot" />
            WORKSPACE CONTROLS
          </div>
          <h1>Settings</h1>
          <p>Control how Equinex looks, notifies you and protects your account.</p>
        </div>
      </section>

      <div className="profile-layout">
        {/* ---------- Left: appearance + notifications ---------- */}
        <section className="settings-card">
          <div className="profile-section-heading">
            <div>
              <span className="profile-label">DISPLAY</span>
              <h2>Appearance</h2>
              <p>Choose how the workspace looks.</p>
            </div>
          </div>

          {SwitchRow({
            icon: "◐",
            title: "Light interface",
            text: lightMode ? "Light mode is enabled." : "Dark mode is enabled.",
            checked: lightMode,
            onChange: toggleTheme,
            label: "Toggle light interface",
          })}

          {SwitchRow({
            icon: "☰",
            title: "Start with sidebar collapsed",
            text: "Open Equinex with the compact icon-only sidebar.",
            checked: startCollapsed,
            onChange: toggleSidebarDefault,
            label: "Start with sidebar collapsed",
          })}

          <div className="settings-divider" />

          <div className="profile-section-heading">
            <div>
              <span className="profile-label">ALERTS</span>
              <h2>Notifications</h2>
              <p>Decide what Equinex tells you about.</p>
            </div>
          </div>

          {SwitchRow({
            icon: "♧",
            title: "Allow notifications",
            text: "Show the unread count on the bell icon.",
            checked: notifyEnabled,
            onChange: () =>
              saveFlag(
                "equinex-notifications-enabled",
                !notifyEnabled,
                setNotifyEnabled
              ),
            label: "Enable in-app notifications",
          })}

          {SwitchRow({
            icon: "₹",
            title: "Price alerts",
            text: "Be told when a watched stock moves sharply.",
            checked: priceAlerts,
            onChange: () =>
              saveFlag("equinex-alerts-price", !priceAlerts, setPriceAlerts),
            label: "Enable price alerts",
          })}

          {SwitchRow({
            icon: "✦",
            title: "AI analysis updates",
            text: "Be told when a new AI trend or risk report is ready.",
            checked: aiAlerts,
            onChange: () =>
              saveFlag("equinex-alerts-ai", !aiAlerts, setAiAlerts),
            label: "Enable AI analysis updates",
          })}


          {notificationsRestored && (
            <div className="save-message" role="status" style={{ marginTop: 14 }}>
              ✓ Sample notifications restored.
            </div>
          )}
        </section>

        {/* ---------- Right: security + session ---------- */}
        <section className="settings-card">
          <div className="profile-section-heading">
            <div>
              <span className="profile-label">ACCOUNT ACCESS</span>
              <h2>Security</h2>
              <p>Change your password.</p>
            </div>
          </div>

          <form className="profile-form" onSubmit={handlePasswordSubmit}>
            <div className="profile-field">
              <label htmlFor="current-password">Current password</label>
              <input
                id="current-password"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                required
              />
            </div>

            <div className="profile-field-row">
              <div className="profile-field">
                <label htmlFor="new-password">New password</label>
                <input
                  id="new-password"
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  required
                />
              </div>

              <div className="profile-field">
                <label htmlFor="confirm-password">Confirm password</label>
                <input
                  id="confirm-password"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  required
                />
              </div>
            </div>

            <p className="profile-field-hint">
              Use at least 8 characters.
            </p>

            {passwordError && (
              <div className="form-error" role="alert">
                {passwordError}
              </div>
            )}

            <button type="submit" className="save-button">
              Update password <span aria-hidden="true">↗</span>
            </button>

            {passwordSaved && (
              <div className="save-message" role="status">
                ✓ Your password has been updated.
              </div>
            )}
          </form>

          <div className="settings-divider" />

          <div className="logout-section">
            <div>
              <strong>Log out</strong>
              <p>Return to the Equinex entry page.</p>
            </div>
            <button
              type="button"
              className="logout-button"
              onClick={handleLogout}
            >
              Log out ↗
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}

export default Settings;
