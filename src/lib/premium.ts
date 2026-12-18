import { makePick, resultValue, toStrength, type SignalMode } from "./signals";
import { getWingoColor, type WingoDraw } from "./wingo";

/** How many past results Premium keeps and analyses per round length. */
export const ARCHIVE_LIMIT = 500;


/* ------------------------------------------------------------------ */
/* Trend library: the 25 colour / Big-Small rules, stored as run lengths */
/* ------------------------------------------------------------------ */

/** `chart` is the name the same trend has on the other trend / method charts. */
export type TrendRule = { id: number; formula: string; chart?: string; runs: number[] };

export const TREND_RULES: TrendRule[] = [
  { id: 1, formula: "AB AB AB", chart: "Single trend · Method 1 (1A1B)", runs: [1, 1] },
  { id: 2, formula: "AABB AABB", chart: "Double trend · Method 2 (2A2B)", runs: [2, 2] },
  { id: 3, formula: "AAABBB AAABBB", chart: "Triple trend · Method 3 (3A3B)", runs: [3, 3] },
  { id: 4, formula: "AAAABBBB AAAABBBB", chart: "Quadra trend · Method 4 (4A4B)", runs: [4, 4] },
  { id: 5, formula: "AAB AAB AAB", chart: "Two in one trend", runs: [2, 1] },
  { id: 6, formula: "AAAAAAAA BBBBBBBB (dragon)", chart: "Long trend · Method 11", runs: [8, 8] },
  { id: 7, formula: "ABB ABB ABB", chart: "Method 8 (1A2B)", runs: [1, 2] },
  { id: 8, formula: "AAAB AAAB AAAB", chart: "Three in one trend", runs: [3, 1] },
  { id: 9, formula: "AAABB AAABB", chart: "Three in two trend · Method 10 (3A2B)", runs: [3, 2] },
  { id: 10, formula: "AAAA BB A BB AAAA", runs: [4, 2, 1, 2] },
  { id: 11, formula: "ABBB ABBB ABBB", chart: "Method 9 (1A3B)", runs: [1, 3] },
  { id: 12, formula: "AB ABB ABBB", runs: [1, 1, 1, 2, 1, 3] },
  { id: 13, formula: "AABB AAABBB AAAABBBB", runs: [2, 2, 3, 3, 4, 4] },
  { id: 14, formula: "A BB AAA BBBB", runs: [1, 2, 3, 4] },
  { id: 15, formula: "AAAA BBB AA B", runs: [4, 3, 2, 1] },
  { id: 16, formula: "AB AABB AAABBB", runs: [1, 1, 2, 2, 3, 3] },
  { id: 17, formula: "AA BBB A BBB AA", runs: [2, 3, 1, 3] },
  { id: 18, formula: "A BB AAAA BBBBBBBB", runs: [1, 2, 4, 8] },
  { id: 19, formula: "ABBB ABBB", runs: [1, 3] },
  { id: 20, formula: "AABBB AABBB", chart: "2A3B", runs: [2, 3] },
  { id: 21, formula: "AB AAB AAAB", runs: [1, 1, 2, 1, 3, 1] },
  { id: 22, formula: "AAB AABB AABBB", runs: [2, 1, 2, 2, 2, 3] },
  { id: 23, formula: "AAAAB AAAAB", chart: "Four in one trend · Method 5 (4A1B)", runs: [4, 1] },
  { id: 24, formula: "AAAABB AAAABB", chart: "Four in two trend · Method 6 (4A2B)", runs: [4, 2] },
  { id: 25, formula: "AAAABBB AAAABBB", chart: "Method 7 (4A3B)", runs: [4, 3] },
];

/* ------------------------------------------------------------------ */
/* Number charts: "last two numbers -> outcome" from the VIP charts      */
/* Keys are older digit then newest digit.                               */
/* ------------------------------------------------------------------ */

type Vote = Record<string, number>;
function addVotes(target: Map<string, Vote>, value: string, keys: string[]) {
  for (const key of keys) {
    const entry = target.get(key) ?? {};
    entry[value] = (entry[value] ?? 0) + 1;
    target.set(key, entry);
  }
}

