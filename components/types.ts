import type { PairResult, Settings } from '@/lib/pairs';
export interface ScanResponse {
  generatedAt: string;
  mock: boolean;
  ohlcvSource: string;
  params: { minLiquidityUsd: number; maxTokens: number; hours: number; maxEmpty: number; settings: Settings };
  tokens: { address: string; symbol: string; name: string; liquidityUsd: number; volume24hUsd: number; bars: number; lastPrice: number | null }[];
  excluded: { symbol: string; reason: string }[];
  pairCount: number;
  pairs: PairResult[];
  apiCalls: number;
  error?: string;
}
export type { PairResult, Settings };
