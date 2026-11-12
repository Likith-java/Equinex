import { Link, Navigate, useNavigate } from "react-router-dom";
import { useState } from "react";
import Logo from "../Components/Logo";
import { isLoggedIn, login } from "../utils/auth";
import "./Login.css";

function Login() {
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(true);

  // Already signed in? Go straight to the app.
  if (isLoggedIn()) return <Navigate to="/dashboard" replace />;

  const handleLogin = async (event) => {
    event.preventDefault();
    setError("");
    setBusy(true);

    const result = await login(identifier, password, remember);
    setBusy(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }
    navigate("/dashboard");
  };

  return (
    <div className="login-page">
      <div className="login-top-logo">
        <Logo size="small" />
      </div>

      <div className="login-card">
        <h1>Welcome back</h1>

        <p className="login-subtitle">Sign in to continue to Equinex</p>

        <form onSubmit={handleLogin}>
          <div className="form-group">
            <label htmlFor="login-email">Email or username</label>
            <input
              id="login-email"
              type="text"
              placeholder="Enter your email or username"
              autoComplete="username"
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="login-password">Password</label>
            <div className="password-input-wrapper">
              <input
                id="login-password"
                type={showPassword ? "password" : "text"}
                placeholder="Enter your password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
              <button
                type="button"
                className="password-toggle"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? "Show password" : "Hide password"}
              >
                {showPassword ? (
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none"
                    stroke="currentColor" strokeWidth="2" strokeLinecap="round"
                    strokeLinejoin="round">
                    <path d="M3 3l18 18" />
                    <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
                    <path d="M9.9 5.2A10.8 10.8 0 0 1 12 5c5 0 9 5 10 7a13 13 0 0 1-3 3.8" />
                    <path d="M6.2 6.2C3.8 7.7 2.4 10 2 12c1 2 5 7 10 7 1 0 2-.2 2.9-.6" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none"
                    stroke="currentColor" strokeWidth="2" strokeLinecap="round"
                    strokeLinejoin="round">
                    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                )}
              </button>
            </div>
          </div>

          <label className="login-remember">
            <input
              type="checkbox"
              checked={remember}
              onChange={(event) => setRemember(event.target.checked)}
            />
            <span>Keep me signed in on this device</span>
          </label>

          {error && (
            <p role="alert" className="login-error">
              {error}
            </p>
          )}

          <button type="submit" className="login-button" disabled={busy}>
            {busy ? "Signing in..." : "Login"}
          </button>
        </form>

        <p className="switch-auth">
          Don't have an account?
          <Link to="/signup"> Sign up</Link>
        </p>
      </div>
    </div>
  );
}

export default Login;
