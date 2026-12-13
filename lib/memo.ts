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
