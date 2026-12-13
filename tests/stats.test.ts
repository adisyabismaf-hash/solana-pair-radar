import { describe, expect, it } from 'vitest';
import { align, backtest, corr, halfLife, ols, rollingZ, spread, std, type Candle } from '../lib/stats';
import { analyzePair, DEFAULT_SETTINGS, type TokenSeries } from '../lib/pairs';

// Deterministic PRNG so tests are reproducible
function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}
function gauss(r: () => number) { const u = Math.max(r(), 1e-12), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

/** B is a random walk; ln A = alpha + beta ln B + s, where s is AR(1) with coefficient phi. */
function synthPair(n: number, beta: number, phi: number, seed = 7) {
  const r = rng(seed);
  let lb = Math.log(2), s = 0;
  const A: Candle[] = [], B: Candle[] = [];
  for (let i = 0; i < n; i++) {
    lb += 0.01 * gauss(r);
    s = phi * s + 0.01 * gauss(r);
    const la = 0.5 + beta * lb + s;
    const t = 1_700_000_000 + i * 3600;
    A.push({ t, close: Math.exp(la), volume: 1 });
    B.push({ t, close: Math.exp(lb), volume: 1 });
  }
  return { A, B };
}

describe('align', () => {
  it('keeps only shared timestamps, sorted, and drops bad prices', () => {
    const A: Candle[] = [{ t: 3, close: 3, volume: 0 }, { t: 1, close: 1, volume: 0 }, { t: 2, close: 0, volume: 0 }];
    const B: Candle[] = [{ t: 1, close: 10, volume: 0 }, { t: 2, close: 20, volume: 0 }, { t: 3, close: 30, volume: 0 }, { t: 4, close: 40, volume: 0 }];
    expect(align(A, B)).toEqual({ t: [1, 3], a: [1, 3], b: [10, 30] });
  });
});

describe('basic stats', () => {
  it('ols recovers an exact line', () => {
    const x = [1, 2, 3, 4, 5];
    const y = x.map((v) => 2 + 3 * v);
    const r = ols(y, x);
    expect(r.alpha).toBeCloseTo(2, 10);
    expect(r.beta).toBeCloseTo(3, 10);
    expect(r.r2).toBeCloseTo(1, 10);
  });
  it('corr of perfectly anti-correlated series is -1', () => {
    expect(corr([1, 2, 3, 4], [4, 3, 2, 1])).toBeCloseTo(-1, 10);
  });
  it('std uses n-1', () => {
    expect(std([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(2.138089935, 8);
  });
});

describe('halfLife', () => {
  it('recovers the AR(1) half-life within 25%', () => {
    const phi = 0.9; // true half-life = ln2 / -ln(0.9) ≈ 6.58 bars
    const r = rng(1);
    const s: number[] = [0];
    for (let i = 1; i < 5000; i++) s.push(phi * s[i - 1] + gauss(r));
    const truth = -Math.LN2 / Math.log(phi);
    expect(Math.abs(halfLife(s) - truth) / truth).toBeLessThan(0.25);
  });
  it('is Infinity for a random walk-like trending series', () => {
    const s = Array.from({ length: 200 }, (_, i) => i * 0.01);
    expect(halfLife(s)).toBe(Infinity);
  });
});

describe('rollingZ has no look-ahead', () => {
  it('changing a future value does not change past z', () => {
    const s = Array.from({ length: 50 }, (_, i) => Math.sin(i / 3));
    const z1 = rollingZ(s, 10);
    const s2 = [...s]; s2[49] = 100;
    const z2 = rollingZ(s2, 10);
    for (let i = 0; i < 49; i++) expect(Number.isNaN(z1[i]) ? NaN : z1[i]).toEqual(Number.isNaN(z2[i]) ? NaN : z2[i]);
    expect(Number.isNaN(z1[8])).toBe(true);
    expect(Number.isFinite(z1[9])).toBe(true);
  });
});

describe('backtest', () => {
  it('estimates beta on formation data only and produces trades on a mean-reverting pair', () => {
    const { A, B } = synthPair(600, 1.5, 0.85);
    const al = align(A, B);
    const r = backtest(al, { ...DEFAULT_SETTINGS, feeBps: 0 });
    expect(r.beta).toBeGreaterThan(1.3);
    expect(r.beta).toBeLessThan(1.7);
    expect(r.formationBars).toBe(360);
    expect(r.n).toBeGreaterThan(0);
    for (const t of r.trades) expect(t.entryT).toBeGreaterThanOrEqual(al.t[r.formationBars]);
  });
  it('fees reduce every trade by exactly 2 * feeBps', () => {
    const { A, B } = synthPair(600, 1.0, 0.85, 3);
    const al = align(A, B);
    const r0 = backtest(al, { ...DEFAULT_SETTINGS, feeBps: 0 });
    const r1 = backtest(al, { ...DEFAULT_SETTINGS, feeBps: 30 });
    expect(r1.n).toBe(r0.n);
    r0.trades.forEach((t, i) => expect(t.ret - r1.trades[i].ret).toBeCloseTo(0.006, 12));
  });
});

describe('analyzePair', () => {
  const mk = (sym: string, c: Candle[]): TokenSeries => ({
    address: sym, symbol: sym, name: sym, liquidityUsd: 1e6, volume24hUsd: 1e5, poolAddress: 'p' + sym, candles: c,
  });
  it('accepts a cointegrated pair and reports a finite half-life', () => {
    const { A, B } = synthPair(500, 1.2, 0.85, 11);
    const r = analyzePair(mk('AAA', A), mk('BBB', B))!;
    expect(r).not.toBeNull();
    expect(r.status).not.toBe('skip');
    expect(r.halfLifeBars).not.toBeNull();
    expect(r.beta).toBeGreaterThan(1);
    expect(JSON.parse(JSON.stringify(r)).halfLifeBars).toBe(r.halfLifeBars);
  });
  it('skips two independent random walks', () => {
    const r1 = rng(5), r2 = rng(99);
    let x = 0, y = 0;
    const A: Candle[] = [], B: Candle[] = [];
    for (let i = 0; i < 500; i++) {
      x += 0.02 * gauss(r1); y += 0.02 * gauss(r2);
      A.push({ t: i, close: Math.exp(x), volume: 1 }); B.push({ t: i, close: Math.exp(y), volume: 1 });
    }
    expect(analyzePair(mk('X', A), mk('Y', B))!.status).toBe('skip');
  });
  it('only calls a pair a signal when its out-of-sample backtest made money', () => {
    const run = (feeBps: number, phi: number) => {
      const st = { ...DEFAULT_SETTINGS, entryZ: 0.3, feeBps };
      let signals = 0, blocked = 0;
      for (let seed = 1; seed <= 40; seed++) {
        const { A, B } = synthPair(500, 1.1, phi, seed);
        const r = analyzePair(mk('A', A), mk('B', B), st);
        if (!r || r.status === 'skip' || r.status === 'stretched' || Math.abs(r.z) < st.entryZ) continue;
        if (r.status === 'signal') { signals++; expect(r.backtest.n).toBeGreaterThan(0); expect(r.backtest.totalRet).toBeGreaterThan(0); }
        else { blocked++; expect(r.status).toBe('watch'); expect(r.reasons.some((x) => x.includes('out-of-sample'))).toBe(true); expect(r.action).toContain('lost money'); }
      }
      return { signals, blocked };
    };
    expect(run(0, 0.85).signals).toBeGreaterThan(0);   // cheap, fast-reverting: backtest profits, signals allowed
    expect(run(60, 0.9).blocked).toBeGreaterThan(0);   // costs eat the edge: past the band but downgraded to watch
  });
  it('returns null when history is too short', () => {
    const { A, B } = synthPair(100, 1, 0.8);
    expect(analyzePair(mk('A', A), mk('B', B))).toBeNull();
  });
});

describe('spread', () => {
  it('matches the definition', () => {
    expect(spread([Math.E], [Math.E ** 2], 0.5, 0.1)[0]).toBeCloseTo(1 - 1 - 0.1, 12);
  });
});

import { encodeDecision, matchTrades, parseDecision, type LoggedDecision } from '../lib/memo';
describe('memo decision log', () => {
  const rec = { d: 'enter' as const, a: 'JUP', am: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', b: 'SOL', bm: 'So11111111111111111111111111111111111111112', z: 2.31, beta: 1.2, hl: 8.5, t: 1765590000 };
  it('round-trips through the RPC memo format', () => {
    const s = encodeDecision(rec);
    expect(parseDecision(`[${s.length}] ${s}`)).toMatchObject(rec);
  });
  it('finds our memo among several and ignores foreign memos', () => {
    const s = encodeDecision(rec);
    expect(parseDecision(`[5] hello; [${s.length}] ${s}`)).toMatchObject({ a: 'JUP' });
    expect(parseDecision('[11] {"app":"X"}')).toBeNull();
    expect(parseDecision(null)).toBeNull();
  });
});

describe('trade results (enter -> exit)', () => {
  const rec = (d: 'enter' | 'skip' | 'exit', z: number, t: number, am = 'MA', bm = 'MB') =>
    ({ sig: `${d}${t}`, blockTime: t, rec: { v: 1, app: 'SPR1', d, a: am, am, b: bm, bm, z, beta: 1, hl: 10, t } }) as LoggedDecision;
  it('measures how much of the gap closed', () => {
    const r = matchTrades([rec('exit', 0.4, 20), rec('enter', 2.0, 10)]).get('exit20')!;
    expect(r.enterSig).toBe('enter10');
    expect(r.closedPct).toBeCloseTo(80, 6);
    expect(r.verdict).toBe('closed');
  });
  it('flags a widening gap and a flat one', () => {
    expect(matchTrades([rec('enter', -2, 1), rec('exit', -3, 2)]).get('exit2')!.verdict).toBe('widened');
    expect(matchTrades([rec('enter', 2.14, 1), rec('exit', 2.14, 2)]).get('exit2')!.verdict).toBe('flat');
  });
  it('handles the pair logged in the opposite order and crossing the mean', () => {
    const r = matchTrades([rec('enter', 2, 1, 'MA', 'MB'), rec('exit', 0.5, 2, 'MB', 'MA')]).get('exit2')!;
    expect(r.zIn).toBe(-2);
    expect(r.closedPct).toBeCloseTo(125, 6); // went from -2 through 0 to +0.5
  });
  it('ignores skips, other pairs, and does not reuse an enter', () => {
    const m = matchTrades([rec('enter', 2, 1), rec('skip', 2, 2), rec('exit', 1, 3), rec('exit', 0, 4), rec('exit', 1, 5, 'MX', 'MY')]);
    expect(m.get('exit3')!.closedPct).toBeCloseTo(50, 6);
    expect(m.has('exit4')).toBe(false);
    expect(m.has('exit5')).toBe(false);
  });
});
