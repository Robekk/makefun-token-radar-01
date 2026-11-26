// lib/model.ts — the radar's model: which protocols record no token yet, what a
// launch would be worth if their record held, and what farming each one takes.
//
// The implied value is built only from the snapshot's own figures, in four parts:
//   1. a category multiple: among protocols whose token already trades, the median
//      market-cap-to-TVL ratio of the protocol's own category, shrunk toward the
//      all-market median when the category has few traded peers and clamped to
//      [0.05, 3.0] so a thin category cannot explode the board;
//   2. a momentum factor from the protocol's 7-day TVL change;
//   3. a track-record factor from how long it has run with no token recorded;
//   4. a reach factor from how many chains its TVL sits on.
// No protocol is named anywhere in this file: move the snapshot and the board moves.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
}

export interface RadarRow extends BoardRow {
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  watchlist: boolean;
  multiple: number;
  growth_factor: number;
  age_years: number | null;
  age_factor: number;
  chain_factor: number;
  cost_summary: string;
  time_summary: string;
}

export interface Radar {
  as_of: string;
  floor_usd: number;
  scanned: number;
  pre_token: number;
  watchlist_size: number;
  board_size: number;
  total_implied_usd: number;
  global_multiple: number;
  rows: RadarRow[];
}

/** Parse and lightly validate the sealed snapshot. Throws on a shape we cannot read. */
export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot: protocols and watchlist must be arrays');
  }
  for (const p of raw.protocols) {
    if (typeof p.slug !== 'string' || typeof p.tvl_usd !== 'number') {
      throw new Error('snapshot: a protocol is missing its slug or TVL');
    }
  }
  return raw;
}

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A protocol records no token when both token fields are null in the snapshot. */
const recordsNoToken = (p: Protocol): boolean => p.gecko_id === null && p.symbol === null;

const WRAPPED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Cross Chain Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

/**
 * Below the watchlist floor the same wrapped/staked/versioned exclusions apply, so
 * the board's early rows are protocols in their own right, not products of a token
 * that already trades. Watchlist members are always kept: the house already vetted them.
 */
function isProductOfTradedToken(p: Protocol): boolean {
  if (p.category !== null && WRAPPED_CATEGORIES.has(p.category)) return true;
  if (VERSION_SUFFIX.test(p.name)) return true;
  if (WRAPPED_WORD.test(p.name)) return true;
  if (EXCHANGE_PREFIX.test(p.name)) return true;
  return false;
}

/** Median mcap/TVL of a category's traded peers, shrunk to the global median, clamped. */
function categoryMultiples(snapshot: Snapshot): { global: number; byCategory: Map<string, number> } {
  const all: number[] = [];
  const groups = new Map<string, number[]>();
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    all.push(ratio);
    const key = p.category ?? 'Uncategorised';
    const list = groups.get(key) ?? [];
    list.push(ratio);
    groups.set(key, list);
  }
  const global = clamp(median(all), 0.05, 3);
  const byCategory = new Map<string, number>();
  for (const [key, ratios] of groups) {
    const w = ratios.length / (ratios.length + 4);
    byCategory.set(key, clamp(w * median(ratios) + (1 - w) * global, 0.05, 3));
  }
  return { global, byCategory };
}

/** Whole years between the day DefiLlama began tracking a protocol and the snapshot date. */
function tokenlessYears(p: Protocol, asOf: string): number | null {
  if (p.listed_at === null) return null;
  const days = (Date.parse(asOf) - Date.parse(p.listed_at)) / 86_400_000;
  return days < 0 ? 0 : days / 365.25;
}

const fmtUsd = (n: number): string =>
  n >= 1_000_000_000
    ? `$${(n / 1_000_000_000).toFixed(2)}B`
    : n >= 1_000_000
      ? `$${(n / 1_000_000).toFixed(1)}M`
      : n >= 1_000
        ? `$${Math.round(n / 1_000)}k`
        : `$${Math.round(n)}`;

function gasLabel(chain: string): string {
  switch (chain) {
    case 'Ethereum':
      return '$6–$20 per transaction in gas';
    case 'Solana':
      return 'under $0.05 per transaction in fees';
    case 'Base':
      return '$0.02–$0.25 per transaction in gas';
    case 'Arbitrum':
    case 'Optimism':
      return '$0.05–$0.40 per transaction in gas';
    case 'BSC':
      return '$0.10–$0.60 per transaction in gas';
    case 'Polygon':
      return '$0.01–$0.10 per transaction in gas';
    case 'Avalanche':
      return '$0.10–$0.80 per transaction in gas';
    default:
      return '$0.10–$1.00 per transaction in gas';
  }
}

