import 'server-only';
import type { Candle } from './stats';
import type { TokenSeries } from './pairs';

/**
 * Minimal CoinGecko API client for the onchain (GeckoTerminal) endpoints we use.
 * Paid plans (Analyst/Lite/Pro) use pro-api.coingecko.com + x-cg-pro-api-key.
 * Demo plan uses api.coingecko.com + x-cg-demo-api-key.
 */
export type Plan = 'paid' | 'demo';

export function config() {
  const key = process.env.COINGECKO_API_KEY?.trim() || '';
  const plan: Plan = (process.env.COINGECKO_PLAN || 'paid').toLowerCase() === 'demo' ? 'demo' : 'paid';
  return {
    key,
    plan,
    base: plan === 'paid' ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3',
    header: plan === 'paid' ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key',
    concurrency: plan === 'paid' ? 6 : 2,
  };
}

const NETWORK = 'solana';
const TTL_MS = 10 * 60 * 1000;
const cache = new Map<string, { at: number; data: unknown }>();
let callsThisProcess = 0;
export const apiCallCount = () => callsThisProcess;

async function get<T>(path: string, params: Record<string, string | number | boolean> = {}): Promise<T> {
  const c = config();
  if (!c.key) throw new Error('COINGECKO_API_KEY is not set');
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  const url = `${c.base}${path}${qs.size ? `?${qs}` : ''}`;
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.data as T;

  for (let attempt = 0; attempt < 4; attempt++) {
    callsThisProcess++;
    const res = await fetch(url, {
      headers: { accept: 'application/json', [c.header]: c.key },
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    });
    if (res.status === 429) {
      const wait = Number(res.headers.get('retry-after')) || 2 ** attempt * 2;
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    if (!res.ok) {
      // Never echo the key; only status + path.
      throw new Error(`CoinGecko ${res.status} on ${path}`);
    }
    const data = (await res.json()) as T;
    cache.set(url, { at: Date.now(), data });
    return data;
  }
  throw new Error(`CoinGecko rate limit on ${path}`);
}

// ---- response types (only the fields we read) ----
interface JsonApiRef { data?: { id: string; type: string } }
interface PoolItem {
  id: string;
  attributes: {
    address: string; name: string; reserve_in_usd: string | null; pool_created_at: string | null;
    base_token_price_usd: string | null; quote_token_price_usd: string | null;
    volume_usd?: { h24?: string | null };
  };
  relationships: { base_token: JsonApiRef; quote_token: JsonApiRef };
}
interface TokenInc { id: string; type: string; attributes: { address: string; name: string; symbol: string; coingecko_coin_id: string | null } }
interface PoolsResponse { data: PoolItem[]; included?: TokenInc[] }
interface OhlcvResponse { data: { attributes: { ohlcv_list: [number, number, number, number, number, number][] } } }

const STABLES = new Set(['USDC', 'USDT', 'PYUSD', 'USDS', 'USDE', 'FDUSD', 'USDG', 'DAI', 'USD1', 'USDH', 'UXD', 'EURC', 'USDY', 'SUSD']);
/**
 * "Majors": SOL and its liquid-staking tokens, BTC/ETH wrappers, and large-cap coins bridged to Solana.
 * Skipped by default so the scan looks at the long tail. Matched by symbol (upper case).
 */
export const MAJORS = new Set([
  'SOL', 'WSOL', 'JITOSOL', 'MSOL', 'BSOL', 'JUPSOL', 'INF', 'BNSOL', 'HSOL', 'DSOL', 'VSOL', 'SSOL', 'PICOSOL',
  'BTC', 'WBTC', 'CBBTC', 'TBTC', 'ZBTC', 'XBTC', 'ETH', 'WETH', 'CBETH', 'STETH', 'WSTETH',
  'XRP', 'BNB', 'DOGE', 'ADA', 'TRX', 'LINK', 'AVAX', 'SUI', 'HYPE', 'ZEC', 'LTC', 'BCH', 'TON', 'DOT', 'NEAR', 'XLM',
]);
const addrOf = (id?: string) => (id ? id.replace(/^solana_/, '') : '');
const num = (s: string | null | undefined) => (s == null ? NaN : Number(s));

export interface Candidate {
  address: string; symbol: string; name: string; poolAddress: string;
  liquidityUsd: number; volume24hUsd: number; priceUsd: number;
}

export interface DiscoveryStats {
  pagesScanned: number; poolsSeen: number; thinPools: number; youngPools: number; stableSides: number; majorSides: number;
}

/**
 * Discover the token universe from Solana's most traded pools.
 * The top pools are dominated by SOL against stablecoins, so we page on (up to maxPages, 20 pools each)
 * until enough distinct non-stable tokens pass the filters. Each token keeps its deepest pool.
 * Stablecoins, thin pools and young pools are excluded (and majors, when skipMajors is set); the counts are returned so the UI can show them.
 */
export async function discoverTokens(opts: { maxPages: number; minLiquidityUsd: number; minPoolAgeDays: number; maxTokens: number; skipMajors?: boolean }): Promise<{ candidates: Candidate[]; stats: DiscoveryStats }> {
  const best = new Map<string, Candidate>();
  const stats: DiscoveryStats = { pagesScanned: 0, poolsSeen: 0, thinPools: 0, youngPools: 0, stableSides: 0, majorSides: 0 };
  const now = Date.now();
  // A few spare tokens, because some will be dropped later for empty hours or failed candles.
  const target = opts.maxTokens + 3;
  for (let page = 1; page <= opts.maxPages; page++) {
    const r = await get<PoolsResponse>(`/onchain/networks/${NETWORK}/pools`, {
      include: 'base_token,quote_token', sort: 'h24_volume_usd_desc', page,
    });
    stats.pagesScanned++;
    const tok = new Map((r.included ?? []).filter((x) => x.type === 'token').map((x) => [x.id, x.attributes]));
    for (const p of r.data ?? []) {
      stats.poolsSeen++;
      const reserve = num(p.attributes.reserve_in_usd);
      const created = p.attributes.pool_created_at ? Date.parse(p.attributes.pool_created_at) : NaN;
      if (!(reserve >= opts.minLiquidityUsd)) { stats.thinPools++; continue; }
      if (Number.isFinite(created) && now - created < opts.minPoolAgeDays * 86_400_000) { stats.youngPools++; continue; }
      const sides: [JsonApiRef, string | null][] = [
        [p.relationships.base_token, p.attributes.base_token_price_usd],
        [p.relationships.quote_token, p.attributes.quote_token_price_usd],
      ];
      for (const [ref, px] of sides) {
        const id = ref.data?.id;
        const t = id ? tok.get(id) : undefined;
        if (!id || !t) continue;
        const price = num(px);
        if (STABLES.has(t.symbol.toUpperCase()) || (price > 0.97 && price < 1.03)) { stats.stableSides++; continue; }
        if (opts.skipMajors && MAJORS.has(t.symbol.toUpperCase())) { stats.majorSides++; continue; }
        const prev = best.get(id);
        if (!prev || reserve > prev.liquidityUsd) {
          best.set(id, {
            address: addrOf(id), symbol: t.symbol, name: t.name, poolAddress: p.attributes.address,
            liquidityUsd: reserve, volume24hUsd: num(p.attributes.volume_usd?.h24), priceUsd: price,
          });
        }
      }
    }
    if (best.size >= target || (r.data ?? []).length < 20) break;
  }
  const candidates = [...best.values()].sort((a, b) => b.liquidityUsd - a.liquidityUsd).slice(0, target);
  return { candidates, stats };
}

/** Hourly USD candles, ascending. Paid plans use token-level OHLCV (all pools); demo uses the token's deepest pool. */
export async function hourlyCandles(c: Candidate, hours: number): Promise<{ candles: Candle[]; emptyRatio: number; source: 'token' | 'pool' }> {
  const { plan } = config();
  const limit = Math.min(1000, Math.max(24, Math.floor(hours)));
  let r: OhlcvResponse;
  let source: 'token' | 'pool';
  if (plan === 'paid') {
    r = await get<OhlcvResponse>(`/onchain/networks/${NETWORK}/tokens/${c.address}/ohlcv/hour`, {
      aggregate: 1, limit, currency: 'usd', include_empty_intervals: true,
    });
    source = 'token';
  } else {
    r = await get<OhlcvResponse>(`/onchain/networks/${NETWORK}/pools/${c.poolAddress}/ohlcv/hour`, {
      aggregate: 1, limit, currency: 'usd', token: c.address, include_empty_intervals: true,
    });
    source = 'pool';
  }
  const list = r.data?.attributes?.ohlcv_list ?? [];
  const candles = list
    .map(([t, , , , close, volume]) => ({ t: Number(t), close: Number(close), volume: Number(volume) }))
    .filter((x) => Number.isFinite(x.t) && x.close > 0)
    .sort((a, b) => a.t - b.t);
  const empty = candles.filter((x) => !(x.volume > 0)).length;
  return { candles, emptyRatio: candles.length ? empty / candles.length : 1, source };
}

export async function mapLimit<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const out: PromiseSettledResult<R>[] = new Array(items.length);
  let i = 0;
  const worker = async () => {
    while (i < items.length) {
      const k = i++;
      try { out[k] = { status: 'fulfilled', value: await fn(items[k]) }; }
      catch (e) { out[k] = { status: 'rejected', reason: e }; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}

export type { TokenSeries };
