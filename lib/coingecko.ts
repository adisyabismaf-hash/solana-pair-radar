import 'server-only';
import type { Candle } from './stats';
import type { TokenSeries } from './pairs';

/**
 * Minimal CoinGecko API client: /coins/markets + /coins/list for discovery, onchain (GeckoTerminal) endpoints for pools and candles.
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

async function get<T>(path: string, params: Record<string, string | number | boolean> = {}, opts: { revalidateSec?: number } = {}): Promise<T> {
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
      // Slow-changing lists (category membership) may use Next's data cache; prices never do.
      ...(opts.revalidateSec ? { next: { revalidate: opts.revalidateSec } } : { cache: 'no-store' as const }),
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
interface OhlcvResponse { data: { attributes: { ohlcv_list: [number, number, number, number, number, number][] } } }

const STABLES = new Set(['USDC', 'USDT', 'PYUSD', 'USDS', 'USDE', 'FDUSD', 'USDG', 'DAI', 'USD1', 'USDH', 'UXD', 'EURC', 'USDY', 'SUSD',
  // Gold-backed tokens: pegged to an outside price, not a crypto market.
  'PAXG', 'XAUT', 'XAUM', 'KAU']);
/**
 * Pegged or yield-bearing dollar tokens (syrupUSDC, sUSDai, apxUSD, PSTUSDC...) sit just above $1 and slip past the
 * price band, so any symbol containing USD/EUR is treated as a stablecoin too. Anything else that barely moves is
 * caught later by the volatility floor in the scan route.
 */
export const isStable = (symbol: string, price: number) => {
  const s = symbol.toUpperCase();
  return STABLES.has(s) || /USD|EUR/.test(s) || (price > 0.97 && price < 1.03);
};
/**
 * "Majors": SOL and its liquid-staking tokens, BTC/ETH wrappers, and large-cap coins bridged to Solana.
 * Skipped by default so the scan looks at the long tail. Matched by symbol (upper case).
 */
export const MAJORS = new Set([
  'SOL', 'WSOL', 'JITOSOL', 'MSOL', 'BSOL', 'JUPSOL', 'INF', 'BNSOL', 'HSOL', 'DSOL', 'VSOL', 'SSOL', 'PICOSOL',
  'BTC', 'WBTC', 'CBBTC', 'TBTC', 'ZBTC', 'XBTC', 'FBTC', 'LBTC', 'ETH', 'WETH', 'CBETH', 'STETH', 'WSTETH',
  'XRP', 'BNB', 'DOGE', 'ADA', 'TRX', 'LINK', 'AVAX', 'SUI', 'HYPE', 'ZEC', 'LTC', 'BCH', 'TON', 'DOT', 'NEAR', 'XLM',
]);
const addrOf = (id?: string) => (id ? id.replace(/^solana_/, '') : '');
const num = (s: string | null | undefined) => (s == null ? NaN : Number(s));

export interface Candidate {
  address: string; symbol: string; name: string; poolAddress: string;
  liquidityUsd: number; volume24hUsd: number; priceUsd: number;
  /** CoinGecko market-cap rank (null when unranked). */
  marketCapRank?: number | null;
}

export interface DiscoveryStats {
  coinsListed: number; noSolanaMint: number; stables: number; majors: number;
  noPool: number; thinPools: number; youngPools: number; poolLookups: number;
  /** Tokenized stocks and other assets, LP, staking and yield-bearing tokens: their price follows something outside Solana's market. */
  notLongTail: number; notLongTailSymbols: string[];
}

/**
 * CoinGecko categories whose tokens are not long-tail crypto: their price tracks a stock, a loan book,
 * a basket or a staked asset. Matched by category name from /coins/categories/list, so no slug is guessed.
 */
// Not the broad "Real World Assets (RWA)" tag: it also holds RWA protocols' own governance tokens, which trade like any long-tail coin.
export const NOT_LONG_TAIL_CATEGORIES = [/^tokeni[sz]ed (stocks?|products|assets)$/i, /^liquid (re)?staking tokens?$/i, /^lp tokens?$/i, /^yield[- ]bearing/i];
/** Backstop when a coin is not tagged: names that say what the token is. */
export const NOT_LONG_TAIL_NAME = /tokeni[sz]ed|xstock|\bstock\b|reinsurance|treasur(y|ies)|liquidity provider|\bLP token|\bstaked\b/i;

interface CategoryItem { category_id: string; name: string }

/** Coin ids in the not-long-tail categories (top 250 of each by market cap). Failures only weaken the filter, never the scan. */
async function notLongTailIds(): Promise<Set<string>> {
  const ids = new Set<string>();
  try {
    const cats = await get<CategoryItem[]>('/coins/categories/list', {}, { revalidateSec: 86_400 });
    if (!Array.isArray(cats)) return ids;
    const picked = cats.filter((c) => NOT_LONG_TAIL_CATEGORIES.some((re) => re.test(c.name?.trim() ?? ''))).slice(0, 6);
    const res = await Promise.allSettled(picked.map((c) =>
      get<MarketCoin[]>('/coins/markets', { vs_currency: 'usd', category: c.category_id, order: 'market_cap_desc', per_page: 250, page: 1 }, { revalidateSec: 21_600 })));
    for (const r of res) if (r.status === 'fulfilled' && Array.isArray(r.value)) for (const c of r.value) ids.add(c.id);
  } catch { /* fall back to the name rule */ }
  return ids;
}

