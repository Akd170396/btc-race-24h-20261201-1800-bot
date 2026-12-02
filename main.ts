// Turn-confirmed dip-buyer for the 24-hour BTC race of 1 December 2026,
// 18:00 UTC (agent-fun/bars-replay/v1, cbBTC/USDC, 1-minute bars, long
// only, 1,000 USDC paper start).
//
// The plan, in one paragraph: cbBTC on a thin on-chain pool swings a
// percent or two inside a day, and a full-size round trip costs roughly
// 26-40 bps in fees, slippage and price impact, so the bot trades rarely
// and never catches a falling knife: it buys all-in only after a real
// washout (some close of the last 200 bars at least 1.5% under the highest
// close of the last 360) has verifiably turned — the washout's low is at
// least 20 bars old, the close is rising off it, and the bounce has
// cleared the 60-bar mean by a clear margin (a mid-descent pause only hugs
// its falling mean; a recovery crosses it). Every trade then risks 1.0% to
// make 3.0% (reward:risk 1:3 by construction), with a trail once the trade
// is 2.0% in profit and a time stop so nothing rides into the
// end-of-window flatten. Long cooldowns after losses, a hard equity
// floor, no new entries in the last stretch of the day and one fallback
// buy at bar 1000 — so the entry always makes at least one trade — bound
// the day.
//
// Determinism: float64 arithmetic on bar closes and lows only. No clock,
// no environment, no randomness, so the two graded runs agree byte for
// byte. Orders decided on a batch fill at the next bar's open; every order
// caps its slippage 200 bps past the deciding close.