const SIZE_CHART = new Map<string, Vote>();
const COLOR_CHART = new Map<string, Vote>();

// Telegram chart
addVotes(SIZE_CHART, "Big", ["38", "33", "13", "30", "83", "29", "59", "36", "39", "27"]);
addVotes(SIZE_CHART, "Small", ["05", "04", "46", "72", "21", "19", "92", "64", "79", "37"]);
// Colour trading VIP chart
addVotes(SIZE_CHART, "Small", ["19", "07", "51", "62"]);
addVotes(SIZE_CHART, "Big", ["11", "33"]);
addVotes(COLOR_CHART, "Red", ["84", "00"]);
// Tiranga VIP chart
addVotes(SIZE_CHART, "Small", ["37", "97", "46", "92", "91", "21", "72", "64", "40", "50"]);
addVotes(SIZE_CHART, "Big", ["00", "39", "36", "89", "28", "30", "13", "71", "22", "66"]);
// 01–90 table
addVotes(SIZE_CHART, "Big", [
  "01", "03", "04", "05", "06", "08", "09", "10", "11", "12", "13", "14", "15", "19", "22", "23",
  "27", "29", "32", "34", "51", "52", "54", "66", "68", "69", "70", "74", "77", "78", "79", "80",
  "81", "82", "84", "85", "86", "89", "90", "99",
]);
addVotes(SIZE_CHART, "Small", [
  "02", "07", "16", "17", "18", "20", "21", "24", "25", "26", "28", "30", "31", "33", "35", "36",
  "37", "38", "39", "40", "53", "55", "56", "57", "58", "59", "60", "61", "62", "63", "64", "65",
  "67", "71", "72", "73", "75", "76", "83", "87", "88", "44",
]);
addVotes(COLOR_CHART, "Green", ["11", "22", "33", "44", "77"]);
addVotes(COLOR_CHART, "Red", ["55", "66", "88", "99", "00"]);

/* ------------------------------------------------------------------ */
/* A–Z sequence charts: 6 results per block, read from row 1 (oldest)   */
/* to row 6 (the blue top row, the result that comes next).             */
/* Written here top row first, as on the chart. Letters are left out.   */
/* ------------------------------------------------------------------ */

/** Number blocks (sizes and colours come from the numbers). */
export const SEQUENCE_CHARTS: number[][] = [
  [1, 9, 1, 4, 6, 0], [8, 2, 3, 1, 6, 2], [8, 0, 2, 3, 1, 4], [0, 2, 8, 5, 6, 3],
  [2, 0, 2, 2, 1, 4], [8, 6, 7, 8, 6, 8], [1, 3, 6, 0, 2, 0], [4, 5, 7, 1, 4, 0],
  [6, 8, 7, 0, 7, 7], [0, 2, 7, 7, 8, 0], [4, 9, 1, 4, 6, 6], [0, 8, 0, 8, 9, 0],
  [7, 1, 7, 2, 2, 0], [1, 9, 3, 0, 2, 6], [2, 7, 2, 7, 8, 7],
];
/** Big/Small-only blocks (no numbers printed). B = Big, S = Small. */
export const SIZE_SEQUENCE_CHARTS: string[] = ["BBBBBS", "BSSSSS", "BSSBBB", "SSBSSS"];

export type SequenceMatch = { block: number; matched: number; exact: boolean; next: string };

/** Blocks whose rows 1–5 match the newest results (at least 4 in a row). */
export function matchSequenceCharts(numbersNewestFirst: number[], mode: SignalMode): SequenceMatch[] {
  const label = (n: number) => (mode === "color" ? (n % 2 === 0 ? "Red" : "Green") : n >= 5 ? "Big" : "Small");
  const recent = numbersNewestFirst.slice(0, 5).map(label);
  if (recent.length < 4) return [];
  const blocks: { values: string[]; digits: number[] | null }[] = SEQUENCE_CHARTS.map((b) => ({ values: b.map(label), digits: b }));
  if (mode === "size") for (const b of SIZE_SEQUENCE_CHARTS) blocks.push({ values: [...b].map((c) => (c === "B" ? "Big" : "Small")), digits: null });
  const out: SequenceMatch[] = [];
  blocks.forEach((block, index) => {
    // block.values[0] is row 6 (next), [1] is row 5 (newest of the pattern) ... [5] is row 1
    let matched = 0;
    while (matched < recent.length && block.values[matched + 1] === recent[matched]) matched += 1;
    if (matched < 4) return;
    const exact = !!block.digits && numbersNewestFirst.slice(0, 3).every((n, i) => block.digits![i + 1] === n);
    out.push({ block: index + 1, matched, exact, next: block.values[0]! });
  });
  return out;
}

