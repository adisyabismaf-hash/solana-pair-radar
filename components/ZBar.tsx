/** Diverging bar for one z-score: gray track, blue below zero, red above, ticks at ±entry. */
export default function ZBar({ z, entry, lim, a, b }: { z: number; entry: number; lim: number; a: string; b: string }) {
  const W = 64, H = 12, mid = W / 2;
  const half = mid - 1;
  const len = Math.min(1, Math.abs(z) / lim) * half;
  const x = z >= 0 ? mid : mid - len;
  const tick = (entry / lim) * half;
  const hot = Math.abs(z) >= entry;
  const meaning = z >= 0 ? `${a} rich vs ${b}` : `${a} cheap vs ${b}`;
  return (
    <span className="zbar" title={`z ${z.toFixed(2)}: ${meaning}`}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden>
        <rect x={0} y={4} width={W} height={4} rx={2} fill="var(--mid)" />
        <rect x={x} y={2} width={Math.max(2, len)} height={8} rx={2} fill={z >= 0 ? 'var(--pos)' : 'var(--neg)'} />
        <line x1={mid} x2={mid} y1={0} y2={H} stroke="var(--text-3)" strokeWidth={1} />
        <line x1={mid - tick} x2={mid - tick} y1={1} y2={H - 1} stroke="var(--text-2)" strokeWidth={1} opacity={0.6} />
        <line x1={mid + tick} x2={mid + tick} y1={1} y2={H - 1} stroke="var(--text-2)" strokeWidth={1} opacity={0.6} />
      </svg>
      <span className="v num" style={{ color: hot ? 'var(--text)' : 'var(--text-2)' }}>{z >= 0 ? '+' : ''}{z.toFixed(2)}</span>
    </span>
  );
}
