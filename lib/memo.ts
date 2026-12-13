import { PublicKey, Transaction, TransactionInstruction } from '@solana/web3.js';
import { Buffer } from 'buffer';

/** SPL Memo program v2 */
export const MEMO_PROGRAM_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
export const APP_TAG = 'SPR1';

export type Decision = 'enter' | 'skip' | 'exit';

export interface DecisionRecord {
  v: 1;
  app: typeof APP_TAG;
  d: Decision;
  a: string;   // symbol A
  am: string;  // mint A
  b: string;   // symbol B
  bm: string;  // mint B
  z: number;   // z-score at decision time
  beta: number;
  hl: number | null; // half-life hours
  t: number;   // unix seconds, client clock
}

export function encodeDecision(r: Omit<DecisionRecord, 'v' | 'app'>): string {
  const rec: DecisionRecord = { v: 1, app: APP_TAG, ...r };
  const s = JSON.stringify(rec);
  if (new TextEncoder().encode(s).length > 500) throw new Error('memo too long');
  return s;
}

/**
 * RPC `getSignaturesForAddress` returns memos as "[<len>] <text>" (several memos joined by "; ").
 * Returns the first valid decision record, or null.
 */
export function parseDecision(memoField: string | null | undefined): DecisionRecord | null {
  if (!memoField) return null;
  for (const part of memoField.split(/;\s(?=\[\d+\]\s)/)) {
    const text = part.replace(/^\[\d+\]\s/, '').trim();
    if (!text.startsWith('{')) continue;
    try {
      const o = JSON.parse(text);
      if (o && o.app === APP_TAG && o.v === 1 && typeof o.a === 'string' && typeof o.b === 'string' && typeof o.z === 'number'
        && ['enter', 'skip', 'exit'].includes(o.d)) return o as DecisionRecord;
    } catch { /* not ours */ }
  }
  return null;
}

/** One memo instruction, signed by the user's wallet so the decision is attributable to them. */
export function decisionTx(payer: PublicKey, memo: string): Transaction {
  const ix = new TransactionInstruction({
    programId: MEMO_PROGRAM_ID,
    keys: [{ pubkey: payer, isSigner: true, isWritable: false }],
    data: Buffer.from(memo, 'utf8'),
  });
  const tx = new Transaction().add(ix);
  tx.feePayer = payer;
  return tx;
}

export function explorerTx(sig: string, cluster: string) {
  const c = cluster === 'mainnet-beta' ? '' : `?cluster=${cluster}`;
  return `https://explorer.solana.com/tx/${sig}${c}`;
}

export interface TradeResult {
  enterSig: string;
  zIn: number;  // z at entry, oriented like the exit record (A/B order of the exit)
  zOut: number; // z at exit
  closedPct: number; // share of the entry gap that closed, along the entry direction (>100% = crossed the mean)
  verdict: 'closed' | 'widened' | 'flat';
}

export interface LoggedDecision { sig: string; rec: DecisionRecord; blockTime: number | null }

const samePair = (x: DecisionRecord, y: DecisionRecord) =>
  (x.am === y.am && x.bm === y.bm) || (x.am === y.bm && x.bm === y.am);

/**
 * For every "exit", find the latest earlier "enter" on the same pair (either A/B order) and
 * measure how much of the entry gap closed. Uses only the z values stored in the memos.
 * Entries are matched one-to-one: an enter that already has an exit is not reused.
 */
export function matchTrades(entries: LoggedDecision[], flatBand = 5): Map<string, TradeResult> {
  const time = (e: LoggedDecision) => e.blockTime ?? e.rec.t;
  const sorted = [...entries].sort((x, y) => time(x) - time(y)); // oldest first
  const open: LoggedDecision[] = [];
  const out = new Map<string, TradeResult>();
  for (const e of sorted) {
    if (e.rec.d === 'enter') { open.push(e); continue; }
    if (e.rec.d !== 'exit') continue;
    let idx = -1;
    for (let i = open.length - 1; i >= 0; i--) if (samePair(open[i].rec, e.rec)) { idx = i; break; }
    if (idx < 0) continue;
    const ent = open.splice(idx, 1)[0];
    const zIn = ent.rec.am === e.rec.am ? ent.rec.z : -ent.rec.z;
    const zOut = e.rec.z;
    const closedPct = zIn === 0 ? 0 : ((zIn - zOut) / zIn) * 100;
    const verdict = closedPct >= flatBand ? 'closed' : closedPct <= -flatBand ? 'widened' : 'flat';
    out.set(e.sig, { enterSig: ent.sig, zIn, zOut, closedPct, verdict });
  }
  return out;
}
