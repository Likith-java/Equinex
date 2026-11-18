import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { useReducedMotion } from "framer-motion";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import PublicHeader from "../Components/PublicHeader";
import EquinexAnimatedBackground from "../Components/EquinexAnimatedBackground";
import "./More.css";

gsap.registerPlugin(useGSAP, ScrollTrigger);

const features = [
  {
    number: "01",
    title: "Markets & indices",
    description: "Explore Indian equities and indices with stock details and market views.",
  },
  {
    number: "02",
    title: "Charts & analysis",
    description: "Review interactive charts and analytical context as part of your own research.",
  },
  {
    number: "03",
    title: "Portfolio tools",
    description: "Keep track of portfolio positions and watchlist items in one workspace.",
  },
  {
    number: "04",
    title: "Market context",
    description: "Follow market events and changes with the information available from the configured services.",
  },
];

const futureGoals = [
  {
    number: "01",
    icon: "M12 3v3m0 12v3M3 12h3m12 0h3M5.64 5.64l2.12 2.12m8.48 8.48 2.12 2.12m0-12.72-2.12 2.12m-8.48 8.48-2.12 2.12M9 12h6m-3-3v6",
    title: "Advanced AI Stock Analysis",
    description: "Improve AI-based analysis and make its reasoning and limitations easier to understand.",
    items: [
      "Interpret technical indicators and detect candlestick patterns.",
      "Generate clear, understandable market insights.",
      "Improve analysis accuracy and transparency.",
    ],
  },
  {
    number: "02",
    icon: "M3 12h4l2-6 4 12 2-6h6",
    title: "Real-Time Market Intelligence",
    description: "Strengthen data integrations and market monitoring for more timely context.",
    items: [
      "Improve live index and stock updates.",
      "Add market news and financial insights.",
      "Improve watchlist monitoring.",
    ],
  },
  {
    number: "03",
    icon: "M4 19V5m0 14h16m-13-4 4-5 3 3 5-7",
    title: "Advanced Technical Analysis",
    description: "Expand the analytical tools available for exploring market history and price behavior.",
    items: [
      "RSI, MACD, moving averages and Bollinger Bands.",
      "Candlestick pattern recognition and interactive charts.",
      "Historical market trend analysis.",
    ],
  },
  {
    number: "04",
    icon: "M4 7h16v13H4zM9 7V5h6v2M4 12h16",
    title: "Portfolio Management",
    description: "Develop clearer portfolio tracking and performance context.",
    items: [
      "Improve portfolio and investment performance tracking.",
      "Track profit and loss.",
      "Add portfolio insights and risk observations.",
    ],
  },
  {
    number: "05",
    icon: "M5 3l14 11-7 1-3 6z",
    title: "User Experience",
    description: "Make the platform more responsive, accessible and intuitive across devices.",
    items: [
      "Improve dashboard responsiveness and mobile compatibility.",
      "Add interactive charts and visualizations.",
      "Improve accessibility and trading-interface clarity.",
    ],
  },
  {
    number: "06",
    icon: "M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18ZM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18",
    title: "Platform Expansion",
    description: "Explore new ways to make Equinex more useful while strengthening its foundations.",
    items: [
      "Explore additional financial-market coverage and personalization.",
      "Add more advanced analytical features.",
      "Strengthen platform reliability and security.",
    ],
  },
];

const questions = [
  {
    question: "Does Equinex always display live market data?",
    answer: "Availability depends on the configured market-data service. If live quotes are unavailable, the Login page shows that state rather than inventing prices.",
  },
  {
    question: "Is Equinex financial advice?",
    answer: "No. Equinex is a market exploration and analytics project. Its tools do not replace independent research or professional advice.",
  },
  {
    question: "How do current features differ from future goals?",
    answer: "Current features are described separately from the planned goals on this page. Future goals are aspirations and are not yet available platform capabilities.",
  },
];

