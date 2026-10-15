import { pointsToPath } from "../utils/format";

// Small SVG line chart used on the Dashboard, Markets and AI Analyzer pages.
function Sparkline({ points, width = 120, height = 40, color = "currentColor", fill = false }) {
  const path = pointsToPath(points, width, height, 4);
  if (!path) return null;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      height={height}
      preserveAspectRatio="none"
      role="img"
      aria-label="Price trend"
    >
      {fill && <path d={`${path} L${width} ${height} L0 ${height} Z`} fill={color} opacity="0.12" />}
      <path d={path} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export default Sparkline;