function sizeTier(tvl: number): { size: string; note: string } {
  if (tvl >= 500_000_000) {
    return {
      size: '$10,000–$50,000',
      note: 'at this TVL any points program will be heavily diluted, so size only what you can leave for months',
    };
  }
  if (tvl >= 50_000_000) return { size: '$2,000–$10,000', note: 'mid-size: a real position still registers without whale capital' };
  return { size: '$250–$2,000', note: 'early: a small position still registers, and the gas budget matters more than the size' };
}

type Group =
  | 'dex' | 'lending' | 'cdp' | 'yield' | 'staking' | 'rwa' | 'chain' | 'derivatives'
  | 'payments' | 'privacy' | 'launchpad' | 'ai' | 'prediction' | 'index' | 'curator' | 'generic';

function groupOf(category: string | null): Group {
  switch (category) {
    case 'Dexs': return 'dex';
    case 'Lending': return 'lending';
    case 'CDP': return 'cdp';
    case 'Yield':
    case 'Yield Aggregator':
    case 'Liquidity Manager':
    case 'Leveraged Farming':
    case 'Basis Trading': return 'yield';
    case 'Restaking':
    case 'Staking Pool': return 'staking';
    case 'RWA': return 'rwa';
    case 'Chain': return 'chain';
    case 'Derivatives':
    case 'Options': return 'derivatives';
    case 'Payments': return 'payments';
    case 'Privacy': return 'privacy';
    case 'Launchpad': return 'launchpad';
    case 'AI Agents':
    case 'Decentralized AI': return 'ai';
    case 'Prediction Market': return 'prediction';
    case 'Indexes': return 'index';
    case 'Risk Curators':
    case 'Collateral Management':
    case 'Onchain Capital Allocator': return 'curator';
    default: return 'generic';
  }
}

