import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useLoader } from "@react-three/fiber";
import { Line, OrbitControls } from "@react-three/drei";
import gsap from "gsap";
import * as THREE from "three";
import useAsyncData from "../hooks/useAsyncData";
import { getGlobalMarkets } from "../services/marketApi";
import "./GlobalMarketsGlobe.css";

const EARTH_TEXTURE = "/textures/earth-atmos-2048.jpg";
const EARTH_RADIUS = 1;
const INITIAL_CAMERA_POSITION = [0, 0, 3.35];

const MARKETS = [
  { id: "mumbai", city: "Mumbai", exchange: "NSE · BSE", country: "India", coordinates: [19.076, 72.8777] },
  { id: "london", city: "London", exchange: "London Stock Exchange", country: "United Kingdom", coordinates: [51.5072, -0.1276] },
  { id: "new-york", city: "New York", exchange: "NYSE · Nasdaq", country: "United States", coordinates: [40.7128, -74.006] },
  { id: "tokyo", city: "Tokyo", exchange: "Tokyo Stock Exchange", country: "Japan", coordinates: [35.6762, 139.6503] },
  { id: "singapore", city: "Singapore", exchange: "Singapore Exchange", country: "Singapore", coordinates: [1.3521, 103.8198] },
  { id: "hong-kong", city: "Hong Kong", exchange: "Hong Kong Exchanges", country: "Hong Kong", coordinates: [22.3193, 114.1694] },
];

const CONNECTIONS = [
  ["mumbai", "london"],
  ["london", "new-york"],
  ["new-york", "tokyo"],
  ["tokyo", "hong-kong"],
  ["hong-kong", "singapore"],
  ["singapore", "mumbai"],
  ["london", "singapore"],
];

function geographicPosition(coordinates, radius = EARTH_RADIUS) {
  const [latitude, longitude] = coordinates;
  const phi = THREE.MathUtils.degToRad(90 - latitude);
  const theta = THREE.MathUtils.degToRad(longitude + 180);

  return new THREE.Vector3(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta)
  );
}

const CONNECTION_PATHS = CONNECTIONS.map(([startId, endId], index) => ({
  key: `${startId}-${endId}`,
  index,
  start: geographicPosition(MARKETS.find((market) => market.id === startId).coordinates, EARTH_RADIUS + 0.02),
  end: geographicPosition(MARKETS.find((market) => market.id === endId).coordinates, EARTH_RADIUS + 0.02),
}));

function arcPosition(start, end, progress, target = new THREE.Vector3()) {
  return target
    .lerpVectors(start, end, progress)
    .normalize()
    .multiplyScalar(EARTH_RADIUS + 0.025 + Math.sin(progress * Math.PI) * 0.16);
}

function Earth() {
  const sourceTexture = useLoader(THREE.TextureLoader, EARTH_TEXTURE);
  const texture = useMemo(() => {
    const map = sourceTexture.clone();
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    map.needsUpdate = true;
    return map;
  }, [sourceTexture]);

  useEffect(() => () => texture.dispose(), [texture]);

  return (
    <>
      <mesh>
        <sphereGeometry args={[EARTH_RADIUS, 64, 48]} />
        <meshStandardMaterial map={texture} roughness={0.92} metalness={0.02} />
      </mesh>
      <mesh scale={1.025}>
        <sphereGeometry args={[EARTH_RADIUS, 48, 36]} />
        <meshBasicMaterial
          color="#41cfff"
          side={THREE.BackSide}
          transparent
          opacity={0.2}
          depthWrite={false}
        />
      </mesh>
    </>
  );
}

function MarketMarker({ market, selected, hovered, onSelect, onHover, reducedMotion }) {
  const markerRef = useRef(null);
  const position = useMemo(
    () => geographicPosition(market.coordinates, EARTH_RADIUS + 0.018).toArray(),
    [market.coordinates]
  );

  useFrame(({ clock }, delta) => {
    if (!markerRef.current) return;
    const active = selected || hovered;
    const pulse = reducedMotion || !active
      ? 1
      : 1 + (Math.sin(clock.getElapsedTime() * 3.2) + 1) * 0.08;
    const targetScale = (active ? 1.35 : 1) * pulse;
    const scale = markerRef.current.scale.x +
      (targetScale - markerRef.current.scale.x) * Math.min(delta * 12, 1);
    markerRef.current.scale.setScalar(scale);
  });

  return (
    <group
      position={position}
      onPointerOver={(event) => {
        event.stopPropagation();
        onHover(market.id);
      }}
      onPointerOut={() => onHover(null)}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(market.id);
      }}
    >
      <mesh ref={markerRef}>
        <sphereGeometry args={[0.022, 12, 12]} />
        <meshBasicMaterial
          color={selected || hovered ? "#ffffff" : "#53e6ff"}
          toneMapped={false}
        />
      </mesh>
      <mesh scale={selected || hovered ? 2.8 : 2}>
        <sphereGeometry args={[0.022, 10, 10]} />
        <meshBasicMaterial
          color="#00cfff"
          transparent
          opacity={selected || hovered ? 0.25 : 0.12}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

