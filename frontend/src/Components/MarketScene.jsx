import { lazy, Suspense, useEffect, useState } from "react";
import "./MarketScene.css";

const MarketSceneCanvas = lazy(() => import("./MarketSceneCanvas.jsx"));

export default function MarketScene({ mode = "market", analysisStage = -1 }) {
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
  const [pageVisible, setPageVisible] = useState(
    () => typeof document === "undefined" || !document.hidden
  );

  useEffect(() => {
    const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updateMotion = () => setReducedMotion(motionPreference.matches);
    const updateVisibility = () => setPageVisible(!document.hidden);
    motionPreference.addEventListener("change", updateMotion);
    document.addEventListener("visibilitychange", updateVisibility);
    return () => {
      motionPreference.removeEventListener("change", updateMotion);
      document.removeEventListener("visibilitychange", updateVisibility);
    };
  }, []);

  return (
    <div
      className={`market-scene ${mode === "ai" ? "market-scene-ai" : ""} ${mode === "auth" ? "market-scene-auth" : ""}`}
      aria-hidden="true"
    >
      {reducedMotion || !pageVisible ? (
        <div className="market-scene-fallback" />
      ) : (
        <Suspense fallback={<div className="market-scene-fallback" />}>
          <MarketSceneCanvas mode={mode} analysisStage={analysisStage} />
        </Suspense>
      )}
    </div>
  );
}
