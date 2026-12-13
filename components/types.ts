import type { PairResult, Settings } from '@/lib/pairs';
export interface ScanResponse {
  generatedAt: string;
  mock: boolean;
  ohlcvSource: string;
  params: { minLiquidityUsd: number; maxTokens: number; hours: number; maxEmpty: number; skipMajors: boolean; settings: Settings };
  tokens: { address: string; symbol: string; name: string; liquidityUsd: number; volume24hUsd: number; bars: number; lastPrice: number | null }[];
  excluded: { symbol: string; reason: string }[];
  discovery: { pagesScanned: number; poolsSeen: number; thinPools: number; youngPools: number; stableSides: number; majorSides: number } | null;
  pairCount: number;
  pairs: PairResult[];
  apiCalls: number;
  error?: string;
}
export type { PairResult, Settings };
