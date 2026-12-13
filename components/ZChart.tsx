'use client';
/** Z-score history with entry/exit/stop bands. Plain SVG, no chart library. */
export default function ZChart({ data, entry, exit, stop }: { data: { t: number; z: number }[]; entry: number; exit: number; stop: number }) {
  const W = 640, H = 200, P = 28;
  if (data.length < 2) return <div className="muted">Not enough history to chart.</div>;
  const lim = Math.max(stop + 0.5, ...data.map((d) => Math.abs(d.z)));
  const t0 = data[0].t, t1 = data[data.length - 1].t;
  const x = (t: number) => P + ((t - t0) / Math.max(1, t1 - t0)) * (W - 2 * P);
  const y = (z: number) => H / 2 - (z / lim) * (H / 2 - 10);
  const path = data.map((d, i) => `${i ? 'L' : 'M'}${x(d.t).toFixed(1)},${y(d.z).toFixed(1)}`).join(' ');
  const band = (v: number, cls: string, label: string) => (
    <g key={label}>
      <line x1={P} x2={W - P} y1={y(v)} y2={y(v)} className={cls} />
      <line x1={P} x2={W - P} y1={y(-v)} y2={y(-v)} className={cls} />
      <text x={W - P + 3} y={y(v) + 4} className="axis">{label}</text>
    </g>
  );
  const last = data[data.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="zchart" role="img" aria-label="Rolling z-score of the spread">
      <line x1={P} x2={W - P} y1={y(0)} y2={y(0)} className="zero" />
      {band(exit, 'band-exit', `±${exit}`)}
      {band(entry, 'band-entry', `±${entry}`)}
      {band(stop, 'band-stop', `±${stop}`)}
      <path d={path} className="zline" />
      <circle cx={x(last.t)} cy={y(last.z)} r={4} className="zdot" />
      <text x={P} y={H - 4} className="axis">{new Date(t0 * 1000).toISOString().slice(0, 10)}</text>
      <text x={W - P} y={H - 4} className="axis" textAnchor="end">{new Date(t1 * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC</text>
    </svg>
  );
}
