import { Link, Navigate, useNavigate } from "react-router-dom";
import { useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import Logo from "../Components/Logo";
import MarketScene from "../Components/MarketScene";
import {
  PASSWORD_HINT,
  USERNAME_HINT,
  isLoggedIn,
  signUp,
  validatePassword,
  validatePhone,
  validateUsername,
} from "../utils/auth";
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
  username: "",
  email: "",
  phone: "",
  dob: "",
  gender: "",
  city: "",
  experience: "Beginner",
  horizon: "Medium term",
  password: "",
  confirmPassword: "",
  agree: false,
};

function Signup() {
  const navigate = useNavigate();
  const pageRef = useRef(null);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [showPassword, setShowPassword] = useState(true);
  const [showConfirmPassword, setShowConfirmPassword] = useState(true);
  const reduceMotion = useReducedMotion();

  useGSAP(() => {
    if (reduceMotion || !pageRef.current) return;
    gsap.timeline({ defaults: { ease: "power3.out" } })
      .from(".signup-card", { autoAlpha: 0, y: 18, scale: 0.99, duration: 0.55 })
      .from(".signup-card .form-group", {
        autoAlpha: 0,
        y: 7,
        duration: 0.24,
        stagger: 0.035,
      }, "-=0.18");
  }, { scope: pageRef, dependencies: [reduceMotion], revertOnUpdate: true });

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

  const navigateToLogin = (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    const card = pageRef.current?.querySelector(".signup-card");
    const completeNavigation = () => navigate("/login");
    if (!card || reduceMotion) {
      completeNavigation();
      return;
    }
    gsap.to(card, {
      autoAlpha: 0,
      y: -8,
      duration: 0.18,
      ease: "power2.in",
      onComplete: completeNavigation,
    });
  };

  const handleSignup = async (event) => {
    event.preventDefault();
    setError("");

    if (form.fullName.trim().length < 2) {
      setError("Please enter your full name.");
      return;
    }
    const usernameProblem = validateUsername(form.username);
    if (usernameProblem) {
      setError(usernameProblem);
      return;
    }
    const phoneProblem = validatePhone(form.phone);
    if (phoneProblem) {
      setPhoneTouched(true);
      setError(phoneProblem);
      return;
    }
    if (!form.dob || ageFrom(form.dob) < MIN_AGE) {
      setError(`You must be at least ${MIN_AGE} years old to create an investing profile.`);
      return;
    }
    const passwordProblem = validatePassword(form.password);
    if (passwordProblem) {
      setError(passwordProblem);
      return;
    }
    if (form.password !== form.confirmPassword) {
      setError("Passwords do not match. Please try again.");
      return;
    }
    setBusy(true);
    const { agree, ...details } = form;
    void agree;
    const result = await signUp({
      ...details,
      username: form.username.trim(),
      phone: form.phone,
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
    <div className="signup-page" ref={pageRef}>
      <MarketScene mode="auth" />
      <div className="signup-top-logo">
        <Logo size="small" />
      </div>

      <div className="signup-card auth-card">
        <h1>Create your account</h1>

        <p className="signup-subtitle">
          Start exploring intelligent stock analysis with Equinex
        </p>

        <form onSubmit={handleSignup}>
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
              <label htmlFor="signup-phone">Phone number</label>
              <input
                id="signup-phone"
                type="tel"
                inputMode="numeric"
                placeholder="10-digit phone number"
                autoComplete="tel-national"
                value={form.phone}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    phone: event.target.value.replace(/\D/g, "").slice(0, 15),
                  }))
                }
                onBlur={() => setPhoneTouched(true)}
                aria-invalid={phoneTouched && Boolean(validatePhone(form.phone))}
                required
              />
              {phoneTouched && validatePhone(form.phone) && (
                <p className="signup-field-error" role="alert">
                  {validatePhone(form.phone)}
                </p>
              )}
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

          <div className="form-row signup-row-username">
            <div className="form-group">
              <label htmlFor="signup-username">Username</label>
              <input
                id="signup-username"
                type="text"
                placeholder="Choose a unique username"
                autoComplete="username"
                maxLength={20}
                value={form.username}
                onChange={update("username")}
                required
              />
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
          </div>

          <p className="signup-password-hint signup-username-hint">{USERNAME_HINT}</p>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="signup-password">Password</label>

              <div className="password-input-wrapper">
                <input
                  id="signup-password"
                  type={showPassword ? "password" : "text"}
                  placeholder="Set a password"
                  autoComplete="new-password"
                  value={form.password}
                  onChange={update("password")}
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

            <div className="form-group">
              <label htmlFor="signup-confirm-password">Confirm Password</label>

              <div className="password-input-wrapper">
                <input
                  id="signup-confirm-password"
                  type={showConfirmPassword ?  "password" : "text"}
                  placeholder="Confirm your password"
                  autoComplete="new-password"
                  value={form.confirmPassword}
                  onChange={update("confirmPassword")}
                  required
                />

                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  aria-label={showConfirmPassword ? "Show password" : "Hide password"}
                >
                  {showConfirmPassword ? (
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
          </div>

          <p className="signup-password-hint">{PASSWORD_HINT}</p>

          {error && (
            <p role="alert" className="signup-error">
              {error}
            </p>
          )}

          <button type="submit" className="signup-button" disabled={busy}>
            {busy ? "Creating account..." : "Create Account"}
          </button>
        </form>

        <p className="switch-auth">
          Already have an account?
          <Link to="/login" onClick={navigateToLogin}> Login</Link>
        </p>
      </div>
    </div>
  );
}

export default Signup;
