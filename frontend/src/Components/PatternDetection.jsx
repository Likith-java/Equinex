import { formatOhlcTime } from "../technical-analysis/candles.js";

export default function PatternDetection({ patterns = [] }) {
    const latestPatterns = [...patterns].reverse().slice(0, 25);

    return (
        <section className="technical-analysis-card technical-patterns-card">
            <div className="technical-card-heading">
                <div>
                    <h3>Detected candlestick patterns</h3>
                    <p>Each marker is dated at the final candle needed to confirm that pattern.</p>
                </div>
                <span className="technical-count">{patterns.length} detected</span>
            </div>

            {latestPatterns.length ? (
                <>
                    <ul className="technical-pattern-list">
                        {latestPatterns.map((signal) => (
                            <li
                                className="technical-pattern-item"
                                key={`${signal.pattern}-${signal.index}`}
                                title={`${signal.pattern} · ${formatOhlcTime(signal.time, signal.index)}`}
                            >
                                <span className={`technical-signal-dot ${signal.direction}`} aria-hidden="true" />
                                <span className="technical-pattern-copy">
                                    <strong>{signal.pattern}</strong>
                                    <small>{formatOhlcTime(signal.time, signal.index)}</small>
                                </span>
                                <span className={`technical-direction ${signal.direction}`}>
                                    Potential {signal.direction}
                                </span>
                            </li>
                        ))}
                    </ul>
                    {patterns.length > latestPatterns.length && (
                        <p className="technical-subtle-note">
                            Showing the latest {latestPatterns.length} of {patterns.length} detections.
                        </p>
                    )}
                </>
            ) : (
                <p className="technical-empty-note">No configured candlestick patterns were detected in this history.</p>
            )}
        </section>
    );
}
