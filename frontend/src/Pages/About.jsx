import { useRef } from "react";
import { Link } from "react-router-dom";
import { useReducedMotion } from "framer-motion";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Logo from "../Components/Logo";
import EquinexAnimatedBackground from "../Components/EquinexAnimatedBackground";
import PublicHeader from "../Components/PublicHeader";
import "./About.css";

gsap.registerPlugin(useGSAP, ScrollTrigger);

function About() {
  const pageRef = useRef(null);
  const reduceMotion = useReducedMotion();

  useGSAP(() => {
    if (reduceMotion || !pageRef.current) return;

    const entrance = gsap.timeline({ defaults: { ease: "power3.out" } });
    entrance
      .fromTo(".about-eyebrow", { opacity: 0.8, y: 12 }, { opacity: 1, y: 0, duration: 0.45 })
      .fromTo(
        ".about-hero-title",
        { opacity: 0.8, y: 22 },
        { opacity: 1, y: 0, duration: 0.68 },
        "-=0.16"
      )
      .fromTo(
        ".about-hero-lede",
        { opacity: 0.8, y: 14 },
        { opacity: 1, y: 0, duration: 0.48 },
        "-=0.24"
      )
      .fromTo(
        ".about-hero-links > *",
        { opacity: 0.8, y: 10 },
        { opacity: 1, y: 0, duration: 0.38, stagger: 0.1 },
        "-=0.2"
      );

    gsap.utils.toArray(".about-reveal").forEach((element) => {
      gsap.fromTo(
        element,
        { opacity: 0.8, y: 22 },
        {
          opacity: 1,
          y: 0,
          duration: 0.65,
          ease: "power2.out",
          scrollTrigger: {
            trigger: element,
            start: "top 86%",
            toggleActions: "play none none reverse",
          },
        }
      );
    });
  }, { scope: pageRef, dependencies: [reduceMotion], revertOnUpdate: true });

  return (
    <div className="about-page" ref={pageRef}>
      <EquinexAnimatedBackground />
      <PublicHeader />

      <main>
        <section className="about-hero" aria-labelledby="about-title">
          <div className="about-hero-content">
            <span className="about-eyebrow">
              <span aria-hidden="true" />
              ABOUT
            </span>
            <h1 className="about-hero-title" id="about-title">
              A clearer view
              <br />
              of the <span>markets.</span>
            </h1>
            <p className="about-hero-lede">
              Equinex brings market information, portfolio tools, and analytical
              context together in one considered experience.
            </p>
            <div className="about-hero-links">
              <a className="about-primary-link" href="#mission">
                Discover our approach <span aria-hidden="true">↓</span>
              </a>
              <span className="about-hero-note">
                Thoughtful tools. More informed decisions.
              </span>
            </div>
          </div>
          <div className="about-hero-caption" aria-hidden="true">
            <span>MARKETS, CONNECTED</span>
            <span className="about-caption-line" />
            <span>01 / EQUINEX</span>
          </div>
        </section>

        <section className="about-intro about-reveal" id="mission">
          <div className="about-section-index">01 <span>OUR PURPOSE</span></div>
          <div className="about-intro-copy">
            <h2>Make market information easier to navigate.</h2>
            <p>
              Markets move quickly. Equinex is designed to bring useful
              information into focus, with clear views of stocks and indices,
              tools to follow a portfolio, and context to support independent
              research.
            </p>
          </div>
        </section>

        <section className="about-pillars" aria-label="Equinex mission and vision">
          <article className="about-pillar about-reveal">
            <span className="about-pillar-mark" aria-hidden="true">
              <svg viewBox="0 0 32 32">
                <path d="M5 23 12 16l5 4 10-12" />
                <path d="M20 8h7v7" />
                <circle cx="7" cy="24" r="2" />
              </svg>
            </span>
            <span className="about-pillar-label">OUR MISSION</span>
            <h3>Clarity in every market view.</h3>
            <p>
              Bring market views, portfolio tracking, and analytical tools
              together so investors can explore information with greater
              context.
            </p>
          </article>
          <article className="about-pillar about-pillar-accent about-reveal">
            <span className="about-pillar-mark" aria-hidden="true">
              <svg viewBox="0 0 32 32">
                <circle cx="16" cy="16" r="11" />
                <circle cx="16" cy="16" r="5" />
                <path d="M16 1v5M31 16h-5M16 31v-5M1 16h5" />
              </svg>
            </span>
            <span className="about-pillar-label">OUR VISION</span>
            <h3>A more informed point of view.</h3>
            <p>
              Make thoughtful market exploration more accessible through clear
              information and approachable investing tools.
            </p>
          </article>
        </section>

        <section className="about-company about-reveal" id="company">
          <div className="about-company-heading">
            <div className="about-section-index">02 <span>THE COMPANY</span></div>
            <h2>One workspace.<br /><span>More perspective.</span></h2>
          </div>
          <div className="about-company-copy">
            <p>
              Equinex is a markets workspace for exploring stock and index
              views, reviewing price charts, keeping track of a portfolio, and
              following market events. Its analytical features are designed to
              add context—not replace your own research or judgment.
            </p>
            <p className="about-data-disclosure">
              Market data availability depends on the configured provider.
              Demonstration data is identified in the product.
            </p>
            <Link to="/signup" className="about-company-link">
              Explore Equinex <span aria-hidden="true">↗</span>
            </Link>
          </div>
        </section>

        <section className="about-feature-strip about-reveal" aria-label="Equinex tools">
          <div><span>01</span><strong>Market views</strong><small>Stocks &amp; indices</small></div>
          <div><span>02</span><strong>Personal tools</strong><small>Portfolio &amp; watchlist</small></div>
          <div><span>03</span><strong>Market context</strong><small>Charts, events &amp; analysis</small></div>
        </section>

        <section className="about-details about-reveal" id="features">
          <div className="about-section-heading">
            <div className="about-section-index">03 <span>PLATFORM FEATURES</span></div>
            <h2>Useful tools for a more complete market view.</h2>
            <p>Explore the capabilities available in the Equinex platform.</p>
          </div>
          <div className="about-detail-grid">
            <article><span>01 / EXPLORE</span><h3>Markets &amp; indices</h3><p>Browse Indian equities and major indices, with stock details and interactive charts.</p></article>
            <article><span>02 / UNDERSTAND</span><h3>AI Analyzer</h3><p>Connect an analysis service to review trend, confidence and risk signals alongside market context.</p></article>
            <article><span>03 / TRACK</span><h3>Portfolio &amp; history</h3><p>Record holdings and trades in your MongoDB-backed portfolio, then follow their live value when quotes are available.</p></article>
            <article><span>04 / FOLLOW</span><h3>Market context</h3><p>Keep up with calendar events, market news and changes since a previous stock visit.</p></article>
          </div>
          <p className="about-data-disclosure">
            Market quotes use the IndianAPI provider when configured. AI analysis, news, and calendar event providers are not currently connected. Equinex is for informational use and is not financial advice.
          </p>
        </section>

        <section className="about-details about-work-section about-reveal" id="equinex-work" aria-labelledby="equinex-work-title">
          <div className="about-section-heading">
            <div className="about-section-index">04 <span>CURRENT PLATFORM</span></div>
            <h2 id="equinex-work-title">Equinex Work</h2>
            <p>
              Explore the tools available in Equinex. Market quotes are supplied
              by IndianAPI when configured; unavailable data is shown clearly.
            </p>
          </div>
          <div className="about-detail-grid about-work-grid">
            <article>
              <div className="about-work-card-top">
                <span className="about-work-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24"><path d="M3 20h18M5 16l5-5 4 3 6-8" /><path d="M16 6h4v4" /></svg>
                </span>
                <span className="about-work-label">01 / STOCK MARKET OVERVIEW</span>
              </div>
              <h3>Explore stocks and indices</h3>
              <p>
                Browse supported Indian indices and stock pages with available
                quote, daily movement, and chart views. Values come from the
                IndianAPI through the backend. No sample prices are
                substituted when live quote data is unavailable.
              </p>
            </article>
            <article>
              <div className="about-work-card-top">
                <span className="about-work-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3" /><circle cx="5" cy="5" r="1.5" /><circle cx="19" cy="5" r="1.5" /><circle cx="5" cy="19" r="1.5" /><circle cx="19" cy="19" r="1.5" /><path d="m7 7 3 3m7-3-3 3m-7 7 3-3m7 3-3-3" /></svg>
                </span>
                <span className="about-work-label">02 / AI STOCK ANALYSIS</span>
              </div>
              <h3>Review analysis results</h3>
              <p>
                For supported symbols, the analyzer presents trend, confidence,
                risk, and insight fields returned by its analysis service.
                The AI analysis service is not currently configured, so Equinex
                reports analysis as unavailable.
              </p>
            </article>
            <article>
              <div className="about-work-card-top">
                <span className="about-work-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24"><path d="M4 20V9m5 11V5m5 15v-8m5 8V7M2 20h20" /><path d="M2 7h4m1-4h4m4 7h4m1-5h4" /></svg>
                </span>
                <span className="about-work-label">03 / TECHNICAL ANALYSIS</span>
              </div>
              <h3>Inspect charts and indicators</h3>
              <p>
                With valid historical OHLC candles, the stock detail view can
                show candlestick pattern detections, RSI, MACD, SMA/EMA moving
                averages, Bollinger Bands, and interactive chart overlays. If
                OHLC history is unavailable, the indicator panel withholds results.
              </p>
            </article>
            <article>
              <div className="about-work-card-top">
                <span className="about-work-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" /><path d="M9 8h6" /></svg>
                </span>
                <span className="about-work-label">04 / WATCHLIST</span>
              </div>
              <h3>Keep selected stocks close</h3>
              <p>
                Save and remove symbols in a personal watchlist, then return to
                them from the dashboard for available quote and movement
                information. Watchlist entries are stored in the browser.
              </p>
            </article>
            <article>
              <div className="about-work-card-top">
                <span className="about-work-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="14" rx="2" /><path d="M8 6V4h8v2m-13 5h18m-12 0v2h6v-2" /></svg>
                </span>
                <span className="about-work-label">05 / PORTFOLIO MANAGEMENT</span>
              </div>
              <h3>Track manually entered holdings</h3>
              <p>
                Add or remove holdings and review invested amount, current
                value, returns, and profit or loss calculated from available
                quote data. This is portfolio tracking; the app does not place
                trades or connect to a brokerage account.
              </p>
            </article>
            <article>
              <div className="about-work-card-top">
                <span className="about-work-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24"><path d="M4 4h16v16H4zM8 8h8M8 12h8m-8 4h5" /><path d="M7 2v4m10-4v4" /></svg>
                </span>
                <span className="about-work-label">06 / MARKET NEWS &amp; INSIGHTS</span>
              </div>
              <h3>Browse news and market events</h3>
              <p>
                Review the market-news feed and calendar items supplied by the
                configured news and events endpoints. Those providers are not
                currently connected, so no sample headlines or events are shown.
              </p>
            </article>
          </div>
        </section>

        <section className="about-details about-contact about-reveal" id="contact-us">
          <div className="about-section-heading">
            <div className="about-section-index">05 <span>CONTACT</span></div>
            <h2>Let’s talk about Equinex.</h2>
            <p>Official contact details have not been provided in this project yet.</p>
          </div>
          <div className="about-placeholder-note">
            <span>EDITABLE PLACEHOLDER</span>
            <p>Add the team’s approved email address or contact channel here before publishing.</p>
          </div>
        </section>

        <section className="about-details about-faqs about-reveal" id="faqs">
          <div className="about-section-heading">
            <div className="about-section-index">06 <span>FAQS</span></div>
            <h2>A few things to know.</h2>
          </div>
          <div className="about-faq-list">
            <details><summary>Is Equinex showing live market data?</summary><p>Equinex requests market data from IndianAPI when the backend key is configured. The provider documentation does not establish a subscription’s real-time entitlement, so Equinex does not label its quotes live. If no quote is available, the app shows that clearly.</p></details>
            <details><summary>Is Equinex financial advice?</summary><p>No. Its analytical features are for exploration and context only. They do not replace independent research or professional advice.</p></details>
            <details><summary>Can Equinex connect to a backend?</summary><p>Yes. The Express backend connects IndianAPI market data to the dashboard and stores authenticated portfolio holdings and transactions in MongoDB.</p></details>
          </div>
        </section>
      </main>

      <footer className="about-footer">
        <Link className="about-footer-brand" to="/" aria-label="Equinex home">
          <Logo size="small" />
        </Link>
        <span>Built for a clearer view of the markets.</span>
        <Link to="/signup">Get started <span aria-hidden="true">↗</span></Link>
      </footer>
    </div>
  );
}

export default About;
