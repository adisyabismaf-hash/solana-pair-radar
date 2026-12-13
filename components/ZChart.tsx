'use client';
import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

/**
 * Rolling z-score of the spread with shaded exit / entry / stop zones.
 * Plain SVG, no chart library. Hover (or arrow keys) shows a crosshair and the value.
 */
export default function ZChart({ data, entry, exit, stop, win }: { data: { t: number; z: number }[]; entry: number; exit: number; stop: number; win?: number }) {
  const W = 720, H = 260, L = 36, R = 14, T = 12, B = 26;
  const ref = useRef<SVGSVGElement>(null);
  const [hi, setHi] = useState<number | null>(null);

  const g = useMemo(() => {
    if (data.length < 2) return null;
    const lim = Math.ceil(Math.max(stop + 0.5, ...data.map((d) => Math.abs(d.z))) * 2) / 2;
    const t0 = data[0].t, t1 = data[data.length - 1].t;
    const x = (t: number) => L + ((t - t0) / Math.max(1, t1 - t0)) * (W - L - R);
    const y = (z: number) => T + ((lim - z) / (2 * lim)) * (H - T - B);
    const path = data.map((d, i) => `${i ? 'L' : 'M'}${x(d.t).toFixed(1)},${y(d.z).toFixed(1)}`).join('');
    const xs = data.map((d) => x(d.t));
    const nTicks = 4;
    const xticks = Array.from({ length: nTicks }, (_, i) => t0 + ((t1 - t0) * (i + 0.5)) / nTicks);
    return { lim, x, y, path, xs, xticks };
  }, [data, stop]);

  if (!g) return <div className="empty">Not enough history to chart.</div>;
  const { lim, x, y, path, xs, xticks } = g;

  const nearest = (vx: number) => {
    let lo = 0, hi2 = xs.length - 1;
    while (hi2 - lo > 1) { const m = (lo + hi2) >> 1; if (xs[m] < vx) lo = m; else hi2 = m; }
    return vx - xs[lo] < xs[hi2] - vx ? lo : hi2;
  };
  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setHi(nearest(((e.clientX - r.left) / r.width) * W));
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const step = e.shiftKey ? 24 : 1;
    setHi((h) => Math.max(0, Math.min(data.length - 1, (h ?? data.length - 1) + (e.key === 'ArrowLeft' ? -step : step))));
  };

  const last = data[data.length - 1];
  const fmtDay = (t: number) => new Date(t * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const fmtFull = (t: number) => `${new Date(t * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  const zone = (a: number, b: number, cls: string) => <rect x={L} width={W - L - R} y={y(b)} height={Math.max(0, y(a) - y(b))} className={cls} />;
  const yticks = [stop, entry, 0, -entry, -stop];
  const h = hi == null ? null : data[hi];

  return (
    <div className="zwrap">
      <svg
        ref={ref} viewBox={`0 0 ${W} ${H}`} className="zchart" role="img" tabIndex={0}
        aria-label={`Rolling z-score of the spread over ${data.length} hours. Latest ${last.z.toFixed(2)}. Entry band ±${entry}, exit ±${exit}, stop ±${stop}. Use arrow keys to read values.`}
        onPointerMove={onMove} onPointerLeave={() => setHi(null)} onKeyDown={onKey} onBlur={() => setHi(null)}
      >
        {zone(stop, lim, 'zone-stop')}
        {zone(-lim, -stop, 'zone-stop')}
        {zone(entry, stop, 'zone-entry')}
        {zone(-stop, -entry, 'zone-entry')}
        {zone(-exit, exit, 'zone-exit')}
        {yticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className={v === 0 ? 'zero' : Math.abs(v) === stop ? 'line-stop' : 'line-entry'} />
            <text x={L - 6} y={y(v) + 4} textAnchor="end" className="tick">{v > 0 ? `+${v}` : v}</text>
          </g>
        ))}
        {xticks.map((t) => <text key={t} x={x(t)} y={H - 6} textAnchor="middle" className="tick">{fmtDay(t)}</text>)}
        <path d={path} className="zline" />
        <circle cx={x(last.t)} cy={y(last.z)} r={4.5} className="zdot" />
        {h && (
          <g>
            <line x1={xs[hi!]} x2={xs[hi!]} y1={T} y2={H - B} className="cross" />
            <circle cx={xs[hi!]} cy={y(h.z)} r={4.5} className="zdot" />
          </g>
        )}
      </svg>
      {h && (
        <div className="tip" style={{ left: `${Math.min(88, Math.max(12, (xs[hi!] / W) * 100))}%`, top: `${(y(h.z) / H) * 100}%`, marginTop: -10 }}>
          <b>z {h.z >= 0 ? '+' : ''}{h.z.toFixed(2)}</b>
          {fmtFull(h.t)}
        </div>
      )}
      <div className="legend">
        <span><i className="sw line" /> z-score{win ? ` (${win}h rolling)` : ''}</span>
        <span><i className="sw exit" /> Exit zone ±{exit}</span>
        <span><i className="sw entry" /> Entry zone ±{entry}</span>
        <span><i className="sw stop" /> Stop beyond ±{stop}</span>
      </div>
    </div>
  );
}
