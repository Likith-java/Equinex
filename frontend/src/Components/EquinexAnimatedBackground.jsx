import MarketScene from "./MarketScene";
import "./EquinexAnimatedBackground.css";

function EquinexAnimatedBackground() {
  return (
    <div className="equinex-animated-background" aria-hidden="true">
      <MarketScene mode="auth" />
      <div className="equinex-animated-background-overlay" />
    </div>
  );
}

export default EquinexAnimatedBackground;
