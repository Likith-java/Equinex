import { useEffect } from "react";
import { useLocation } from "react-router-dom";

// Text shown in the browser tab for each page.
const TITLES = {
  "/": "Login",
  "/login": "Login",
  "/about": "About",
  "/collaboration": "Collaboration",
  "/collaborators": "Collaboration",
  "/more": "More | Equinex",
  "/signup": "Sign up",
  "/dashboard": "Dashboard",
  "/markets": "Markets",
  "/portfolio": "Portfolio",
  "/ai-analyzer": "AI Analyzer",
  "/profile": "Profile",
  "/settings": "Settings",
  "/history": "History",
  "/notifications": "Notifications",
  "/market-calendar": "Market Events",
  "/market-calendar/full": "Market Calendar",
  "/stock-change-intelligence": "Stock Change Intelligence",
};

function getTitle(pathname) {
  if (pathname.startsWith("/stock/")) {
    return decodeURIComponent(pathname.replace("/stock/", ""));
  }
  if (pathname.startsWith("/index/")) {
    return decodeURIComponent(pathname.replace("/index/", ""));
  }
  return TITLES[pathname];
}

function PageTitle() {
  const { pathname } = useLocation();

  useEffect(() => {
    document.title = getTitle(pathname) || "Equinex";
  }, [pathname]);

  return null;
}

export default PageTitle;
