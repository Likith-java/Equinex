import { useMemo, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";

const TAU = Math.PI * 2;

const vertexShader = `
  attribute float aSize;
  attribute float aPhase;
  attribute float aDrift;
  attribute vec3 aColor;

  uniform float uTime;
  uniform float uPixelRatio;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float time = uTime * (0.32 + aPhase * 0.025);
    vec3 displaced = position;
    displaced.x += sin(time + aPhase) * aDrift;
    displaced.y += cos(time * 0.8 + aPhase * 1.3) * aDrift * 0.65;
    displaced.z += sin(time * 0.7 + aPhase) * aDrift * 1.5;

    vec4 viewPosition = modelViewMatrix * vec4(displaced, 1.0);
    gl_Position = projectionMatrix * viewPosition;
    gl_PointSize = clamp(aSize * uPixelRatio * (28.0 / -viewPosition.z), 1.0, 9.0);
    vColor = aColor;
    vAlpha = 0.62 + 0.38 * sin(time * 0.7 + aPhase);
  }
`;

const fragmentShader = `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float distanceFromCenter = length(gl_PointCoord - 0.5);
    float core = 1.0 - smoothstep(0.08, 0.48, distanceFromCenter);
    float halo = exp(-distanceFromCenter * 18.0);
    float alpha = (core * 0.48 + halo * 0.2) * vAlpha;
    if (alpha < 0.015) discard;
    gl_FragColor = vec4(vColor, alpha);
  }
`;

function createGalaxy(count) {
  let seed = 81473;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);
  const drifts = new Float32Array(count);
  const colors = new Float32Array(count * 3);
  const innerColor = new THREE.Color("#b1fbff");
  const cyanColor = new THREE.Color("#39c8ed");
  const outerColor = new THREE.Color("#2866c8");
  const color = new THREE.Color();

  for (let index = 0; index < count; index += 1) {
    const arm = index % 4;
    const radius = 0.08 + Math.pow(random(), 0.82) * 2.55;
    const angle = (arm / 4) * TAU + radius * 2.05 + (random() - 0.5) * 0.34;
    const spread = 0.035 + radius * 0.045;
    const offsetX = (random() - 0.5) * spread;
    const offsetY = (random() - 0.5) * spread;
    const offsetZ = (random() - 0.5) * (0.08 + radius * 0.045);
    const particleIndex = index * 3;

    positions[particleIndex] = Math.cos(angle) * radius + offsetX;
    positions[particleIndex + 1] = Math.sin(angle) * radius * 0.58 + offsetY;
    positions[particleIndex + 2] = offsetZ;
    sizes[index] = 0.8 + random() * 1.9 + (1 - radius / 2.7) * 1.1;
    phases[index] = random() * TAU;
    drifts[index] = 0.008 + random() * 0.025;

    const colorMix = Math.min(radius / 2.9, 1);
    if (colorMix < 0.45) {
      color.lerpColors(innerColor, cyanColor, colorMix / 0.45);
    } else {
      color.lerpColors(cyanColor, outerColor, (colorMix - 0.45) / 0.55);
    }
    color.toArray(colors, particleIndex);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
  geometry.setAttribute("aDrift", new THREE.BufferAttribute(drifts, 1));
  geometry.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function Galaxy({ particleCount, pointer, reducedMotion, mobile }) {
  const groupRef = useRef(null);
  const materialRef = useRef(null);
  const cameraTarget = useRef(new THREE.Vector3());
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
    }),
    []
  );
  const geometry = useMemo(() => createGalaxy(particleCount), [particleCount]);

  useFrame(({ camera, clock, gl }, delta) => {
    if (materialRef.current) {
      materialRef.current.uniforms.uTime.value = reducedMotion ? 0 : clock.elapsedTime;
      materialRef.current.uniforms.uPixelRatio.value = gl.getPixelRatio();
    }
    if (reducedMotion) return;

    if (groupRef.current) {
      groupRef.current.rotation.z += delta * 0.009;
      groupRef.current.rotation.x += (0.08 - groupRef.current.rotation.x) * delta * 0.4;
    }

    cameraTarget.current.set(
      pointer.current.x * 0.22,
      pointer.current.y * 0.16,
      mobile ? 6.7 : 6.1
    );
    camera.position.lerp(cameraTarget.current, 1 - Math.exp(-delta * 1.6));
    camera.lookAt(0, 0, 0);
  });

  return (
    <group ref={groupRef} position={mobile ? [0.12, 0.35, 0] : [1.35, 0.05, 0]}>
      <points geometry={geometry} frustumCulled={false}>
        <shaderMaterial
          ref={materialRef}
          uniforms={uniforms}
          vertexShader={vertexShader}
          fragmentShader={fragmentShader}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </points>
      <mesh>
        <sphereGeometry args={[0.14, 24, 24]} />
        <meshBasicMaterial color="#a8f8ff" transparent opacity={0.78} toneMapped={false} />
      </mesh>
      <mesh scale={1.7}>
        <sphereGeometry args={[0.14, 24, 24]} />
        <meshBasicMaterial color="#35bff0" transparent opacity={0.12} depthWrite={false} />
      </mesh>
    </group>
  );
}

export default function FinancialGalaxy({
  mobile,
  reducedMotion,
  pointer,
  particleCount,
}) {
  return (
    <Canvas
      className="financial-galaxy-canvas"
      camera={{ position: [0, 0, mobile ? 6.7 : 6.1], fov: 42 }}
      dpr={mobile ? 0.8 : [1, 1.3]}
      frameloop="always"
      gl={{ alpha: true, antialias: false, powerPreference: "low-power" }}
      aria-hidden="true"
    >
      <Galaxy
        particleCount={particleCount}
        pointer={pointer}
        reducedMotion={reducedMotion}
        mobile={mobile}
      />
    </Canvas>
  );
}
