export const DEFAULT_WINGO_PERIOD = {
  key: "30s",
  label: "30 sec",
  code: "WinGo_30S",
  seconds: 30,
} as const;

export const WINGO_PERIODS = [
  DEFAULT_WINGO_PERIOD,
  { key: "1m", label: "1 min", code: "WinGo_1M", seconds: 60 },
  { key: "3m", label: "3 min", code: "WinGo_3M", seconds: 180 },
  { key: "5m", label: "5 min", code: "WinGo_5M", seconds: 300 },
] as const;

export type WingoPeriod = (typeof WINGO_PERIODS)[number];
export type WingoPeriodKey = WingoPeriod["key"];
export type WingoGameCode = WingoPeriod["code"];

export type WingoDraw = {
  issueNumber: string;
  number: number;
  color: string;
};

export type TrendBucket = {
  value: string;
  observations: number;
  share: number;
  weightedShare: number;
};

export type TrendSignal = {
  value: string | null;
  sampleSize: number;
  share: number;
  weightedShare: number;
  breakdown: TrendBucket[];
};

export type WingoAnalysis = {
  sampleSize: number;
  bigSmall: TrendSignal;
  color: TrendSignal;
  number: TrendSignal;
};

export function getWingoPeriod(key: string): WingoPeriod {
  return WINGO_PERIODS.find((period) => period.key === key) ?? DEFAULT_WINGO_PERIOD;
}

export function getWingoColor(draw: WingoDraw): "Red" | "Green" {
  const firstColor = draw.color.toLowerCase().split(",")[0]?.trim();
  if (firstColor === "green" || firstColor === "red") {
    return firstColor === "green" ? "Green" : "Red";
  }
  return draw.number % 2 === 0 ? "Red" : "Green";
}

function makeSignal(values: string[], domain: string[]): TrendSignal {
  const weights = values.map((_, index) => 0.82 ** index);
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  const breakdown = domain.map((value) => {
    let observations = 0;
    let weightedObservations = 0;
    let latestIndex = Number.MAX_SAFE_INTEGER;

    values.forEach((observed, index) => {
      if (observed === value) {
        observations += 1;
        weightedObservations += weights[index] ?? 0;
        latestIndex = Math.min(latestIndex, index);
      }
    });

    return {
      value,
      observations,
      share: values.length === 0 ? 0 : observations / values.length,
      weightedShare: totalWeight === 0 ? 0 : weightedObservations / totalWeight,
      latestIndex,
    };
  });

  let leader: (typeof breakdown)[number] | undefined;
  for (const candidate of breakdown) {
    if (
      !leader ||
      candidate.weightedShare > leader.weightedShare ||
      (candidate.weightedShare === leader.weightedShare && candidate.latestIndex < leader.latestIndex)
    ) {
      leader = candidate;
    }
  }

  const selected = values.length > 0 ? leader : undefined;
  return {
    value: selected?.value ?? null,
    sampleSize: values.length,
    share: selected?.share ?? 0,
    weightedShare: selected?.weightedShare ?? 0,
    breakdown: breakdown.map(({ value, observations, share, weightedShare }) => ({
      value,
      observations,
      share,
      weightedShare,
    })),
  };
}

export function analyzeWingoHistory(draws: WingoDraw[]): WingoAnalysis {
  const validDraws = draws.filter(
    (draw) => Number.isInteger(draw.number) && draw.number >= 0 && draw.number <= 9,
  );
  const bigSmallValues = validDraws.map((draw) => (draw.number >= 5 ? "Big" : "Small"));
  const colorValues = validDraws.map((draw) => getWingoColor(draw));
  const numberValues = validDraws.map((draw) => String(draw.number));

  return {
    sampleSize: validDraws.length,
    bigSmall: makeSignal(bigSmallValues, ["Big", "Small"]),
    color: makeSignal(colorValues, ["Red", "Green"]),
    number: makeSignal(numberValues, Array.from({ length: 10 }, (_, number) => String(number))),
  };
}