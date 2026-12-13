'use client';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import Attribution from '@/components/Attribution';
import PairDetail from '@/components/PairDetail';
import DecisionLog from '@/components/DecisionLog';
import ZBar from '@/components/ZBar';
import { IconAlert, IconCheck, IconChevron, IconEye, IconRadar, StatusPill } from '@/components/Icons';
import { CLUSTER } from '@/components/Providers';
import type { PairResult, ScanResponse } from '@/components/types';

const WalletMultiButton = dynamic(async () => (await import('@solana/wallet-adapter-react-ui')).WalletMultiButton, { ssr: false });

const usd = (x: number) => (x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : `$${(x / 1e3).toFixed(0)}k`);
const keyOf = (p: PairResult) => `${p.a.address}:${p.b.address}`;

type Tab = 'active' | 'signal' | 'stretched' | 'watch' | 'skip';
const TABS: { id: Tab; label: string }[] = [
  { id: 'active', label: 'All' },
  { id: 'signal', label: 'Signals' },
  { id: 'stretched', label: 'Stretched' },
  { id: 'watch', label: 'Watch' },
  { id: 'skip', label: 'Filtered' },
];

export default function Home() {
  const [minLiq, setMinLiq] = useState(250_000);
  const [maxTokens, setMaxTokens] = useState(14);
  const [hours, setHours] = useState(720);
  const [entryZ, setEntryZ] = useState(2);
  const [skipMajors, setSkipMajors] = useState(true);
  const [data, setData] = useState<ScanResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('active');
  const [selKey, setSelKey] = useState<string | null>(null);
  const [logKey, setLogKey] = useState(0);

  const scan = useCallback(async () => {
    setLoading(true); setErr(null);
    try {
      const r = await fetch(`/api/scan?minLiq=${minLiq}&maxTokens=${maxTokens}&hours=${hours}&entryZ=${entryZ}${skipMajors ? '' : '&majors=1'}`);
      const j = (await r.json()) as ScanResponse;
      if (!r.ok || j.error) throw new Error(j.error || `HTTP ${r.status}`);
      setData(j); setSelKey(null);
    } catch (e) { setErr(e instanceof Error ? e.message : 'Scan failed'); }
    finally { setLoading(false); }
  }, [minLiq, maxTokens, hours, entryZ, skipMajors]);

  useEffect(() => { scan(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pairs = useMemo(() => data?.pairs ?? [], [data]);
  const counts = useMemo(() => ({
    active: pairs.filter((p) => p.status !== 'skip').length,
    signal: pairs.filter((p) => p.status === 'signal').length,
    stretched: pairs.filter((p) => p.status === 'stretched').length,
    watch: pairs.filter((p) => p.status === 'watch').length,
    skip: pairs.filter((p) => p.status === 'skip').length,
  }), [pairs]);
  const visible = tab === 'active' ? pairs.filter((p) => p.status !== 'skip') : pairs.filter((p) => p.status === tab);
  const current = visible.find((p) => keyOf(p) === selKey) ?? visible[0];
  const settings = data?.params.settings;
  const maxLiq = Math.max(1, ...(data?.tokens.map((t) => t.liquidityUsd) ?? [1]));

  return (
    <main>
      <header className="topbar">
        <div className="brand">
          <div className="logo"><IconRadar className="" /></div>
          <div>
            <h1>Solana Pair Radar</h1>
            <p>Finds Solana token pairs that usually move together but have drifted apart, and checks whether that gap has closed before.</p>
          </div>
        </div>
        <div className="topbar-right">
          <span className="chip"><span className="dot" /> Decision log on {CLUSTER}</span>
          <WalletMultiButton />
        </div>
      </header>

      <div className="steps">
        <div className="step"><span className="step-n">1</span><div><b>Discover</b>Top Solana-ecosystem coins on CoinGecko by market cap, each with its deepest onchain pool.</div></div>
        <div className="step"><span className="step-n">2</span><div><b>Test every pair</b>Hedge ratio, correlation, mean-reversion half-life and an out-of-sample backtest after fees.</div></div>
        <div className="step"><span className="step-n">3</span><div><b>Decide and log</b>Write your call to Solana as a memo, then check later whether the gap closed.</div></div>
      </div>

      <section className="card">
        <div className="toolbar">
          <label className="field">Min pool liquidity
            <select value={minLiq} onChange={(e) => setMinLiq(+e.target.value)}>
              {[50_000, 100_000, 250_000, 500_000, 1_000_000].map((v) => <option key={v} value={v}>{usd(v)}</option>)}
            </select>
          </label>
          <label className="field">Tokens
            <select value={maxTokens} onChange={(e) => setMaxTokens(+e.target.value)}>
              {[8, 10, 14, 18, 22].map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          </label>
          <label className="field">History
            <select value={hours} onChange={(e) => setHours(+e.target.value)}>
              {[[336, '14 days'], [720, '30 days'], [1000, '41 days']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label className="field">Entry |z|
            <select value={entryZ} onChange={(e) => setEntryZ(+e.target.value)}>
              {[1.5, 2, 2.5, 3].map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          </label>
          <label className="switch" title="SOL and its staking tokens, BTC/ETH wrappers, and large caps like HYPE, ZEC, XRP">
            <input type="checkbox" checked={skipMajors} onChange={(e) => setSkipMajors(e.target.checked)} />
            <span className="track" /> Skip majors
          </label>
          <span className="spacer" />
          <button className="btn primary" onClick={scan} disabled={loading}>
            {loading ? <><span className="spin" /> Scanning</> : 'Scan'}
          </button>
        </div>
      </section>

      {data?.mock && <div className="banner"><IconAlert /> Sample mode: synthetic data for UI testing, not market data.</div>}
      {err && <div className="error-box"><IconAlert /> Scan failed: {err}</div>}

      {!data && loading && (
        <section className="card mt">{Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton" />)}</section>
      )}

      {data && settings && (
        <>
          <div className="kpis">
            <Kpi v={String(data.tokens.length)} l="Tokens in universe" />
            <Kpi v={String(data.pairCount)} l="Pairs tested" />
            <Kpi v={String(counts.signal)} l="Signals" cls="good" icon={<IconCheck />} />
            <Kpi v={String(counts.watch)} l="Watching" cls="info" icon={<IconEye />} />
            <Kpi v={`${new Date(data.generatedAt).toISOString().slice(11, 16)} UTC`} l={`Updated · ${data.apiCalls} API calls`} />
          </div>

          <div className="layout">
            <section className="card">
              <div className="row-between">
                <h2>Pairs</h2>
                <span className="faint small">sorted by score</span>
              </div>
              <div className="tabs" role="tablist">
                {TABS.map((t) => (
                  <button key={t.id} role="tab" aria-selected={tab === t.id} className={`tab${tab === t.id ? ' on' : ''}`} onClick={() => { setTab(t.id); setSelKey(null); }}>
                    {t.label}<span className="n num">{counts[t.id]}</span>
                  </button>
                ))}
              </div>
              {visible.length > 0 ? (
                <>
                  <div className="list-head"><span>Pair</span><span>z now</span><span>Status</span></div>
                  <div className="pair-list">
                    {visible.map((p) => (
                      <button key={keyOf(p)} className={`pair-row${current && keyOf(p) === keyOf(current) ? ' sel' : ''}`} onClick={() => setSelKey(keyOf(p))}>
                        <span style={{ minWidth: 0 }}>
                          <div className="pair-name">{p.a.symbol}<span className="sep">/</span>{p.b.symbol}</div>
                          <div className="pair-meta num">half-life {p.halfLifeBars == null ? '–' : `${p.halfLifeBars.toFixed(0)}h`} · corr {p.corr.toFixed(2)}</div>
                        </span>
                        <ZBar z={p.z} entry={settings.entryZ} lim={settings.stopZ} a={p.a.symbol} b={p.b.symbol} />
                        <StatusPill status={p.status} />
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <div className="empty">{tab === 'active' ? 'No pair passed the filters right now. Open Filtered to see why.' : 'Nothing in this group right now.'}</div>
              )}
            </section>
            {current ? <PairDetail p={current} settings={settings} onLogged={() => setLogKey((k) => k + 1)} /> : <section className="card empty">Pick a pair to see its chart and backtest.</section>}
          </div>

          <section className="card mt">
            <details className="universe">
              <summary>
                <div>
                  <h2>Universe and exclusions</h2>
                  <div className="muted small">{data.tokens.length} tokens used, {data.excluded.length} excluded</div>
                </div>
                <IconChevron />
              </summary>
              <div className="scroll-x mt">
                <table className="table">
                  <thead><tr><th>Token</th><th className="r">Market cap rank</th><th>Deepest pool</th><th className="r">Hourly bars</th></tr></thead>
                  <tbody>
                    {data.tokens.map((t) => (
                      <tr key={t.address}>
                        <td><b>{t.symbol}</b> <span className="faint">{t.name}</span></td>
                        <td className="r num">{t.marketCapRank ? `#${t.marketCapRank}` : '–'}</td>
                        <td><span className="liqcell"><span className="num">{usd(t.liquidityUsd)}</span><span className="liqbar" style={{ width: `${Math.max(2, (t.liquidityUsd / maxLiq) * 110)}px` }} /></span></td>
                        <td className="r num">{t.bars}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {data.excluded.length > 0 && (
                <div className="section">
                  <h3>Excluded</h3>
                  <ul className="excl">{data.excluded.map((x) => <li key={x.symbol}><b>{x.symbol}</b>: {x.reason}</li>)}</ul>
                </div>
              )}
              {data.discovery && (
                <p className="note">Checked the top {data.discovery.coinsListed} Solana-ecosystem coins on CoinGecko by market cap: {data.discovery.stables} stablecoins{data.params.skipMajors ? `, ${data.discovery.majors} majors` : ''} {data.discovery.notLongTail ? `, ${data.discovery.notLongTail} tokenized-asset, LP or staking tokens (${(data.discovery.notLongTailSymbols ?? []).join(', ')})` : ''} and {data.discovery.noSolanaMint} without a Solana mint skipped. Of {data.discovery.poolLookups} looked up onchain, {data.discovery.thinPools} had their deepest pool below the liquidity floor, {data.discovery.youngPools} a pool younger than 14 days, and {data.discovery.noPool} no pool.</p>
              )}
            </details>
          </section>

          <section className="card mt">
            <h2>My decision log</h2>
            <div className="mt"><DecisionLog pairs={pairs} refreshKey={logKey} /></div>
          </section>
        </>
      )}

      <footer>
        <span>Not financial advice. Signals are statistical and can fail, especially for thin long-tail tokens.</span>
        <Attribution />
      </footer>
    </main>
  );
}

function Kpi({ v, l, cls, icon }: { v: string; l: string; cls?: string; icon?: ReactNode }) {
  return (
    <div className="kpi">
      <div className={`kpi-v num${cls ? ` ${cls}` : ''}`}>{icon}{v}</div>
      <div className="kpi-l">{l}</div>
    </div>
  );
}
