'use client';
import { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Attribution from '@/components/Attribution';
import PairDetail from '@/components/PairDetail';
import DecisionLog from '@/components/DecisionLog';
import type { ScanResponse } from '@/components/types';

const WalletMultiButton = dynamic(async () => (await import('@solana/wallet-adapter-react-ui')).WalletMultiButton, { ssr: false });

const usd = (x: number) => (x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : `$${(x / 1e3).toFixed(0)}k`);

export default function Home() {
  const [minLiq, setMinLiq] = useState(250_000);
  const [maxTokens, setMaxTokens] = useState(14);
  const [hours, setHours] = useState(720);
  const [entryZ, setEntryZ] = useState(2);
  const [skipMajors, setSkipMajors] = useState(true);
  const [data, setData] = useState<ScanResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sel, setSel] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [logKey, setLogKey] = useState(0);

  const scan = useCallback(async () => {
    setLoading(true); setErr(null);
    try {
      const r = await fetch(`/api/scan?minLiq=${minLiq}&maxTokens=${maxTokens}&hours=${hours}&entryZ=${entryZ}${skipMajors ? '' : '&majors=1'}`);
      const j = (await r.json()) as ScanResponse;
      if (!r.ok || j.error) throw new Error(j.error || `HTTP ${r.status}`);
      setData(j); setSel(0);
    } catch (e) { setErr(e instanceof Error ? e.message : 'Scan failed'); }
    finally { setLoading(false); }
  }, [minLiq, maxTokens, hours, entryZ, skipMajors]);

  useEffect(() => { scan(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pairs = data?.pairs ?? [];
  const visible = showAll ? pairs : pairs.filter((p) => p.status !== 'skip');
  const current = visible[sel];
  const counts = { signal: pairs.filter((p) => p.status === 'signal').length, stretched: pairs.filter((p) => p.status === 'stretched').length, watch: pairs.filter((p) => p.status === 'watch').length };

  return (
    <main>
      <header className="row-between">
        <div>
          <h1>Solana Pair Radar</h1>
          <p className="muted">Finds Solana token pairs that usually move together but have drifted apart, and checks whether that gap has closed before.</p>
        </div>
        <WalletMultiButton />
      </header>

      {data?.mock && <div className="banner">SAMPLE MODE: synthetic data for UI testing, not market data.</div>}

      <section className="card controls">
        <label>Min pool liquidity <select value={minLiq} onChange={(e) => setMinLiq(+e.target.value)}>
          {[50_000, 100_000, 250_000, 500_000, 1_000_000].map((v) => <option key={v} value={v}>{usd(v)}</option>)}
        </select></label>
        <label>Tokens <select value={maxTokens} onChange={(e) => setMaxTokens(+e.target.value)}>
          {[8, 10, 14, 18, 22].map((v) => <option key={v} value={v}>{v}</option>)}
        </select></label>
        <label>History <select value={hours} onChange={(e) => setHours(+e.target.value)}>
          {[[336, '14 days'], [720, '30 days'], [1000, '41 days']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select></label>
        <label>Entry |z| <select value={entryZ} onChange={(e) => setEntryZ(+e.target.value)}>
          {[1.5, 2, 2.5, 3].map((v) => <option key={v} value={v}>{v}</option>)}
        </select></label>
        <label className="check" title="SOL and its staking tokens, BTC/ETH wrappers, and large caps like HYPE, ZEC, XRP">
          <input type="checkbox" checked={skipMajors} onChange={(e) => setSkipMajors(e.target.checked)} /> Skip majors
        </label>
        <button className="btn primary" onClick={scan} disabled={loading}>{loading ? 'Scanning…' : 'Scan'}</button>
      </section>

      {err && <p className="error">Scan failed: {err}</p>}

      {data && (
        <>
          <section className="summary row-between">
            <span>{data.tokens.length} tokens · {data.pairCount} pairs · <b>{counts.signal}</b> signals · {counts.stretched} stretched · {counts.watch} watching · updated {new Date(data.generatedAt).toISOString().slice(11, 16)} UTC</span>
            <Attribution />
          </section>
          <div className="layout">
            <section className="card">
              <div className="row-between">
                <h2>Pairs</h2>
                <label className="small"><input type="checkbox" checked={showAll} onChange={(e) => { setShowAll(e.target.checked); setSel(0); }} /> show filtered</label>
              </div>
              <table className="table clickable">
                <thead><tr><th>Pair</th><th>z</th><th>Half-life</th><th>Corr</th><th>Status</th></tr></thead>
                <tbody>
                  {visible.map((p, i) => (
                    <tr key={p.a.address + p.b.address} className={i === sel ? 'sel' : ''} onClick={() => setSel(i)}>
                      <td>{p.a.symbol}/{p.b.symbol}</td>
                      <td className={Math.abs(p.z) >= data.params.settings.entryZ ? 'hot' : ''}>{p.z.toFixed(2)}</td>
                      <td>{p.halfLifeBars == null ? '–' : `${p.halfLifeBars.toFixed(0)}h`}</td>
                      <td>{p.corr.toFixed(2)}</td>
                      <td><span className={`pill ${p.status}`}>{p.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!visible.length && <p className="muted">No pair passed the filters right now. Tick &quot;show filtered&quot; to see why.</p>}
              <details className="small">
                <summary>Universe ({data.tokens.length}) and exclusions ({data.excluded.length})</summary>
                <ul>{data.tokens.map((t) => <li key={t.address}>{t.symbol}{t.marketCapRank ? ` (market cap #${t.marketCapRank})` : ''}: deepest pool {usd(t.liquidityUsd)}, {t.bars} hourly bars</li>)}</ul>
                <ul>{data.excluded.map((x) => <li key={x.symbol}>{x.symbol}: {x.reason}</li>)}</ul>
                {data.discovery && (
                  <p className="muted">Checked the top {data.discovery.coinsListed} Solana-ecosystem coins on CoinGecko by market cap: {data.discovery.stables} stablecoins{data.params.skipMajors ? `, ${data.discovery.majors} majors` : ''} and {data.discovery.noSolanaMint} without a Solana mint skipped. Of {data.discovery.poolLookups} looked up onchain, {data.discovery.thinPools} had their deepest pool below the liquidity floor, {data.discovery.youngPools} a pool younger than 14 days, and {data.discovery.noPool} no pool.</p>
                )}
              </details>
            </section>
            {current && <PairDetail p={current} settings={data.params.settings} onLogged={() => setLogKey((k) => k + 1)} />}
          </div>
          <section className="card">
            <h2>My decision log</h2>
            <DecisionLog pairs={pairs} refreshKey={logKey} />
          </section>
        </>
      )}
      <footer className="muted small">
        Not financial advice. Signals are statistical and can fail, especially for thin long-tail tokens. <Attribution />
      </footer>
    </main>
  );
}