function MarketConnection({ start, end, reducedMotion, index }) {
  const particleRef = useRef(null);
  const positionRef = useRef(new THREE.Vector3());
  const points = useMemo(
    () => Array.from({ length: 34 }, (_, step) => arcPosition(start, end, step / 33)),
    [start, end]
  );

  useFrame(({ clock }) => {
    if (!particleRef.current) return;
    const progress = reducedMotion
      ? 0.5
      : (clock.getElapsedTime() * 0.12 + index * 0.14) % 1;
    particleRef.current.position.copy(arcPosition(start, end, progress, positionRef.current));
  });

  return (
    <>
      <Line points={points} color="#20d9ff" transparent opacity={0.62} lineWidth={1.25} />
      <mesh ref={particleRef}>
        <sphereGeometry args={[0.012, 8, 8]} />
        <meshBasicMaterial color="#b4f7ff" toneMapped={false} />
      </mesh>
    </>
  );
}

function GlobeScene({ selectedId, hoveredId, onSelect, onHover, reducedMotion, controlsRef }) {
  return (
    <>
      <ambientLight intensity={1.15} />
      <directionalLight position={[3, 2, 4]} intensity={1.5} color="#b9eaff" />
      <pointLight position={[-3, -1, 2]} intensity={0.8} color="#00a8ff" />
      <group rotation={[0, -Math.PI / 2, 0]}>
        <Suspense
          fallback={
            <mesh>
              <sphereGeometry args={[EARTH_RADIUS, 32, 24]} />
              <meshStandardMaterial color="#092c49" roughness={0.8} />
            </mesh>
          }
        >
          <Earth />
        </Suspense>
        {CONNECTION_PATHS.map(({ key, start, end, index }) => (
          <MarketConnection
            key={key}
            start={start}
            end={end}
            reducedMotion={reducedMotion}
            index={index}
          />
        ))}
        {MARKETS.map((market) => (
          <MarketMarker
            key={market.id}
            market={market}
            selected={selectedId === market.id}
            hovered={hoveredId === market.id}
            onSelect={onSelect}
            onHover={onHover}
            reducedMotion={reducedMotion}
          />
        ))}
      </group>
      <OrbitControls
        ref={controlsRef}
        enablePan={false}
        enableDamping
        dampingFactor={0.07}
        minDistance={2.25}
        maxDistance={5.5}
        autoRotate={!reducedMotion}
        autoRotateSpeed={0.35}
      />
    </>
  );
}

function formatMarketValue(value) {
  return Number.isFinite(value)
    ? value.toLocaleString(undefined, { maximumFractionDigits: 2 })
    : null;
}

function MarketQuote({ market, quote, loading }) {
  if (loading) {
    return <p className="globe-data-unavailable">Checking available market data…</p>;
  }

  if (!quote || !Number.isFinite(quote.value) || !quote.indexName) {
    return (
      <div className="globe-data-unavailable">
        <strong>Market data unavailable</strong>
        <span>No verified index data is connected for {market.city}.</span>
      </div>
    );
  }

  const sourceUrl = typeof quote.sourceUrl === "string" && /^https?:\/\//i.test(quote.sourceUrl)
    ? quote.sourceUrl
    : null;

  return (
    <div className="globe-quote">
      <span className="globe-quote-label">{quote.indexName}</span>
      <strong>{formatMarketValue(quote.value)}</strong>
      {Number.isFinite(quote.changePercent) && (
        <span className={`globe-quote-change ${quote.changePercent >= 0 ? "positive" : "negative"}`}>
          {quote.changePercent > 0 ? "+" : ""}{quote.changePercent.toFixed(2)}%
        </span>
      )}
      {quote.asOf && <span className="globe-quote-asof">As of {quote.asOf}</span>}
      {sourceUrl && (
        <a href={sourceUrl} target="_blank" rel="noreferrer">
          Data source
        </a>
      )}
    </div>
  );
}