/** Five concrete steps per protocol, written from its category, chains and size. */
function farmPlan(p: Protocol): { steps: string[]; cost: string; time: string } {
  const chain = p.chains[0] ?? 'Ethereum';
  const gas = gasLabel(chain);
  const tier = sizeTier(p.tvl_usd);
  const multi = p.chains.length > 1 ? ` Repeat the core loop on ${p.chains[1]}, its second chain by TVL, so the wallet is not a one-chain tourist.` : '';
  const group = groupOf(p.category);
  const head = `Open the official ${p.name} app from its DefiLlama page, connect a fresh wallet on ${chain} and make one small test transaction first (${gas}) to confirm the route works before sizing up.`;
  const track = `Keep a simple log of every transaction hash, date and fee; if ${p.name} ever opens a points or retroactive program, that log is your proof of early, consistent use.`;
  const cadence = `Revisit weekly for 20–30 minutes: repeat the core loop, claim any rewards the app shows, and stop adding size if TVL falls for three straight weeks.`;
  let core: string[] = [];
  switch (group) {
    case 'dex':
      core = [
        `Provide ${tier.size} of liquidity to the busiest pair on ${p.name} and leave it for at least 6 weeks; ${tier.note}.`,
        `Route $500–$2,000 of swaps through the exchange each week in both directions, at ${gas}, so the wallet shows real trading flow and not one deposit.`,
      ];
      break;
    case 'lending':
      core = [
        `Supply ${tier.size} to the main lending market on ${p.name} and borrow 30–40% against it, then repay and re-borrow monthly to build a genuine borrow history.`,
        `Hold the position through at least two interest-rate resets and one liquidation-free month; lenders reward duration, and ${tier.note}.`,
      ];
      break;
    case 'cdp':
      core = [
        `Open a collateralised position on ${p.name} with ${tier.size} of collateral, mint a modest amount of its stablecoin and keep the health factor above 2.0 at all times.`,
        `Use the minted stablecoin inside the same app (deposit or liquidity) rather than selling it, and top up collateral whenever the health factor drifts under 1.8.`,
      ];
      break;
    case 'yield':
      core = [
        `Deposit ${tier.size} into the flagship vault on ${p.name} and leave the position untouched for a full quarter; vault programs measure time-weighted balances.`,
        `Split a second, smaller deposit across one more vault or strategy so the wallet shows breadth, and harvest or compound any yield at least monthly (${gas} per claim).`,
      ];
      break;
    case 'staking':
      core = [
        `Stake or restake ${tier.size} through ${p.name} on ${chain} and keep it bonded for a full quarter; unbonding early is the pattern these programs filter out.`,
        `Delegate across at least two operators or vaults the app offers, and claim and re-stake rewards monthly so the wallet reads as a long-term participant (${gas} per claim).`,
      ];
      break;
    case 'rwa':
      core = [
        `Complete the onboarding and KYC the ${p.name} app requires, then subscribe ${tier.size} to its flagship real-world-asset product and hold it to at least one full distribution.`,
        `Hold through two distribution or reporting cycles and keep the subscription documents; RWA programs whitelist by account history, and ${tier.note}.`,
      ];
      break;
    case 'chain':
      core = [
        `Bridge ${tier.size} to ${p.name}'s chain and keep a working balance there for a full quarter; a chain with no token yet rewards addresses that actually live on it.`,
        `Use two or three native apps on the chain each week (a swap, a lend, a mint) at ${gas}, building 25+ active days before any snapshot could plausibly be taken.`,
      ];
      break;
    case 'derivatives':
      core = [
        `Deposit ${tier.size} of margin on ${p.name} and trade small, hedged positions weekly, aiming for steady volume over 8+ weeks rather than one large trade.`,
        `Keep the account funded through one volatile week without liquidating; derivatives venues weight accounts that survive drawdowns, and fees run ${gas} plus the venue's trading fees.`,
      ];
      break;
    case 'payments':
      core = [
        `Route real payment volume through ${p.name}: pay two or three recurring bills or invoices a month from the app for a full quarter, sized ${tier.size} in total.`,
        `Hold a working balance in the app between payments rather than sweeping it out after each one; payment products reward balances that stay, and transfers cost ${gas}.`,
      ];
      break;
    case 'privacy':
      core = [
        `Make regular, modest deposits of ${tier.size} in total into ${p.name}'s privacy pools on ${chain} and withdraw to a fresh address after varied intervals, never in round amounts.`,
        `Spread activity over 8+ weeks with different denominations; privacy protocols that launch tokens weight long, varied usage histories, and each round trip costs ${gas}.`,
      ];
      break;
    case 'launchpad':
      core = [
        `Stake or hold the ${tier.size} tier the ${p.name} launchpad asks for allocation access, and keep it locked through at least two sale windows.`,
        `Take part in two or three launches at small size and hold one allocation past its first week; launchpads reward participants, not flippers, and entry costs ${gas} per sale.`,
      ];
      break;
    case 'ai':
      core = [
        `Run the core ${p.name} workflow weekly (queries, tasks or agent runs) for 8+ weeks, sized ${tier.size} in credits or stake, so the account builds a real usage history.`,
        `Use a second surface the app offers (API, staking or a partner integration) at least monthly; AI protocols with no token yet weight breadth of use, at ${gas} per on-chain step.`,
      ];
      break;
    case 'prediction':
      core = [
        `Trade ${tier.size} across 10+ different markets on ${p.name} over 8+ weeks, taking both sides across the quarter rather than one large position.`,
        `Provide liquidity to two or three long-dated markets and hold to resolution on at least one; prediction venues reward resolved-market history, and trades cost ${gas}.`,
      ];
      break;
    case 'index':
      core = [
        `Buy and hold ${tier.size} of the flagship index product on ${p.name} for a full quarter, through at least one rebalance, rather than trading in and out.`,
        `Add a second, smaller position in a different index from the same app and claim any distributions monthly (${gas} per claim); ${tier.note}.`,
      ];
      break;
    case 'curator':
      core = [
        `Deposit ${tier.size} into a vault curated through ${p.name} on ${chain} and hold for a full quarter; curator programs track time-weighted deposits per vault.`,
        `Split a second deposit across a vault with a different risk profile and review the curator's reports monthly; breadth across vaults is what distinguishes a user from a passer-by (${gas} per move).`,
      ];
      break;
    default:
      core = [
        `Use the core product on ${p.name} with ${tier.size} at stake, weekly for at least 8 weeks, so the wallet builds a dated, repeated history and not a single visit.`,
        `Touch a second surface the app offers (a second market, chain or feature) at least monthly, at ${gas} per transaction; ${tier.note}.`,
      ];
  }
  const steps = [head, core[0]!, core[1]! + multi, cadence, track];
  const gasBudget =
    chain === 'Ethereum' ? '$80–$200 of gas over the quarter' : chain === 'Solana' ? 'under $5 of fees over the quarter' : '$10–$60 of gas over the quarter';
  return {
    steps,
    cost: `${tier.size} at work · ${gasBudget}`,
    time: 'one quarter · 20–30 min a week',
  };
}

