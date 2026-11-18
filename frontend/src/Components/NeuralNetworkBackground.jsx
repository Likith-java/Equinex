import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import "./NeuralNetworkBackground.css";

const MarketSceneCanvas = lazy(() => import("./MarketSceneCanvas.jsx"));

gsap.registerPlugin(useGSAP);

function NetworkFallback() {
  return (
    <svg
      className="neural-network-fallback"
      viewBox="0 0 600 260"
      fill="none"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <g stroke="#398bff" strokeOpacity=".3" strokeWidth="1">
        <path d="M75 48 235 38M75 48 235 95M75 48 235 150M75 48 235 208" />
        <path d="M75 130 235 38M75 130 235 95M75 130 235 150M75 130 235 208" />
        <path d="M75 212 235 38M75 212 235 95M75 212 235 150M75 212 235 208" />
        <path d="M235 38 425 55M235 38 425 130M235 95 425 55M235 95 425 130" />
        <path d="M235 150 425 130M235 150 425 205M235 208 425 130M235 208 425 205" />
      </g>
      <g fill="#07111f" stroke="#398bff" strokeWidth="2">
        <circle cx="75" cy="48" r="7" />
        <circle cx="75" cy="130" r="7" />
        <circle cx="75" cy="212" r="7" />
        <circle cx="235" cy="38" r="7" />
        <circle cx="235" cy="95" r="7" />
        <circle cx="235" cy="150" r="7" />
        <circle cx="235" cy="208" r="7" />
        <circle cx="425" cy="55" r="7" />
        <circle cx="425" cy="130" r="7" />
        <circle cx="425" cy="205" r="7" />
      </g>
      <g fill="#d9fbff" stroke="#00d4ff" strokeWidth="2">
        <circle cx="235" cy="95" r="5" />
        <circle cx="425" cy="130" r="5" />
      </g>
    </svg>
  );
}

function NeuralNetworkBackground({ analysisStage = -1 }) {
  const backgroundRef = useRef(null);
  const reduceMotion = useReducedMotion();
  const [pageVisible, setPageVisible] = useState(
    () => typeof document === "undefined" || !document.hidden
  );

  useEffect(() => {
    const updateVisibility = () => setPageVisible(!document.hidden);
    document.addEventListener("visibilitychange", updateVisibility);
    return () => document.removeEventListener("visibilitychange", updateVisibility);
  }, []);

  useGSAP(() => {
    if (reduceMotion || !backgroundRef.current) return;
    gsap.fromTo(
      backgroundRef.current,
      { opacity: 0.8 },
      { opacity: 1, duration: 0.9, ease: "power2.out" }
    );
  }, { scope: backgroundRef, dependencies: [reduceMotion], revertOnUpdate: true });

  const animate = !reduceMotion && pageVisible;

  return (
    <div
      className="neural-network-background"
      ref={backgroundRef}
      aria-hidden="true"
    >
      {animate ? (
        <Suspense fallback={<NetworkFallback />}>
          <div className="neural-network-scene">
            <MarketSceneCanvas mode="ai" analysisStage={analysisStage} />
          </div>
        </Suspense>
      ) : (
        <NetworkFallback />
      )}
      <div className="neural-network-overlay" />
    </div>
  );
}

export default NeuralNetworkBackground;
