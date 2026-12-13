import { NextResponse } from 'next/server';
import { config, discoverTokens, hourlyCandles, mapLimit, apiCallCount, type DiscoveryStats } from '@/lib/coingecko';
import { DEFAULT_SETTINGS, scanPairs, type TokenSeries } from '@/lib/pairs';
import { logReturns, std } from '@/lib/stats';

/** Hourly log-return std below this (~0.25%/h, ~23%/yr) means a pegged or yield token, not a tradable long-tail coin. */
const MIN_HOURLY_VOL = 0.0025;
import { sampleTokens } from '@/lib/sample';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Missing or empty params fall back to the default (Number(null) would silently be 0). */
const param = (q: URLSearchParams, k: string) => { const v = q.get(k); return v === null || v.trim() === '' ? NaN : Number(v); };
const clamp = (v: number, lo: number, hi: number, d: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const minLiquidityUsd = clamp(param(q, 'minLiq'), 10_000, 50_000_000, 250_000);
  const maxTokens = clamp(param(q, 'maxTokens'), 4, 25, 14);
  const hours = clamp(param(q, 'hours'), 240, 1000, 720);
  const maxEmpty = clamp(param(q, 'maxEmpty'), 0, 0.9, 0.2);
  const skipMajors = q.get('majors') !== '1'; // default: skip majors, scan the long tail
  const settings = { ...DEFAULT_SETTINGS, entryZ: clamp(param(q, 'entryZ'), 1, 4, DEFAULT_SETTINGS.entryZ) };

  const mock = process.env.MOCK_DATA === '1';
  try {
    let tokens: TokenSeries[] = [];
    const excluded: { symbol: string; reason: string }[] = [];
    let source = 'mock';
    let discovery: DiscoveryStats | null = null;
    const rankOf = new Map<string, number | null>();
    if (mock) {
      tokens = sampleTokens(hours);
    } else {
      const c = config();
      // ~2 discovery calls (+ up to 7 category calls, cached for hours) + 1 pool lookup per 30 coins + 1 OHLCV call per token.
      // On a cold cache this can brush the Demo limit (~30/min); 429s are retried with backoff.
      const found = await discoverTokens({ minLiquidityUsd, minPoolAgeDays: 14, maxTokens, skipMajors });
      discovery = found.stats;
      const cands = found.candidates;
      for (const x of cands) rankOf.set(x.address, x.marketCapRank ?? null);
      const res = await mapLimit(cands, c.concurrency, (x) => hourlyCandles(x, hours));
      res.forEach((r, i) => {
        const x = cands[i];
        if (r.status === 'rejected') { excluded.push({ symbol: x.symbol, reason: 'OHLCV request failed' }); return; }
        const { candles, emptyRatio } = r.value;
        source = r.value.source;
        if (emptyRatio > maxEmpty) { excluded.push({ symbol: x.symbol, reason: `${Math.round(emptyRatio * 100)}% of hours had no trades` }); return; }
        const vol = std(logReturns(candles.map((k) => k.close)));
        if (!(vol >= MIN_HOURLY_VOL)) { excluded.push({ symbol: x.symbol, reason: `price barely moves (${(vol * 100).toFixed(2)}%/h), likely pegged or yield-bearing` }); return; }
        if (tokens.length >= maxTokens) return;
        tokens.push({ address: x.address, symbol: x.symbol, name: x.name, liquidityUsd: x.liquidityUsd, volume24hUsd: x.volume24hUsd, poolAddress: x.poolAddress, candles });
      });
    }
    const pairs = scanPairs(tokens, settings);
    return NextResponse.json({
      generatedAt: new Date().toISOString(),
      mock,
      ohlcvSource: source,
      params: { minLiquidityUsd, maxTokens, hours, maxEmpty, skipMajors, settings },
      tokens: tokens.map((t) => ({ address: t.address, symbol: t.symbol, name: t.name, liquidityUsd: t.liquidityUsd, volume24hUsd: t.volume24hUsd, marketCapRank: rankOf.get(t.address) ?? null, bars: t.candles.length, lastPrice: t.candles.at(-1)?.close ?? null })),
      excluded,
      discovery,
      pairCount: pairs.length,
      pairs: pairs.slice(0, 60),
      apiCalls: apiCallCount(),
    }, { headers: { 'cache-control': 's-maxage=300, stale-while-revalidate=600' } });
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'unknown error';
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
