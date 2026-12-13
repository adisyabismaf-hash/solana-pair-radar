import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Response shapes copied from the CoinGecko API reference (onchain pools + OHLCV endpoints).
const SOL = 'So11111111111111111111111111111111111111112';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const TKN = 'Tkn1111111111111111111111111111111111111111';
const old = '2024-01-01T00:00:00Z';
const young = new Date(Date.now() - 2 * 86400_000).toISOString();
const pools = {
  data: [
    { id: 'solana_P1', type: 'pool', attributes: { address: 'P1', name: 'SOL / USDC', reserve_in_usd: '9000000', pool_created_at: old, base_token_price_usd: '140.1', quote_token_price_usd: '1.0', volume_usd: { h24: '5000000' } },
      relationships: { base_token: { data: { id: `solana_${SOL}`, type: 'token' } }, quote_token: { data: { id: `solana_${USDC}`, type: 'token' } } } },
    { id: 'solana_P2', type: 'pool', attributes: { address: 'P2', name: 'TKN / SOL', reserve_in_usd: '400000', pool_created_at: old, base_token_price_usd: '0.02', quote_token_price_usd: '140.1', volume_usd: { h24: '90000' } },
      relationships: { base_token: { data: { id: `solana_${TKN}`, type: 'token' } }, quote_token: { data: { id: `solana_${SOL}`, type: 'token' } } } },
    { id: 'solana_P3', type: 'pool', attributes: { address: 'P3', name: 'NEW / SOL', reserve_in_usd: '800000', pool_created_at: young, base_token_price_usd: '3', quote_token_price_usd: '140.1', volume_usd: { h24: '1' } },
      relationships: { base_token: { data: { id: 'solana_NEW', type: 'token' } }, quote_token: { data: { id: `solana_${SOL}`, type: 'token' } } } },
    { id: 'solana_P4', type: 'pool', attributes: { address: 'P4', name: 'TINY / SOL', reserve_in_usd: '1000', pool_created_at: old, base_token_price_usd: '3', quote_token_price_usd: '140.1', volume_usd: { h24: '1' } },
      relationships: { base_token: { data: { id: 'solana_TINY', type: 'token' } }, quote_token: { data: { id: `solana_${SOL}`, type: 'token' } } } },
  ],
  included: [
    { id: `solana_${SOL}`, type: 'token', attributes: { address: SOL, name: 'Wrapped SOL', symbol: 'SOL', coingecko_coin_id: 'wrapped-solana' } },
    { id: `solana_${USDC}`, type: 'token', attributes: { address: USDC, name: 'USD Coin', symbol: 'USDC', coingecko_coin_id: 'usd-coin' } },
    { id: `solana_${TKN}`, type: 'token', attributes: { address: TKN, name: 'Token', symbol: 'TKN', coingecko_coin_id: null } },
    { id: 'solana_NEW', type: 'token', attributes: { address: 'NEW', name: 'New', symbol: 'NEW', coingecko_coin_id: null } },
    { id: 'solana_TINY', type: 'token', attributes: { address: 'TINY', name: 'Tiny', symbol: 'TINY', coingecko_coin_id: null } },
  ],
};
const ohlcv = { data: { id: 'x', type: 'ohlcv_request_response', attributes: { ohlcv_list: [
  [1779930000, 1, 1, 1, 82.5, 10], [1779926400, 1, 1, 1, 82.3, 0], [1779922800, 1, 1, 1, 82.1, 5],
] } }, meta: {} };

let calls: { url: string; headers: Record<string, string> }[] = [];
beforeEach(() => {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: { headers: Record<string, string> }) => {
    calls.push({ url, headers: init.headers });
    const body = url.includes('/ohlcv/') ? ohlcv : url.includes('page=1') ? pools : { data: [], included: [] };
    return new Response(JSON.stringify(body), { status: 200 });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); delete process.env.COINGECKO_PLAN; });

