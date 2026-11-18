import { Html, OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import gsap from "gsap";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import "./ThreeCandlestickChart.css";

const BULLISH = "#00C087";
const BEARISH = "#FF4D6D";
const CURRENCY_FORMATTER = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
});

function prefersReducedMotion() {
    return typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function Candles({ candles, reducedMotion }) {
    const bodyMesh = useRef();
    const wickMesh = useRef();
    const dummy = useMemo(() => new THREE.Object3D(), []);
    const progress = useRef({ value: 1 });
    const previousCandles = useRef(new Map());
    const displayedCandles = useRef(new Map());
    const invalidate = useThree((state) => state.invalidate);
    const [hoveredIndex, setHoveredIndex] = useState(null);

    const { minPrice, priceRange, spacing, candleWidth } = useMemo(() => {
        const low = Math.min(...candles.map((candle) => candle.low));
        const high = Math.max(...candles.map((candle) => candle.high));
        const padding = Math.max((high - low) * 0.12, high * 0.002, 0.01);
        const count = candles.length;

        return {
            minPrice: low - padding,
            priceRange: Math.max(high - low + padding * 2, 0.01),
            spacing: count > 1 ? Math.min(0.75, 9 / (count - 1)) : 0.75,
            candleWidth: count > 1 ? Math.min(0.38, (9 / (count - 1)) * 0.55) : 0.38,
        };
    }, [candles]);

    useEffect(() => {
        previousCandles.current = new Map(displayedCandles.current);
        progress.current.value = reducedMotion ? 1 : 0;
        const tween = reducedMotion
            ? null
            : gsap.to(progress.current, {
                value: 1,
                duration: 0.7,
                ease: "power2.out",
                onUpdate: invalidate,
                onComplete: invalidate,
            });
        invalidate();
        return () => tween?.kill();
    }, [candles, invalidate, reducedMotion]);

    useEffect(() => {
        if (!bodyMesh.current || !wickMesh.current) return;
        candles.forEach((candle, index) => {
            const color = new THREE.Color(candle.close >= candle.open ? BULLISH : BEARISH);
            bodyMesh.current.setColorAt(index, color);
            wickMesh.current.setColorAt(index, color);
        });
        bodyMesh.current.instanceColor.needsUpdate = true;
        wickMesh.current.instanceColor.needsUpdate = true;
        invalidate();
    }, [candles, invalidate]);

    useFrame(() => {
        if (!bodyMesh.current || !wickMesh.current) return;
        const amount = progress.current.value;
        const priceToY = (price) => ((price - minPrice) / priceRange) * 4.8 - 2.4;

        candles.forEach((candle, index) => {
            const prior = previousCandles.current.get(String(candle.time));
            const start = prior || {
                open: candle.close,
                high: candle.close,
                low: candle.close,
                close: candle.close,
            };
            const current = {
                open: THREE.MathUtils.lerp(start.open, candle.open, amount),
                high: THREE.MathUtils.lerp(start.high, candle.high, amount),
                low: THREE.MathUtils.lerp(start.low, candle.low, amount),
                close: THREE.MathUtils.lerp(start.close, candle.close, amount),
            };
            displayedCandles.current.set(String(candle.time), { ...current, time: candle.time });

            const openY = priceToY(current.open);
            const closeY = priceToY(current.close);
            const highY = priceToY(current.high);
            const lowY = priceToY(current.low);
            const x = (index - (candles.length - 1) / 2) * spacing;

            dummy.position.set(x, (openY + closeY) / 2, 0);
            dummy.scale.set(candleWidth, Math.max(Math.abs(closeY - openY), 0.055), 0.16);
            dummy.updateMatrix();
            bodyMesh.current.setMatrixAt(index, dummy.matrix);

            dummy.position.set(x, (highY + lowY) / 2, -0.02);
            dummy.scale.set(candleWidth * 0.14, Math.max(highY - lowY, 0.06), 0.11);
            dummy.updateMatrix();
            wickMesh.current.setMatrixAt(index, dummy.matrix);
        });

        bodyMesh.current.instanceMatrix.needsUpdate = true;
        wickMesh.current.instanceMatrix.needsUpdate = true;
    });

    const hoveredCandle = hoveredIndex === null ? null : candles[hoveredIndex];
    const tooltipX = hoveredCandle
        ? (hoveredIndex - (candles.length - 1) / 2) * spacing
        : 0;
    const tooltipY = hoveredCandle
        ? ((hoveredCandle.high - minPrice) / priceRange) * 4.8 - 1.9
        : 0;
    const showTooltip = (event) => {
        event.stopPropagation();
        if (typeof event.instanceId === "number") setHoveredIndex(event.instanceId);
    };

    return (
        <>
            <gridHelper
                args={[14, 14, "#1b3853", "#10263d"]}
                position={[0, 0, -0.65]}
                rotation={[Math.PI / 2, 0, 0]}
            />
            <instancedMesh
                ref={bodyMesh}
                args={[undefined, undefined, candles.length]}
                onPointerOver={showTooltip}
                onPointerMove={showTooltip}
                onPointerOut={() => setHoveredIndex(null)}
            >
                <boxGeometry args={[1, 1, 1]} />
                <meshStandardMaterial roughness={0.42} metalness={0.08} />
            </instancedMesh>
            <instancedMesh
                ref={wickMesh}
                args={[undefined, undefined, candles.length]}
                onPointerOver={showTooltip}
                onPointerMove={showTooltip}
                onPointerOut={() => setHoveredIndex(null)}
            >
                <boxGeometry args={[1, 1, 1]} />
                <meshStandardMaterial roughness={0.5} metalness={0.04} />
            </instancedMesh>
            {hoveredCandle && (
                <Html position={[tooltipX, tooltipY, 0.5]} center distanceFactor={10}>
                    <div className="candle-tooltip">
                        <strong>{String(hoveredCandle.time)}</strong>
                        <span>O {CURRENCY_FORMATTER.format(hoveredCandle.open)}</span>
                        <span>H {CURRENCY_FORMATTER.format(hoveredCandle.high)}</span>
                        <span>L {CURRENCY_FORMATTER.format(hoveredCandle.low)}</span>
                        <span>C {CURRENCY_FORMATTER.format(hoveredCandle.close)}</span>
                    </div>
                </Html>
            )}
            <ambientLight intensity={0.85} />
            <directionalLight position={[-4, 6, 6]} color="#c6e2ff" intensity={1.5} />
            <pointLight position={[4, 2, 5]} color="#2587ff" intensity={8} distance={18} />
        </>
    );
}

export default function ThreeCandlestickChart({ candles, symbol, period, note }) {
    const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);

    useEffect(() => {
        const media = window.matchMedia("(prefers-reduced-motion: reduce)");
        const updatePreference = (event) => setReducedMotion(event.matches);
        media.addEventListener?.("change", updatePreference);
        return () => media.removeEventListener?.("change", updatePreference);
    }, []);

    return (
        <div className="three-candle-chart">
            <div className="three-candle-heading">
                <span>{symbol} · {period} OHLC</span>
                <span>Drag to rotate · scroll to zoom</span>
            </div>
            {candles.length > 0 ? (
                <div className="three-candle-stage" role="img" aria-label={`${symbol} interactive 3D candlestick chart`}>
                    <Canvas
                        camera={{ position: [0, 0, 12], fov: 42 }}
                        dpr={[1, 1.5]}
                        frameloop="demand"
                        gl={{ antialias: true, powerPreference: "high-performance" }}
                    >
                        <color attach="background" args={["#07111F"]} />
                        <Candles candles={candles} reducedMotion={reducedMotion} />
                        <OrbitControls
                            makeDefault
                            enableDamping
                            dampingFactor={0.08}
                            enablePan
                            enableZoom
                            minDistance={7}
                            maxDistance={24}
                            minPolarAngle={Math.PI * 0.22}
                            maxPolarAngle={Math.PI * 0.78}
                        />
                    </Canvas>
                </div>
            ) : (
                <div className="three-candle-empty">Verified OHLC data is not available for this stock.</div>
            )}
            <p className="three-candle-note">{note}</p>
        </div>
    );
}