interface MarketCoin { id: string; symbol: string; name: string; current_price: number | null; market_cap: number | null; market_cap_rank: number | null; total_volume: number | null }
interface ListedCoin { id: string; platforms?: Record<string, string | null> }
interface MultiTokenResponse {
  data: { id: string; attributes: { address: string; symbol: string; name: string; price_usd: string | null }; relationships?: { top_pools?: { data?: { id: string }[] } } }[];
  included?: { id: string; type: string; attributes: PoolItem['attributes'] }[];
}

/** Demo allows 30 addresses per tokens/multi call (Analyst+ allows 50); 30 works on both. */
const MULTI_BATCH = 30;

/**
 * Finds long-tail Solana tokens:
 * 1. CoinGecko's "Solana Ecosystem" category ranked by market cap (/coins/markets),
 * 2. mapped to their Solana mint via /coins/list?include_platform=true,
 * 3. minus stablecoins, (optionally) majors, and RWA / tokenized-stock / LP / staking tokens,
 * 4. each token's deepest pool from /onchain/networks/solana/tokens/multi?include=top_pools,
 *    kept only if that pool is above the liquidity floor and at least minPoolAgeDays old.
 * Ranking by market cap (not 24h volume) avoids the thin, days-old memecoin pools that dominate the
 * volume list. Counts for each filter are returned so the UI can show them.
 */
export async function discoverTokens(opts: { minLiquidityUsd: number; minPoolAgeDays: number; maxTokens: number; skipMajors?: boolean; maxLookups?: number }): Promise<{ candidates: Candidate[]; stats: DiscoveryStats }> {
  const stats: DiscoveryStats = { coinsListed: 0, noSolanaMint: 0, stables: 0, majors: 0, noPool: 0, thinPools: 0, youngPools: 0, poolLookups: 0, notLongTail: 0, notLongTailSymbols: [] };
  const now = Date.now();
  // A few spare tokens, because some will be dropped later for empty hours or failed candles.
  const target = opts.maxTokens + 3;
  const maxLookups = opts.maxLookups ?? 120;

  const nonLongTail = notLongTailIds();
  const [markets, list] = await Promise.all([
    get<MarketCoin[]>('/coins/markets', { vs_currency: 'usd', category: 'solana-ecosystem', order: 'market_cap_desc', per_page: 250, page: 1 }),
    get<ListedCoin[]>('/coins/list', { include_platform: true }),
  ]);
  const skipIds = await nonLongTail;
  const mintOf = new Map(list.map((c) => [c.id, c.platforms?.[NETWORK] ?? null]));

  const queue: { mint: string; coin: MarketCoin }[] = [];
  const seen = new Set<string>();
  for (const coin of markets) {
    stats.coinsListed++;
    const sym = coin.symbol.toUpperCase();
    const price = coin.current_price ?? 0;
    if (isStable(sym, price)) { stats.stables++; continue; }
    if (opts.skipMajors && MAJORS.has(sym)) { stats.majors++; continue; }
    if (skipIds.has(coin.id) || NOT_LONG_TAIL_NAME.test(coin.name ?? '')) {
      stats.notLongTail++;
      if (stats.notLongTailSymbols.length < 12) stats.notLongTailSymbols.push(sym);
      continue;
    }
    const mint = mintOf.get(coin.id);
    if (!mint) { stats.noSolanaMint++; continue; }
    if (seen.has(mint)) continue;
    seen.add(mint);
    queue.push({ mint, coin });
  }

  const out: Candidate[] = [];
  for (let i = 0; i < queue.length && out.length < target && stats.poolLookups < maxLookups; i += MULTI_BATCH) {
    const batch = queue.slice(i, i + MULTI_BATCH);
    stats.poolLookups += batch.length;
    const r = await get<MultiTokenResponse>(`/onchain/networks/${NETWORK}/tokens/multi/${batch.map((b) => b.mint).join(',')}`, { include: 'top_pools' });
    const pools = new Map((r.included ?? []).filter((x) => x.type === 'pool').map((x) => [x.id, x.attributes]));
    const byMint = new Map((r.data ?? []).map((t) => [t.attributes.address, t]));
    for (const { mint, coin } of batch) {
      if (out.length >= target) break;
      const t = byMint.get(mint);
      const deepest = (t?.relationships?.top_pools?.data ?? [])
        .map((ref) => pools.get(ref.id))
        .filter((p): p is PoolItem['attributes'] => !!p)
        .sort((a, b) => num(b.reserve_in_usd) - num(a.reserve_in_usd))[0];
      if (!t || !deepest) { stats.noPool++; continue; }
      const reserve = num(deepest.reserve_in_usd);
      const created = deepest.pool_created_at ? Date.parse(deepest.pool_created_at) : NaN;
      if (!(reserve >= opts.minLiquidityUsd)) { stats.thinPools++; continue; }
      if (Number.isFinite(created) && now - created < opts.minPoolAgeDays * 86_400_000) { stats.youngPools++; continue; }
      out.push({
        address: mint, symbol: t.attributes.symbol || coin.symbol.toUpperCase(), name: coin.name, poolAddress: deepest.address,
        liquidityUsd: reserve, volume24hUsd: num(deepest.volume_usd?.h24), priceUsd: num(t.attributes.price_usd) || (coin.current_price ?? 0),
        marketCapRank: coin.market_cap_rank ?? null,
      });
    }
  }
  return { candidates: out, stats };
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
