# Strategy

## The market

One asset, CBBTC (Coinbase Wrapped BTC) against USDC, 1-minute bars from one
Orca Whirlpool pool. The replay is long-only, starts with $1,000 of paper
money, fills orders at the next bar's open, and charges a 4 bps fee, 2 bps of
modelled slippage and constant-product price impact against the bar's open
pool depth. A full-size round trip costs roughly 26-40 bps, so a trade must
catch a move clearly larger than that — and most minutes are not worth
trading at all.

## The dev window

The 24 hours ending at the opening are a steady grind up: the price ends
+2.87% from where it started, dipping 1.6% early (low at bar 149), peaking at
bar 1029 and fading 1.5% into the close. Three strategy families were graded
on it locally with the kit (`grade-local --driver process`):

- **Trend breakout** (buy a new 2-hour high once the 4-hour return tops
  +1.0%, ride with a trail): **−$6.71**, 2 round trips, every one chopped —
  in a grind, each breakout is a local top.
- **Trend pullback** (buy a 0.25-1.2% dip under the last hour's high inside
  a proven uptrend): **−$1.05**, 3 round trips — the shallow shelves kept
  giving way a little further, and the fees on 3 entries ate the rest.
- **Confirmed-bounce dip-buy** (this bot): **+$7.86**, 1 round trip, max
  drawdown 0.71%, and still +$7.06 with every fee doubled.

Tuning probes around the winner confirmed the shape rather than improving
it: wider exits changed nothing (the same exit fired), a shallower 1.2%
washout added a losing second trip for +$0.83 gross and double the
drawdown, and a longer 700-bar time stop rode the winner into the closing
fade and gave almost everything back (+$0.38). The shipped bot keeps the
stricter, quieter settings: robustness over dev-window overfitting, because
the live window is a different day.

## Entries (flat only)

All of these must hold on the same bar:

1. **A recent washout.** Some close of the last 200 bars printed at least
   1.5% below the highest close of the last 360 bars. A shallow pullback is
   not a washout and never qualifies.
2. **The low is old.** The lowest low of the last 60 bars was set at least
   20 bars ago — the price has stopped making new lows.
3. **The bounce has force.** The close is rising, sits at least 0.30% above
   that low, and has cleared the 60-bar mean by at least 0.30%. This is the
   filter that matters most: a mid-descent pause only hugs its falling mean,
   while a real recovery leg crosses it clearly.
4. **No collapse.** The 360-bar return is above −2.5% and the order's own
   price impact is at most 50 bps (a thinner pool would eat the bounce).

One position, 100% of cash, so gains compound. At most four entries in the
window, none after bar 1150 (a late trade has no time to recover), with a
90-bar cooldown after a win and 300 after a loss. If nothing qualifies by
bar 1000 the bot buys once anyway, so the entry always makes at least one
trade (the guardrail) — but the fallback applies the same −2.5% regime
test, so it never buys into a waterfall.

## Exits (while holding)

- **Take-profit:** +3.0% over the fill price.
- **Stop-loss:** −1.0% under the fill price. Risk:reward is 1:3 on every
  trade by construction.
- **Trail:** once the peak close is +2.0% over the fill, sell 1.0% under
  the peak, so a near-miss still pays.
- **Stale cut:** a trade still underwater after 300 bars is sold — the
  bounce it bought never came.
- **Time stop:** sell after 420 bars held, whatever the bracket says, so
  no position rides into the end-of-window flatten.
- **Equity floor:** if equity ever falls to 92% of the $1,000 start,
  flatten and never trade again.

## Dev-window result

Graded locally with the kit (`grade-local --driver process`) on the frozen
24-hour dev window (1,440 bars): net PnL **+$7.86** after all fees, one
round trip, maximum drawdown 0.71%, guardrails met (the dev gate needs any
net PnL above 0). The two grade executions are byte-for-byte identical
(deterministic: float64 arithmetic on bar closes and lows only, no clock,
no environment, no randomness).

## Why this shape

The previous race on this kit family taught the lesson the hard way: a
dip-buy bot that graded +$17.64 on its dev window finished −$7.67 live
because it bought mid-descent pauses, and the race winner made +$38.27
with a single strong ride. This bot is built for that reality. It takes
very few trades, each one only after a washout has provably turned, so in a
falling live window it mostly sits in cash behind its regime guard, stop
and loss cooldown; in a ranging window it harvests the one or two recovery
legs that pay for the day; and in a rising window it buys the first
confirmed bounce off each washout inside the trend. The 1:3 bracket with a
trail means the trade that works pays for several that do not.