export default function GlobalMarketsGlobe() {
  const [selectedId, setSelectedId] = useState("mumbai");
  const [hoveredId, setHoveredId] = useState(null);
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
  const controlsRef = useRef(null);
  const globeRef = useRef(null);
  const detailRef = useRef(null);
  const { data: quotes, loading } = useAsyncData(getGlobalMarkets, [], 60_000);
  const selectedMarket = MARKETS.find((market) => market.id === selectedId) || MARKETS[0];
  const hoveredMarket = MARKETS.find((market) => market.id === hoveredId);
  const selectedQuote = quotes?.find((quote) => quote.id === selectedMarket.id);

  useEffect(() => {
    const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updateMotionPreference = () => setReducedMotion(motionPreference.matches);
    motionPreference.addEventListener("change", updateMotionPreference);
    return () => motionPreference.removeEventListener("change", updateMotionPreference);
  }, []);

  useEffect(() => {
    const context = gsap.context(() => {
      gsap.fromTo(
        globeRef.current,
        { opacity: 0, y: 12 },
        { opacity: 1, y: 0, duration: reducedMotion ? 0 : 0.65, ease: "power2.out" }
      );
    });
    return () => context.revert();
  }, [reducedMotion]);

  useEffect(() => {
    if (!detailRef.current) return;
    gsap.fromTo(
      detailRef.current,
      { opacity: 0, y: 8 },
      { opacity: 1, y: 0, duration: reducedMotion ? 0 : 0.3, ease: "power2.out" }
    );
  }, [selectedId, reducedMotion]);

  const zoom = (factor) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const nextPosition = controls.object.position.clone()
      .sub(controls.target)
      .multiplyScalar(factor)
      .add(controls.target);
    gsap.to(controls.object.position, {
      x: nextPosition.x,
      y: nextPosition.y,
      z: nextPosition.z,
      duration: reducedMotion ? 0 : 0.35,
      ease: "power2.out",
      onUpdate: () => controls.update(),
    });
  };

  const resetView = () => {
    const controls = controlsRef.current;
    if (!controls) return;
    gsap.to(controls.object.position, {
      x: INITIAL_CAMERA_POSITION[0],
      y: INITIAL_CAMERA_POSITION[1],
      z: INITIAL_CAMERA_POSITION[2],
      duration: reducedMotion ? 0 : 0.45,
      ease: "power2.out",
      onUpdate: () => controls.update(),
    });
  };

  const handleSelect = (marketId) => {
    setSelectedId(marketId);
    setHoveredId(null);
  };

  return (
    <section className="global-markets-section" aria-labelledby="global-markets-title">
      <div className="global-markets-heading">
        <div>
          <span className="global-markets-eyebrow">GLOBAL NETWORK</span>
          <h2 id="global-markets-title">Markets around the world</h2>
          <p>Explore the financial centers connecting global markets.</p>
        </div>
        <span className="global-markets-tag">
          <span aria-hidden="true" />
          6 financial centers
        </span>
      </div>

      <div className="global-markets-layout">
        <div className="global-globe-panel" ref={globeRef}>
          <div className="global-globe-canvas">
            <Canvas
              camera={{ position: INITIAL_CAMERA_POSITION, fov: 40 }}
              dpr={typeof window !== "undefined" && window.innerWidth < 700 ? 0.85 : [1, 1.25]}
              gl={{ alpha: true, antialias: false, powerPreference: "low-power" }}
            >
              <GlobeScene
                selectedId={selectedId}
                hoveredId={hoveredId}
                onSelect={handleSelect}
                onHover={setHoveredId}
                reducedMotion={reducedMotion}
                controlsRef={controlsRef}
              />
            </Canvas>
          </div>
          {hoveredMarket && (
            <span className="globe-market-label-overlay" aria-live="polite">
              {hoveredMarket.city}
            </span>
          )}
          <div className="global-globe-controls" aria-label="Globe controls">
            <button type="button" onClick={() => zoom(0.78)} aria-label="Zoom in" title="Zoom in">+</button>
            <button type="button" onClick={() => zoom(1.28)} aria-label="Zoom out" title="Zoom out">−</button>
            <button type="button" onClick={resetView} aria-label="Reset globe view" title="Reset view">
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M3.3 8a6.8 6.8 0 1 1-.1 3.6M3.2 4.8V8h3.2" />
              </svg>
            </button>
          </div>
          <span className="global-globe-hint">Drag to rotate · Scroll to zoom</span>
        </div>

        <aside className="global-market-details">
          <div className="global-market-detail-content" ref={detailRef} aria-live="polite">
            <span className="global-market-detail-label">MARKET CENTER</span>
            <h3>{selectedMarket.city}</h3>
            <p className="global-market-location">
              <span aria-hidden="true">⌖</span>
              {selectedMarket.country}
            </p>
            <div className="global-market-exchange">
              <span>Exchange</span>
              <strong>{selectedMarket.exchange}</strong>
            </div>
            <MarketQuote market={selectedMarket} quote={selectedQuote} loading={loading} />
          </div>

          <div className="global-market-list" aria-label="Select a financial market">
            {MARKETS.map((market) => (
              <button
                type="button"
                key={market.id}
                className={`global-market-option ${selectedId === market.id ? "is-selected" : ""}`}
                onClick={() => handleSelect(market.id)}
                onMouseEnter={() => setHoveredId(market.id)}
                onMouseLeave={() => setHoveredId(null)}
                onFocus={() => setHoveredId(market.id)}
                onBlur={() => setHoveredId(null)}
                aria-pressed={selectedId === market.id}
              >
                <span className="global-market-option-dot" aria-hidden="true" />
                <span>{market.city}</span>
                <span className="global-market-option-arrow" aria-hidden="true">↗</span>
              </button>
            ))}
          </div>
          <p className="global-market-data-note">Market figures are shown only when verified data is available.</p>
        </aside>
      </div>
    </section>
  );
}
