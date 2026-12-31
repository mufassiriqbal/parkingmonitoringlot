"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";

export interface LineChartPoint {
  x: number;
  y: number;
}

interface LineChartProps {
  points: LineChartPoint[];
  height?: number;
  yLabel?: string;
  xFormat: (ms: number) => string;
  capacity?: number;
  loading?: boolean;
}

export default function LineChart({
  points,
  height = 240,
  yLabel,
  xFormat,
  capacity,
  loading = false,
}: LineChartProps) {
  const chartRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const gradientId = `occupancy-gradient-${useId().replace(/:/g, "")}`;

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
  if (loading) {
    return (
      <div className="chart chart-skeleton" aria-busy="true" role="status">
        <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} aria-hidden="true">
          {[0, 1, 2, 3].map((row) => (
            <rect
              key={row}
              x="48"
              y={24 + row * ((height - 56) / 4)}
              width={width - 66}
              height="1"
              fill="rgba(148, 163, 184, 0.13)"
            />
          ))}
          <path
            d={`M 50 ${height * 0.68} L ${width * 0.3} ${height * 0.68} L ${width * 0.3} ${height * 0.53} L ${width * 0.58} ${height * 0.53} L ${width * 0.58} ${height * 0.38} L ${width - 20} ${height * 0.38}`}
            fill="none"
            stroke="rgba(148, 163, 184, 0.24)"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    );
  }
  if (data.length < 2) {
    return <p className="chart-empty">Not enough data yet. Charts fill in as slots change.</p>;
  }

  const margin = { top: 18, right: 16, bottom: 38, left: 42 };
  const plotWidth = Math.max(1, width - margin.left - margin.right);
  const plotHeight = Math.max(1, height - margin.top - margin.bottom);
  const xMin = data[0].x;
  const xMax = Math.max(data[data.length - 1].x, xMin + 1);
  const rawYMax = Math.max(1, capacity ?? 0, ...data.map((point) => point.y));
  const yStep = Math.max(1, Math.ceil(rawYMax / 4));
  const yMax = yStep * 4;
  const x = (value: number) =>
    margin.left + ((value - xMin) / (xMax - xMin)) * plotWidth;
  const y = (value: number) =>
    margin.top + plotHeight - (value / yMax) * plotHeight;
  const yTicks = Array.from({ length: 5 }, (_, index) => yStep * index);
  const xTicks = Array.from({ length: 4 }, (_, index) => {
    const ratio = index / 3;
    return { value: xMin + (xMax - xMin) * ratio, position: margin.left + plotWidth * ratio };
  });
  const linePath = data.slice(1).reduce((path, point, index) => {
    const previous = data[index];
    const previousX = x(previous.x);
    const previousY = y(previous.y);
    const pointX = x(point.x);
    const pointY = y(point.y);
    const radius = Math.min(7, Math.max(0, (pointX - previousX) / 3));
    const direction = Math.sign(pointY - previousY);
    return `${path} L ${pointX - radius} ${previousY} Q ${pointX} ${previousY} ${pointX} ${previousY + direction * radius} L ${pointX} ${pointY - direction * radius} Q ${pointX} ${pointY} ${pointX + radius} ${pointY}`;
  }, `M ${x(data[0].x)} ${y(data[0].y)}`);
  const firstPoint = data[0];
  const lastPoint = data[data.length - 1];
  const baseline = margin.top + plotHeight;
  const areaPath = `${linePath} L ${x(lastPoint.x)} ${baseline} L ${x(firstPoint.x)} ${baseline} Z`;
  const hoveredPoint = hoveredIndex === null ? null : data[hoveredIndex] ?? null;

  const pointAtPointer = (event: ReactPointerEvent<SVGSVGElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    if (bounds.width <= 0) return;
    const pointerX = ((event.clientX - bounds.left) / bounds.width) * width;
    const valueX = xMin + ((pointerX - margin.left) / plotWidth) * (xMax - xMin);
    let nearestIndex = 0;
    for (let index = 1; index < data.length; index += 1) {
      if (Math.abs(data[index].x - valueX) < Math.abs(data[nearestIndex].x - valueX)) {
        nearestIndex = index;
      }
    }
    setHoveredIndex(nearestIndex);
  };

  const tooltipX = hoveredPoint
    ? Math.max(margin.left, Math.min(x(hoveredPoint.x) - 66, width - margin.right - 136))
    : 0;
  const tooltipY = hoveredPoint ? Math.max(margin.top + 4, y(hoveredPoint.y) - 46) : 0;

  return (
    <div className="chart" ref={chartRef}>
      <svg
        className="chart-svg"
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        height={height}
        role="img"
        aria-label={yLabel ? `${yLabel} over time` : "Line chart"}
        onPointerMove={pointAtPointer}
        onPointerDown={(event) => {
          if (event.pointerType === "touch") pointAtPointer(event);
        }}
        onPointerLeave={(event) => {
          if (event.pointerType !== "touch") setHoveredIndex(null);
        }}
        style={{ touchAction: "pan-y" }}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2dd4bf" stopOpacity="0.15" />
            <stop offset="100%" stopColor="#2dd4bf" stopOpacity="0" />
          </linearGradient>
        </defs>
        <style>{`
          @keyframes occupancy-line-draw {
            from { stroke-dashoffset: 1; opacity: 0.35; }
            to { stroke-dashoffset: 0; opacity: 1; }
          }
          .occupancy-line-reveal {
            stroke-dasharray: 1;
            animation: occupancy-line-draw 300ms ease-out both;
          }
          .occupancy-area-reveal { animation: occupancy-area-fade 300ms ease-out both; }
          @keyframes occupancy-area-fade { from { opacity: 0; } to { opacity: 1; } }
          @media (prefers-reduced-motion: reduce) {
            .occupancy-line-reveal, .occupancy-area-reveal { animation: none !important; }
          }
        `}</style>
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
                strokeDasharray="3 5"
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
        {typeof capacity === "number" && capacity >= 0 && (
          <g>
            <line
              x1={margin.left}
              x2={width - margin.right}
              y1={y(capacity)}
              y2={y(capacity)}
              stroke="#94a3b8"
              strokeDasharray="6 5"
              strokeWidth="1.25"
              vectorEffect="non-scaling-stroke"
            />
            <text
              x={width - margin.right - 2}
              y={Math.max(margin.top + 11, y(capacity) - 5)}
              textAnchor="end"
              fill="#94a3b8"
              fontSize="11"
              fontFamily="ui-monospace, monospace"
            >
              Capacity {capacity}
            </text>
          </g>
        )}
        <path
          className="chart-area occupancy-area-reveal"
          d={areaPath}
          style={{ fill: `url(#${gradientId})` }}
        />
        <path
          className="chart-line occupancy-line-reveal"
          d={linePath}
          pathLength={1}
          fill="none"
          stroke="#2dd4bf"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
        <circle
          className="chart-point"
          cx={x(lastPoint.x)}
          cy={y(lastPoint.y)}
          r="3.5"
          fill="#2dd4bf"
        />
        {hoveredPoint && (
          <g pointerEvents="none">
            <line
              x1={x(hoveredPoint.x)}
              x2={x(hoveredPoint.x)}
              y1={margin.top}
              y2={baseline}
              stroke="#94a3b8"
              strokeDasharray="3 4"
              strokeWidth="1"
            />
            <circle
              cx={x(hoveredPoint.x)}
              cy={y(hoveredPoint.y)}
              r="5"
              fill="#0b1220"
              stroke="#2dd4bf"
              strokeWidth="2.5"
            />
            <g transform={`translate(${tooltipX}, ${tooltipY})`}>
              <rect
                width="136"
                height="38"
                rx="7"
                fill="#16233a"
                stroke="rgba(148, 163, 184, 0.28)"
              />
              <text x="9" y="15" fill="#94a3b8" fontSize="10" fontFamily="ui-monospace, monospace">
                {xFormat(hoveredPoint.x)}
              </text>
              <text x="9" y="30" fill="#e2e8f0" fontSize="11" fontWeight="700">
                {hoveredPoint.y} occupied
              </text>
            </g>
          </g>
        )}
      </svg>
    </div>
  );
}
