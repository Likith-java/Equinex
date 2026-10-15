import "./Logo.css";

function Logo({ size = "normal" }) {
  return (
    <div className={`equinex-logo ${size}`}>
      <img
        src="/equinex-logo.png"
        alt="Equinex logo"
      />

      <div className="equinex-logo-text">
        <div className="equinex-wordmark">
          EQUINEX
        </div>

        <div className="equinex-tagline">
          AI-POWERED STOCK TREND & RISK ANALYSIS
        </div>
      </div>
    </div>
  );
}

export default Logo;