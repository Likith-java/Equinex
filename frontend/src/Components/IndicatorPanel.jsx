import { useEffect, useMemo, useRef } from "react";
import {
    ColorType,
    createChart,
    createSeriesMarkers,
    HistogramSeries,
    LineSeries,
    LineStyle,
} from "lightweight-charts";
import { formatOhlcTime } from "../technical-analysis/candles.js";

function formatTimeLabel(value, index) {
    return formatOhlcTime(value, index);
}

export default function IndicatorPanel({
    title,
    labels = [],
    series = [],
    markers = [],
    light = false,
    height = 260,
    valueFormatter,
}) {
    const containerRef = useRef(null);
    const chartRef = useRef(null);
    const seriesRefs = useRef(new Map());
    const markerApiRef = useRef(null);
    const labelsRef = useRef(new Map());
    const chartSeries = useMemo(
        () =>         series.map(({ id, name, type, color, lineStyle, lineWidth }) => ({
            id,
            name,
            type: type || "line",
            color,
            lineStyle,
            lineWidth,
        })),
        [series]
    );
    const chartSeriesKey = JSON.stringify(chartSeries);

    useEffect(() => {
        labelsRef.current = new Map(labels.map((label, index) => [
            index + 1,
            formatTimeLabel(label, index),
        ]));
    }, [labels]);

    useEffect(() => {
        const container = containerRef.current;
        if (!container) return undefined;
        const seriesConfiguration = JSON.parse(chartSeriesKey);

        const chart = createChart(container, {
            autoSize: true,
            height,
            layout: {
                background: { type: ColorType.Solid, color: "transparent" },
                textColor: light ? "#64748b" : "#94a3b8",
                fontFamily: "Inter, Arial, sans-serif",
            },
            grid: {
                vertLines: { color: light ? "rgba(148, 163, 184, 0.12)" : "rgba(148, 163, 184, 0.08)" },
                horzLines: { color: light ? "rgba(148, 163, 184, 0.2)" : "rgba(148, 163, 184, 0.12)" },
            },
            rightPriceScale: { borderColor: light ? "#e2e8f0" : "#1d405c" },
            timeScale: {
                borderColor: light ? "#e2e8f0" : "#1d405c",
                tickMarkFormatter: (time) => labelsRef.current.get(Number(time)) || "",
            },
            localization: {
                ...(valueFormatter ? { priceFormatter: valueFormatter } : {}),
                timeFormatter: (time) => labelsRef.current.get(Number(time)) || "",
            },
            crosshair: {
                vertLine: { color: "#398bff" },
                horzLine: { color: "#398bff" },
            },
        });
        const seriesMap = new Map();
        let markerApi = null;

        seriesConfiguration.forEach((item) => {
            const instance = chart.addSeries(
                item.type === "histogram" ? HistogramSeries : LineSeries,
                {
                    color: item.color,
                    lineWidth: item.lineWidth || 2,
                    lineStyle: item.lineStyle === "dashed" ? LineStyle.Dashed : LineStyle.Solid,
                    priceLineVisible: false,
                    lastValueVisible: false,
                    crosshairMarkerVisible: item.type !== "histogram",
                }
            );
            seriesMap.set(item.id, instance);
            if (!markerApi && item.id === "price") {
                markerApi = createSeriesMarkers(instance, []);
            }
        });

        chartRef.current = chart;
        seriesRefs.current = seriesMap;
        markerApiRef.current = markerApi;
        chart.timeScale().fitContent();

        return () => {
            chart.remove();
            chartRef.current = null;
            seriesRefs.current = new Map();
            markerApiRef.current = null;
        };
    }, [chartSeriesKey, height, light, valueFormatter]);

    useEffect(() => {
        if (!chartRef.current) return;

        series.forEach((item) => {
            const chartSeriesApi = seriesRefs.current.get(item.id);
            if (!chartSeriesApi) return;
            const data = item.values.flatMap((value, index) => {
                if (!Number.isFinite(value)) return [];
                const point = { time: index + 1, value };
                if (item.type === "histogram") {
                    point.color = value >= 0 ? "#00c087" : "#ff4d6d";
                }
                return [point];
            });
            chartSeriesApi.setData(data);
        });

        markerApiRef.current?.setMarkers(markers.map((marker) => ({
            time: marker.index + 1,
            position: marker.direction === "bullish" ? "belowBar" : "aboveBar",
            color: marker.direction === "bullish" ? "#00c087" : "#ff4d6d",
            shape: marker.direction === "bullish" ? "arrowUp" : "arrowDown",
            text: marker.pattern,
            size: 1,
        })));
        chartRef.current.timeScale().fitContent();
    }, [labels, markers, series]);

    return (
        <section className="technical-analysis-card indicator-chart-card">
            <div className="technical-card-heading">
                <h3>{title}</h3>
            </div>
            <div className="technical-series-legend" aria-label={`${title} series`}>
                {series.map((item) => (
                    <span key={item.id}>
                        <i
                            aria-hidden="true"
                            className={item.type === "histogram" ? "histogram" : item.lineStyle || ""}
                            style={{ "--series-color": item.color }}
                        />
                        {item.name || item.id}
                    </span>
                ))}
            </div>
            <div
                ref={containerRef}
                className="technical-indicator-chart"
                role="img"
                aria-label={title}
                style={{ height }}
            />
        </section>
    );
}
