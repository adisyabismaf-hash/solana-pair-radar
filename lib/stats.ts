// Pure statistics for pair (relative-value) analysis. No I/O, fully unit-tested.

export type Candle = { t: number; close: number; volume: number };

export interface Aligned {
  t: number[];
  a: number[]; // close of A
  b: number[]; // close of B
}

/** Keep only timestamps present in both series, sorted ascending. Drops non-positive prices. */
export function align(A: Candle[], B: Candle[]): Aligned {
  const mb = new Map<number, number>();
  for (const c of B) if (c.close > 0 && Number.isFinite(c.close)) mb.set(c.t, c.close);
  const rows: [number, number, number][] = [];
  for (const c of A) {
    if (!(c.close > 0) || !Number.isFinite(c.close)) continue;
    const pb = mb.get(c.t);
    if (pb !== undefined) rows.push([c.t, c.close, pb]);
  }
  rows.sort((x, y) => x[0] - y[0]);
  // de-duplicate timestamps (keep last)
  const out: Aligned = { t: [], a: [], b: [] };
  for (const r of rows) {
    const n = out.t.length;
    if (n && out.t[n - 1] === r[0]) {
      out.a[n - 1] = r[1];
      out.b[n - 1] = r[2];
    } else {
      out.t.push(r[0]);
      out.a.push(r[1]);
      out.b.push(r[2]);
    }
  }
  return out;
}

export function mean(x: number[]): number {
  if (!x.length) return NaN;
  let s = 0;
  for (const v of x) s += v;
  return s / x.length;
}

/** Sample standard deviation (n-1). */
export function std(x: number[]): number {
  if (x.length < 2) return NaN;
  const m = mean(x);
  let s = 0;
  for (const v of x) s += (v - m) ** 2;
  return Math.sqrt(s / (x.length - 1));
}

/** Ordinary least squares y = alpha + beta * x. */
export function ols(y: number[], x: number[]): { alpha: number; beta: number; r2: number } {
  const n = Math.min(x.length, y.length);
  if (n < 3) return { alpha: NaN, beta: NaN, r2: NaN };
  const mx = mean(x.slice(0, n));
  const my = mean(y.slice(0, n));
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx, dy = y[i] - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  if (sxx === 0) return { alpha: NaN, beta: NaN, r2: NaN };
  const beta = sxy / sxx;
  const alpha = my - beta * mx;
  const r2 = syy === 0 ? NaN : (sxy * sxy) / (sxx * syy);
  return { alpha, beta, r2 };
}

/** Pearson correlation. */
export function corr(x: number[], y: number[]): number {
  const n = Math.min(x.length, y.length);
  if (n < 3) return NaN;
  const mx = mean(x.slice(0, n)), my = mean(y.slice(0, n));
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx, dy = y[i] - my;
    sxy += dx * dy; sxx += dx * dx; syy += dy * dy;
  }
  if (sxx === 0 || syy === 0) return NaN;
  return sxy / Math.sqrt(sxx * syy);
}

export function logReturns(p: number[]): number[] {
  const r: number[] = [];
  for (let i = 1; i < p.length; i++) r.push(Math.log(p[i] / p[i - 1]));
  return r;
}

/** spread_t = ln(A_t) - beta * ln(B_t) - alpha */
export function spread(a: number[], b: number[], beta: number, alpha = 0): number[] {
  return a.map((v, i) => Math.log(v) - beta * Math.log(b[i]) - alpha);
}

/**
 * Mean-reversion half-life (in bars) from AR(1) fit:
 *   ds_t = lambda * s_{t-1} + c  =>  phi = 1 + lambda,  half-life = -ln 2 / ln(phi)
 * Returns Infinity when the spread does not mean-revert (phi >= 1 or phi <= 0).
 */
export function halfLife(s: number[]): number {
  if (s.length < 10) return Infinity;
  const lag = s.slice(0, -1);
  const d = s.slice(1).map((v, i) => v - s[i]);
  const { beta: lambda } = ols(d, lag);
  const phi = 1 + lambda;
  if (!Number.isFinite(phi) || phi >= 1 || phi <= 0) return Infinity;
  return -Math.LN2 / Math.log(phi);
}

