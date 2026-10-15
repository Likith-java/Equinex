import { Link, Navigate, useNavigate } from "react-router-dom";
import { useState } from "react";
import Logo from "../Components/Logo";
import { isLoggedIn, login } from "../utils/auth";
import "./Login.css";

function Login() {
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);

  // Already signed in? Go straight to the app.
  if (isLoggedIn()) return <Navigate to="/dashboard" replace />;

  const handleLogin = async (event) => {
    event.preventDefault();
    setError("");
    setBusy(true);

    const result = await login(email, password, remember);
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
            <label htmlFor="login-email">Email</label>
            <input
              id="login-email"
              type="email"
              placeholder="Enter your email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="login-password">Password</label>
            <input
              id="login-password"
              type="password"
              placeholder="Enter your password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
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

        <div className="auth-divider">
          <span>OR</span>
        </div>

        <button
          type="button"
          className="google-button"
          onClick={() => alert("Google sign-in is not configured yet.")}
        >
          <span className="google-icon">G</span>
          <span>Continue with Google</span>
        </button>

        <p className="switch-auth">
          Don't have an account?
          <Link to="/signup"> Sign up</Link>
        </p>
      </div>
    </div>
  );
}

export default Login;