const TRIPLE_SIZE: Record<string, string> = { "111": "Big", "555": "Small", "888": "Big" };

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const sizeOf = (n: number) => (n >= 5 ? "Big" : "Small");
const mod10 = (n: number) => ((n % 10) + 10) % 10;
const valueOf = (draw: WingoDraw, mode: SignalMode) => resultValue(draw, mode);

/** Run lengths, oldest first, from newest-first values. Last entry is the current run. */
function runsOf(values: string[]) {
  const runs: { value: string; length: number }[] = [];
  for (const value of [...values].reverse()) {
    const last = runs[runs.length - 1];
    if (last && last.value === value) last.length += 1;
    else runs.push({ value, length: 1 });
  }
  return runs;
}

export type RuleMatch = { rule: TrendRule; matchedRuns: number; next: string; action: "continue" | "switch" };

/** Finds the chart rule that best explains the recent run lengths. */
export function matchTrendRule(values: string[]): RuleMatch | null {
  const runs = runsOf(values.slice(0, 60));
  if (runs.length < 3) return null;
  const current = runs[runs.length - 1]!;
  const done = runs.slice(0, -1).map((run) => run.length);
  const other = runs[runs.length - 2]!.value;
  let best: RuleMatch | null = null;

  for (const rule of TREND_RULES) {
    const period = rule.runs.length;
    const expanded = Array.from({ length: period * 8 }, (_, i) => rule.runs[i % period]!);
    for (let offset = 0; offset < period; offset += 1) {
      let matched = 0;
      // walk backwards through completed runs, aligning the current run to slot `slot`
      const slot = offset + period * 4;
      const expectedNow = expanded[slot]!;
      if (current.length > expectedNow) continue;
      for (let k = 1; k <= Math.min(done.length, period * 3); k += 1) {
        if (done[done.length - k] === expanded[slot - k]) matched += 1;
        else break;
      }
      const minimum = Math.max(2, Math.min(period, 3));
      if (matched < minimum) continue;
      const score = matched + period * 0.01;
      const bestScore = best ? best.matchedRuns + best.rule.runs.length * 0.01 : -1;
      if (score > bestScore) {
        const action = current.length < expectedNow ? "continue" : "switch";
        best = {
          rule,
          matchedRuns: matched,
          action,
          next: action === "continue" ? current.value : other,
        };
      }
    }
  }
  return best;
}

export type HistoryMatch = { length: number; seen: number; counts: Record<string, number> };

/** Looks for the latest `k` results earlier in the archive and counts what came next. */
export function matchPastTrend(values: string[], domain: string[]): HistoryMatch | null {
  for (let k = Math.min(10, values.length - 2); k >= 3; k -= 1) {
    const pattern = values.slice(0, k).join("|");
    const counts: Record<string, number> = Object.fromEntries(domain.map((d) => [d, 0]));
    let seen = 0;
    for (let i = 1; i + k <= values.length; i += 1) {
      if (values.slice(i, i + k).join("|") === pattern) {
        const next = values[i - 1]!;
        counts[next] = (counts[next] ?? 0) + 1;
        seen += 1;
      }
    }
    if (seen >= 4) return { length: k, seen, counts };
  }
  return null;
}

export type DeepHistory = {
  /** Trend lengths (3–10) found earlier in the archive. */
  lengths: number;
  /** Times any of those trends was seen. */
  seen: number;
  /** Exact number sequences (2–4 long) found earlier. */
  numberSeen: number;
  score: Record<string, number>;
};

