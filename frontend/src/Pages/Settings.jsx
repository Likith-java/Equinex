import { useEffect, useState } from "react";
import "./Profile.css";
import "./Extrastyle.css";
import { changePassword, validatePassword } from "../utils/auth";
import { apiRequest } from "../services/apiClient";

// Small helpers for the on/off switches saved in localStorage.
const readFlag = (key, fallback = true) => {
  const value = localStorage.getItem(key);
  return value === null ? fallback : value === "true";
};

function Settings() {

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

  // Password form
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [upstox, setUpstox] = useState({ connected: false, authorizationConfigured: false, message: "Checking Upstox connection…" });
  const [upstoxBusy, setUpstoxBusy] = useState(false);
  const [upstoxError, setUpstoxError] = useState(() => {
    const result = new URLSearchParams(window.location.search).get("upstox");
    return result && result !== "connected"
      ? "Upstox could not be connected. Check the API settings and try again."
      : "";
  });

  useEffect(() => {
    apiRequest("/upstox/status").then(setUpstox).catch((error) => setUpstox((current) => ({ ...current, message: error.message })));
    const result = new URLSearchParams(window.location.search).get("upstox");
    if (result) window.history.replaceState({}, document.title, window.location.pathname);
  }, []);

  const connectUpstox = async () => {
    setUpstoxBusy(true);
    setUpstoxError("");
    try {
      const result = await apiRequest("/upstox/connect", { auth: true, method: "POST" });
      window.location.assign(result.authorizationUrl);
    } catch (error) { setUpstoxError(error.message); setUpstoxBusy(false); }
  };

  const saveFlag = (key, value, setter) => {
    setter(value);
    localStorage.setItem(key, String(value));
    window.dispatchEvent(new Event("equinex-settings-change"));
  };

  const handlePasswordSubmit = async (event) => {
    event.preventDefault();
    setPasswordSaved(false);

    const passwordProblem = validatePassword(newPassword);
    if (passwordProblem) {
      setPasswordError(passwordProblem.replace("Password", "New password"));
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

          <h1>Settings</h1>
          <p>Control how Equinex looks, notifies you and protects your account.</p>
        </div>
      </section>

      <div className="profile-layout">
        {/* ---------- Left: appearance + notifications ---------- */}
        <section className="settings-card">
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

        </section>

        <section className="settings-card">
          <div className="profile-section-heading">
            <div>
              <span className="profile-label">MARKET DATA</span>
              <h2>Upstox connection</h2>
              <p>{upstox.message}</p>
              {upstox.tokenExpiresAt && <p>Access token expires {new Date(upstox.tokenExpiresAt).toLocaleString()}.</p>}
            </div>
          </div>
          <button type="button" className="save-button" onClick={connectUpstox} disabled={upstoxBusy || !upstox.authorizationConfigured}>
            {upstoxBusy ? "Connecting…" : upstox.connected ? "Reconnect Upstox" : "Connect Upstox"} <span aria-hidden="true">↗</span>
          </button>
          {!upstox.authorizationConfigured && <p className="profile-field-hint">Configure UPSTOX_CLIENT_ID, UPSTOX_CLIENT_SECRET and UPSTOX_REDIRECT_URI in backend/.env first.</p>}
          {upstoxError && <div className="form-error" role="alert">{upstoxError}</div>}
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
        </section>
      </div>
    </main>
  );
}

export default Settings;
