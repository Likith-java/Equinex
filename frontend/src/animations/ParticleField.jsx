import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { getParticleCount, ANIMATION_CONFIG, isMobile } from './animationConfig';

export default function ParticleField({ style = {} }) {
  const mountRef = useRef(null);
  
  useEffect(() => {
    if (ANIMATION_CONFIG.performance.reduceMotion) return;
    const container = mountRef.current;
    if (!container) return;
    
    const W = container.clientWidth || window.innerWidth;
    const H = container.clientHeight || window.innerHeight;
    
    // Scene
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(75, W / H, 0.1, 1000);
    camera.position.z = 5;
    
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false });
    renderer.setSize(W, H);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);
    
    const COUNT = getParticleCount();
    const positions = new Float32Array(COUNT * 3);
    const velocities = [];
    const colors = new Float32Array(COUNT * 3);
    
    // Colors: mix blue and cyan
    const blueColor = new THREE.Color('#2563EB');
    const cyanColor = new THREE.Color('#00D4FF');
    
    for (let i = 0; i < COUNT; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 10;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 10;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 5;
      velocities.push({
        x: (Math.random() - 0.5) * 0.004,
        y: (Math.random() - 0.5) * 0.004,
        z: 0,
      });
      const mix = Math.random();
      const c = blueColor.clone().lerp(cyanColor, mix);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    
    const material = new THREE.PointsMaterial({
      size: isMobile() ? 0.04 : 0.055,
      vertexColors: true,
      transparent: true,
      opacity: 0.75,
      sizeAttenuation: true,
    });
    
    const points = new THREE.Points(geometry, material);
    scene.add(points);
    
    // Line geometry for connections
    const lineGeo = new THREE.BufferGeometry();
    const maxLines = COUNT * 3;
    const linePositions = new Float32Array(maxLines * 6);
    const lineColors = new Float32Array(maxLines * 6);
    lineGeo.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
    lineGeo.setAttribute('color', new THREE.BufferAttribute(lineColors, 3));
    const lineMat = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.15,
    }));
    if (!isMobile()) scene.add(lineMat);
    
    // Mouse parallax
    let mouseX = 0, mouseY = 0;
    const onMouse = (e) => {
      if (isMobile()) return;
      mouseX = (e.clientX / window.innerWidth - 0.5) * 0.3;
      mouseY = -(e.clientY / window.innerHeight - 0.5) * 0.3;
    };
    window.addEventListener('mousemove', onMouse);
    
    let animId;
    let hidden = false;
    const onVisibility = () => { hidden = document.hidden; };
    document.addEventListener('visibilitychange', onVisibility);
    
    const animate = () => {
      animId = requestAnimationFrame(animate);
      if (hidden) return;
      
      const pos = geometry.attributes.position.array;
      let lineCount = 0;
      
      for (let i = 0; i < COUNT; i++) {
        pos[i * 3] += velocities[i].x;
        pos[i * 3 + 1] += velocities[i].y;
        // Wrap
        if (pos[i * 3] > 5) pos[i * 3] = -5;
        if (pos[i * 3] < -5) pos[i * 3] = 5;
        if (pos[i * 3 + 1] > 5) pos[i * 3 + 1] = -5;
        if (pos[i * 3 + 1] < -5) pos[i * 3 + 1] = 5;
      }
      geometry.attributes.position.needsUpdate = true;
      
      // Connections (desktop only, limited count)
      if (!isMobile()) {
        const THRESHOLD = 1.5;
        const lp = lineGeo.attributes.position.array;
        const lc = lineGeo.attributes.color.array;
        for (let i = 0; i < COUNT && lineCount < maxLines; i++) {
          for (let j = i + 1; j < COUNT && lineCount < maxLines; j++) {
            const dx = pos[i*3] - pos[j*3];
            const dy = pos[i*3+1] - pos[j*3+1];
            const dist = Math.sqrt(dx*dx + dy*dy);
            if (dist < THRESHOLD) {
              const alpha = 1 - dist / THRESHOLD;
              lp[lineCount*6] = pos[i*3]; lp[lineCount*6+1] = pos[i*3+1]; lp[lineCount*6+2] = pos[i*3+2];
              lp[lineCount*6+3] = pos[j*3]; lp[lineCount*6+4] = pos[j*3+1]; lp[lineCount*6+5] = pos[j*3+2];
              lc[lineCount*6] = 0.15; lc[lineCount*6+1] = 0.39; lc[lineCount*6+2] = alpha;
              lc[lineCount*6+3] = 0.15; lc[lineCount*6+4] = 0.39; lc[lineCount*6+5] = alpha;
              lineCount++;
            }
          }
        }
        lineGeo.setDrawRange(0, lineCount * 2);
        lineGeo.attributes.position.needsUpdate = true;
        lineGeo.attributes.color.needsUpdate = true;
      }
      
      // Camera parallax
      camera.position.x += (mouseX - camera.position.x) * 0.03;
      camera.position.y += (mouseY - camera.position.y) * 0.03;
      
      renderer.render(scene, camera);
    };
    animate();
    
    // Resize
    const onResize = () => {
      const nW = container.clientWidth || window.innerWidth;
      const nH = container.clientHeight || window.innerHeight;
      camera.aspect = nW / nH;
      camera.updateProjectionMatrix();
      renderer.setSize(nW, nH);
    };
    window.addEventListener('resize', onResize);
    
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('mousemove', onMouse);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
      geometry.dispose();
      material.dispose();
      lineGeo.dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) container.removeChild(renderer.domElement);
    };
  }, []);
  
  return (
    <div
      ref={mountRef}
      style={{
        position: 'absolute',
        inset: 0,
        overflow: 'hidden',
        pointerEvents: 'none',
        zIndex: 0,
        ...style,
      }}
    />
  );
}