/**
 * Deep history scan: checks every trend length from 3 to 10 (longer ones count more)
 * and the last 2–4 exact numbers, and adds up what came next each time.
 */
export function deepHistoryScan(values: string[], numbers: number[], domain: string[], mode: SignalMode): DeepHistory {
  const score: Record<string, number> = Object.fromEntries(domain.map((d) => [d, 0]));
  let lengths = 0;
  let seen = 0;
  for (let k = 3; k <= Math.min(10, values.length - 2); k += 1) {
    const pattern = values.slice(0, k).join("|");
    let hits = 0;
    for (let i = 1; i + k <= values.length; i += 1) {
      if (values.slice(i, i + k).join("|") === pattern) {
        score[values[i - 1]!] = (score[values[i - 1]!] ?? 0) + k / 3;
        hits += 1;
      }
    }
    if (hits >= 2) lengths += 1;
    seen += hits;
  }
  const label = (n: number) => (mode === "color" ? (n % 2 === 0 ? "Red" : "Green") : n >= 5 ? "Big" : "Small");
  let numberSeen = 0;
  for (let k = 2; k <= Math.min(4, numbers.length - 2); k += 1) {
    const pattern = numbers.slice(0, k).join("");
    for (let i = 1; i + k <= numbers.length; i += 1) {
      if (numbers.slice(i, i + k).join("") === pattern) {
        const v = label(numbers[i - 1]!);
        score[v] = (score[v] ?? 0) + k;
        numberSeen += 1;
      }
    }
  }
  return { lengths, seen, numberSeen, score };
}

export type StreakScan = { length: number; value: string; seen: number; continued: number };

/** How often a run of the current length went on, across the whole archive. */
export function streakScan(values: string[]): StreakScan | null {
  const runs = runsOf(values);
  const current = runs[runs.length - 1];
  if (!current || runs.length < 3) return null;
  let seen = 0;
  let continued = 0;
  for (const run of runs.slice(0, -1)) {
    if (run.length >= current.length) {
      seen += 1;
      if (run.length > current.length) continued += 1;
    }
  }
  return seen >= 4 ? { length: current.length, value: current.value, seen, continued } : null;
}

export type NumberPattern = { name: string; numbers: number[] };

