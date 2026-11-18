import { Component, useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Float, Grid } from "@react-three/drei";
import gsap from "gsap";
import * as THREE from "three";

const isSmallScreen = () =>
  typeof window !== "undefined" && window.matchMedia("(max-width: 700px)").matches;

const seededUnit = (seed) => {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
};

function ParticleField({ wave = false }) {
  const meshRef = useRef(null);
  const linesRef = useRef(null);
  const smallScreen = isSmallScreen();
  const columnCount = smallScreen ? 6 : 12;
  const rowCount = smallScreen ? 4 : 6;
  const particles = useMemo(
    () => {
      const count = wave ? columnCount * rowCount : smallScreen ? 24 : 56;
      return Array.from({ length: count }, (_, index) => {
        const row = Math.floor(index / columnCount);
        const column = index % columnCount;
        return {
          position: wave
            ? [
                (column / (columnCount - 1) - 0.5) * 10.8,
                (0.5 - row / (rowCount - 1)) * 4.7,
                (seededUnit(index + 61) - 0.5) * 0.8,
              ]
            : [
                (seededUnit(index + 1) - 0.5) * 11,
                (seededUnit(index + 31) - 0.5) * 6,
                (seededUnit(index + 61) - 0.5) * 3,
              ],
          phase: seededUnit(index + 91) * Math.PI * 2,
          speed: 0.12 + seededUnit(index + 121) * 0.2,
          color: seededUnit(index + 151) > 0.55 ? "#00D4FF" : "#398BFF",
        };
      });
    },
    [smallScreen, wave, columnCount, rowCount]
  );
  const connections = useMemo(() => {
    if (wave) {
      const edges = [];
      particles.forEach((_, index) => {
        const row = Math.floor(index / columnCount);
        const column = index % columnCount;
        if (column + 1 < columnCount) edges.push([index, index + 1]);
        if (row + 1 < rowCount) edges.push([index, index + columnCount]);
      });
      return edges;
    }

    const pairs = [];
    for (let first = 0; first < particles.length; first += 1) {
      for (let second = first + 1; second < particles.length; second += 1) {
        const dx = particles[first].position[0] - particles[second].position[0];
        const dy = particles[first].position[1] - particles[second].position[1];
        if (dx * dx + dy * dy < 2.4 * 2.4) pairs.push([first, second]);
        if (pairs.length >= (smallScreen ? 12 : 36)) return pairs;
      }
    }
    return pairs;
  }, [particles, smallScreen, wave, columnCount, rowCount]);
  const linePositions = useMemo(
    () => new Float32Array(connections.length * 6),
    [connections]
  );
  const animatedPositions = useMemo(
    () => new Float32Array(particles.length * 3),
    [particles]
  );
  const scratch = useMemo(() => new THREE.Object3D(), []);

  useEffect(() => {
    if (!meshRef.current) return;
    particles.forEach((particle, index) => {
      meshRef.current.setColorAt(index, new THREE.Color(particle.color));
    });
    if (meshRef.current.instanceColor) {
      meshRef.current.instanceColor.needsUpdate = true;
    }
  }, [particles]);

  useFrame(({ clock }) => {
    if (!meshRef.current) return;
    const time = clock.getElapsedTime();
    particles.forEach((particle, index) => {
      const offsetX = Math.sin(time * particle.speed + particle.phase) * (wave ? 0.025 : 0.1);
      const offsetY = wave
        ? Math.sin(particle.position[0] * 0.48 + time * 0.45 + particle.phase * 0.15) * 0.36 +
          Math.cos(particle.position[2] * 1.2 - time * 0.33 + particle.phase * 0.2) * 0.16
        : Math.cos(time * particle.speed + particle.phase) * 0.12;
      const positionOffset = index * 3;
      animatedPositions[positionOffset] = particle.position[0] + offsetX;
      animatedPositions[positionOffset + 1] = particle.position[1] + offsetY;
      animatedPositions[positionOffset + 2] = particle.position[2];
      scratch.position.set(
        animatedPositions[positionOffset],
        animatedPositions[positionOffset + 1],
        animatedPositions[positionOffset + 2]
      );
      const pulse = 0.72 + Math.sin(time * 0.85 + particle.phase) * 0.1;
      scratch.scale.setScalar(pulse);
      scratch.updateMatrix();
      meshRef.current.setMatrixAt(index, scratch.matrix);
    });
    meshRef.current.instanceMatrix.needsUpdate = true;
    if (linesRef.current) {
      const positions = linesRef.current.geometry.attributes.position.array;
      connections.forEach(([first, second], index) => {
        const offset = index * 6;
        const firstOffset = first * 3;
        const secondOffset = second * 3;
        positions[offset] = animatedPositions[firstOffset];
        positions[offset + 1] = animatedPositions[firstOffset + 1];
        positions[offset + 2] = animatedPositions[firstOffset + 2];
        positions[offset + 3] = animatedPositions[secondOffset];
        positions[offset + 4] = animatedPositions[secondOffset + 1];
        positions[offset + 5] = animatedPositions[secondOffset + 2];
      });
      linesRef.current.geometry.attributes.position.needsUpdate = true;
    }
  });

  return (
    <>
      <lineSegments ref={linesRef}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[linePositions, 3]} />
        </bufferGeometry>
        <lineBasicMaterial color="#398BFF" transparent opacity={wave ? 0.15 : 0.12} depthWrite={false} />
      </lineSegments>
      <instancedMesh ref={meshRef} args={[undefined, undefined, particles.length]}>
        <sphereGeometry args={[wave ? 0.027 : 0.022, 6, 6]} />
        <meshBasicMaterial color="white" toneMapped={false} />
      </instancedMesh>
    </>
  );
}