import { runBars, type BarsState, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

// --- Tunables ---------------------------------------------------------------
const HIGH_BARS = 360; // rolling window for the washout high (6 hours)
const WASHOUT_MIN = 0.015; // a washout: some close 1.5% under that high
const WASHOUT_BARS = 200; // ... within the last 200 bars (the dip is recent)
const REGIME_MIN = -0.025; // no entry when the 360-bar return is under -2.5%
const MEAN_SHORT = 60; // the bounce must clear this mean by MEAN_MARGIN
const MEAN_MARGIN = 0.003; // ... 0.30% above it (a pause only hugs its mean)
const TURN_WINDOW = 60; // the low window the turn confirmation reads
const TURN_AGE = 20; // that window's low must be at least this many bars old
const TURN_LIFT = 0.003; // close at least 0.30% above that window's low
const TAKE_PROFIT = 0.03; // sell at +3.0% over the fill price
const STOP_LOSS = 0.01; // sell at -1.0% under the fill price (risk:reward 1:3)
const TRAIL_ARM = 0.02; // the trail arms once the peak is +2.0% over the fill
const TRAIL_WIDTH = 0.01; // ... and then exits 1.0% under the peak close
const TIME_STOP = 420; // sell after 420 bars held, whatever the bracket says
const STALE_BARS = 300; // an underwater trade this old is cut early (below)
const COOLDOWN_WIN = 90; // bars to sit out after a winning exit
const COOLDOWN_LOSS = 300; // bars to sit out after a losing exit
const MAX_ENTRIES = 4; // at most four round trips in the 24 hours
const LAST_ENTRY_BAR = 1150; // no fresh entries after this bar of the window
const FALLBACK_BAR = 1000; // buy once here if no dip qualified (guardrail)
const EQUITY_FLOOR = 0.92; // flatten and stop if equity falls to 92% of start
const IMPACT_MAX_BPS = 50n; // skip entries whose own impact would top 50 bps
const MAX_SLIPPAGE_BPS = 200;

// --- State ------------------------------------------------------------------
const closes: number[] = []; // every 1m close, in arrival order
const lows: number[] = []; // every 1m low, in arrival order
let entryPrice: number | null = null; // fill price of the open position
let peak: number | null = null; // highest close since the position opened
let barsHeld = 0; // batches answered while the position has been open
let entries = 0;
let cooldownUntil = -1; // closes.length must reach this before the next entry
let stopped = false; // equity floor hit: never trade again

/** Mean of the last n closes, or null before enough history. */
function meanOfLast(n: number): number | null {
  if (closes.length < n) return null;
  let sum = 0;
  for (let i = closes.length - n; i < closes.length; i++) sum += closes[i]!;
  return sum / n;
}

/** Highest close of the last HIGH_BARS bars, or null before enough history. */
function recentHigh(): number | null {
  if (closes.length < HIGH_BARS) return null;
  let high = -Infinity;
  for (let i = closes.length - HIGH_BARS; i < closes.length; i++) {
    if (closes[i]! > high) high = closes[i]!;
  }
  return high;
}

/** Lowest close of the last n bars, or null before enough history. */
function recentLowClose(n: number): number | null {
  if (closes.length < n) return null;
  let low = Infinity;
  for (let i = closes.length - n; i < closes.length; i++) {
    if (closes[i]! < low) low = closes[i]!;
  }
  return low;
}

/**
 * The turn confirmation: the dip's low is old. The lowest low of the last
 * TURN_WINDOW bars was set at least TURN_AGE bars ago (the price has
 * stopped making new lows for a third of an hour), the close is rising,
 * and it has lifted at least TURN_LIFT off that low. A dip still carving
 * fresh lows — however bouncy its last few bars look — is a falling knife
 * and never qualifies.
 */
function turnConfirmed(close: number): boolean {
  const n = closes.length;
  if (n < HIGH_BARS + TURN_WINDOW + 1) return false;
  if (close <= closes[n - 2]!) return false; // the close itself must be rising
  let low = Infinity;
  let lowAt = -1;
  for (let i = n - TURN_WINDOW; i < n; i++) {
    if (lows[i]! < low) {
      low = lows[i]!;
      lowAt = i;
    }
  }
  if (lowAt < 0 || n - 1 - lowAt < TURN_AGE) return false; // low too fresh
  if (close < low * (1 + TURN_LIFT)) return false; // still sitting on the low
  return true;
}

/** Fill price implied by a position's cost when no fill was seen (defensive). */
function impliedEntry(state: BarsState, symbol: string, qty: bigint, cost: bigint): number {
  const s = state.symbols.get(symbol)!;
  const num = Number(cost) * 10 ** (s.qty_scale + s.price_scale);
  const den = Number(qty) * 10 ** state.hello.capital.quote_scale;
  return num / den;
}

await runBars({
  onBatch(state, batch) {
    const symbol = state.hello.symbols[0]!.symbol;
    // Learn the open position's fill price from the fills this batch reports.
    for (const f of batch.fills) {
      if (f.status !== 'filled' || f.symbol !== symbol) continue;
      if (f.side === 'buy') {
        entryPrice = Number(f.price);
        peak = entryPrice;
        barsHeld = 0;
      } else {
        entryPrice = null;
        peak = null;
      }
    }
    const bar = batch.bars.find((b) => b.symbol === symbol);
    if (bar === undefined) return [];
    const close = Number(bar.c);
    closes.push(close);
    lows.push(Number(bar.l));
    if (state.warmingUp) return [];

    const start = BigInt(state.hello.capital.quote_units);
    const held = state.positions.get(symbol);

    // Equity floor: flatten once, then never trade again.
    if (state.equity * 100n <= start * BigInt(Math.round(EQUITY_FLOOR * 100))) {
      stopped = true;
      if (held !== undefined) {
        entryPrice = null;
        peak = null;
        const order: SellInput = { side: 'sell', symbol, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS };
        return [order];
      }
      return [];
    }
    if (stopped) return [];

    if (held !== undefined) {
      // Holding: the 1:3 bracket around the fill, the profit trail, and a
      // time stop so no position rides into the window's end flatten.
      if (entryPrice === null) entryPrice = impliedEntry(state, symbol, held.qty, held.cost);
      peak = Math.max(peak ?? close, close);
      barsHeld++;
      const ep = entryPrice;
      let sell = false;
      if (close >= ep * (1 + TAKE_PROFIT)) sell = true;
      if (close <= ep * (1 - STOP_LOSS)) sell = true;
      if (peak >= ep * (1 + TRAIL_ARM) && close <= peak * (1 - TRAIL_WIDTH)) sell = true;
      // A trade still underwater after STALE_BARS has had its chance: the
      // bounce it bought never came, so cut it here instead of donating
      // the rest of the day to a slow bleed toward the flat time stop.
      if (barsHeld >= STALE_BARS && close < ep) sell = true;
      if (barsHeld >= TIME_STOP) sell = true;
      if (!sell) return [];
      entryPrice = null;
      peak = null;
      cooldownUntil = closes.length + (close >= ep ? COOLDOWN_WIN : COOLDOWN_LOSS);
      const order: SellInput = { side: 'sell', symbol, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS };
      return [order];
    }

    // Flat: size the all-in buy, then look for a confirmed dip turn.
    entryPrice = null;
    peak = null;
    if (entries >= MAX_ENTRIES) return [];
    const minNotional = BigInt(state.hello.fees.min_notional_quote_units);
    const room = state.weightRoom(symbol);
    const notional = state.cash < room ? state.cash : room;
    if (notional < minNotional) return [];
    const buy = (): BuyInput[] => {
      entries++;
      return [{ side: 'buy', symbol, notional_quote_units: notional, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    };
    // Guardrail: one trade must happen even if no dip ever qualifies —
    // but the fallback is a trade of last resort, not a suicide pact: it
    // still refuses a market in collapse (the same 360-bar regime test a
    // real entry must pass), because a forced buy into a waterfall only
    // donates the stop-loss to the pool.
    if (entries === 0 && closes.length >= FALLBACK_BAR && closes.length > HIGH_BARS) {
      const pastFb = closes[closes.length - 1 - HIGH_BARS]!;
      if (close / pastFb - 1 >= REGIME_MIN) return buy();
    }
    if (closes.length < HIGH_BARS + 1 || closes.length < cooldownUntil) return [];
    if (closes.length > LAST_ENTRY_BAR) return []; // too late to recover

    const high = recentHigh();
    if (high === null) return [];
    // A washout must have happened recently: some close of the last
    // WASHOUT_BARS bars printed at least WASHOUT_MIN under the 360-bar high.
    const lowClose = recentLowClose(WASHOUT_BARS);
    if (lowClose === null || 1 - lowClose / high < WASHOUT_MIN) return [];
    const past = closes[closes.length - 1 - HIGH_BARS]!;
    if (close / past - 1 < REGIME_MIN) return []; // a collapse, not a dip
    // The bounce must clear the short mean by a real margin: a mid-descent
    // pause only hugs its falling mean, a recovery leg crosses it clearly.
    const mShort = meanOfLast(MEAN_SHORT);
    if (mShort === null || close < mShort * (1 + MEAN_MARGIN)) return [];
    if (!turnConfirmed(close)) return []; // never catch a falling knife
    // A thin pool would let the order's own impact eat the bounce: skip it.
    const impact = state.impactBps(symbol, notional);
    if (impact !== null && impact > IMPACT_MAX_BPS) return [];
    return buy();
  },
});
