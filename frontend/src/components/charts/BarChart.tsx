"use client";

import { useEffect, useRef, useState } from "react";

interface BarChartProps {
  bars: { label: string; value: number }[];
  orientation: "vertical" | "horizontal";
  valueFormat?: (value: number) => string;
  scaleMax?: number;
  loading?: boolean;
}

export default function BarChart({
  bars,
  orientation,
  valueFormat = (value) => String(Number(value.toFixed(1))),
  scaleMax,
  loading = false,
}: BarChartProps) {
  const chartRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);

  useEffect(() => {
    const element = chartRef.current;
    if (!element) return;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry && entry.contentRect.width > 0) {
        setWidth(Math.round(entry.contentRect.width));
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [bars.length]);

  if (loading) {
    const height = orientation === "vertical" ? 200 : 180;
    return (
      <div className="chart chart-skeleton" aria-busy="true" role="status">
        <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} aria-hidden="true">
          {Array.from({ length: orientation === "vertical" ? 6 : 5 }, (_, index) => (
            <rect
              key={index}
              x={orientation === "vertical" ? 44 + index * ((width - 64) / 6) : 100}
              y={orientation === "vertical" ? height - 24 - (index % 4) * 28 : 18 + index * 30}
              width={orientation === "vertical" ? 20 : 100 + (index % 3) * 48}
              height="12"
              rx="6"
              fill="rgba(148, 163, 184, 0.16)"
            />
          ))}
        </svg>
      </div>
    );
  }

  if (bars.length === 0 || (orientation === "vertical" && !bars.some((bar) => bar.value > 0))) {
    return <p className="chart-empty">Not enough data yet. Charts fill in as slots change.</p>;
  }

  const safeBars = bars.map((bar) => ({ ...bar, value: Math.max(0, bar.value) }));
  const maxValue = Math.max(1, ...safeBars.map((bar) => bar.value));
  const peakIndex = safeBars.reduce(
    (bestIndex, bar, index) => (bar.value > safeBars[bestIndex].value ? index : bestIndex),
    0,
  );

  if (orientation === "vertical") {
    const height = 250;
    const margin = { top: 24, right: 10, bottom: 34, left: 42 };
    const plotWidth = Math.max(1, width - margin.left - margin.right);
    const plotHeight = height - margin.top - margin.bottom;
    const slotWidth = plotWidth / safeBars.length;
    const tickStep = Math.max(1, Math.ceil(maxValue / 4));
    const chartMax = tickStep * 4;

    return (
      <div className="chart" ref={chartRef}>
        <svg
          className="chart-svg"
          viewBox={`0 0 ${width} ${height}`}
          width="100%"
          height={height}
          role="img"
          aria-label="Vertical bar chart"
        >
          <style>{`
            @keyframes report-bar-grow { from { transform: scaleX(0); opacity: 0.3; } to { transform: scaleX(1); opacity: 1; } }
            .report-bar-reveal { transform-box: fill-box; transform-origin: center bottom; animation: report-bar-grow 300ms ease-out both; }
            @media (prefers-reduced-motion: reduce) { .report-bar-reveal { animation: none !important; } }
          `}</style>
          {[0, 1, 2, 3, 4].map((step) => {
            const value = tickStep * step;
            const position = margin.top + plotHeight - (plotHeight * step) / 4;
            return (
              <g key={`grid-${step}`}>
                <line
                  className="chart-gridline"
                  x1={margin.left}
                  x2={width - margin.right}
                  y1={position}
                  y2={position}
                  strokeDasharray="3 5"
                />
                <text className="chart-axis-label" x={margin.left - 7} y={position + 4} textAnchor="end">
                  {valueFormat(value)}
                </text>
              </g>
            );
          })}
          {safeBars.map((bar, index) => {
            const barWidth = Math.max(2, Math.min(18, slotWidth * 0.62));
            const barHeight = (bar.value / chartMax) * plotHeight;
            const x = margin.left + index * slotWidth + (slotWidth - barWidth) / 2;
            const y = margin.top + plotHeight - barHeight;
            const radius = Math.min(5, barWidth / 2, barHeight);
            const path = barHeight > 0
              ? `M ${x} ${y + barHeight} L ${x} ${y + radius} Q ${x} ${y} ${x + radius} ${y} L ${x + barWidth - radius} ${y} Q ${x + barWidth} ${y} ${x + barWidth} ${y + radius} L ${x + barWidth} ${y + barHeight} Z`
              : "";
            return (
              <g key={`${bar.label}-${index}`}>
                <path
                  className="chart-bar report-bar-reveal"
                  d={path}
                  fill={index === peakIndex ? "#2dd4bf" : "#475569"}
                  style={{ fill: index === peakIndex ? "#2dd4bf" : "#475569" }}
                />
                {index === peakIndex && bar.value > 0 && (
                  <text
                    className="chart-axis-label"
                    x={x + barWidth / 2}
                    y={Math.max(13, y - 7)}
                    textAnchor="middle"
                    fill="#e2e8f0"
                  >
                    {valueFormat(bar.value)}
                  </text>
                )}
                {bar.label && (
                  <text
                    className="chart-axis-label"
                    x={margin.left + index * slotWidth + slotWidth / 2}
                    y={height - 10}
                    textAnchor="middle"
                  >
                    {bar.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    );
  }

  const rowHeight = 28;
  const top = 10;
  const bottom = 10;
  const height = Math.max(180, top + bottom + safeBars.length * rowHeight);
  const longestLabel = Math.max(...safeBars.map((bar) => bar.label.length));
  const left = Math.min(150, Math.max(68, longestLabel * 7 + 12));
  const right = Math.min(132, Math.max(88, width * 0.32));
  const plotWidth = Math.max(1, width - left - right);
  const horizontalMax = scaleMax && scaleMax > 0 ? scaleMax : maxValue;

  return (
    <div className="chart" ref={chartRef}>
      <svg
        className="chart-svg"
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        height={height}
        role="img"
        aria-label="Horizontal bar chart"
      >
        <style>{`
          @keyframes report-bar-grow { from { transform: scaleX(0); opacity: 0.3; } to { transform: scaleX(1); opacity: 1; } }
          .report-horizontal-bar { transform-box: fill-box; transform-origin: left center; animation: report-bar-grow 300ms ease-out both; }
          @media (prefers-reduced-motion: reduce) { .report-horizontal-bar { animation: none !important; } }
        `}</style>
        <line className="chart-axis" x1={left} x2={left} y1={top} y2={height - bottom} />
        {safeBars.map((bar, index) => {
          const centerY = top + index * rowHeight + rowHeight / 2;
          const ratio = Math.min(1, bar.value / horizontalMax);
          const barWidth = ratio * plotWidth;
          const color = ratio >= 0.7 ? "#fb7185" : ratio >= 0.35 ? "#fbbf24" : "#34d399";
          const endLabel = `${Math.round(ratio * 100)}% · ${valueFormat(bar.value)}`;
          return (
            <g key={`${bar.label}-${index}`}>
              <text className="chart-axis-label" x={left - 8} y={centerY + 4} textAnchor="end">
                {bar.label}
              </text>
              <rect
                className="chart-track"
                x={left}
                y={centerY - 7}
                width={plotWidth}
                height="14"
              />
              <rect
                x={left}
                y={centerY - 7}
                width={barWidth}
                height="14"
                rx="7"
                ry="7"
                fill={color}
                style={{ fill: color }}
                className="chart-bar report-horizontal-bar"
              />
              <text
                className="chart-axis-label"
                x={Math.min(width - 2, left + Math.max(barWidth, 0) + 8)}
                y={centerY + 4}
                textAnchor={left + barWidth + 8 > width - 84 ? "end" : "start"}
                fill="#e2e8f0"
              >
                {endLabel}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
