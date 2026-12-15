import { analyzeWingoHistory, getWingoColor, type WingoDraw } from "./wingo";

export type SignalMode = "color" | "size";

export type SignalPick = {
  value: string;
  /** Trend strength shown to the user, scaled to 55–85. */
  strength: number;
};

export type SignalRecord = {
  issueNumber: string;
  pick: string;
  strength: number;
  resultNumber: number;
  resultValue: string;
  won: boolean;
};

const WINDOW = 20;
const MIN_SAMPLE = 5;

export function resultValue(draw: WingoDraw, mode: SignalMode): string {
  return mode === "color" ? getWingoColor(draw) : draw.number >= 5 ? "Big" : "Small";
}

/** Maps the leading option's recency-weighted share (0.5–1) onto 55–85. */
export function toStrength(weightedShare: number): number {
  const lean = Math.min(1, Math.max(0, (weightedShare - 0.5) / 0.5));
  return Math.round(55 + lean * 30);
}

/** Signal for the round that follows `draws` (newest first). */
export function makePick(
  draws: WingoDraw[],
  mode: SignalMode,
  minSample = MIN_SAMPLE,
): SignalPick | null {
  const window = draws.slice(0, WINDOW);
  if (window.length < Math.max(1, minSample)) return null;
  const analysis = analyzeWingoHistory(window);
  const signal = mode === "color" ? analysis.color : analysis.bigSmall;
  if (!signal.value) return null;
  return { value: signal.value, strength: toStrength(signal.weightedShare) };
}

function previousIssue(issue: string): string | null {
  try {
    return (BigInt(issue) - 1n).toString();
  } catch {
    return null;
  }
}

/**
 * Replays the signal against every stored result: each round's signal is built only from
 * the results published before it, then compared with what was actually drawn.
 */
export function replaySignals(draws: WingoDraw[], mode: SignalMode): SignalRecord[] {
  const records: SignalRecord[] = [];
  for (let index = 0; index < draws.length; index += 1) {
    const draw = draws[index]!;
    const prior = draws.slice(index + 1);
    // Replay uses every earlier result available, so a first visit can already fill the table.
    if (prior.length < 1 || prior[0]!.issueNumber !== previousIssue(draw.issueNumber)) {
      continue;
    }
    const pick = makePick(prior, mode, 1);
    if (!pick) continue;
    const actual = resultValue(draw, mode);
    records.push({
      issueNumber: draw.issueNumber,
      pick: pick.value,
      strength: pick.strength,
      resultNumber: draw.number,
      resultValue: actual,
      won: pick.value === actual,
    });
  }
  return records;
}

/** Merges draws by issue number, newest first, keeping at most `limit`. */
export function mergeDraws(a: WingoDraw[], b: WingoDraw[], limit = 600): WingoDraw[] {
  const byIssue = new Map<string, WingoDraw>();
  for (const draw of [...a, ...b]) byIssue.set(draw.issueNumber, draw);
  return [...byIssue.values()]
    .sort((x, y) => (BigInt(y.issueNumber) > BigInt(x.issueNumber) ? 1 : -1))
    .slice(0, limit);
}
