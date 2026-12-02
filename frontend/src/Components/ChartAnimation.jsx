import { useEffect, useMemo, useRef } from "react";
import { useReducedMotion } from "framer-motion";
import {
  ColorType,
  createChart,
  createSeriesMarkers,
  HistogramSeries,
  LineSeries,
} from "lightweight-charts";
import { formatOhlcTime, normalizeOhlcCandles } from "../technical-analysis/candles.js";
import { calculateTechnicalAnalysis } from "../technical-analysis/indicatorEngine.js";

function makeChartData(labels = [], values = [], candles = []) {
  if (candles.length) {
    return candles.map((candle, index) => ({
      time: index + 1,
      value: candle.close,
      label: candle.time === null
        ? labels[index] || `Bar ${index + 1}`
        : formatOhlcTime(candle.time, index),
    }));
  }

  const length = Math.min(labels.length, values.length);
  if (!length) return [];

  const fallbackStart = Math.floor(Date.now() / 86400000) * 86400;
  return Array.from({ length }, (_, index) => ({
    time: Number.isFinite(Date.parse(labels[index]))
      ? Math.floor(Date.parse(labels[index]) / 1000)
      : fallbackStart + index * 86400,
    value: Number(values[index]),
    label: labels[index] || "",
  })).filter((point) => Number.isFinite(point.value));
}