/** Number patterns from the colour-trading pattern chart, checked on the newest numbers. */
export function detectNumberPatterns(numbersNewestFirst: number[]): NumberPattern[] {
  const a = numbersNewestFirst.slice(0, 8).reverse(); // oldest -> newest
  const n = a.length;
  const out: NumberPattern[] = [];
  if (n < 3) return out;
  const last = a[n - 1]!;
  const p1 = a[n - 2]!;
  const p2 = a[n - 3]!;

  if (last === p1 && p1 === p2) out.push({ name: n >= 4 && a[n - 4] === last ? "Lock pattern" : "Repeat pattern", numbers: [last] });
  if (n >= 4) {
    const p3 = a[n - 4]!;
    if (last === p2 && p1 === p3 && last !== p1) out.push({ name: "Ping-Pong pattern", numbers: [p1] });
    if (last === p1 && p2 === p3 && last !== p2) out.push({ name: "Double pattern", numbers: [mod10(last + (last - p2))] });
    if (last === p3 && p1 === p2 && last !== p1) out.push({ name: "Mirror pattern", numbers: [last] });
  }
  if (last !== p1 && p1 === p2) out.push({ name: "Pair pattern", numbers: [last] });

  const d1 = mod10(last - p1);
  const d2 = mod10(p1 - p2);
  if (d1 === d2 && d1 !== 0) {
    const names: Record<number, string> = { 1: "Stair pattern", 9: "Reverse pattern", 2: "Golden pattern", 8: "Jump pattern", 3: "Skip pattern", 7: "Skip pattern" };
    out.push({ name: names[d1] ?? "Cycle pattern", numbers: [mod10(last + d1)] });
  }
  if (n >= 5 && a[n - 5]! + a[n - 4]! === 9 && p2 + p1 === 9) out.push({ name: "Opposite pattern", numbers: [9 - last] });
  if (n >= 4) {
    const dirs = [a[n - 3]! - a[n - 4]!, p1 - p2, last - p1].map(Math.sign);
    if (dirs.every((d) => d !== 0) && dirs[0] !== dirs[1] && dirs[1] !== dirs[2]) {
      const up = dirs[2]! < 0;
      out.push({ name: "Zig-Zag pattern", numbers: up ? [mod10(Math.min(9, last + 2)), Math.min(9, last + 1)] : [Math.max(0, last - 2), Math.max(0, last - 1)] });
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Full Premium analysis                                               */
/* ------------------------------------------------------------------ */

export type Layer = { key: string; label: string; detail: string; value: string | null; weight: number };

export type ArchiveStats = {
  total: number;
  big: number;
  small: number;
  red: number;
  green: number;
  digits: number[];
  hot: number[];
  cold: number[];
  longestRun: { value: string; length: number } | null;
  currentRun: { value: string; length: number } | null;
};

export type PremiumAnalysis = {
  pick: { value: string; strength: number } | null;
  /** True when the checks disagree or are too weak: Premium skips this round. */
  skip: boolean;
  skipReason: string | null;
  /** Only one check backs the signal: shown with a high-risk warning. */
  risky: boolean;
  agree: number;
  against: number;
  numbers: number[];
  layers: Layer[];
  rule: RuleMatch | null;
  history: HistoryMatch | null;
  patterns: NumberPattern[];
  stats: ArchiveStats;
};

type ModePremiumAnalysis = PremiumAnalysis & {
  categoryScores: Record<string, number>;
  digitScores: number[];
};

export function archiveStats(draws: WingoDraw[], mode: SignalMode): ArchiveStats {
  const digits = Array.from({ length: 10 }, () => 0);
  let big = 0;
  let red = 0;
  for (const draw of draws) {
    digits[draw.number] = (digits[draw.number] ?? 0) + 1;
    if (draw.number >= 5) big += 1;
    if (getWingoColor(draw) === "Red") red += 1;
  }
  const order = digits.map((count, digit) => ({ count, digit }));
  const hot = [...order].sort((x, y) => y.count - x.count).slice(0, 3).map((x) => x.digit);
  const lastSeen = Array.from({ length: 10 }, (_, d) => {
    const i = draws.findIndex((draw) => draw.number === d);
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  });
  const cold = lastSeen.map((gap, digit) => ({ gap, digit })).sort((x, y) => y.gap - x.gap).slice(0, 3).map((x) => x.digit);
  const runs = runsOf(draws.map((d) => valueOf(d, mode)));
  const longestRun = runs.reduce<(typeof runs)[number] | null>((best, run) => (!best || run.length > best.length ? run : best), null);
  return {
    total: draws.length,
    big,
    small: draws.length - big,
    red,
    green: draws.length - red,
    digits,
    hot,
    cold,
    longestRun,
    currentRun: runs[runs.length - 1] ?? null,
  };
}

/** Premium signal for one category, before the shared exact-number ranking. */
function analysePremiumMode(allDraws: WingoDraw[], mode: SignalMode): ModePremiumAnalysis {
  const draws = allDraws.slice(0, ARCHIVE_LIMIT);
  const domain = mode === "color" ? ["Red", "Green"] : ["Big", "Small"];
  const values = draws.map((draw) => valueOf(draw, mode));
  const numbers = draws.map((draw) => draw.number);
  const stats = archiveStats(draws, mode);
  const layers: Layer[] = [];
  const score: Record<string, number> = Object.fromEntries(domain.map((d) => [d, 0]));
  const vote = (layer: Layer) => {
    layers.push(layer);
    if (layer.value && layer.weight > 0) score[layer.value] = (score[layer.value] ?? 0) + layer.weight;
  };

  // 1. Current trend matched against the 25 trend rules
  const rule = matchTrendRule(values);
  vote({
    key: "rule",
    label: "Trend rule match",
    detail: rule
      ? `Rule ${rule.rule.id} · ${rule.rule.formula}${rule.rule.chart ? ` (${rule.rule.chart})` : ""} — ${rule.matchedRuns} runs match, trend says ${rule.action}`
      : "No chart rule fits the current runs yet",
    value: rule?.next ?? null,
    weight: rule ? Math.min(3.5, 1 + rule.matchedRuns * 0.5) : 0,
  });

  // 2. Deep history scan: the exact trend, every trend length 3–10 and exact number sequences
  const history = matchPastTrend(values, domain);
  const deep = deepHistoryScan(values, numbers, domain, mode);
  if (history) {
    const [a, b] = domain.map((d) => history.counts[d] ?? 0) as [number, number];
    deep.score[domain[0]!] = (deep.score[domain[0]!] ?? 0) + a * 2;
    deep.score[domain[1]!] = (deep.score[domain[1]!] ?? 0) + b * 2;
  }
  {
    const [a, b] = domain.map((d) => deep.score[d] ?? 0) as [number, number];
    const total = a + b;
    const historyLeader = total === 0 || a === b ? null : a > b ? domain[0]! : domain[1]!;
    const margin = total === 0 ? 0 : Math.abs(a - b) / total;
    const found = deep.seen + deep.numberSeen;
    vote({
      key: "history",
      label: "Deep history scan",
      detail:
        found === 0
          ? `Scanned ${draws.length} past rounds — this trend hasn't appeared yet`
          : `Scanned ${draws.length} past rounds: ${deep.lengths} trend lengths seen ${deep.seen}×, number sequences seen ${deep.numberSeen}×` +
            (historyLeader ? ` → leans ${historyLeader} (${Math.round(50 + margin * 50)}%)` : " → even"),
      value: historyLeader && margin >= 0.08 ? historyLeader : null,
      weight: historyLeader && margin >= 0.08 ? Math.min(3.5, 0.5 + margin * 4) : 0,
    });
  }

  // 3. VIP number charts (last two / three numbers)
  if (numbers.length >= 2) {
    const pair = `${numbers[1]}${numbers[0]}`;
    const triple = numbers.length >= 3 ? `${numbers[2]}${numbers[1]}${numbers[0]}` : "";
    let chartValue: string | null = null;
    let chartVotes: Vote = {};
    if (mode === "size") {
      chartVotes = { ...(SIZE_CHART.get(pair) ?? {}) };
      if (TRIPLE_SIZE[triple]) chartVotes[TRIPLE_SIZE[triple]!] = (chartVotes[TRIPLE_SIZE[triple]!] ?? 0) + 2;
    } else {
      chartVotes = { ...(COLOR_CHART.get(pair) ?? {}) };
    }
    const pairEntries = Object.entries(chartVotes).sort((x, y) => y[1] - x[1]);
    const pairValue = pairEntries[0] && (!pairEntries[1] || pairEntries[0][1] > pairEntries[1][1]) ? pairEntries[0][0] : null;
    // A–Z sequence charts join the same check, so Premium still has 5 checks.
    const sequences = matchSequenceCharts(numbers, mode);
    for (const m of sequences) chartVotes[m.next] = (chartVotes[m.next] ?? 0) + (m.matched >= 5 ? 2 : 1) + (m.exact ? 1 : 0);
    const entries = Object.entries(chartVotes).sort((x, y) => y[1] - x[1]);
    if (entries[0] && (!entries[1] || entries[0][1] > entries[1][1])) chartValue = entries[0][0];
    const parts: string[] = [];
    if (pairValue) parts.push(`Numbers ${pair.split("").join(" → ")} point to ${pairValue}`);
    if (sequences.length > 0) {
      const seqLead = sequences.filter((m) => m.next === chartValue).length;
      parts.push(`A–Z chart: ${sequences.length} block${sequences.length > 1 ? "s" : ""} match the last results${chartValue ? `, ${seqLead} say ${chartValue}` : ""}`);
    }
    const backers = (pairValue && pairValue === chartValue ? 1 : 0) + (sequences.some((m) => m.next === chartValue) ? 1 : 0);
    vote({
      key: "chart",
      label: "VIP chart",
      detail: chartValue
        ? parts.join(" · ")
        : parts.length > 0
          ? `${parts.join(" · ")} — charts disagree`
          : `No chart entry for ${pair.split("").join(" → ")}`,
      value: chartValue,
      weight: chartValue ? (backers >= 2 ? 2 : 1.5) : 0,
    });
  }

  // 4. Recent trend scan: last 10 / 20 / 50 / 100 rounds, the Basic engine and the streak scan
  const recent = makePick(draws, mode, 3);
  const recentScore: Record<string, number> = Object.fromEntries(domain.map((d) => [d, 0]));
  const windows: string[] = [];
  for (const size of [10, 20, 50, 100]) {
    const slice = values.slice(0, size);
    if (slice.length < size) continue;
    const c0 = slice.filter((v) => v === domain[0]).length;
    const c1 = slice.length - c0;
    if (c0 !== c1) { const k = c0 > c1 ? domain[0]! : domain[1]!; recentScore[k] = (recentScore[k] ?? 0) + 1; }
    windows.push(`${size}: ${c0 > c1 ? domain[0] : c1 > c0 ? domain[1] : "even"}`);
  }
  if (recent) recentScore[recent.value] = (recentScore[recent.value] ?? 0) + 1.5;
  const streak = streakScan(values);
  let streakText = "";
  if (streak) {
    const goesOn = streak.continued / streak.seen;
    const other = domain.find((d) => d !== streak.value)!;
    const pickStreak = goesOn >= 0.5 ? streak.value : other;
    recentScore[pickStreak] = (recentScore[pickStreak] ?? 0) + 1.5 * Math.abs(goesOn - 0.5) * 4;
    streakText = ` · ${streak.value} ×${streak.length} went on ${streak.continued}/${streak.seen} times`;
  }
  const [r0, r1] = domain.map((d) => recentScore[d] ?? 0) as [number, number];
  const recentValue = r0 === r1 ? null : r0 > r1 ? domain[0]! : domain[1]!;
  vote({
    key: "recent",
    label: "Recent trend scan",
    detail: windows.length > 0 || recent ? `Windows ${windows.join(", ") || "—"}${streakText}${recentValue ? ` → ${recentValue}` : " → even"}` : "Waiting for more rounds",
    value: recentValue,
    weight: recentValue ? 1 : 0,
  });

  // 5. Number patterns
  const patterns = detectNumberPatterns(numbers);
  const patternNumbers = patterns.flatMap((p) => p.numbers);
  if (patternNumbers.length > 0) {
    const implied = patternNumbers.map((n) => (mode === "color" ? (n % 2 === 0 ? "Red" : "Green") : sizeOf(n)));
    const lead = domain.map((d) => ({ d, c: implied.filter((v) => v === d).length })).sort((x, y) => y.c - x.c);
    const value = lead[0]!.c > lead[1]!.c ? lead[0]!.d : null;
    vote({
      key: "patterns",
      label: "Number patterns",
      detail: patterns.map((p) => p.name).join(", "),
      value,
      weight: value ? 0.75 : 0,
    });
  } else {
    vote({ key: "patterns", label: "Number patterns", detail: "No number pattern on the latest results", value: null, weight: 0 });
  }

  const [first, second] = domain.map((d) => ({ d, s: score[d] ?? 0 })).sort((x, y) => y.s - x.s) as [
    { d: string; s: number },
    { d: string; s: number },
  ];
  const total = first.s + second.s;
  const pick =
    draws.length < 3
      ? null
      : {
          value: total === 0 ? (recent?.value ?? domain[0]!) : first.d,
          strength: total === 0 ? 55 : toStrength(first.s / total),
        };

  // Number picks: past "what came next" + patterns + archive frequency, kept in line with the pick
  const digitScore = Array.from({ length: 10 }, () => 0);
  const bump = (digit: number | undefined, by: number) => {
    if (digit !== undefined) digitScore[digit] = (digitScore[digit] ?? 0) + by;
  };
  for (let i = 1; i < numbers.length; i += 1) {
    if (numbers[i] === numbers[0]) bump(numbers[i - 1], 2);
    if (i + 1 < numbers.length && numbers[i] === numbers[0] && numbers[i + 1] === numbers[1]) bump(numbers[i - 1], 3);
  }
  for (const n of patternNumbers) bump(n, 4);
  stats.digits.forEach((count, digit) => {
    bump(digit, stats.total === 0 ? 0 : (count / stats.total) * 10);
  });
  const fits = (digit: number) =>
    !pick ? true : mode === "color" ? (digit % 2 === 0 ? "Red" : "Green") === pick.value : sizeOf(digit) === pick.value;
  // Both numbers always agree with the main signal (e.g. a Small signal only gives 0–4).
  const ranked = digitScore
    .map((s, digit) => ({ digit, s }))
    .filter((x) => fits(x.digit))
    .sort((x, y) => y.s - x.s || x.digit - y.digit);
  // Strength follows how many of the 5 checks agree with the signal.
  const voting = layers.filter((l) => l.value && l.weight > 0);
  const agree = pick ? voting.filter((l) => l.value === pick.value).length : 0;
  const against = pick ? voting.filter((l) => l.value !== pick.value).length : 0;
  const margin = total === 0 ? 0 : (first.s - second.s) / total;
  const BANDS: Record<number, [number, number]> = { 5: [88, 95], 4: [75, 87], 3: [60, 65], 2: [50, 55], 1: [40, 45] };
  const band = BANDS[Math.min(5, agree)];
  if (pick && band) pick.strength = Math.round(band[0] + Math.min(1, Math.max(0, margin)) * (band[1] - band[0]));
  let skipReason: string | null = null;
  if (!pick) skipReason = "Waiting for more results";
  else if (agree === 0) skipReason = "None of the checks point a clear way";
  const skip = skipReason !== null;
  const risky = !skip && agree === 1;
  const numberPicks = draws.length < 3 || skip ? [] : ranked.slice(0, 2).map((x) => x.digit);

  return {
    pick,
    skip,
    skipReason,
    risky,
    agree,
    against,
    numbers: numberPicks,
    layers,
    rule,
    history,
    patterns,
    stats,
    categoryScores: score,
    digitScores: digitScore,
  };
}

/**
 * Premium signal for the round after `draws` (newest first, up to 500).
 * Exact-number picks are ranked once from both category analyses, so the same
 * numbers are shown in Color and Big/Small and agree with both category picks.
 */
export function analysePremium(allDraws: WingoDraw[], mode: SignalMode): PremiumAnalysis {
  const draws = allDraws.slice(0, ARCHIVE_LIMIT);
  const color = analysePremiumMode(draws, "color");
  const size = analysePremiumMode(draws, "size");
  const selected = mode === "color" ? color : size;
  const colorOf = (digit: number) => (digit % 2 === 0 ? "Red" : "Green");

  const ranked = Array.from({ length: 10 }, (_, digit) => {
    const colorValue = colorOf(digit);
    const sizeValue = sizeOf(digit);
    const digitScore = ((color.digitScores[digit] ?? 0) + (size.digitScores[digit] ?? 0)) / 2;
    const categoryScore = (color.categoryScores[colorValue] ?? 0) + (size.categoryScores[sizeValue] ?? 0);
    return { digit, score: digitScore + categoryScore };
  })
    .filter(({ digit }) => {
      const colorMatches = !color.pick || colorOf(digit) === color.pick.value;
      const sizeMatches = !size.pick || sizeOf(digit) === size.pick.value;
      return colorMatches && sizeMatches;
    })
    .sort((a, b) => b.score - a.score || a.digit - b.digit);

  const numbers =
    draws.length < 3 || color.skip || size.skip
      ? []
      : ranked.slice(0, 2).map(({ digit }) => digit);

  return { ...selected, numbers };
}

export const PATTERN_LIBRARY = [
  "Repeat", "Lock", "Double", "Pair", "Ping-Pong", "Mirror", "Stair", "Reverse", "Golden", "Jump",
  "Skip", "Cycle", "Opposite", "Zig-Zag", "Hot number", "Cold number",
];
