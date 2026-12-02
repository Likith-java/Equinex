import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ScrollToPlugin } from "gsap/ScrollToPlugin";
import PublicHeader from "../Components/PublicHeader";
import EquinexAnimatedBackground from "../Components/EquinexAnimatedBackground";
import { useMarketData } from "../hooks/useMarketData";
import { formatNumber, formatPercent } from "../utils/format";
import { isLoggedIn, login } from "../utils/auth";
import "./Login.css";

gsap.registerPlugin(useGSAP, ScrollTrigger, ScrollToPlugin);

const collaboratorProfiles = ["01", "02", "03"];
const platformFeatures = [
  "Indian market and index views",
  "Stock details and interactive charts",
  "Portfolio and watchlist tools",
  "Market events and analytical context",
];

function AnimatedMarketValue({ value, reduceMotion }) {
  const valueRef = useRef(null);
  const displayedValue = useRef(null);

  useEffect(() => {
    if (!Number.isFinite(value) || !valueRef.current) {
      if (valueRef.current) valueRef.current.textContent = "—";
      displayedValue.current = null;
      return undefined;
    }

    const counter = { value: displayedValue.current ?? value };
    const tween = gsap.to(counter, {
      value,
      duration: displayedValue.current === null || reduceMotion ? 0 : 0.65,
      ease: "power2.out",
      onUpdate: () => {
        displayedValue.current = counter.value;
        if (valueRef.current) valueRef.current.textContent = formatNumber(counter.value);
      },
    });

    return () => tween.kill();
  }, [value, reduceMotion]);

  return (
    <span className="market-glance-value" ref={valueRef}>
      {Number.isFinite(value) ? formatNumber(value) : "—"}
    </span>
  );
}

