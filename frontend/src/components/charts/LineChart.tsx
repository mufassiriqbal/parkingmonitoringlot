"use client";

import { useEffect, useRef, useState } from "react";

export interface LineChartPoint {
  x: number;
  y: number;
}

interface LineChartProps {
  points: LineChartPoint[];
  height?: number;
  yLabel?: string;
  xFormat: (ms: number) => string;
}

export default function LineChart({
  points,
  height = 240,
  yLabel,
  xFormat,
}: LineChartProps) {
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
  }, [points.length]);

  const data = points
    .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
    .sort((a, b) => a.x - b.x);
  if (data.length < 2) {
    return <p className="chart-empty">Not enough data yet</p>;
  }

  const margin = { top: 14, right: 12, bottom: 36, left: 48 };
  const plotWidth = Math.max(1, width - margin.left - margin.right);
  const plotHeight = Math.max(1, height - margin.top - margin.bottom);
  const xMin = data[0].x;
  const xMax = Math.max(data[data.length - 1].x, xMin + 1);
  const yMax = Math.max(1, ...data.map((point) => point.y));
  const x = (value: number) =>
    margin.left + ((value - xMin) / (xMax - xMin)) * plotWidth;
  const y = (value: number) =>
    margin.top + plotHeight - (value / yMax) * plotHeight;
  const yTicks = Array.from({ length: 5 }, (_, index) => (yMax * index) / 4);
  const xTicks = Array.from({ length: 4 }, (_, index) => {
    const ratio = index / 3;
    return { value: xMin + (xMax - xMin) * ratio, position: margin.left + plotWidth * ratio };
  });
  const firstPoint = data[0];
  let previousY = y(firstPoint.y);
  const linePath = data.slice(1).reduce((path, point) => {
    const pointY = y(point.y);
    const nextPath = `${path} L ${x(point.x)} ${previousY} L ${x(point.x)} ${pointY}`;
    previousY = pointY;
    return nextPath;
  }, `M ${x(firstPoint.x)} ${previousY}`);
  const lastPoint = data[data.length - 1];

  return (
    <div className="chart" ref={chartRef}>
      <svg
        className="chart-svg"
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        height={height}
        role="img"
        aria-label={yLabel ? `${yLabel} over time` : "Line chart"}
      >
        {yTicks.map((tick, index) => {
          const position = margin.top + plotHeight - (plotHeight * index) / 4;
          return (
            <g key={`y-${index}`}>
              <line
                className="chart-gridline"
                x1={margin.left}
                x2={width - margin.right}
                y1={position}
                y2={position}
              />
              <text className="chart-axis-label" x={margin.left - 8} y={position + 4} textAnchor="end">
                {Number.isInteger(tick) ? tick : tick.toFixed(1)}
              </text>
            </g>
          );
        })}
        <line
          className="chart-axis"
          x1={margin.left}
          x2={margin.left}
          y1={margin.top}
          y2={margin.top + plotHeight}
        />
        <line
          className="chart-axis"
          x1={margin.left}
          x2={width - margin.right}
          y1={margin.top + plotHeight}
          y2={margin.top + plotHeight}
        />
        {xTicks.map((tick, index) => (
          <text
            className="chart-axis-label"
            key={`x-${index}`}
            x={tick.position}
            y={height - 10}
            textAnchor={index === 0 ? "start" : index === xTicks.length - 1 ? "end" : "middle"}
          >
            {xFormat(tick.value)}
          </text>
        ))}
        {yLabel && (
          <text
            className="chart-axis-label"
            transform={`rotate(-90 12 ${margin.top + plotHeight / 2})`}
            x="12"
            y={margin.top + plotHeight / 2}
            textAnchor="middle"
          >
            {yLabel}
          </text>
        )}
        <path className="chart-line" d={linePath} />
        <circle className="chart-point" cx={x(lastPoint.x)} cy={y(lastPoint.y)} r="3" />
      </svg>
    </div>
  );
}