function FloatingOrb() {
  return (
    <Float speed={0.45} rotationIntensity={0.12} floatIntensity={0.22}>
      <group position={[0.8, 1.15, -1.3]}>
        <mesh>
          <icosahedronGeometry args={[1.05, 2]} />
          <meshBasicMaterial color="#398BFF" wireframe transparent opacity={0.2} />
        </mesh>
        <mesh scale={0.94}>
          <sphereGeometry args={[1, 24, 24]} />
          <meshBasicMaterial color="#00D4FF" transparent opacity={0.035} />
        </mesh>
      </group>
    </Float>
  );
}

function FloatingAuthGeometry() {
  return (
    <Float speed={0.3} rotationIntensity={0.12} floatIntensity={0.1}>
      <group position={[2.45, 1.15, -1.35]}>
        <mesh>
          <icosahedronGeometry args={[0.48, 1]} />
          <meshBasicMaterial color="#398BFF" wireframe transparent opacity={0.22} />
        </mesh>
        <mesh scale={0.72}>
          <octahedronGeometry args={[0.46, 0]} />
          <meshBasicMaterial color="#00D4FF" transparent opacity={0.055} />
        </mesh>
        <mesh rotation={[0.72, 0.18, -0.42]}>
          <torusGeometry args={[0.68, 0.006, 6, 72]} />
          <meshBasicMaterial color="#56cfff" transparent opacity={0.2} toneMapped={false} />
        </mesh>
      </group>
    </Float>
  );
}

const networkNodes = [5, 7, 5].flatMap((count, layer) =>
  Array.from({ length: count }, (_, index) => ({
    layer,
    position: [
      (layer - 1) * 2.25,
      (index - (count - 1) / 2) * 0.62,
      Math.sin((layer * count + index) * 1.7) * 0.42,
    ],
  }))
);

const networkConnections = networkNodes.flatMap((node, sourceIndex) =>
  node.layer === 2
    ? []
    : networkNodes.flatMap((target, targetIndex) =>
        target.layer === node.layer + 1
          ? [{ sourceIndex, targetIndex }]
          : []
      )
);

