import { describe, expect, it } from "vitest";
import { analysePremium, detectNumberPatterns, matchSequenceCharts, matchTrendRule, TREND_RULES } from "@/lib/premium";
import type { WingoDraw } from "@/lib/wingo";

const fromNumbers = (newestFirst: number[]): WingoDraw[] =>
  newestFirst.map((number, i) => ({ issueNumber: String(1000 - i), number, color: number % 2 === 0 ? "red" : "green" }));

describe("premium engine", () => {
  it("matches AABB and predicts the switch", () => {
    // oldest->newest: B B S S B B S S B B  => newest first reversed
    const seq = ["Big", "Big", "Small", "Small", "Big", "Big", "Small", "Small", "Big", "Big"].reverse();
    const m = matchTrendRule(seq);
    expect(m?.rule.id).toBe(2);
    expect(m?.next).toBe("Small");
  });
  it("matches AAB and continues", () => {
    const seq = ["Big", "Big", "Small", "Big", "Big", "Small", "Big"].reverse();
    const m = matchTrendRule(seq);
    expect(m?.rule.runs).toEqual([2, 1]);
    expect(m?.next).toBe("Big");
  });
  it("detects stair numbers", () => {
    expect(detectNumberPatterns([5, 4, 3, 2]).some((p) => p.name === "Stair pattern" && p.numbers[0] === 6)).toBe(true);
  });
  it("gives a pick, strength in range and two numbers on random data", () => {
    const nums = Array.from({ length: 500 }, (_, i) => (i * 7919 + 13) % 10);
    const draws = fromNumbers(nums);
    const a = analysePremium(draws, "size");
    const color = analysePremium(draws, "color");
    expect(a.pick).not.toBeNull();
    expect(a.pick!.strength).toBeGreaterThanOrEqual(55);
    expect(a.pick!.strength).toBeLessThanOrEqual(85);
    expect(a.numbers).toHaveLength(2);
    expect(color.numbers).toEqual(a.numbers);
    expect(new Set(a.numbers).size).toBe(2);
    for (const n of a.numbers) {
      expect(n >= 5 ? "Big" : "Small").toBe(a.pick!.value);
      expect(n % 2 === 0 ? "Red" : "Green").toBe(color.pick!.value);
    }
  });
  it("matches an A–Z sequence block and votes its top row", () => {
    // block [6, 8, 7, 0, 7, 7]: rows 1–5 oldest→newest are 7 7 0 7 8, next is 6 (Big)
    const m = matchSequenceCharts([8, 7, 0, 7, 7], "size");
    const hit = m.find((x) => x.block === 9);
    expect(hit?.matched).toBe(5);
    expect(hit?.exact).toBe(true);
    expect(hit?.next).toBe("Big");
  });
  it("uses the Big/Small-only blocks only for Big/Small", () => {
    // block BBBBBS: newest five are B B B B S (newest first) -> next Big
    const size = matchSequenceCharts([5, 6, 7, 8, 1], "size");
    expect(size.some((x) => x.block === 16 && x.next === "Big")).toBe(true);
    expect(matchSequenceCharts([5, 6, 7, 8, 1], "color").every((x) => x.block <= 15)).toBe(true);
  });
  it("labels trend rules with their chart names", () => {
    expect(TREND_RULES.find((r) => r.id === 1)?.chart).toContain("Single trend");
    expect(TREND_RULES.find((r) => r.id === 23)?.chart).toContain("4A1B");
  });
});
