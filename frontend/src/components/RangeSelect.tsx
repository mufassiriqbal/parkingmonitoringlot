export type ReportRange = "6h" | "24h" | "7d" | "all";

interface RangeSelectProps {
  value: ReportRange;
  onChange: (value: ReportRange) => void;
}

const ranges: { value: ReportRange; label: string }[] = [
  { value: "6h", label: "6 h" },
  { value: "24h", label: "24 h" },
  { value: "7d", label: "7 d" },
  { value: "all", label: "All loaded" },
];

export default function RangeSelect({ value, onChange }: RangeSelectProps) {
  return (
    <div className="segmented" role="group" aria-label="Report time range">
      {ranges.map((range) => (
        <button
          aria-pressed={value === range.value}
          className={value === range.value ? "is-selected" : ""}
          key={range.value}
          onClick={() => onChange(range.value)}
          type="button"
        >
          {range.label}
        </button>
      ))}
    </div>
  );
}
