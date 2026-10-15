import { Link, Navigate, useNavigate } from "react-router-dom";
import { useState } from "react";
import Logo from "../Components/Logo";
import { isLoggedIn, signUp } from "../utils/auth";
import "./Signup.css";

const MIN_AGE = 18;

const toISO = (date) => date.toISOString().slice(0, 10);

const ageFrom = (dob) => {
  const birth = new Date(dob);
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const beforeBirthday =
    today.getMonth() < birth.getMonth() ||
    (today.getMonth() === birth.getMonth() && today.getDate() < birth.getDate());
  if (beforeBirthday) age -= 1;
  return age;
};

const emptyForm = {
  fullName: "",
  email: "",
  phone: "",
  dob: "",
  gender: "",
  city: "",
  experience: "Beginner",
  risk: "Moderate",
  horizon: "Medium term",
  exchange: "NSE",
  password: "",
  confirmPassword: "",
  agree: false,
};

function Signup() {
  const navigate = useNavigate();
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (isLoggedIn()) return <Navigate to="/dashboard" replace />;

  const today = new Date();
  const maxDob = toISO(
    new Date(today.getFullYear() - MIN_AGE, today.getMonth(), today.getDate())
  );
  const minDob = toISO(new Date(today.getFullYear() - 100, 0, 1));

  const update = (field) => (event) =>
    setForm((current) => ({
      ...current,
      [field]: event.target.type === "checkbox" ? event.target.checked : event.target.value,
    }));

  const handleSignup = async (event) => {
    event.preventDefault();
    setError("");

    if (form.fullName.trim().length < 2) {
      setError("Please enter your full name.");
      return;
    }
    if (form.phone.trim() && !/^[0-9+\-\s()]{7,15}$/.test(form.phone.trim())) {
      setError("Please enter a valid phone number.");
      return;
    }
    if (!form.dob || ageFrom(form.dob) < MIN_AGE) {
      setError(`You must be at least ${MIN_AGE} years old to create an investing profile.`);
      return;
    }
    if (form.password.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }
    if (form.password !== form.confirmPassword) {
      setError("Passwords do not match. Please try again.");
      return;
    }
    if (!form.agree) {
      setError("Please accept the terms to continue.");
      return;
    }

    setBusy(true);
    const { agree, ...details } = form;
    void agree;
    const result = await signUp({
      ...details,
      phone: form.phone.trim(),
      city: form.city.trim(),
    });
    setBusy(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }
    navigate("/dashboard");
  };

  return (
    <div className="signup-page">
      <div className="signup-top-logo">
        <Logo size="small" />
      </div>

      <div className="signup-card">
        <h1>Create your account</h1>

        <p className="signup-subtitle">
          Start exploring intelligent stock analysis with Equinex
        </p>

        <form onSubmit={handleSignup}>
          <h2 className="signup-section">Personal details</h2>

          <div className="form-group">
            <label htmlFor="signup-name">Full Name</label>
            <input
              id="signup-name"
              type="text"
              placeholder="Enter your full name"
              autoComplete="name"
              value={form.fullName}
              onChange={update("fullName")}
              required
            />
          </div>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="signup-email">Email</label>
              <input
                id="signup-email"
                type="email"
                placeholder="Enter your email"
                autoComplete="email"
                value={form.email}
                onChange={update("email")}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="signup-phone">Phone number (optional)</label>
              <input
                id="signup-phone"
                type="tel"
                placeholder="e.g. 9876543210"
                autoComplete="tel"
                value={form.phone}
                onChange={update("phone")}
              />
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="signup-dob">Date of birth</label>
              <input
                id="signup-dob"
                type="date"
                min={minDob}
                max={maxDob}
                autoComplete="bday"
                value={form.dob}
                onChange={update("dob")}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="signup-gender">Gender (optional)</label>
              <select
                id="signup-gender"
                value={form.gender}
                onChange={update("gender")}
              >
                <option value="">Select gender</option>
                <option>Female</option>
                <option>Male</option>
                <option>Non-binary</option>
                <option>Prefer not to say</option>
              </select>
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="signup-city">City</label>
            <input
              id="signup-city"
              type="text"
              placeholder="e.g. Bengaluru"
              autoComplete="address-level2"
              value={form.city}
              onChange={update("city")}
              required
            />
          </div>

          <h2 className="signup-section">Investor profile</h2>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="signup-experience">Experience level</label>
              <select id="signup-experience" value={form.experience} onChange={update("experience")}>
                <option>Beginner</option>
                <option>Intermediate</option>
                <option>Advanced</option>
              </select>
            </div>

            <div className="form-group">
              <label htmlFor="signup-risk">Risk appetite</label>
              <select id="signup-risk" value={form.risk} onChange={update("risk")}>
                <option>Conservative</option>
                <option>Moderate</option>
                <option>Aggressive</option>
              </select>
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="signup-horizon">Investment horizon</label>
              <select id="signup-horizon" value={form.horizon} onChange={update("horizon")}>
                <option>Short term</option>
                <option>Medium term</option>
                <option>Long term</option>
              </select>
            </div>

            <div className="form-group">
              <label htmlFor="signup-exchange">Preferred exchange</label>
              <select id="signup-exchange" value={form.exchange} onChange={update("exchange")}>
                <option>NSE</option>
                <option>BSE</option>
              </select>
            </div>
          </div>

          <h2 className="signup-section">Security</h2>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="signup-password">Password</label>
              <input
                id="signup-password"
                type="password"
                placeholder="At least 8 characters"
                autoComplete="new-password"
                value={form.password}
                onChange={update("password")}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="signup-confirm-password">Confirm Password</label>
              <input
                id="signup-confirm-password"
                type="password"
                placeholder="Confirm your password"
                autoComplete="new-password"
                value={form.confirmPassword}
                onChange={update("confirmPassword")}
                required
              />
            </div>
          </div>

          <label className="signup-terms">
            <input type="checkbox" checked={form.agree} onChange={update("agree")} />
            <span>
              I understand Equinex gives AI-generated analysis for learning
              purposes only, and it is not financial advice.
            </span>
          </label>

          {error && (
            <p role="alert" className="signup-error">
              {error}
            </p>
          )}

          <button type="submit" className="signup-button" disabled={busy}>
            {busy ? "Creating account..." : "Create Account"}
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
          Already have an account?
          <Link to="/login"> Login</Link>
        </p>
      </div>
    </div>
  );
}

export default Signup;
