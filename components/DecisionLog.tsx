'use client';
import { useCallback, useEffect, useState } from 'react';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { explorerTx, matchTrades, parseDecision, type DecisionRecord } from '@/lib/memo';
import { CLUSTER } from './Providers';
import type { PairResult } from './types';

interface Entry { sig: string; rec: DecisionRecord; blockTime: number | null }

const fmtZ = (z: number) => (z >= 0 ? '' : '\u2212') + Math.abs(z).toFixed(2);

/** Reads this wallet's decision memos back from Solana and compares them with the current scan. */
export default function DecisionLog({ pairs, refreshKey }: { pairs: PairResult[]; refreshKey: number }) {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const [rows, setRows] = useState<Entry[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!publicKey) return;
    setLoading(true); setErr(null);
    try {
      const sigs = await connection.getSignaturesForAddress(publicKey, { limit: 200 });
      const out: Entry[] = [];
      for (const s of sigs) {
        if (s.err) continue;
        const rec = parseDecision(s.memo);
        if (rec) out.push({ sig: s.signature, rec, blockTime: s.blockTime ?? null });
      }
      setRows(out);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'RPC error');
    } finally { setLoading(false); }
  }, [connection, publicKey]);

  useEffect(() => { load(); }, [load, refreshKey]);

  if (!publicKey) return <p className="muted">Connect a wallet to see your onchain decision log.</p>;

  const results = matchTrades(rows);

  const findNow = (r: DecisionRecord) =>
    pairs.find((p) => (p.a.address === r.am && p.b.address === r.bm) || (p.a.address === r.bm && p.b.address === r.am));

  return (
    <div>
      <div className="row-between">
        <span className="muted">{rows.length} decision(s) on {CLUSTER}, read from Solana, not from our server.</span>
        <button className="btn ghost" onClick={load} disabled={loading}>{loading ? 'Loading…' : 'Reload'}</button>
      </div>
      {err && <p className="error">{err}</p>}
      {rows.length > 0 && (
        <div className="scroll-x"><table className="table">
          <thead><tr><th>When (UTC)</th><th>Pair</th><th>Decision</th><th>z then</th><th>z now</th><th>Since then</th><th>Trade result</th><th>Tx</th></tr></thead>
          <tbody>
            {rows.map(({ sig, rec, blockTime }) => {
              const now = findNow(rec);
              // If the pair is listed in the opposite order now, z flips sign.
              const zNow = now ? (now.a.address === rec.am ? now.z : -now.z) : null;
              let verdict = 'Pair not in current scan';
              if (zNow !== null) {
                const moved = Math.abs(zNow) - Math.abs(rec.z);
                verdict = Math.abs(zNow) < 0.5 ? 'Reverted to mean' : Math.abs(moved) < 0.05 ? 'No change yet' : moved < 0 ? 'Moving toward mean' : 'Moved further away';
              }
              return (
                <tr key={sig}>
                  <td>{blockTime ? new Date(blockTime * 1000).toISOString().slice(0, 16).replace('T', ' ') : '–'}</td>
                  <td>{rec.a}/{rec.b}</td>
                  <td><span className={`pill ${rec.d}`}>{rec.d}</span></td>
                  <td>{rec.z.toFixed(2)}</td>
                  <td>{zNow === null ? '–' : zNow.toFixed(2)}</td>
                  <td>{verdict}</td>
                  <td>{(() => {
                    if (rec.d !== 'exit') return <span className="muted">–</span>;
                    const r = results.get(sig);
                    if (!r) return <span className="muted">No matching Enter</span>;
                    const label = r.verdict === 'closed' ? `Gap closed ${Math.round(r.closedPct)}%`
                      : r.verdict === 'widened' ? `Gap widened ${Math.round(-r.closedPct)}%` : 'Flat, gap unchanged';
                    return (
                      <span title={`z at enter ${fmtZ(r.zIn)}, z at exit ${fmtZ(r.zOut)}`}>
                        <span className="muted">z {fmtZ(r.zIn)} → {fmtZ(r.zOut)}</span>{' '}
                        <span className={`pill result-${r.verdict}`}>{label}</span>
                      </span>
                    );
                  })()}</td>
                  <td><a href={explorerTx(sig, CLUSTER)} target="_blank" rel="noopener noreferrer">{sig.slice(0, 8)}…</a></td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      )}
    </div>
  );
}
