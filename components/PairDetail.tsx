'use client';
import { useState } from 'react';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { WalletMultiButton } from '@solana/wallet-adapter-react-ui';
import { decisionTx, encodeDecision, explorerTx, type Decision } from '@/lib/memo';
import { CLUSTER } from './Providers';
import ZChart from './ZChart';
import Attribution from './Attribution';
import type { PairResult, Settings } from './types';

const pct = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? '–' : `${(x * 100).toFixed(d)}%`);

export default function PairDetail({ p, settings, onLogged }: { p: PairResult; settings: Settings; onLogged: () => void }) {
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const [busy, setBusy] = useState<Decision | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; sig?: string } | null>(null);

  async function log(d: Decision) {
    if (!publicKey) return;
    setBusy(d); setMsg(null);
    try {
      const memo = encodeDecision({ d, a: p.a.symbol, am: p.a.address, b: p.b.symbol, bm: p.b.address, z: p.z, beta: p.beta, hl: p.halfLifeBars, t: Math.floor(Date.now() / 1000) });
      const tx = decisionTx(publicKey, memo);
      const latest = await connection.getLatestBlockhash('confirmed');
      tx.recentBlockhash = latest.blockhash;
      const sig = await sendTransaction(tx, connection);
      await connection.confirmTransaction({ signature: sig, ...latest }, 'confirmed');
      setMsg({ ok: true, text: `Logged "${d}" on ${CLUSTER}.`, sig });
      onLogged();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Transaction failed' });
    } finally { setBusy(null); }
  }

  const bt = p.backtest;
  return (
    <div className="card">
      <div className="row-between">
        <h2>{p.a.symbol} / {p.b.symbol} <span className={`pill ${p.status}`}>{p.status}</span></h2>
        <Attribution />
      </div>
      <p className="action">{p.action}</p>
      {p.longOnly && <p className="muted">{p.longOnly}</p>}
      <ZChart data={p.zHistory} entry={settings.entryZ} exit={settings.exitZ} stop={settings.stopZ} />
      <div className="grid4">
        <Stat label="z now" value={p.z.toFixed(2)} />
        <Stat label="Hedge ratio β" value={p.beta.toFixed(2)} hint={`ln ${p.a.symbol} = α + β·ln ${p.b.symbol}`} />
        <Stat label="Half-life" value={p.halfLifeBars == null ? 'none' : `${p.halfLifeBars.toFixed(1)} h`} />
        <Stat label="Return corr." value={p.corr.toFixed(2)} />
      </div>
      <h3>Out-of-sample check</h3>
      <p className="muted small">β fitted on the first 60% of history, trades simulated on the last {bt.testBars} hours only. Rolling z uses past data only. Costs: {settings.feeBps} bps per swap, 4 swaps per round trip. This is a sanity check, not a promise of profit.</p>
      <div className="grid4">
        <Stat label="Trades" value={String(bt.n)} />
        <Stat label="Win rate" value={pct(bt.winRate, 0)} />
        <Stat label="Avg / trade" value={pct(bt.avgRet, 2)} />
        <Stat label="Max drawdown" value={pct(bt.maxDrawdown, 2)} />
      </div>
      <ul className="reasons">{p.reasons.map((r) => <li key={r}>{r}</li>)}</ul>

      <h3>Log your decision on Solana</h3>
      <p className="muted small">Writes a small memo transaction from your wallet ({CLUSTER}) with the pair, z-score and hedge ratio at this moment. No tokens are moved. Later you can see whether the spread actually reverted.</p>
      {!publicKey ? <WalletMultiButton /> : (
        <div className="row">
          {(['enter', 'skip', 'exit'] as Decision[]).map((d) => (
            <button key={d} className={`btn ${d === 'enter' ? 'primary' : ''}`} disabled={!!busy} onClick={() => log(d)}>
              {busy === d ? 'Confirm in wallet…' : d === 'enter' ? 'I take this trade' : d === 'skip' ? 'I skip it' : 'I closed it'}
            </button>
          ))}
        </div>
      )}
      {msg && (
        <p className={msg.ok ? 'ok' : 'error'}>
          {msg.text} {msg.sig && <a href={explorerTx(msg.sig, CLUSTER)} target="_blank" rel="noopener noreferrer">View transaction</a>}
        </p>
      )}
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return <div className="stat" title={hint}><div className="stat-v">{value}</div><div className="stat-l">{label}</div></div>;
}
