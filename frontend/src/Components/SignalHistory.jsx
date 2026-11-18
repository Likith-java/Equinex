import { formatOhlcTime } from "../technical-analysis/candles.js";

export default function SignalHistory({ signals = [] }) {
    const latestSignals = [...signals].reverse().slice(0, 40);

    return (
        <section className="technical-analysis-card technical-signal-history">
            <div className="technical-card-heading">
                <div>
                    <h3>Historical signal timestamps</h3>
                    <p>Pattern and crossover events are recorded on their confirming candle.</p>
                </div>
                <span className="technical-count">{signals.length} signals</span>
            </div>

            {latestSignals.length ? (
                <ul className="technical-pattern-list">
                    {latestSignals.map((signal) => (
                        <li
                            className="technical-pattern-item technical-signal-history-item"
                            key={`${signal.pattern || signal.type}-${signal.index}`}
                        >
                            <span className={`technical-signal-dot ${signal.direction}`} aria-hidden="true" />
                            <span className="technical-pattern-copy">
                                <strong>{signal.pattern || signal.type}</strong>
                                <small>{formatOhlcTime(signal.time, signal.index)}</small>
                            </span>
                            <span className={`technical-direction ${signal.direction}`}>
                                Potential {signal.direction}
                            </span>
                        </li>
                    ))}
                </ul>
            ) : (
                <p className="technical-empty-note">No enabled historical pattern or crossover signals were detected.</p>
            )}
            {signals.length > latestSignals.length && (
                <p className="technical-subtle-note">
                    Showing the latest {latestSignals.length} of {signals.length} signals.
                </p>
            )}
        </section>
    );
}
