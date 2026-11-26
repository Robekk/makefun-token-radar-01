# Token Launch Radar

[![make.fun bounty](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Robekk/makefun-token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Robekk/makefun-token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01)

An entry for make.fun's **Build the best token launch radar** bounty (token-radar-01).

The program reads the sealed DefiLlama snapshot (758 protocols), finds every protocol that records no token yet — excluding wrapped, staked, bridged and versioned products of tokens that already trade — and ranks 197 of them by implied launch value. The whole house watchlist (40 protocols at $50M+ TVL) is covered.

**The model** uses only the snapshot's own figures, and names no protocol:

- implied value = TVL × category multiple × momentum × track record × reach
- the category multiple is the median market-cap ÷ TVL of the category's traded protocols in the same snapshot, shrunk toward the all-market median (0.21×) when traded peers are few and clamped to 0.05–3×
- momentum reads the 7-day TVL change, track record the years run with no token recorded, reach the number of chains carrying the TVL

**The dashboard** (`dashboard/`) is a static page with no network: a sortable, filterable board (search, category, chain, minimum TVL, watchlist-only), and a detail view per protocol that shows how its value is built, factor by factor, next to a five-step farm plan with costs and time.

## Run it

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <dir-or-file>
```

`--input` names the snapshot file or the directory holding it (`/input` in the grader). The program writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and `dossier.json` to the output directory, deterministically: two runs write the same bytes.

Layout: `main.ts` (orchestration), `lib/model.ts` (the model and the farm plans), `vendor/makefun-board.ts` (the house dossier library), `dashboard/` (the page), `screenshots/` (the board, a detail view, a filtered view).

MIT licensed — see LICENSE.
