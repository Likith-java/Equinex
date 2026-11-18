import { useEffect } from "react";
import { useLocation } from "react-router-dom";

// The app scrolls inside .app-layout-content (not the window), so reset both.
function ScrollToTop() {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    window.history.scrollRestoration = "manual";

    const reset = () => {
      if (hash) {
        const sectionId = hash.slice(1);
        const targetId = sectionId === "collaborators" ? "collaboration" : sectionId;
        const target =
          document.getElementById(sectionId) ||
          document.getElementById(targetId);
        if (
          target &&
          document.querySelector(".login-page") &&
          ["login", "about", "collaboration"].includes(targetId)
        ) {
          return;
        }
        if (target) {
          target.scrollIntoView();
          return;
        }
      }
      window.scrollTo(0, 0);
      document.querySelector(".app-layout-content")?.scrollTo(0, 0);
    };

    reset();
    const frame = requestAnimationFrame(reset);

    return () => cancelAnimationFrame(frame);
  }, [pathname, hash]);

  return null;
}

export default ScrollToTop;
