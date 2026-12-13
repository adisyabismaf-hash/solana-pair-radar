'use client';
import { useState } from 'react';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { WalletMultiButton } from '@solana/wallet-adapter-react-ui';
import { decisionTx, encodeDecision, explorerTx, type Decision } from '@/lib/memo';
import { CLUSTER } from './Providers';
import ZChart from './ZChart';
import { IconArrowIn, IconArrowOut, IconDown, IconMinus, IconUp, StatusPill } from './Icons';
import type { PairResult, Settings } from './types';

const pct = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? '–' : `${(x * 100).toFixed(d)}%`);
const signed = (x: number, d = 2) => `${x >= 0 ? '+' : ''}${x.toFixed(d)}`;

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
  const hot = Math.abs(p.z) >= settings.entryZ;
  const meaning = p.z >= 0 ? `${p.a.symbol} is rich vs ${p.b.symbol}` : `${p.a.symbol} is cheap vs ${p.b.symbol}`;
  const decisions: { d: Decision; label: string; Icon: typeof IconArrowIn; primary?: boolean }[] = [
    { d: 'enter', label: 'I take this trade', Icon: IconArrowIn, primary: true },
    { d: 'skip', label: 'I skip it', Icon: IconMinus },
    { d: 'exit', label: 'I closed it', Icon: IconArrowOut },
  ];

  return (
    <div className="card sticky">
      <div className="detail-head">
        <div>
          <div className="detail-title">
            <span>{p.a.symbol}<span className="sep">/</span>{p.b.symbol}</span>
            <StatusPill status={p.status} large />
          </div>
          <div className="detail-sub">{p.bars} hourly bars · hedge ratio β {p.beta.toFixed(2)}</div>
        </div>
        <div className="hero">
          <div className="hero-v num" style={{ color: hot ? 'var(--text)' : 'var(--text-2)' }}>{signed(p.z)}</div>
          <div className="hero-l">z now · {meaning}</div>
        </div>
      </div>

      <div className={`callout ${p.status}`}>
        <div className="action">{p.action}</div>
        {p.longOnly && <div className="alt">{p.longOnly}</div>}
      </div>

      <ZChart data={p.zHistory} entry={settings.entryZ} exit={settings.exitZ} stop={settings.stopZ} win={settings.window} />

      <div className="section">
        <h3>Relationship</h3>
        <div className="grid4">
          <Stat label="z now" value={signed(p.z)} />
          <Stat label="Hedge ratio β" value={p.beta.toFixed(2)} hint={`ln ${p.a.symbol} = α + β·ln ${p.b.symbol}`} />
          <Stat label="Half-life" value={p.halfLifeBars == null ? 'none' : `${p.halfLifeBars.toFixed(1)} h`} hint="How long a gap usually takes to shrink by half" />
          <Stat label="Return correlation" value={p.corr.toFixed(2)} hint="Correlation of hourly returns" />
        </div>
      </div>

      <div className="section">
        <h3>Out-of-sample check</h3>
        <p className="section-note">β fitted on the first 60% of history; trades simulated only on the last {bt.testBars} hours with past-only z. Costs {settings.feeBps} bps per swap, 4 swaps per round trip. A sanity check, not a promise of profit.</p>
        <div className="grid4">
          <Stat label="Trades" value={String(bt.n)} />
          <Stat label="Win rate" value={pct(bt.winRate, 0)} />
          <Stat label="Avg per trade" value={pct(bt.avgRet, 2)} delta={bt.n > 0 ? bt.avgRet : undefined} />
          <Stat label="Total return" value={pct(bt.totalRet, 2)} delta={bt.n > 0 ? bt.totalRet : undefined} />
        </div>
        <p className="note">Max drawdown in the test window: {pct(bt.maxDrawdown, 2)}.</p>
      </div>

      <div className="section">
        <h3>Why this status</h3>
        <ul className="reasons">{p.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
      </div>

      <div className="section">
        <h3>Log your decision on Solana</h3>
        <p className="section-note">Sends a small memo transaction from your wallet on {CLUSTER} with the pair, z-score and hedge ratio right now. No tokens move. Later you can see whether the gap actually closed.</p>
        {!publicKey ? <WalletMultiButton /> : (
          <div className="decide">
            {decisions.map(({ d, label, Icon, primary }) => (
              <button key={d} className={`btn${primary ? ' primary' : ''}`} disabled={!!busy} onClick={() => log(d)}>
                {busy === d ? <><span className="spin" /> Confirm in wallet…</> : <><Icon /> {label}</>}
              </button>
            ))}
          </div>
        )}
        {msg && (
          <p className={`note ${msg.ok ? 'ok' : 'error'}`}>
            {msg.text} {msg.sig && <a href={explorerTx(msg.sig, CLUSTER)} target="_blank" rel="noopener noreferrer">View transaction</a>}
          </p>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, hint, delta }: { label: string; value: string; hint?: string; delta?: number }) {
  return (
    <div className="stat" title={hint}>
      <div className="stat-v num">
        {value}
        {delta != null && Number.isFinite(delta) && (
          delta > 0 ? <span className="delta up"><IconUp /> gain</span>
            : delta < 0 ? <span className="delta down"><IconDown /> loss</span>
              : <span className="delta flat">flat</span>
        )}
      </div>
      <div className="stat-l">{label}</div>
    </div>
  );
}