function Login() {
  const location = useLocation();
  const { hash } = location;
  const navigate = useNavigate();
  const pageRef = useRef(null);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(true);
  const reduceMotion = useReducedMotion();
  const {
    indices: marketIndices,
    loading: marketLoading,
    marketStatus,
    selectedIndexName,
    selectIndex,
    requestMarketOverview,
    marketOverviewRequested,
  } = useMarketData();
  const shouldOpenMarketOverview =
    marketOverviewRequested ||
    (location.state?.from?.pathname === "/dashboard" &&
      location.state.from.hash === "#market-overview");
  const dashboardPath = shouldOpenMarketOverview
    ? "/dashboard#market-overview"
    : "/dashboard";

  useGSAP(() => {
    if (reduceMotion || !pageRef.current) return;

    const entrance = gsap.timeline({ defaults: { ease: "power3.out" } });
    entrance
      .from(".login-tagline-line", { y: 18, duration: 0.5, stagger: 0.12 })
      .from(".login-supporting-quote", { autoAlpha: 0.75, y: 12, duration: 0.4 }, "-=0.2")
      .from(".market-glance-card", {
        autoAlpha: 0.82,
        y: 14,
        duration: 0.4,
        stagger: 0.09,
      }, "-=0.12")
      .from(".login-card", { autoAlpha: 0.88, y: 16, duration: 0.48 }, "-=0.16")
      .from(".login-card .form-group", {
        autoAlpha: 0.85,
        y: 6,
        duration: 0.25,
        stagger: 0.06,
      }, "-=0.18");

    gsap.utils.toArray(".landing-reveal").forEach((element) => {
      gsap.fromTo(
        element,
        { opacity: 0.78, y: 22 },
        {
          opacity: 1,
          y: 0,
          duration: 0.65,
          ease: "power2.out",
          scrollTrigger: {
            trigger: element,
            start: "top 84%",
            toggleActions: "play none none reverse",
          },
        }
      );
    });

    gsap.utils.toArray(".landing-section-title").forEach((element) => {
      gsap.fromTo(
        element,
        { opacity: 0.82, y: 14 },
        {
          opacity: 1,
          y: 0,
          duration: 0.52,
          ease: "power2.out",
          scrollTrigger: {
            trigger: element,
            start: "top 86%",
            toggleActions: "play none none reverse",
          },
        }
      );
    });

    gsap.fromTo(
      ".landing-collaborator-card",
      { opacity: 0.78, y: 18 },
      {
        opacity: 1,
        y: 0,
        duration: 0.58,
        stagger: 0.1,
        ease: "power2.out",
        scrollTrigger: {
          trigger: ".landing-collaborator-grid",
          start: "top 86%",
          toggleActions: "play none none reverse",
        },
      }
    );

    gsap.fromTo(
      ".landing-collaborator-avatar",
      { opacity: 0.75, scale: 0.97 },
      {
        opacity: 1,
        scale: 1,
        duration: 0.55,
        stagger: 0.1,
        ease: "power2.out",
        scrollTrigger: {
          trigger: ".landing-collaborator-grid",
          start: "top 86%",
          toggleActions: "play none none reverse",
        },
      }
    );
  }, { scope: pageRef, dependencies: [reduceMotion], revertOnUpdate: true });

  useEffect(() => {
    const sectionId = hash.slice(1);
    const targetId = sectionId === "collaborators" ? "collaboration" : sectionId;
    if (!["login", "about", "collaboration"].includes(targetId)) return undefined;

    let tween;
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(targetId);
      if (!target) return;

      if (reduceMotion || document.visibilityState === "hidden") {
        target.scrollIntoView({ behavior: "instant", block: "start" });
        return;
      }

      tween = gsap.to(window, {
        duration: 0.78,
        ease: "power2.inOut",
        overwrite: "auto",
        scrollTo: { y: target, offsetY: 18, autoKill: true },
      });
    });

    return () => {
      cancelAnimationFrame(frame);
      tween?.kill();
    };
  }, [hash, reduceMotion]);

  if (isLoggedIn()) return <Navigate to={dashboardPath} replace />;

  const animateMarketCard = (event, hovered) => {
    const selected = event.currentTarget.getAttribute("aria-pressed") === "true";
    gsap.to(event.currentTarget, {
      borderColor: hovered
        ? "rgba(57, 139, 255, 0.52)"
        : selected
          ? "rgba(57, 139, 255, 0.56)"
          : "rgba(148, 163, 184, 0.14)",
      boxShadow: hovered
        ? "0 12px 30px rgba(0, 0, 0, 0.24), 0 0 18px rgba(57, 139, 255, 0.1)"
        : selected
          ? "0 0 20px rgba(57, 139, 255, 0.11)"
          : "0 0 0 rgba(0, 0, 0, 0)",
      duration: reduceMotion ? 0 : 0.2,
      ease: "power2.out",
      overwrite: "auto",
    });
  };

  const animateCollaboratorCard = (event, hovered) => {
    gsap.to(event.currentTarget, {
      y: hovered ? -4 : 0,
      borderColor: hovered ? "rgba(57, 139, 255, 0.42)" : "rgba(148, 163, 184, 0.14)",
      duration: reduceMotion ? 0 : 0.2,
      ease: "power2.out",
      overwrite: "auto",
    });
  };

  const navigateToSignup = (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    const card = pageRef.current?.querySelector(".login-card");
    const completeNavigation = () => navigate("/signup");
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
    navigate(dashboardPath);
  };

  return (
    <div className="login-page" ref={pageRef}>
      <EquinexAnimatedBackground />
      <div className="landing-shell">
        <PublicHeader />

        <main id="home">
          <section className="login-hero">
            <div className="login-intro">
              <h1 className="login-tagline">
                <span className="login-tagline-line">TRADE SMARTER.</span>
                <span className="login-tagline-line login-tagline-accent">INVEST BETTER.</span>
              </h1>
              <p className="login-supporting-quote">
                The future of investing starts here. Experience intelligent trading,
                real-time market insights and powerful financial analytics.
              </p>

              <section className="market-glance" aria-labelledby="market-glance-title">
                <div className="market-glance-heading">
                  <div>
                    <span className="market-glance-eyebrow">INDIAN INDICES</span>
                    <h2 id="market-glance-title">Market Glance</h2>
                    <p className="market-glance-status" role="status">
                      {marketStatus.configured ? "Market data from IndianAPI" : marketStatus.message}
                    </p>
                  </div>
                </div>

                <div className="market-glance-grid" aria-live="polite">
                  {marketIndices.map((index) => {
                    const hasValue = Number.isFinite(index.value);
                    const hasAbsoluteChange = Number.isFinite(index.change);
                    const hasPercentChange = Number.isFinite(index.changePercent);
                    const hasChange = hasAbsoluteChange || hasPercentChange;
                    const movementValue = hasPercentChange ? index.changePercent : index.change;
                    const movement = !hasChange
                      ? "neutral"
                      : movementValue > 0
                        ? "positive"
                        : movementValue < 0
                          ? "negative"
                          : "neutral";
                    const selected = selectedIndexName === index.name;

                    return (
                      <button
                        type="button"
                        className={`market-glance-card${selected ? " is-selected" : ""}`}
                        key={index.name}
                        aria-label={`Select ${index.name} for Market Overview`}
                        aria-pressed={selected}
                        onClick={() => {
                          selectIndex(index.name);
                          requestMarketOverview();
                          navigate("/dashboard#market-overview");
                        }}
                        onMouseEnter={(event) => animateMarketCard(event, true)}
                        onMouseLeave={(event) => animateMarketCard(event, false)}
                      >
                        <h3>{index.name}</h3>
                        {marketLoading ? (
                          <span className="market-glance-loading" aria-label="Loading market value" />
                        ) : hasValue ? (
                          <AnimatedMarketValue value={index.value} reduceMotion={Boolean(reduceMotion)} />
                        ) : (
                          <span className="market-glance-value">—</span>
                        )}
                        <span className={`market-glance-change ${movement}`}>
                          {hasChange && (
                            <span aria-hidden="true">
                              {movement === "positive" ? "▲" : movement === "negative" ? "▼" : "•"}
                            </span>
                          )}
                          {hasAbsoluteChange && (
                            <span>
                              {index.change > 0 ? "+" : ""}
                              {formatNumber(index.change)}
                            </span>
                          )}
                          {hasAbsoluteChange && hasPercentChange && <span aria-hidden="true">·</span>}
                          {hasPercentChange && <span>{formatPercent(index.changePercent)}</span>}
                          {!hasChange && <span>—</span>}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>

            <div className="login-card auth-card" id="login">
              <div className="login-card-heading">
                <span className="login-card-mark" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none">
                    <path d="M4 16.5 9 11l3.2 3.2L20 6.5" />
                    <path d="M14.5 6.5H20V12" />
                  </svg>
                </span>
                <div>
                  <h2>Welcome back</h2>
                  <p className="login-subtitle">Sign in to your Equinex account</p>
                </div>
              </div>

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

                {error && <p role="alert" className="login-error">{error}</p>}

                <button type="submit" className="login-button" disabled={busy}>
                  {busy ? "Signing in..." : "Sign in"}
                  {!busy && <span aria-hidden="true">→</span>}
                </button>
              </form>

              <p className="switch-auth">
                New to Equinex?
                <Link to="/signup" onClick={navigateToSignup}> Create an account</Link>
              </p>
              <div className="login-security">
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M8 1.5 13 3.4v4.1c0 3-2.1 5.6-5 7-2.9-1.4-5-4-5-7V3.4L8 1.5Z" />
                  <path d="m5.7 7.8 1.5 1.5 3.1-3.1" />
                </svg>
                Your account is protected with secure sign-in
              </div>
            </div>
          </section>

          <section className="landing-about-section landing-reveal" id="about" aria-labelledby="landing-about-title">
            <div className="landing-section-heading">
              <span className="landing-section-eyebrow">ABOUT</span>
              <h2 className="landing-section-title" id="landing-about-title">
                A clearer view of the markets.
              </h2>
              <p>
                Equinex is a stock-market workspace that brings market views,
                portfolio tools, charts, and analytical context into one experience.
                It is designed to help people explore information with greater clarity.
              </p>
            </div>

            <div className="landing-purpose-grid">
              <article className="landing-purpose-card">
                <span>OUR VISION</span>
                <h3>A more informed point of view.</h3>
                <p>Make thoughtful market exploration more accessible through clear information and approachable tools.</p>
              </article>
              <article className="landing-purpose-card">
                <span>OUR MISSION</span>
                <h3>Bring useful context together.</h3>
                <p>Connect market views, portfolio tracking, and analysis so investors can explore information in one place.</p>
              </article>
              <article className="landing-purpose-card">
                <span>WHY EQUINEX</span>
                <h3>Less friction in market research.</h3>
                <p>Markets move quickly; Equinex aims to make relevant views and tools easier to navigate without replacing independent judgment.</p>
              </article>
            </div>

            <div className="landing-about-details">
              <div className="landing-about-detail">
                <h3>Platform features</h3>
                <ul>
                  {platformFeatures.map((feature) => <li key={feature}>{feature}</li>)}
                </ul>
              </div>
            </div>

            <div className="landing-future-goals">
              <span>FUTURE GOALS</span>
              <p>
                Development goals include connecting production market-data
                providers, expanding portfolio and analytical tools, and continuing
                to improve accessibility, responsiveness, and reliability.
              </p>
            </div>
          </section>

          <section className="landing-collaborators-section landing-reveal" id="collaboration" aria-labelledby="landing-collaboration-title">
            <div className="landing-section-heading">
              <span className="landing-section-eyebrow">THE PEOPLE BUILDING EQUINEX</span>
              <h2 className="landing-section-title" id="landing-collaboration-title">Collaboration</h2>
              <p>
                Names, photographs, roles, and contributions have not been verified
                in the project materials. These editable profile slots are placeholders,
                not a claim about the team roster.
              </p>
            </div>

            <div className="landing-collaborator-grid">
              {collaboratorProfiles.map((number) => (
                <article
                  className="landing-collaborator-card"
                  key={number}
                  onMouseEnter={(event) => animateCollaboratorCard(event, true)}
                  onMouseLeave={(event) => animateCollaboratorCard(event, false)}
                >
                  <div className="landing-collaborator-avatar" role="img" aria-label="Approved team member photo placeholder">
                    <span>PHOTO</span>
                    <small>ADD APPROVED IMAGE</small>
                  </div>
                  <div className="landing-collaborator-copy">
                    <span>TEAM MEMBER PROFILE {number}</span>
                    <h3>[Name — add verified details]</h3>
                    <p className="landing-collaborator-role">[Role — confirm with team member]</p>
                    <dl>
                      <div>
                        <dt>Role &amp; responsibilities</dt>
                        <dd>[Add verified responsibilities]</dd>
                      </div>
                      <div>
                        <dt>Contribution</dt>
                        <dd>[Add verified project contributions]</dd>
                      </div>
                      <div>
                        <dt>Introduction</dt>
                        <dd>[Add a short, approved introduction]</dd>
                      </div>
                    </dl>
                  </div>
                </article>
              ))}
            </div>

            <div className="landing-collaboration-approach">
              <article>
                <span>HOW WE WORK</span>
                <h3>Building Equinex together</h3>
                <p>
                  [Add approved details about how the team coordinates, reviews work
                  and shares responsibilities.]
                </p>
              </article>
              <article>
                <span>SHARED VISION</span>
                <h3>Make market information easier to explore.</h3>
                <p>
                  This product direction reflects Equinex’s project goals, not an
                  attributed statement from an individual team member.
                </p>
              </article>
            </div>
          </section>
        </main>

        <footer className="landing-footer">
          <span>© {new Date().getFullYear()} Equinex</span>
          <span>Built for a clearer view of the markets.</span>
        </footer>
      </div>
    </div>
  );
}

export default Login;
