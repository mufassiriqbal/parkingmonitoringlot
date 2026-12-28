"use client";

import { useEffect, useRef, useState } from "react";

interface BarChartProps {
  bars: { label: string; value: number }[];
  orientation: "vertical" | "horizontal";
  valueFormat?: (value: number) => string;
}

export default function BarChart({
  bars,
  orientation,
  valueFormat = (value) => String(Number(value.toFixed(1))),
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

  if (bars.length === 0) {
    return <p className="chart-empty">No data in this range</p>;
  }

  const safeBars = bars.map((bar) => ({ ...bar, value: Math.max(0, bar.value) }));
  const maxValue = Math.max(1, ...safeBars.map((bar) => bar.value));

  if (orientation === "vertical") {
    const height = 250;
    const margin = { top: 16, right: 10, bottom: 34, left: 42 };
    const plotWidth = Math.max(1, width - margin.left - margin.right);
    const plotHeight = height - margin.top - margin.bottom;
    const slotWidth = plotWidth / safeBars.length;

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
          {[0, 1, 2, 3, 4].map((step) => {
            const value = (maxValue * step) / 4;
            const position = margin.top + plotHeight - (plotHeight * step) / 4;
            return (
              <g key={`grid-${step}`}>
                <line
                  className="chart-gridline"
                  x1={margin.left}
                  x2={width - margin.right}
                  y1={position}
                  y2={position}
                />
                <text className="chart-axis-label" x={margin.left - 7} y={position + 4} textAnchor="end">
                  {valueFormat(value)}
                </text>
              </g>
            );
          })}
          {safeBars.map((bar, index) => {
            const barWidth = Math.max(2, slotWidth * 0.62);
            const barHeight = (bar.value / maxValue) * plotHeight;
            const x = margin.left + index * slotWidth + (slotWidth - barWidth) / 2;
            const y = margin.top + plotHeight - barHeight;
            return (
              <g key={`${bar.label}-${index}`}>
                <rect className="chart-bar" x={x} y={y} width={barWidth} height={barHeight} />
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
  const left = Math.min(190, Math.max(92, longestLabel * 7 + 16));
  const right = 92;
  const plotWidth = Math.max(1, width - left - right);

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
        <line className="chart-axis" x1={left} x2={left} y1={top} y2={height - bottom} />
        {safeBars.map((bar, index) => {
          const centerY = top + index * rowHeight + rowHeight / 2;
          const barWidth = (bar.value / maxValue) * plotWidth;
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
                className="chart-bar"
                x={left}
                y={centerY - 7}
                width={barWidth}
                height="14"
              />
              <text className="chart-axis-label" x={left + plotWidth + 8} y={centerY + 4}>
                {valueFormat(bar.value)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
