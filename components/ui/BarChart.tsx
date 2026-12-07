// A small bar chart drawn as SVG (no chart library). Server-rendered, readable by screen readers through the
// table-like <title> on every bar, and it scales to any width.
export default function BarChart({
  data, height = 120, label, format = (n) => String(n),
}: { data: { label: string; value: number }[]; height?: number; label: string; format?: (n: number) => string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const w = 100 / Math.max(1, data.length);
  return (
    <figure aria-label={label} className="w-full">
      <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className="w-full" style={{ height }} role="img">
        {data.map((d, i) => {
          const h = Math.max(d.value > 0 ? 1.5 : 0, (d.value / max) * (height - 4));
          return (
            <rect key={d.label + i} x={i * w + w * 0.12} y={height - h} width={w * 0.76} height={h} className="fill-current text-bk-gold-light">
              <title>{`${d.label}: ${format(d.value)}`}</title>
            </rect>
          );
        })}
      </svg>
      <figcaption className="flex justify-between font-mono text-[10px] text-bk-muted mt-1">
        <span>{data[0]?.label}</span><span>peak {format(max === 1 && data.every((d) => d.value === 0) ? 0 : max)}</span><span>{data[data.length - 1]?.label}</span>
      </figcaption>
    </figure>
  );
}
