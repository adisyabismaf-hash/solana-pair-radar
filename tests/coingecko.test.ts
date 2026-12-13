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
  it('discovers tokens: skips stables, young and thin pools, keeps deepest pool per token', async () => {
    process.env.COINGECKO_API_KEY = 'test-key';
    const cg = await import('../lib/coingecko');
    const { candidates: out, stats } = await cg.discoverTokens({ maxPages: 10, minLiquidityUsd: 100_000, minPoolAgeDays: 14, maxTokens: 10 });
    expect(out.map((x) => x.symbol)).toEqual(['SOL', 'TKN']);
    expect(stats).toEqual({ pagesScanned: 1, poolsSeen: 4, thinPools: 1, youngPools: 1, stableSides: 1, majorSides: 0 }); // short page ends paging
    expect(out[0]).toMatchObject({ address: SOL, poolAddress: 'P1', liquidityUsd: 9_000_000 });
    expect(calls[0].url).toContain('https://pro-api.coingecko.com/api/v3/onchain/networks/solana/pools?');
    expect(calls[0].url).toContain('sort=h24_volume_usd_desc');
    expect(calls[0].headers['x-cg-pro-api-key']).toBe('test-key');
  });

  it('skipMajors drops SOL sides but keeps the long-tail token from a TKN/SOL pool', async () => {
    process.env.COINGECKO_API_KEY = 'k';
    const cg = await import('../lib/coingecko');
    const { candidates, stats } = await cg.discoverTokens({ maxPages: 10, minLiquidityUsd: 100_000, minPoolAgeDays: 14, maxTokens: 10, skipMajors: true });
    expect(candidates.map((x) => x.symbol)).toEqual(['TKN']);
    expect(candidates[0]).toMatchObject({ poolAddress: 'P2', liquidityUsd: 400_000 });
    expect(stats.majorSides).toBe(2); // SOL in P1 and P2 (P3, P4 are filtered before sides are read)
    expect(cg.MAJORS.has('CBBTC') && cg.MAJORS.has('JITOSOL') && !cg.MAJORS.has('BONK')).toBe(true);
  });

  it('keeps paging past SOL/stable pools until enough tokens are found, and stops at maxPages', async () => {
    process.env.COINGECKO_API_KEY = 'k';
    // Page 1: 20 deep SOL/USDC pools (what the real top of the list looks like). Page 2+: the token pools.
    const solOnly = { data: Array.from({ length: 20 }, (_, i) => ({ ...pools.data[0], id: `solana_S${i}`, attributes: { ...pools.data[0].attributes, address: `S${i}` } })), included: pools.included };
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(url);
      const page = Number(new URL(url).searchParams.get('page'));
      const body = page === 1 ? solOnly : { ...pools, data: Array.from({ length: 20 }, (_, i) => ({ ...pools.data[1], id: `solana_T${page}_${i}`, attributes: { ...pools.data[1].attributes, address: `T${page}_${i}` } })) };
      return new Response(JSON.stringify(body), { status: 200 });
    }));
    const cg = await import('../lib/coingecko');
    const { candidates, stats } = await cg.discoverTokens({ maxPages: 3, minLiquidityUsd: 100_000, minPoolAgeDays: 14, maxTokens: 10 });
    expect(candidates.map((x) => x.symbol)).toEqual(['SOL', 'TKN']); // only 2 distinct tokens exist in this data
    expect(stats.pagesScanned).toBe(3); // went past page 1, capped at maxPages
    expect(stats.stableSides).toBe(20);
    expect(urls.map((u) => new URL(u).searchParams.get('page'))).toEqual(['1', '2', '3']);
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
    await expect(cg.discoverTokens({ maxPages: 1, minLiquidityUsd: 1, minPoolAgeDays: 0, maxTokens: 1 })).rejects.toThrow(/^CoinGecko 401 on \/onchain/);
    await cg.discoverTokens({ maxPages: 1, minLiquidityUsd: 1, minPoolAgeDays: 0, maxTokens: 1 }).catch((e) => expect(String(e)).not.toContain('super-secret'));
  });
});
