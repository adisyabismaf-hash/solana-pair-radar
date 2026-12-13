# Solana Pair Radar

**Find Solana token pairs that normally move together but have drifted apart, check whether that gap has closed before, and log your decision onchain.**

Long Tail hackathon (CoinGecko API x Superteam Earn) · Track: **Trading & Financial Markets**

- Live app: https://solana-pair-radar.vercel.app
- Demo video (≤ 3 min): https://youtu.be/E6lHnhFeeUU

![Solana Pair Radar overview](docs/screenshots/overview.png)

## Who it is for

Spot traders on Solana who hold long-tail tokens and want to know *when one token is unusually expensive or cheap relative to a related token*, without staring at charts. A typical use: "I hold token X. Is it stretched vs SOL or vs a token it usually tracks, and has that kind of gap closed before?"

## What it does

1. **Builds a long-tail universe**: takes CoinGecko's Solana Ecosystem category ranked by market cap, maps each coin to its Solana mint, drops stablecoins and (with **Skip majors**, on by default) SOL and its staking tokens, BTC/ETH wrappers and bridged large caps (HYPE, ZEC, XRP and similar; full list in `MAJORS` in `lib/coingecko.ts`). It also drops tokens whose price follows something outside Solana's market: tokenized stocks (e.g. NVDAx), tokenized products, liquid-staking, LP and yield-bearing tokens, found through CoinGecko's own categories, with a name check as backstop (e.g. ONyc, a tokenized reinsurance note). It then looks up each token's deepest Solana pool and keeps it only if that pool is above the liquidity floor you choose and at least 14 days old. Ranking by market cap rather than 24h volume matters: the top of the volume list is mostly thin, days-old memecoin pools (in one live scan, 155 of the top 200 pools had under $100k liquidity). The UI shows how many coins each filter removed. Untick Skip majors, or call `/api/scan?majors=1`, to include majors.
2. **Pulls hourly price history** for every token (up to ~41 days).
3. **Tests every pair**:
   - hedge ratio β from `ln A = α + β·ln B` (OLS)
   - correlation of hourly log returns
   - mean-reversion **half-life** of the spread (AR(1) fit)
   - **rolling z-score** of the spread (72h window, past data only)
4. **Labels each pair**: `signal` (|z| ≥ entry, filters pass, **and** the same rule made money in the out-of-sample backtest after costs), `watch` (inside the band, or past it but the backtest lost money; the reason is shown), `stretched` (|z| ≥ 3.5: possible break, do not open), `skip` (fails filters, with the reason shown).
5. **Out-of-sample check per pair**: β is fitted on the first 60% of history; trades are simulated only on the last 40% with rolling z (no look-ahead) and 30 bps per swap (4 swaps per round trip). Shows trades, win rate, average return and max drawdown. It is a sanity check, not a profit claim.
6. **Onchain decision log**: connect a Solana wallet and record "I take this trade / I skip it / I closed it". The app writes a memo transaction with the pair, z-score, β and half-life at that moment. The log is read back **from Solana**, not from a database, and each entry shows whether the spread has since moved toward the mean. Each "I closed it" is matched to the latest "I take this trade" on the same pair and shows how much of the entry gap closed (z at entry vs z at exit, from the memos alone).

Spot-only users get a plain alternative too: "Holding the rich token? Rotating into the cheap one is the spot-only version."

## How CoinGecko API is used

CoinGecko data drives every number in the app. Onchain network ID: `solana`.

