import { Link, useParams } from "react-router-dom";
import "./IndexDetails.css";
import useAsyncData from "../hooks/useAsyncData";
import { getIndex } from "../services/marketApi";
import { changeClass, formatNumber, formatPercent, pointsToPath } from "../utils/format";

function IndexDetails() {
  const { indexName } = useParams();
  const name = decodeURIComponent(indexName || "").toUpperCase();

  const { data: index, loading } = useAsyncData(() => getIndex(name), [name], 15000);

  if (loading) {
    return (
      <div className="index-details-page">
        <p>Loading...</p>
      </div>
    );
  }

  if (!index) {
    return (
      <div className="index-details-page">
        <Link to="/markets" className="index-back-button">← Back to Markets</Link>
        <h2>Index not found</h2>
      </div>
    );
  }

  if (!Number.isFinite(index.value)) {
    return (
      <div className="index-details-page">
        <Link to="/markets" className="index-back-button">â† Back to Markets</Link>
        <h1>{name}</h1>
        <p>{index.unavailableReason || "Market index data is currently unavailable."}</p>
      </div>
    );
  }

  const path = pointsToPath(index.trend, 600, 160, 14);
  const rising = index.changePercent >= 0;
  const color = rising ? "#00d897" : "#f0616d";

  return (
    <div className="index-details-page">
      <Link to="/markets" className="index-back-button">← Back to Markets</Link>

      <h1>{name}</h1>
      <p className="index-details-description">{index.description}</p>
      <small>{index.source || "Market data"} · delayed{index.timestamp ? ` · ${index.timestamp}` : ""}</small>

      <section className="index-details-card">
        <p>Index Value</p>
        <h2>{formatNumber(index.value)}</h2>
        <p className={changeClass(index.changePercent)}>{formatPercent(index.changePercent)}</p>

        <div className="index-detail-chart">
          <svg viewBox="0 0 600 160" role="img" aria-label={`${name} trend chart`} preserveAspectRatio="none">
            <defs>
              <linearGradient id="chartFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity="0.3" />
                <stop offset="100%" stopColor={color} stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d={`${path} L600 160 L0 160 Z`} fill="url(#chartFill)" />
            <path d={path} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>

        <p className="index-chart-caption">Recent trend</p>
      </section>
    </div>
  );
}

export default IndexDetails;