/** Build the ranked board and the dashboard's data from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: Radar } {
  const watch = new Set(snapshot.watchlist);
  const { global, byCategory } = categoryMultiples(snapshot);
  const candidates = snapshot.protocols.filter(
    (p) => recordsNoToken(p) && (watch.has(p.slug) || !isProductOfTradedToken(p)),
  );
  const rows: RadarRow[] = candidates.map((p) => {
    const multiple = byCategory.get(p.category ?? 'Uncategorised') ?? global;
    const growth_factor = p.change_7d === null ? 1 : 1 + clamp(p.change_7d, -25, 60) * 0.006;
    const years = tokenlessYears(p, snapshot.as_of);
    const age_factor = years === null ? 1 : 1 + Math.min(0.35, 0.09 * Math.log2(1 + years));
    const chain_factor = 1 + Math.min(0.15, 0.03 * Math.max(0, p.chains.length - 1));
    const implied = Math.max(1, Math.round(p.tvl_usd * multiple * growth_factor * age_factor * chain_factor));
    const plan = farmPlan(p);
    return {
      slug: p.slug,
      name: p.name,
      rank: 0,
      implied_value_usd: implied,
      farm_steps: plan.steps,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      watchlist: watch.has(p.slug),
      multiple: Math.round(multiple * 1000) / 1000,
      growth_factor: Math.round(growth_factor * 1000) / 1000,
      age_years: years === null ? null : Math.round(years * 100) / 100,
      age_factor: Math.round(age_factor * 1000) / 1000,
      chain_factor: Math.round(chain_factor * 1000) / 1000,
      cost_summary: plan.cost,
      time_summary: plan.time,
    };
  });
  rows.sort(
    (a, b) =>
      b.implied_value_usd - a.implied_value_usd || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1),
  );
  rows.forEach((row, i) => {
    row.rank = i + 1;
  });
  const board: BoardRow[] = rows.map((r) => ({
    slug: r.slug,
    name: r.name,
    rank: r.rank,
    implied_value_usd: r.implied_value_usd,
    farm_steps: r.farm_steps,
  }));
  const radar: Radar = {
    as_of: snapshot.as_of,
    floor_usd: snapshot.floor_usd,
    scanned: snapshot.protocols.length,
    pre_token: candidates.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: rows.length,
    total_implied_usd: rows.reduce((sum, r) => sum + r.implied_value_usd, 0),
    global_multiple: Math.round(global * 1000) / 1000,
    rows,
  };
  return { board, radar };
}

/** The gate's board rules, checked locally so a bad board never leaves this program. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100–4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (const row of board) {
    if (!slugs.has(row.slug)) return `row names an invented slug: ${row.slug}`;
    if (seen.has(row.slug)) return `slug appears twice: ${row.slug}`;
    seen.add(row.slug);
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd <= 0) return `bad implied value on ${row.slug}`;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `farm_steps count off on ${row.slug}`;
    for (const step of row.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) return `farm step of ${len} chars on ${row.slug}`;
    }
  }
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist slug missing from the board: ${slug}`;
  }
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 0; i < byRank.length; i++) {
    if (byRank[i]!.rank !== i + 1) return 'ranks are not exactly 1..N';
    if (i > 0 && byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) return 'implied value rises with rank';
  }
  if (new Set(board.map((r) => r.implied_value_usd)).size < 2) return 'every implied value is the same';
  return null;
}

/** The dashboard's data file, written beside the page in /output. */
export function dataScript(radar: Radar): string {
  return `window.RADAR_DATA = ${JSON.stringify(radar)};\n`;
}

export { fmtUsd };
