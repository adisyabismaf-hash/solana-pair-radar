import type { TokenSeries } from './pairs';

/**
 * SYNTHETIC sample data for local UI development only (MOCK_DATA=1).
 * Not market data. The UI shows a clear banner whenever this is used.
 */
export function sampleTokens(hours = 720): TokenSeries[] {
  let seed = 42;
  const r = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
  const g = () => Math.sqrt(-2 * Math.log(Math.max(r(), 1e-12))) * Math.cos(2 * Math.PI * r());
  const t0 = Math.floor(Date.now() / 3_600_000) * 3600 - hours * 3600;
  const names = ['SAMPLE-A', 'SAMPLE-B', 'SAMPLE-C', 'SAMPLE-D', 'SAMPLE-E', 'SAMPLE-F'];
  let mkt = 0;
  const idio = names.map(() => 0);
  const series: number[][] = names.map(() => []);
  for (let i = 0; i < hours; i++) {
    mkt += 0.008 * g();
    names.forEach((_, k) => {
      idio[k] = 0.92 * idio[k] + 0.006 * g();
      series[k].push(Math.exp(0.2 * k + (0.6 + 0.2 * k) * mkt + idio[k] + (k === 5 ? 0.0004 * i : 0)));
    });
  }
  return names.map((sym, k) => ({
    address: `Sample${k}11111111111111111111111111111111`, symbol: sym, name: `${sym} (synthetic)`,
    liquidityUsd: 2_000_000 / (k + 1), volume24hUsd: 500_000 / (k + 1), poolAddress: `SamplePool${k}`,
    candles: series[k].map((close, i) => ({ t: t0 + i * 3600, close, volume: 1 })),
  }));
}
