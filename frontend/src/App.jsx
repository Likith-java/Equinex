import { lazy, Suspense } from "react";
import ScrollToTop from "./Components/ScrollToTop";
import PageTitle from "./Components/PageTitle";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import Login from "./Pages/Login";
import Signup from "./Pages/Signup";
import Dashboard from "./Pages/Dashboard";
import Markets from "./Pages/Markets";
import StockDetails from "./Pages/StockDetails";
import Portfolio from "./Pages/Portfolio";
import AIAnalyzer from "./Pages/AIAnalyzer";
import Profile from "./Pages/Profile";
import Settings from "./Pages/Settings";
import MarketCalendar from "./Pages/MarketCalendar";
import MarketEvents from "./Pages/MarketEvents";
import History from "./Pages/History";
import AppLayout from "./Components/AppLayout";
import IndexDetails from "./Pages/IndexDetails";
import Notifications from "./Pages/Notifications";
import StockChangeIntelligence from "./Pages/StockChangeIntelligence";
import { MarketDataProvider } from "./Components/MarketDataProvider";

const About = lazy(() => import("./Pages/About.jsx"));
const Collaboration = lazy(() => import("./Pages/Collaborators.jsx"));
const More = lazy(() => import("./Pages/More.jsx"));

function App() {
  return (
    <BrowserRouter>
      <MarketDataProvider>
        <ScrollToTop />
        <PageTitle />
        <Routes>
          <Route path="/" element={<Login />} />
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/about" element={<Suspense fallback={null}><About /></Suspense>} />
          <Route path="/collaboration" element={<Suspense fallback={null}><Collaboration /></Suspense>} />
          <Route path="/collaborators" element={<Navigate to="/collaboration" replace />} />
          <Route path="/more" element={<Suspense fallback={null}><More /></Suspense>} />
          <Route element={<AppLayout />}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/markets" element={<Markets />} />
            <Route path="/stock/:stockName" element={<StockDetails />} />
            <Route path="/portfolio" element={<Portfolio />} />
            <Route path="/ai-analyzer" element={<AIAnalyzer />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/history" element={<History />} />
            <Route path="/market-calendar" element={<MarketEvents />} />
            <Route path="/market-calendar/full" element={<MarketCalendar />} />
            <Route path="/index/:indexName" element={<IndexDetails />} />
            <Route path="/notifications" element={<Notifications />} />
            <Route
              path="/stock-change-intelligence"
              element={<StockChangeIntelligence />}
            />
            <Route
              path="/dashboard/market-calendar"
              element={<Navigate to="/market-calendar" replace />}
            />
          </Route>

          {/* Redirect unknown URLs to the dashboard */}
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </MarketDataProvider>
    </BrowserRouter>
  );
}

export default App;