| Endpoint | Used for |
|---|---|
| `GET /coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=250` | Candidate coins, ranked by market cap |
| `GET /coins/list?include_platform=true` | Each coin's Solana mint address |
| `GET /coins/categories/list` | Finds the tokenized-asset, liquid-staking, LP and yield-bearing categories (cached 24h) |
| `GET /coins/markets?category=<one of those>&per_page=250` | Coin ids to drop from the universe (cached 6h) |
| `GET /onchain/networks/solana/tokens/multi/{mints}?include=top_pools` (30 mints per call) | Each token's top pools: liquidity (`reserve_in_usd`), pool age (`pool_created_at`), pool address |
| `GET /onchain/networks/solana/tokens/{address}/ohlcv/hour?limit=…&include_empty_intervals=true` (Analyst plan) | Hourly USD closes per token, aggregated across pools |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/hour?token={address}&…` (Demo-key fallback) | Same, from the token's deepest pool |

- `include_empty_intervals=true` lets us measure how many hours had **no trades**; tokens above 20% empty hours are excluded (thin long-tail tokens produce fake-looking stability).
- Responses are cached for 10 minutes server-side; 429s are retried with back-off. One full scan of 14 tokens is about 21 API calls (the UI shows the exact count), plus up to 7 category calls when their 6h cache is cold.
- The API key stays on the server (Next.js route handler). It is never sent to the browser and never appears in error messages.
- Attribution "Data by CoinGecko API" is shown next to every dataset.

## How Solana is used

- **Data**: all prices and liquidity come from Solana DEX pools.
- **Wallet**: Solana wallet adapter (Phantom, Solflare, Backpack, any Wallet Standard wallet).
- **Signed transaction**: each decision is a transaction to the SPL Memo program (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`), signed by the user, containing a compact JSON record (`app: "SPR1"`, pair mints, z, β, half-life, time). No tokens move.
- **Reading back**: the log uses `getSignaturesForAddress` on the user's wallet and parses our memos, so the track record is public, timestamped and cannot be edited afterwards.
- Default cluster is **devnet** (free). Set `NEXT_PUBLIC_SOLANA_CLUSTER=mainnet-beta` for mainnet (costs a normal transaction fee).

## Screenshots

Pair detail: rolling z-score with shaded exit, entry and stop zones, hover readout, and the plain-language action.

![Pair detail with z-score chart](docs/screenshots/pair-detail.png)

Universe: which tokens made the cut, their CoinGecko market-cap rank and deepest Solana pool, plus how many coins each filter removed.

![Universe and exclusions](docs/screenshots/universe.png)

## Setup

Requirements: Node 20+.

```bash
git clone https://github.com/adisyabismaf-hash/solana-pair-radar.git
cd solana-pair-radar
npm install
cp .env.example .env.local   # then put your CoinGecko key in .env.local
npm run dev                  # http://localhost:3000
npm test                     # 29 unit tests (stats, backtest, memo, trade results, API client)
```

UI without a key (synthetic data, clearly bannered): `MOCK_DATA=1 npm run dev`.

### Deploy (Vercel)

Import the repo, then set env vars `COINGECKO_API_KEY`, `COINGECKO_PLAN` (`paid` or `demo`) and optionally `NEXT_PUBLIC_SOLANA_CLUSTER`. Do **not** set `MOCK_DATA`.

## Method notes and limits

- Correlation and half-life filters are a practical screen, not a formal cointegration test.
- β uses the full window for the live z-score; the out-of-sample check uses β from the formation window only.
- Shorting long-tail tokens on Solana is often not possible; the spot-only rotation line covers that case.
- Signals can fail when a token has news, an unlock or a liquidity change. `stretched` exists to stop you adding into a break.
- Not financial advice.

## Project structure

```
app/api/scan/route.ts   server route: CoinGecko -> universe -> pair stats
lib/coingecko.ts        API client (paid/demo), cache, retries
lib/stats.ts            OLS, correlation, half-life, rolling z, backtest
lib/pairs.ts            pair filters, labels, ranking
lib/memo.ts             decision memo encode/parse + transaction
components/             UI (pairs list, z bar, interactive z chart, detail, decision log)
tests/                  vitest unit tests
```

## Built during the hackathon

Started 13 Dec 2026 for Long Tail. Everything in this repo was written during the hackathon window.

## License

MIT. See [LICENSE](LICENSE).
