interface MiniSparklineProps {
  values: number[];
  color?: string;
  width?: number;
  height?: number;
  ariaLabel?: string;
}

export function MiniSparkline({
  values,
  color = 'var(--accent-sky)',
  width = 88,
  height = 24,
  ariaLabel = 'Trend sparkline',
}: MiniSparklineProps) {
  if (values.length < 2) {
    return <span className="font-mono text-[11px] text-zinc-600">—</span>;
  }

  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const padY = 2;
  const usableH = height - padY * 2;
  const stepX = width / (values.length - 1);

  const coords = values.map((v, i) => {
    const x = Math.round(i * stepX * 10) / 10;
    const y = Math.round((padY + usableH - ((v - min) / span) * usableH) * 10) / 10;
    return `${x},${y}`;
  });

  const linePoints = coords.join(' ');
  const areaPoints = `0,${height} ${linePoints} ${width},${height}`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={ariaLabel}
      className="inline-block shrink-0 overflow-visible"
    >
      <polygon points={areaPoints} fill={color} fillOpacity="0.14" />
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={linePoints}
      />
    </svg>
  );
}
