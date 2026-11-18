import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useReducedMotion } from "framer-motion";
import gsap from "gsap";
import Logo from "./Logo";
import "./PublicHeader.css";

function PublicHeader() {
  const { pathname, hash } = useLocation();
  const headerRef = useRef(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const reduceMotion = useReducedMotion();
  const section = hash.slice(1);
  const isLandingRoute = pathname === "/" || pathname === "/login";
  const aboutActive = (isLandingRoute && section === "about") || pathname === "/about";
  const collaborationActive =
    (isLandingRoute && section === "collaboration") ||
    pathname === "/collaboration" ||
    pathname === "/collaborators";
  const moreActive = pathname === "/more";

  useEffect(() => {
    if (!mobileOpen) return undefined;

    const closeOnOutsideClick = (event) => {
      if (!headerRef.current?.contains(event.target)) {
        setMobileOpen(false);
      }
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") {
        setMobileOpen(false);
      }
    };

    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [mobileOpen]);

  const closeMenu = () => setMobileOpen(false);

  const animateHover = (event, hovered) => {
    gsap.to(event.currentTarget, {
      filter: hovered ? "brightness(1.12)" : "brightness(1)",
      duration: reduceMotion ? 0 : 0.18,
      ease: "power2.out",
      overwrite: "auto",
    });
  };

  const animateCtaHover = (event, hovered) => {
    gsap.to(event.currentTarget, {
      boxShadow: hovered
        ? "0 9px 26px rgba(37, 99, 235, 0.32), 0 0 18px rgba(57, 139, 255, 0.18)"
        : "0 7px 22px rgba(37, 99, 235, 0.18)",
      duration: reduceMotion ? 0 : 0.18,
      ease: "power2.out",
      overwrite: "auto",
    });
  };

  return (
    <header className="public-header" ref={headerRef}>
      <div className="public-header-inner">
        <Link className="public-brand" to="/" aria-label="Equinex home" onClick={closeMenu}>
          <Logo size="small" />
        </Link>

        <button
          className="public-menu-toggle"
          type="button"
          aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
          aria-expanded={mobileOpen}
          aria-controls="public-navigation-panel"
          onClick={() => setMobileOpen((open) => !open)}
        >
          <span />
          <span />
          <span />
        </button>

        <div
          className={`public-navigation-panel${mobileOpen ? " is-open" : ""}`}
          id="public-navigation-panel"
        >
          <nav className="public-navigation" aria-label="Main navigation">
            <Link
              className={`public-nav-link${aboutActive ? " is-active" : ""}`}
              to="/login#about"
              onClick={closeMenu}
              onMouseEnter={(event) => animateHover(event, true)}
              onMouseLeave={(event) => animateHover(event, false)}
            >
              About
            </Link>
            <Link
              className={`public-nav-link${collaborationActive ? " is-active" : ""}`}
              to="/login#collaboration"
              onClick={closeMenu}
              onMouseEnter={(event) => animateHover(event, true)}
              onMouseLeave={(event) => animateHover(event, false)}
            >
              Collaboration
            </Link>
            <Link
              className={`public-nav-link${moreActive ? " is-active" : ""}`}
              to="/more"
              onClick={closeMenu}
              onMouseEnter={(event) => animateHover(event, true)}
              onMouseLeave={(event) => animateHover(event, false)}
            >
              More
            </Link>
          </nav>
          <div className="public-navigation-actions">
            <Link className="public-login-link" to="/login#login" onClick={closeMenu}>
              Login
            </Link>
            <Link
              className="public-create-account"
              to="/signup"
              onClick={closeMenu}
              onMouseEnter={(event) => animateCtaHover(event, true)}
              onMouseLeave={(event) => animateCtaHover(event, false)}
            >
              Create Account
            </Link>
          </div>
        </div>
      </div>
    </header>
  );
}

export default PublicHeader;