export default function ChartAnimation({
  labels = [],
  values = [],
  positive = true,
  lineColor: requestedLineColor,
  light = false,
  period,
  ohlc = [],
  volumes = [],
  ariaLabel = "Stock price history",
}) {
  const reduceMotion = useReducedMotion();
  const containerRef = useRef(null);
  const chartRef = useRef(null);
  const seriesRef = useRef(null);
  const volumeSeriesRef = useRef(null);
  const overlaySeriesRef = useRef(new Map());
  const markerApiRef = useRef(null);
  const animationRef = useRef(0);
  const candles = useMemo(() => normalizeOhlcCandles(ohlc), [ohlc]);
  const chartData = useMemo(
    () => makeChartData(labels, values, candles),
    [candles, labels, values]
  );
  const technicalAnalysis = useMemo(
    () => candles.length ? calculateTechnicalAnalysis(candles) : null,
    [candles]
  );
  const overlays = useMemo(() => {
    if (!technicalAnalysis) return [];
    const candidates = [
      { id: "sma-20", label: "SMA 20", color: "#398bff", values: technicalAnalysis.movingAverages.sma[20] },
      { id: "sma-50", label: "SMA 50", color: "#22d3ee", values: technicalAnalysis.movingAverages.sma[50] },
      { id: "sma-200", label: "SMA 200", color: "#fbbf24", values: technicalAnalysis.movingAverages.sma[200] },
      { id: "ema-20", label: "EMA 20", color: "#a78bfa", values: technicalAnalysis.movingAverages.ema[20] },
      { id: "ema-50", label: "EMA 50", color: "#fb923c", values: technicalAnalysis.movingAverages.ema[50] },
      { id: "bollinger-upper", label: "BB upper", color: "#60a5fa", values: technicalAnalysis.bollinger.upper },
      { id: "bollinger-middle", label: "BB middle", color: "#a5b4fc", values: technicalAnalysis.bollinger.middle },
      { id: "bollinger-lower", label: "BB lower", color: "#60a5fa", values: technicalAnalysis.bollinger.lower },
    ];
    return candidates.filter((overlay) => overlay.values.some(Number.isFinite));
  }, [technicalAnalysis]);
  const overlayConfiguration = JSON.stringify(
    overlays.map(({ id, color }) => ({ id, color }))
  );
  const lineColor = requestedLineColor || (positive ? "#00C087" : "#FF4D6D");
  const labelLookup = useMemo(
    () => Object.fromEntries(chartData.map((point) => [point.time, point.label])),
    [chartData]
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const chart = createChart(container, {
      autoSize: true,
      height: container.clientHeight || 350,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: light ? "#64748B" : "#94A3B8",
        fontFamily: "Inter, Arial, sans-serif",
      },
      grid: {
        vertLines: { color: light ? "rgba(148, 163, 184, 0.12)" : "rgba(148, 163, 184, 0.08)" },
        horzLines: { color: light ? "rgba(148, 163, 184, 0.2)" : "rgba(148, 163, 184, 0.12)" },
      },
      rightPriceScale: { borderColor: light ? "#E2E8F0" : "#1D405C" },
      timeScale: {
        borderColor: light ? "#E2E8F0" : "#1D405C",
        timeVisible: false,
        tickMarkFormatter: (time) =>
          typeof time === "number" ? labelLookup[time] || "" : "",
      },
      localization: {
        timeFormatter: (time) =>
          typeof time === "number" ? labelLookup[time] || "" : "",
      },
      crosshair: { vertLine: { color: "#398BFF" }, horzLine: { color: "#398BFF" } },
    });
    const overlayConfigurationItems = JSON.parse(overlayConfiguration);
    const series = chart.addSeries(LineSeries, {
      color: lineColor,
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: true,
      crosshairMarkerVisible: true,
    });
    const overlaySeries = new Map();
    overlayConfigurationItems.forEach((overlay) => {
      overlaySeries.set(overlay.id, chart.addSeries(LineSeries, {
        color: overlay.color,
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      }));
    });
    chartRef.current = chart;
    seriesRef.current = series;
    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceScaleId: "volume",
      priceFormat: { type: "volume" },
      lastValueVisible: false,
      priceLineVisible: false,
    });
    chart.priceScale("volume").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    volumeSeriesRef.current = volumeSeries;
    overlaySeriesRef.current = overlaySeries;
    markerApiRef.current = createSeriesMarkers(series, []);

    return () => {
      window.cancelAnimationFrame(animationRef.current);
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
      volumeSeriesRef.current = null;
      overlaySeriesRef.current = new Map();
      markerApiRef.current = null;
    };
  }, [labelLookup, light, lineColor, overlayConfiguration]);

  useEffect(() => {
    const series = seriesRef.current;
    const volumeSeries = volumeSeriesRef.current;
    const chart = chartRef.current;
    if (!series || !volumeSeries || !chart) return undefined;

    window.cancelAnimationFrame(animationRef.current);
    series.setData([]);
    volumeSeries.setData([]);
    if (!chartData.length) return undefined;
    const rawCandles = ohlc.map((candle) => ({
      volume: Number(candle.volume),
      open: Number(candle.open),
      close: Number(candle.close),
    })).filter((candle) => Number.isFinite(candle.volume) && candle.volume >= 0 && Number.isFinite(candle.open) && Number.isFinite(candle.close));
    if (rawCandles.length === chartData.length) {
      volumeSeries.setData(rawCandles.map((candle, index) => ({
        time: chartData[index].time,
        value: candle.volume,
        color: candle.close >= candle.open ? "rgba(0, 192, 135, 0.32)" : "rgba(255, 77, 109, 0.32)",
      })));
    } else if (Array.isArray(volumes) && volumes.length === chartData.length) {
      volumeSeries.setData(volumes.flatMap((volume, index) => Number.isFinite(Number(volume)) && Number(volume) >= 0 ? [{
        time: chartData[index].time,
        value: Number(volume),
        color: index === 0 || chartData[index].value >= chartData[index - 1].value ? "rgba(0, 192, 135, 0.32)" : "rgba(255, 77, 109, 0.32)",
      }] : []));
    }
    overlays.forEach((overlay) => {
      const overlaySeries = overlaySeriesRef.current.get(overlay.id);
      if (!overlaySeries) return;
      overlaySeries.setData(overlay.values.flatMap((value, index) =>
        Number.isFinite(value) ? [{ time: chartData[index].time, value }] : []
      ));
    });
    markerApiRef.current?.setMarkers((technicalAnalysis?.patterns || []).slice(-120).map((marker) => ({
      time: marker.index + 1,
      position: marker.direction === "bullish" ? "belowBar" : "aboveBar",
      color: marker.direction === "bullish" ? "#00C087" : "#FF4D6D",
      shape: marker.direction === "bullish" ? "arrowUp" : "arrowDown",
      text: marker.pattern,
      size: 1,
    })));
    if (reduceMotion) {
      series.setData(chartData.map(({ time, value }) => ({ time, value })));
      chart.timeScale().fitContent();
      return undefined;
    }

    let index = 0;
    const drawNext = () => {
      const end = Math.min(index + Math.ceil(chartData.length / 24), chartData.length);
      while (index < end) {
        const { time, value } = chartData[index];
        series.update({ time, value });
        index += 1;
      }
      if (index < chartData.length) {
        animationRef.current = window.requestAnimationFrame(drawNext);
      } else {
        chart.timeScale().fitContent();
      }
    };
    animationRef.current = window.requestAnimationFrame(drawNext);

    return () => window.cancelAnimationFrame(animationRef.current);
  }, [chartData, ohlc, overlays, period, reduceMotion, technicalAnalysis, volumes]);

  return (
    <>
      {overlays.length > 0 && (
        <div className="chart-overlay-legend" aria-label="Active technical overlays">
          {overlays.map((overlay) => (
            <span key={overlay.id}>
              <i style={{ "--overlay-color": overlay.color }} />
              {overlay.label}
            </span>
          ))}
          {technicalAnalysis?.patterns.length > 0 && <span>Pattern markers</span>}
        </div>
      )}
      <div
        ref={containerRef}
        className="real-chart"
        role="img"
        aria-label={ariaLabel}
        data-period={period}
      />
    </>
  );
}
