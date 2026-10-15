import { useEffect } from "react";
import { useLocation } from "react-router-dom";

// The app scrolls inside .app-layout-content (not the window), so reset both.
function ScrollToTop() {
  const { pathname } = useLocation();

  useEffect(() => {
    window.history.scrollRestoration = "manual";

    const reset = () => {
      window.scrollTo(0, 0);
      document.querySelector(".app-layout-content")?.scrollTo(0, 0);
    };

    reset();
    const frame = requestAnimationFrame(reset);

    return () => cancelAnimationFrame(frame);
  }, [pathname]);

  return null;
}

export default ScrollToTop;