function More() {
  const pageRef = useRef(null);
  const reduceMotion = useReducedMotion();

  useGSAP(() => {
    if (reduceMotion || !pageRef.current) return undefined;

    gsap.utils.toArray(".more-reveal").forEach((element) => {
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

    gsap.fromTo(
      ".more-goal-card",
      { opacity: 0.8, y: 16 },
      {
        opacity: 1,
        y: 0,
        duration: 0.52,
        stagger: 0.08,
        ease: "power2.out",
        scrollTrigger: {
          trigger: ".more-goal-grid",
          start: "top 84%",
          toggleActions: "play none none reverse",
        },
      }
    );

  }, { scope: pageRef, dependencies: [reduceMotion], revertOnUpdate: true });

  useEffect(() => {
    if (reduceMotion || !pageRef.current) return undefined;

    const cards = [...pageRef.current.querySelectorAll(".more-feature-card, .more-goal-card")];
    const enter = (event) => {
      gsap.to(event.currentTarget, {
        y: -4,
        borderColor: "rgba(57, 139, 255, 0.44)",
        duration: 0.2,
        ease: "power2.out",
        overwrite: "auto",
      });
    };
    const leave = (event) => {
      gsap.to(event.currentTarget, {
        y: 0,
        borderColor: "rgba(148, 163, 184, 0.14)",
        duration: 0.2,
        ease: "power2.out",
        overwrite: "auto",
      });
    };

    cards.forEach((card) => {
      card.addEventListener("mouseenter", enter);
      card.addEventListener("mouseleave", leave);
    });

    return () => {
      cards.forEach((card) => {
        card.removeEventListener("mouseenter", enter);
        card.removeEventListener("mouseleave", leave);
      });
      gsap.killTweensOf(cards);
    };
  }, [reduceMotion]);

  return (
    <div className="more-page" ref={pageRef}>
      <EquinexAnimatedBackground />
      <PublicHeader />
      <main>
        <section className="more-hero" aria-labelledby="more-title">
          <div className="more-hero-copy">
            <span className="more-eyebrow">EQUINEX / MORE</span>
            <h1 id="more-title">More to explore<span>.</span></h1>
            <p>
              A closer look at Equinex features, future development goals, and a few
              practical details about the platform.
            </p>
            <a className="more-hero-link" href="#features">
              Explore platform features <span aria-hidden="true">↓</span>
            </a>
          </div>
        </section>

        <section className="more-section more-reveal" id="features" aria-labelledby="more-features-title">
          <div className="more-section-heading">
            <span>01 / FEATURES</span>
            <h2 id="more-features-title">Tools for a wider market view.</h2>
            <p>Explore the capabilities represented in the current Equinex project.</p>
          </div>
          <div className="more-feature-grid">
            {features.map((feature) => (
              <article className="more-feature-card" key={feature.number}>
                <span>{feature.number}</span>
                <h3>{feature.title}</h3>
                <p>{feature.description}</p>
              </article>
            ))}
          </div>
          <p className="more-disclaimer">
            Feature availability and market data depend on the configured services.
            Equinex is not financial advice.
          </p>
        </section>

        <section className="more-section more-goals-section more-reveal" id="future-goals" aria-labelledby="more-goals-title">
          <div className="more-section-heading">
            <span>02 / FUTURE GOALS</span>
            <h2 id="more-goals-title">Future Goals</h2>
            <p>
              A thoughtful roadmap for Equinex. These are planned development goals,
              not features currently available.
            </p>
          </div>
          <div className="more-goal-grid">
            {futureGoals.map((goal) => (
              <article className="more-goal-card" key={goal.number}>
                <div className="more-goal-card-heading">
                  <span className="more-goal-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                      <path d={goal.icon} />
                    </svg>
                  </span>
                  <span className="more-goal-number">{goal.number} / PLANNED</span>
                </div>
                <h3>{goal.title}</h3>
                <p>{goal.description}</p>
                <ul>
                  {goal.items.map((item) => <li key={item}>{item}</li>)}
                </ul>
              </article>
            ))}
          </div>
        </section>

        <section className="more-contact-section more-reveal" id="contact-us" aria-labelledby="more-contact-title">
          <div>
            <span>03 / CONTACT</span>
            <h2 id="more-contact-title">Get in touch.</h2>
            <p>Official contact details have not been added to the project yet.</p>
          </div>
          <div className="more-contact-placeholder">
            <span>EDITABLE PLACEHOLDER</span>
            <p>Add the team’s approved email address or contact channel before publishing.</p>
          </div>
        </section>

        <section className="more-section more-faq-section more-reveal" id="faqs" aria-labelledby="more-faq-title">
          <div className="more-section-heading">
            <span>04 / FAQS</span>
            <h2 id="more-faq-title">A few things to know.</h2>
          </div>
          <div className="more-faq-list">
            {questions.map(({ question, answer }) => (
              <details key={question}>
                <summary>{question}</summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>
      </main>
      <footer className="more-footer">
        <span>Equinex</span>
        <Link to="/login#about">About <span aria-hidden="true">↗</span></Link>
        <Link to="/login#collaboration">Collaboration <span aria-hidden="true">↗</span></Link>
      </footer>
    </div>
  );
}

export default More;