describe('coingecko client', () => {
  // Discovery: /coins/markets (Solana Ecosystem by market cap) -> /coins/list mints -> tokens/multi top pools.
  const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
  const WIF = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm';
  const markets = [
    { id: 'solana', symbol: 'sol', name: 'Solana', current_price: 140, market_cap: 7e10, market_cap_rank: 6, total_volume: 1 },
    { id: 'usd-coin', symbol: 'usdc', name: 'USDC', current_price: 1, market_cap: 6e10, market_cap_rank: 7, total_volume: 1 },
    { id: 'bonk', symbol: 'bonk', name: 'Bonk', current_price: 0.00002, market_cap: 1.5e9, market_cap_rank: 70, total_volume: 1 },
    { id: 'bridged-x', symbol: 'brx', name: 'Bridged X', current_price: 3, market_cap: 1e9, market_cap_rank: 90, total_volume: 1 },
    { id: 'dogwifcoin', symbol: 'wif', name: 'dogwifhat', current_price: 0.8, market_cap: 8e8, market_cap_rank: 110, total_volume: 1 },
    { id: 'tiny', symbol: 'tny', name: 'Tiny', current_price: 0.1, market_cap: 1e7, market_cap_rank: 900, total_volume: 1 },
    { id: 'fresh', symbol: 'frsh', name: 'Fresh', current_price: 0.1, market_cap: 9e6, market_cap_rank: 950, total_volume: 1 },
  ];
  const list = [
    { id: 'solana', platforms: {} }, { id: 'usd-coin', platforms: { solana: USDC } },
    { id: 'bonk', platforms: { solana: BONK } }, { id: 'bridged-x', platforms: { ethereum: '0xabc' } },
    { id: 'dogwifcoin', platforms: { solana: WIF } }, { id: 'tiny', platforms: { solana: 'TINY' } }, { id: 'fresh', platforms: { solana: 'FRESH' } },
  ];
  const pool = (addr: string, reserve: string, created: string) => ({ id: `solana_${addr}`, type: 'pool', attributes: { address: addr, name: addr, reserve_in_usd: reserve, pool_created_at: created, base_token_price_usd: '1', quote_token_price_usd: '1', volume_usd: { h24: '1000' } } });
  const tokenRow = (mint: string, sym: string, poolIds: string[]) => ({ id: `solana_${mint}`, type: 'token', attributes: { address: mint, symbol: sym, name: sym, price_usd: '1.5' }, relationships: { top_pools: { data: poolIds.map((id) => ({ id: `solana_${id}`, type: 'pool' })) } } });
  const multi = {
    data: [tokenRow(BONK, 'Bonk', ['B1', 'B2']), tokenRow(WIF, '$WIF', ['W1']), tokenRow('TINY', 'TNY', ['T1']), tokenRow('FRESH', 'FRSH', ['F1'])],
    included: [pool('B1', '500000', old), pool('B2', '4000000', old), pool('W1', '900000', old), pool('T1', '2000', old), pool('F1', '800000', young)],
  };
  const stubDiscovery = (urls: string[]) => vi.stubGlobal('fetch', vi.fn(async (url: string, init: { headers: Record<string, string> }) => {
    urls.push(url); calls.push({ url, headers: init.headers });
    const body = url.includes('/coins/markets') ? markets : url.includes('/coins/list') ? list : url.includes('/tokens/multi/') ? multi : {};
    return new Response(JSON.stringify(body), { status: 200 });
  }));

  it('discovers by market cap: skips stables, majors, coins without a Solana mint, thin and young pools; picks the deepest pool', async () => {
    process.env.COINGECKO_API_KEY = 'test-key';
    const urls: string[] = [];
    stubDiscovery(urls);
    const cg = await import('../lib/coingecko');
    const { candidates, stats } = await cg.discoverTokens({ minLiquidityUsd: 100_000, minPoolAgeDays: 14, maxTokens: 10, skipMajors: true });
    expect(candidates.map((x) => x.symbol)).toEqual(['Bonk', '$WIF']);
    expect(candidates[0]).toMatchObject({ address: BONK, poolAddress: 'B2', liquidityUsd: 4_000_000, marketCapRank: 70 });
    expect(stats).toEqual({ coinsListed: 7, noSolanaMint: 1, stables: 1, majors: 1, noPool: 0, thinPools: 1, youngPools: 1, poolLookups: 4, notLongTail: 0, notLongTailSymbols: [] });
    const m = urls.find((u) => u.includes('/coins/markets'))!;
    expect(m).toContain('https://pro-api.coingecko.com/api/v3/coins/markets?');
    expect(m).toContain('category=solana-ecosystem');
    expect(m).toContain('order=market_cap_desc');
    expect(urls.some((u) => u.includes('/coins/list?include_platform=true'))).toBe(true);
    const t = urls.find((u) => u.includes('/tokens/multi/'))!;
    expect(t).toContain(`/onchain/networks/solana/tokens/multi/${BONK},${WIF},TINY,FRESH?include=top_pools`);
    expect(calls[0].headers['x-cg-pro-api-key']).toBe('test-key');
  });

  it('drops tokenized stocks, LP, staking and yield tokens by CoinGecko category, with a name backstop', async () => {
    process.env.COINGECKO_API_KEY = 'k';
    const extra = [
      { id: 'nvidia-xstock', symbol: 'nvdax', name: 'NVIDIA xStock', current_price: 180, market_cap: 1e8, market_cap_rank: 190, total_volume: 1 },
      { id: 'hastra-prime', symbol: 'prime', name: 'Hastra PRIME', current_price: 1.08, market_cap: 1e8, market_cap_rank: null, total_volume: 1 },
      { id: 'onyc', symbol: 'onyc', name: 'OnRe Tokenized Reinsurance', current_price: 1.05, market_cap: 1e8, market_cap_rank: 123, total_volume: 1 },
    ];
    const cats = [
      { category_id: 'tokenized-stock', name: 'Tokenized Stock' }, { category_id: 'liquid-staking-tokens', name: 'Liquid Staking Tokens' },
      { category_id: 'lp-tokens', name: 'LP Tokens' }, { category_id: 'meme-token', name: 'Meme' }, { category_id: 'real-world-assets-rwa', name: 'Real World Assets (RWA)' },
    ];
    const byCat: Record<string, { id: string }[]> = { 'tokenized-stock': [{ id: 'nvidia-xstock' }], 'liquid-staking-tokens': [{ id: 'hastra-prime' }], 'lp-tokens': [], 'meme-token': [{ id: 'bonk' }], 'real-world-assets-rwa': [{ id: 'dogwifcoin' }] };
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(url);
      const u = new URL(url);
      let body: unknown = {};
      if (u.pathname.endsWith('/coins/categories/list')) body = cats;
      else if (u.pathname.endsWith('/coins/markets')) body = u.searchParams.get('category') === 'solana-ecosystem' ? [...markets, ...extra] : byCat[u.searchParams.get('category')!] ?? [];
      else if (u.pathname.endsWith('/coins/list')) body = list;
      else if (u.pathname.includes('/tokens/multi/')) body = multi;
      return new Response(JSON.stringify(body), { status: 200 });
    }));
    const cg = await import('../lib/coingecko');
    const { candidates, stats } = await cg.discoverTokens({ minLiquidityUsd: 100_000, minPoolAgeDays: 14, maxTokens: 10, skipMajors: true });
    expect(stats.notLongTail).toBe(3);
    expect(stats.notLongTailSymbols.sort()).toEqual(['NVDAX', 'ONYC', 'PRIME']);
    // Meme and the broad RWA tag are not used, so BONK and WIF stay.
    expect(candidates.map((x) => x.symbol)).toEqual(['Bonk', '$WIF']);
    const catCalls = urls.filter((x) => x.includes('/coins/markets') && !x.includes('solana-ecosystem')).map((x) => new URL(x).searchParams.get('category')).sort();
    expect(catCalls).toEqual(['liquid-staking-tokens', 'lp-tokens', 'tokenized-stock']);
  });

  it('still scans when the category lookup fails', async () => {
    process.env.COINGECKO_API_KEY = 'k';
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const u = new URL(url);
      if (u.pathname.endsWith('/coins/categories/list')) return new Response('down', { status: 500 });
      const body = u.pathname.endsWith('/coins/markets') ? markets : u.pathname.endsWith('/coins/list') ? list : multi;
      return new Response(JSON.stringify(body), { status: 200 });
    }));
    const cg = await import('../lib/coingecko');
    const { candidates } = await cg.discoverTokens({ minLiquidityUsd: 100_000, minPoolAgeDays: 14, maxTokens: 10, skipMajors: true });
    expect(candidates.map((x) => x.symbol)).toEqual(['Bonk', '$WIF']);
  });

  it('keeps majors when skipMajors is off (SOL has no mint in this data, so it is counted there)', async () => {
    process.env.COINGECKO_API_KEY = 'k';
    stubDiscovery([]);
    const cg = await import('../lib/coingecko');
    const { stats } = await cg.discoverTokens({ minLiquidityUsd: 100_000, minPoolAgeDays: 14, maxTokens: 10, skipMajors: false });
    expect(stats.majors).toBe(0);
    expect(stats.noSolanaMint).toBe(2);
    expect(cg.MAJORS.has('CBBTC') && cg.MAJORS.has('JITOSOL') && !cg.MAJORS.has('BONK')).toBe(true);
  });

  it('treats dollar/euro-named yield tokens and gold tokens as stables', async () => {
    const cg = await import('../lib/coingecko');
    for (const [sym, px] of [['syrupUSDC', 1.13], ['sUSDai', 1.05], ['apxUSD', 1.0], ['PSTUSDC', 1.02], ['PAXG', 4100], ['USDC', 1]] as const) expect(cg.isStable(sym, px)).toBe(true);
    for (const [sym, px] of [['RAY', 1.5], ['JUP', 0.4], ['PUMP', 0.004]] as const) expect(cg.isStable(sym, px)).toBe(false);
    expect(cg.MAJORS.has('FBTC')).toBe(true);
  });

  it('looks up at most 30 mints per tokens/multi call and stops once it has enough tokens', async () => {
    process.env.COINGECKO_API_KEY = 'k';
    process.env.COINGECKO_PLAN = 'demo';
    const many = Array.from({ length: 70 }, (_, i) => ({ id: `c${i}`, symbol: `t${i}`, name: `T${i}`, current_price: 2, market_cap: 1e9 - i, market_cap_rank: 100 + i, total_volume: 1 }));
    const manyList = many.map((c, i) => ({ id: c.id, platforms: { solana: `M${i}` } }));
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(url);
      if (url.includes('/coins/markets')) return new Response(JSON.stringify(many));
      if (url.includes('/coins/list')) return new Response(JSON.stringify(manyList));
      const mints = decodeURIComponent(new URL(url).pathname.split('/').pop()!).split(',');
      return new Response(JSON.stringify({ data: mints.map((m) => tokenRow(m, m, [`P${m}`])), included: mints.map((m) => pool(`P${m}`, '300000', old)) }));
    }));
    const cg = await import('../lib/coingecko');
    const { candidates, stats } = await cg.discoverTokens({ minLiquidityUsd: 100_000, minPoolAgeDays: 14, maxTokens: 10 });
    const multiCalls = urls.filter((u) => u.includes('/tokens/multi/'));
    expect(multiCalls).toHaveLength(1); // 30 mints in the first batch already give 13 tokens
    expect(multiCalls[0].split('/').pop()!.split('?')[0].split(',')).toHaveLength(30);
    expect(multiCalls[0]).toContain('https://api.coingecko.com/api/v3/');
    expect(candidates).toHaveLength(13);
    expect(stats.poolLookups).toBe(30);
  });

  it('paid plan uses token OHLCV; candles ascending; empty-hour ratio counted', async () => {
    process.env.COINGECKO_API_KEY = 'k';
    const cg = await import('../lib/coingecko');
    const r = await cg.hourlyCandles({ address: TKN, symbol: 'TKN', name: 'T', poolAddress: 'P2', liquidityUsd: 1, volume24hUsd: 1, priceUsd: 1 }, 720);
    expect(calls[0].url).toContain(`/onchain/networks/solana/tokens/${TKN}/ohlcv/hour?`);
    expect(calls[0].url).toContain('limit=720');
    expect(r.candles.map((c) => c.t)).toEqual([1779922800, 1779926400, 1779930000]);
    expect(r.emptyRatio).toBeCloseTo(1 / 3, 10);
    expect(r.source).toBe('token');
  });

  it('demo plan uses the pool OHLCV with token=<address> on the demo host', async () => {
    process.env.COINGECKO_API_KEY = 'k';
    process.env.COINGECKO_PLAN = 'demo';
    const cg = await import('../lib/coingecko');
    await cg.hourlyCandles({ address: TKN, symbol: 'TKN', name: 'T', poolAddress: 'P2', liquidityUsd: 1, volume24hUsd: 1, priceUsd: 1 }, 5000);
    expect(calls[0].url).toContain('https://api.coingecko.com/api/v3/onchain/networks/solana/pools/P2/ohlcv/hour?');
    expect(calls[0].url).toContain(`token=${TKN}`);
    expect(calls[0].url).toContain('limit=1000');
    expect(calls[0].headers['x-cg-demo-api-key']).toBe('k');
  });

  it('errors never include the API key', async () => {
    process.env.COINGECKO_API_KEY = 'super-secret';
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 401 })));
    const cg = await import('../lib/coingecko');
    await expect(cg.discoverTokens({ minLiquidityUsd: 1, minPoolAgeDays: 0, maxTokens: 1 })).rejects.toThrow(/^CoinGecko 401 on \/coins\/(markets|list)/);
    await cg.discoverTokens({ minLiquidityUsd: 1, minPoolAgeDays: 0, maxTokens: 1 }).catch((e) => expect(String(e)).not.toContain('super-secret'));
  });
});
