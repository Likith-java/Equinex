export const ANIMATION_CONFIG = {
  particles: {
    desktop: 180,
    tablet: 100,
    mobile: 50,
  },
  colors: {
    background: '#07111F',
    secondaryBg: '#0D1B2A',
    cardBg: '#10243A',
    primaryBlue: '#2563EB',
    neonCyan: '#00D4FF',
    profitGreen: '#00C087',
    lossRed: '#FF4D6D',
    mainText: '#F8FAFC',
    secondaryText: '#94A3B8',
  },
  performance: {
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    reduceMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  },
};
export const isMobile = () => window.innerWidth < 768;
export const isTablet = () => window.innerWidth < 1024;
export const getParticleCount = () => {
  if (isMobile()) return ANIMATION_CONFIG.particles.mobile;
  if (isTablet()) return ANIMATION_CONFIG.particles.tablet;
  return ANIMATION_CONFIG.particles.desktop;
};
