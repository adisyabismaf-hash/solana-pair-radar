import {
  align, backtest, corr, halfLife, logReturns, ols, rollingZ, spread,
  type BacktestParams, type BacktestResult, type Candle,
} from './stats';

export interface TokenSeries {
  address: string;
  symbol: string;
  name: string;
  liquidityUsd: number;   // reserve of the token's deepest pool seen in discovery
  volume24hUsd: number;
  poolAddress: string;
  candles: Candle[];      // hourly, ascending
}

export interface Settings extends BacktestParams {
  minCorr: number;            // on hourly log returns
  maxHalfLifeBars: number;
  minHalfLifeBars: number;
  minBars: number;            // minimum aligned history
}

export const DEFAULT_SETTINGS: Settings = {
  window: 72,          // 3 days of hourly bars for the rolling z-score
  entryZ: 2,
  exitZ: 0.5,
  stopZ: 3.5,
  maxHoldBars: 96,
  feeBps: 30,          // 0.30% per swap, a typical Solana AMM fee tier incl. slippage buffer
  minCorr: 0.5,
  maxHalfLifeBars: 72,
  minHalfLifeBars: 2,
  minBars: 240,        // 10 days
};

export type Status = 'signal' | 'watch' | 'stretched' | 'skip';

export interface PairResult {
  a: { address: string; symbol: string; liquidityUsd: number };
  b: { address: string; symbol: string; liquidityUsd: number };
  bars: number;
  beta: number;
  r2: number;
  corr: number;
  halfLifeBars: number | null; // null = no finite half-life
  z: number;
  zHistory: { t: number; z: number }[];
  status: Status;
  action: string;      // plain-language suggestion
  longOnly: string;    // what a spot-only holder could do instead
  reasons: string[];   // why it passed / failed the filters
  backtest: Pick<BacktestResult, 'n' | 'winRate' | 'avgRet' | 'totalRet' | 'maxDrawdown' | 'testBars'>;
  score: number;       // ranking key
}

export function analyzePair(A: TokenSeries, B: TokenSeries, st: Settings = DEFAULT_SETTINGS): PairResult | null {
  const al = align(A.candles, B.candles);
  const n = al.t.length;
  const base = {
    a: { address: A.address, symbol: A.symbol, liquidityUsd: A.liquidityUsd },
    b: { address: B.address, symbol: B.symbol, liquidityUsd: B.liquidityUsd },
    bars: n,
  };
  if (n < Math.max(st.minBars, st.window + 10)) return null;

  const la = al.a.map(Math.log), lb = al.b.map(Math.log);
  const { alpha, beta, r2 } = ols(la, lb);
  if (!Number.isFinite(beta)) return null;
  const s = spread(al.a, al.b, beta, alpha);
  const zs = rollingZ(s, st.window);
  const z = zs[n - 1];
  const c = corr(logReturns(al.a), logReturns(al.b));
  const hl = halfLife(s);
  const bt = backtest(al, st);

  const reasons: string[] = [];
  let ok = true;
  if (!(c >= st.minCorr)) { ok = false; reasons.push(`Return correlation ${fmt(c)} < ${st.minCorr}`); }
  else reasons.push(`Return correlation ${fmt(c)}`);
  if (!(hl <= st.maxHalfLifeBars && hl >= st.minHalfLifeBars)) {
    ok = false;
    reasons.push(Number.isFinite(hl) ? `Half-life ${hl.toFixed(1)}h outside ${st.minHalfLifeBars}-${st.maxHalfLifeBars}h` : 'Spread does not mean-revert (no finite half-life)');
  } else reasons.push(`Half-life ${hl.toFixed(1)}h`);
  if (beta <= 0) { ok = false; reasons.push(`Hedge ratio ${fmt(beta)} is not positive`); }

  let status: Status;
  let btBlocked = false;
  if (!ok || !Number.isFinite(z)) status = 'skip';
  else if (Math.abs(z) >= st.stopZ) { status = 'stretched'; reasons.push(`|z| >= stop level ${st.stopZ}: relationship may be breaking`); }
  else if (Math.abs(z) >= st.entryZ) {
    // Only call it a signal when the same rule made money out of sample (after costs); otherwise it is just a stretch.
    btBlocked = !(bt.n > 0 && bt.totalRet > 0);
    if (btBlocked) reasons.push(bt.n > 0
      ? `Past entry band, but the out-of-sample backtest lost money (${bt.n} trades, total ${(bt.totalRet * 100).toFixed(2)}%), so not a signal`
      : 'Past entry band, but the out-of-sample backtest had no trades, so not a signal');
    status = btBlocked ? 'watch' : 'signal';
  }
  else status = 'watch';

  const rich = z > 0 ? A.symbol : B.symbol;
  const cheap = z > 0 ? B.symbol : A.symbol;
  const action =
    status === 'signal' ? `${rich} is rich vs ${cheap}: short ${rich} / long ${cheap} (hedge ${fmt(beta)}), exit near |z| ${st.exitZ}, stop at |z| ${st.stopZ}`
    : status === 'stretched' ? `Spread beyond stop (${fmt(z)}σ). Do not open; wait for it to normalise.`
    : status === 'watch' && btBlocked ? `Past the entry band (${fmt(z)}σ), but this rule lost money in the out-of-sample check. No trade.`
    : status === 'watch' ? `Inside band (${fmt(z)}σ). No trade.`
    : 'Filtered out.';
  const longOnly = status === 'signal' ? `Holding ${rich}? Rotating into ${cheap} is the spot-only version.` : '';

  const step = Math.max(1, Math.floor(n / 240));
  const zHistory: { t: number; z: number }[] = [];
  for (let i = 0; i < n; i += step) if (Number.isFinite(zs[i])) zHistory.push({ t: al.t[i], z: round(zs[i], 3) });
  if (Number.isFinite(z)) zHistory.push({ t: al.t[n - 1], z: round(z, 3) });

  const score = status === 'signal' ? 3 + Math.abs(z) : status === 'stretched' ? 2 : status === 'watch' ? 1 + Math.abs(z) / 10 : 0;

  return {
    ...base, beta: round(beta, 4), r2: round(r2, 4), corr: round(c, 4),
    halfLifeBars: Number.isFinite(hl) ? round(hl, 2) : null,
    z: round(z, 3), zHistory, status, action, longOnly, reasons,
    backtest: { n: bt.n, winRate: bt.winRate, avgRet: bt.avgRet, totalRet: bt.totalRet, maxDrawdown: bt.maxDrawdown, testBars: bt.testBars },
    score,
  };
}

export function scanPairs(tokens: TokenSeries[], st: Settings = DEFAULT_SETTINGS): PairResult[] {
  const out: PairResult[] = [];
  for (let i = 0; i < tokens.length; i++)
    for (let j = i + 1; j < tokens.length; j++) {
      const r = analyzePair(tokens[i], tokens[j], st);
      if (r) out.push(r);
    }
  return out.sort((x, y) => y.score - x.score);
}

function fmt(x: number) { return Number.isFinite(x) ? x.toFixed(2) : 'n/a'; }
function round(x: number, d: number) { const k = 10 ** d; return Math.round(x * k) / k; }