function NeuralNetwork({ analysisStage = -1 }) {
  const networkRef = useRef(null);
  const nodesRef = useRef(null);
  const halosRef = useRef(null);
  const linksRef = useRef(null);
  const signalsRef = useRef([]);
  const scratch = useMemo(() => new THREE.Object3D(), []);
  const nodePositions = useMemo(
    () => new Float32Array(networkNodes.length * 3),
    []
  );
  const linkPositions = useMemo(
    () => new Float32Array(networkConnections.length * 6),
    []
  );
  const linkColors = useMemo(
    () => new Float32Array(networkConnections.length * 6),
    []
  );
  const signalPaths = useMemo(
    () => networkConnections.filter((_, index) => index % 8 === 0),
    []
  );

  useEffect(() => {
    if (!networkRef.current) return undefined;
    const timeline = gsap.timeline({
      repeat: -1,
      yoyo: true,
      defaults: { ease: "sine.inOut" },
    });
    timeline
      .to(networkRef.current.rotation, { y: 0.065, duration: 7 })
      .to(networkRef.current.position, { y: 0.12, duration: 5 }, "<");
    return () => timeline.kill();
  }, []);

  useEffect(() => {
    if (!nodesRef.current || !halosRef.current) return;
    const idle = analysisStage < 0;
    const activeLayer = analysisStage < 0
      ? -1
      : Math.min(2, Math.floor(((analysisStage + 1) * 3) / 5));

    networkNodes.forEach((node, index) => {
      const color = idle
        ? new THREE.Color(node.layer === 1 ? "#00D4FF" : "#398BFF")
        : node.layer < activeLayer
          ? new THREE.Color("#398BFF")
          : node.layer === activeLayer
            ? new THREE.Color("#00D4FF")
            : new THREE.Color("#1a3b5e");
      nodesRef.current.setColorAt(index, color);
      halosRef.current.setColorAt(
        index,
        idle
          ? new THREE.Color(node.layer === 1 ? "#00D4FF" : "#398BFF")
          : node.layer <= activeLayer ? new THREE.Color("#00D4FF") : new THREE.Color("#398BFF")
      );
    });
    nodesRef.current.instanceColor.needsUpdate = true;
    halosRef.current.instanceColor.needsUpdate = true;

    networkConnections.forEach(({ sourceIndex }, index) => {
      const sourceLayer = networkNodes[sourceIndex].layer;
      const color = idle
        ? new THREE.Color(sourceLayer === 1 ? "#00D4FF" : "#398BFF")
        : sourceLayer < activeLayer
          ? new THREE.Color("#398BFF")
          : sourceLayer === activeLayer
            ? new THREE.Color("#00D4FF")
            : new THREE.Color("#1a3b5e");
      const offset = index * 6;
      for (let vertex = 0; vertex < 2; vertex += 1) {
        linkColors[offset + vertex * 3] = color.r;
        linkColors[offset + vertex * 3 + 1] = color.g;
        linkColors[offset + vertex * 3 + 2] = color.b;
      }
    });
    if (linksRef.current) linksRef.current.needsUpdate = true;
  }, [analysisStage, linkColors]);

  useFrame(({ clock }) => {
    const time = clock.getElapsedTime();
    if (nodesRef.current && halosRef.current) {
      networkNodes.forEach((node, index) => {
        const x = node.position[0] + Math.sin(time * 0.2 + index) * 0.035;
        const y = node.position[1] + Math.sin(time * 0.7 + index) * 0.035;
        const z = node.position[2] + Math.cos(time * 0.35 + index) * 0.025;
        const offset = index * 3;
        nodePositions[offset] = x;
        nodePositions[offset + 1] = y;
        nodePositions[offset + 2] = z;

        const pulse = 0.82 + (Math.sin(time * 1.6 + index) + 1) * 0.1;

        scratch.position.set(x, y, z);
        scratch.scale.setScalar(pulse);
        scratch.updateMatrix();
        nodesRef.current.setMatrixAt(index, scratch.matrix);
        scratch.scale.setScalar(pulse * 1.75);
        scratch.updateMatrix();
        halosRef.current.setMatrixAt(index, scratch.matrix);
      });
      nodesRef.current.instanceMatrix.needsUpdate = true;
      halosRef.current.instanceMatrix.needsUpdate = true;
    }

    if (linksRef.current) {
      const positions = linksRef.current.array;
      networkConnections.forEach(({ sourceIndex, targetIndex }, index) => {
        const source = sourceIndex * 3;
        const target = targetIndex * 3;
        const offset = index * 6;
        positions[offset] = nodePositions[source];
        positions[offset + 1] = nodePositions[source + 1];
        positions[offset + 2] = nodePositions[source + 2];
        positions[offset + 3] = nodePositions[target];
        positions[offset + 4] = nodePositions[target + 1];
        positions[offset + 5] = nodePositions[target + 2];
      });
      linksRef.current.needsUpdate = true;
    }

    signalsRef.current.forEach((signal, index) => {
      if (!signal) return;
      const progress = (time * (analysisStage >= 0 && analysisStage < 4 ? 0.34 : 0.16) +
        index / signalPaths.length) % 1;
      const { sourceIndex, targetIndex } = signalPaths[index];
      const start = networkNodes[sourceIndex].position;
      const end = networkNodes[targetIndex].position;
      signal.position.set(
        start[0] + (end[0] - start[0]) * progress,
        start[1] + (end[1] - start[1]) * progress,
        start[2] + (end[2] - start[2]) * progress
      );
    });
  });

  return (
    <group ref={networkRef} position={[1.05, 0, -0.5]} scale={1.18}>
      <lineSegments>
        <bufferGeometry>
          <bufferAttribute ref={linksRef} attach="attributes-position" args={[linkPositions, 3]} />
          <bufferAttribute attach="attributes-color" args={[linkColors, 3]} />
        </bufferGeometry>
        <lineBasicMaterial
          vertexColors
          transparent
          opacity={0.42}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </lineSegments>
      <instancedMesh ref={halosRef} args={[undefined, undefined, networkNodes.length]}>
        <sphereGeometry args={[0.15, 8, 8]} />
        <meshBasicMaterial
          color="white"
          transparent
          opacity={0.18}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
          depthWrite={false}
        />
      </instancedMesh>
      <instancedMesh ref={nodesRef} args={[undefined, undefined, networkNodes.length]}>
        <sphereGeometry args={[0.065, 10, 10]} />
        <meshStandardMaterial
          color="white"
          emissive="#174b78"
          emissiveIntensity={1.2}
          roughness={0.36}
          metalness={0.12}
          toneMapped={false}
        />
      </instancedMesh>
      <pointLight position={[-2.2, 0, 0.6]} color="#398BFF" intensity={1.5} distance={5} />
      <pointLight position={[2.1, 0, 0.6]} color="#00D4FF" intensity={1.25} distance={5} />
      {signalPaths.map((_, index) => (
        <group
          key={index}
          ref={(signal) => {
            signalsRef.current[index] = signal;
          }}
        >
          <mesh>
            <sphereGeometry args={[0.11, 8, 8]} />
            <meshBasicMaterial
              color="#00D4FF"
              transparent
              opacity={0.2}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
          <mesh>
            <sphereGeometry args={[0.043, 8, 8]} />
            <meshBasicMaterial color="#c8fbff" toneMapped={false} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function SceneContents({ mode, analysisStage }) {
  const parallaxTarget = useRef({ x: 0, y: 0 });

  useEffect(() => {
    const handlePointerMove = (event) => {
      if (isSmallScreen()) return;
      const parallaxStrength = mode === "auth" ? 0.15 : 0.45;
      parallaxTarget.current.x = (event.clientX / window.innerWidth - 0.5) * parallaxStrength;
      parallaxTarget.current.y = -(event.clientY / window.innerHeight - 0.5) * parallaxStrength * 0.66;
    };
    window.addEventListener("pointermove", handlePointerMove);
    return () => window.removeEventListener("pointermove", handlePointerMove);
  }, [mode]);

  useFrame(({ camera }, delta) => {
    const easing = Math.min(delta * 0.7, 1);
    camera.position.x += (parallaxTarget.current.x - camera.position.x) * easing;
    camera.position.y += (parallaxTarget.current.y - camera.position.y) * easing;
  });

  return (
    <>
      <ambientLight intensity={0.8} />
      <pointLight position={[2, 1, 3]} color="#398BFF" intensity={2} distance={9} />
      <pointLight position={[-1.8, 1.8, 1.5]} color="#00D4FF" intensity={1.15} distance={7} />
      <ParticleField wave={mode === "auth"} />
      {mode !== "auth" && (
        <Grid
          position={[0, -2.35, -1.5]}
          args={[18, 12]}
          cellSize={0.8}
          cellThickness={0.35}
          cellColor="#2563EB"
          sectionSize={3.2}
          sectionThickness={0.6}
          sectionColor="#00D4FF"
          fadeDistance={10}
          fadeStrength={1.5}
          infiniteGrid
        />
      )}
      {mode === "ai" ? (
        <NeuralNetwork analysisStage={analysisStage} />
      ) : mode === "auth" ? (
        <FloatingAuthGeometry />
      ) : (
        <FloatingOrb />
      )}
    </>
  );
}

class SceneErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.error("Equinex background scene could not be rendered:", error);
  }

  render() {
    if (this.state.failed) return <div className="market-scene-fallback" aria-hidden="true" />;
    return this.props.children;
  }
}

export default function MarketSceneCanvas({ mode = "market", analysisStage = -1 }) {
  return (
    <SceneErrorBoundary>
      <Canvas
        camera={{ position: [0, 0, mode === "ai" ? 6.3 : 7.5], fov: 48 }}
        dpr={isSmallScreen() ? 0.8 : [1, 1.25]}
        gl={{ alpha: true, antialias: false, powerPreference: "low-power" }}
      >
        <SceneContents mode={mode} analysisStage={analysisStage} />
      </Canvas>
    </SceneErrorBoundary>
  );
}
