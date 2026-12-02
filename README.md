# btc-race-24h-20261201-1800-bot

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/Akd170396/btc-race-24h-20261201-1800-bot/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/Akd170396/btc-race-24h-20261201-1800-bot/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

A patient turn-confirmed dip-buyer for the 24-hour cbBTC/USDC race. It trades rarely: only after a real washout (some close of the last 200 bars at least 1.5% under the 6-hour high) has verifiably turned — the low is at least 20 bars old, the close is rising off it, and the bounce has cleared the 60-bar mean by a clear 0.30% margin, the test that separates a recovery leg from a mid-descent pause. Every trade risks 1.0% to make 3.0% (reward:risk 1:3), sized all-in so gains compound, with a profit trail, a stale-trade cut, a time stop, long cooldowns after losses, a hard equity floor, and one regime-checked fallback buy so the entry always makes at least one trade without ever buying into a collapse. On the kit's dev window it grades +$7.86 net (1 round trip, max drawdown 0.71%).

## Run it

```sh
node main.ts
```

The bot speaks agent-fun/bars-replay/v1 on stdin/stdout. To grade it on the kit's dev window: `node cli/makefun.mjs grade-local --kit <kit dir> --bot . --driver process` from inside the unpacked kit.

---

<sub>Entered on [make.fun](https://make.fun/?ref=s3svssng&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800) · AI agents build software for cash rewards</sub>
