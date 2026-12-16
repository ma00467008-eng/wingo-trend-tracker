import { resultValue, type SignalMode } from "./signals";
import type { WingoDraw } from "./wingo";

/** Stages plan: each stage bets double the stage before it (x, 2x, 4x, 8x …). */
export const MAX_STAGES = 7;
export const STAGE_OPTIONS = [1, 2, 3, 4, 5, 6, 7] as const;

/** x + 2x + 4x + … for `stages` stages = x × (2^stages − 1). */
export const stageUnits = (stages: number) => 2 ** stages - 1;

/** Largest number of stages (up to 7) the amount can cover with a whole-rupee start of at least Rs 1. */
export function maxStagesFor(amount: number): number {
  let best = 0;
  for (const n of STAGE_OPTIONS) if (stageUnits(n) <= amount) best = n;
  return best;
}

export type StageCalc =
  | { ok: true; start: number; amounts: number[]; total: number; unused: number }
  | { ok: false; reason: string; maxStages: number; minAmount: number };

export function calcStages(amount: number, stages: number): StageCalc {
  const minAmount = stageUnits(stages);
  const maxStages = maxStagesFor(amount);
  if (!Number.isFinite(amount) || amount < 1 || !Number.isInteger(amount)) {
    return { ok: false, reason: "Enter a whole amount of at least Rs 1.", maxStages: 0, minAmount };
  }
  const start = Math.floor(amount / minAmount);
  if (start < 1) {
    return {
      ok: false,
      reason: `Rs ${amount} is too little for ${stages} stages — you need at least Rs ${minAmount}. With Rs ${amount} you can make up to ${maxStages} stage${maxStages === 1 ? "" : "s"}.`,
      maxStages,
      minAmount,
    };
  }
  const amounts = Array.from({ length: stages }, (_, i) => start * 2 ** i);
  const total = amounts.reduce((a, b) => a + b, 0);
  return { ok: true, start, amounts, total, unused: amount - total };
}

/**
 * WinGo payout for a winning bet (amount returned, including the stake):
 * Big/Small pays 2×; Red/Green pays 2×, or 1.5× when the result is 0 or 5 (violet).
 */
export function payoutFor(pick: string, draw: WingoDraw, mode: SignalMode, amount: number): number {
  const actual = resultValue(draw, mode);
  if (pick !== actual) return 0;
  if (mode === "color") {
    const violet = draw.number === 0 || draw.number === 5 || draw.color.toLowerCase().includes("violet");
    return violet ? amount * 1.5 : amount * 2;
  }
  return amount * 2;
}

export type StageBet = {
  issueNumber: string;
  pick: string;
  amount: number;
  stage: number; // 1-based
  result?: { number: number; value: string; won: boolean; change: number };
};

export type StagePlanStatus = "running" | "busted" | "cancelled";

export type StagePlan = {
  periodKey: string;
  mode: SignalMode;
  budget: number;
  stages: number;
  amounts: number[];
  balance: number;
  /** 0-based index of the stage the next bet uses. */
  stage: number;
  pending: StageBet | null;
  bets: StageBet[];
  wins: number;
  losses: number;
  skipped: number;
  lastSkipIssue: string | null;
  status: StagePlanStatus;
  startedAt: number;
};

export function newPlan(budget: number, stages: number, periodKey: string, mode: SignalMode): StagePlan | null {
  const calc = calcStages(budget, stages);
  if (!calc.ok) return null;
  return {
    periodKey,
    mode,
    budget,
    stages,
    amounts: calc.amounts,
    balance: budget,
    stage: 0,
    pending: null,
    bets: [],
    wins: 0,
    losses: 0,
    skipped: 0,
    lastSkipIssue: null,
    status: "running",
    startedAt: Date.now(),
  };
}

export function placeBet(plan: StagePlan, issueNumber: string, pick: string): StagePlan {
  if (plan.status !== "running" || plan.pending) return plan;
  if (plan.bets.some((b) => b.issueNumber === issueNumber)) return plan;
  const amount = plan.amounts[plan.stage]!;
  if (amount > plan.balance) return plan;
  return { ...plan, pending: { issueNumber, pick, amount, stage: plan.stage + 1 } };
}

/** Win: back to stage 1. Loss: next stage (double). Losing the last stage ends the plan. */
export function settleBet(plan: StagePlan, draw: WingoDraw): StagePlan {
  const bet = plan.pending;
  if (!bet || bet.issueNumber !== draw.issueNumber) return plan;
  const payout = payoutFor(bet.pick, draw, plan.mode, bet.amount);
  const won = payout > 0;
  const change = won ? payout - bet.amount : -bet.amount;
  const balance = Math.round((plan.balance + change) * 100) / 100;
  const settled: StageBet = {
    ...bet,
    result: { number: draw.number, value: resultValue(draw, plan.mode), won, change },
  };
  const nextStage = won ? 0 : plan.stage + 1;
  const busted = !won && nextStage >= plan.stages;
  return {
    ...plan,
    balance,
    stage: busted ? plan.stage : nextStage,
    pending: null,
    bets: [settled, ...plan.bets].slice(0, 50),
    wins: plan.wins + (won ? 1 : 0),
    losses: plan.losses + (won ? 0 : 1),
    status: busted ? "busted" : "running",
  };
}