/**
 * Rolling z-score using ONLY past and current values (no look-ahead):
 * z_t = (s_t - mean(s_{t-w+1..t})) / std(s_{t-w+1..t}). NaN until the window is full.
 */
export function rollingZ(s: number[], w: number): number[] {
  const z: number[] = new Array(s.length).fill(NaN);
  for (let i = w - 1; i < s.length; i++) {
    const win = s.slice(i - w + 1, i + 1);
    const sd = std(win);
    z[i] = sd > 0 ? (s[i] - mean(win)) / sd : NaN;
  }
  return z;
}

export interface BacktestParams {
  entryZ: number;    // open when |z| >= entryZ
  exitZ: number;     // close when |z| <= exitZ
  stopZ: number;     // close (stop) when |z| >= stopZ
  maxHoldBars: number;
  feeBps: number;    // cost per swap, in basis points (applied to 4 swaps per round trip)
  window: number;    // rolling z window
}

export interface Trade {
  entryT: number; exitT: number; side: 'short_spread' | 'long_spread';
  entryZ: number; exitZ: number; ret: number; reason: 'exit' | 'stop' | 'timeout' | 'end';
}

export interface BacktestResult {
  trades: Trade[]; n: number; winRate: number; avgRet: number; totalRet: number; maxDrawdown: number;
  formationBars: number; testBars: number; beta: number;
}

/**
 * Out-of-sample backtest. The hedge ratio is estimated on the formation part only
 * (first `formationFrac` of the data); trades are simulated on the rest.
 * Return per trade is the spread move normalised by gross exposure (1 + |beta|), minus costs.
 */
export function backtest(al: Aligned, p: BacktestParams, formationFrac = 0.6): BacktestResult {
  const n = al.t.length;
  const f = Math.floor(n * formationFrac);
  const la = al.a.map(Math.log), lb = al.b.map(Math.log);
  const { alpha, beta } = ols(la.slice(0, f), lb.slice(0, f));
  const s = spread(al.a, al.b, beta, alpha);
  const z = rollingZ(s, p.window);
  const gross = 1 + Math.abs(beta);
  // Legs are weighted 1/gross and |beta|/gross (sum = 1). Opening and closing each swap both legs,
  // so the round-trip cost is 2 * feeBps of the gross exposure.
  const cost = (2 * p.feeBps) / 10000;
  const trades: Trade[] = [];
  let open: { i: number; side: 1 | -1 } | null = null;
  const start = Math.max(f, p.window - 1);
  for (let i = start; i < n; i++) {
    const zi = z[i];
    if (!Number.isFinite(zi)) continue;
    if (!open) {
      if (Math.abs(zi) >= p.entryZ && Math.abs(zi) < p.stopZ) open = { i, side: zi > 0 ? -1 : 1 };
      continue;
    }
    const held = i - open.i;
    let reason: Trade['reason'] | null = null;
    if (Math.abs(zi) <= p.exitZ) reason = 'exit';
    else if (Math.abs(zi) >= p.stopZ) reason = 'stop';
    else if (held >= p.maxHoldBars) reason = 'timeout';
    else if (i === n - 1) reason = 'end';
    if (reason) {
      const ret = (open.side * (s[i] - s[open.i])) / gross - cost;
      trades.push({
        entryT: al.t[open.i], exitT: al.t[i], side: open.side === -1 ? 'short_spread' : 'long_spread',
        entryZ: z[open.i], exitZ: zi, ret, reason,
      });
      open = null;
    }
  }
  let eq = 0, peak = 0, mdd = 0;
  for (const tr of trades) {
    eq += tr.ret; peak = Math.max(peak, eq); mdd = Math.min(mdd, eq - peak);
  }
  const wins = trades.filter((t) => t.ret > 0).length;
  return {
    trades, n: trades.length,
    winRate: trades.length ? wins / trades.length : NaN,
    avgRet: trades.length ? eq / trades.length : NaN,
    totalRet: eq, maxDrawdown: mdd,
    formationBars: f, testBars: n - f, beta,
  };
}
