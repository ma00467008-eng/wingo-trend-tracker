import { describe, expect, it } from "vitest";
import { calcStages, maxStagesFor, newPlan, placeBet, settleBet } from "@/lib/stages";

describe("stages plan", () => {
  it("calculates whole-rupee doubling stages within the amount", () => {
    const c = calcStages(300, 5);
    expect(c.ok && c.amounts).toEqual([9, 18, 36, 72, 144]);
    expect(c.ok && c.total).toBe(279);
    const seven = calcStages(300, 7);
    expect(seven.ok && seven.amounts[0]).toBe(2);
    expect(seven.ok && seven.total).toBeLessThanOrEqual(300);
  });
  it("refuses when the start would be under Rs 1 and gives the max stages", () => {
    const c = calcStages(50, 7);
    expect(c.ok).toBe(false);
    expect(!c.ok && c.maxStages).toBe(5);
    expect(maxStagesFor(1)).toBe(1);
    expect(maxStagesFor(0)).toBe(0);
  });
  it("doubles on loss, resets on win, ends after the last stage", () => {
    let p = newPlan(7, 3, "30s", "size")!;
    p = settleBet(placeBet(p, "1", "Big"), { issueNumber: "1", number: 2, color: "red" });
    expect(p.balance).toBe(6);
    expect(p.stage).toBe(1);
    p = settleBet(placeBet(p, "2", "Big"), { issueNumber: "2", number: 8, color: "red" });
    expect(p.balance).toBe(8);
    expect(p.stage).toBe(0);
    p = newPlan(7, 3, "30s", "size")!;
    for (const i of ["1", "2", "3"]) p = settleBet(placeBet(p, i, "Big"), { issueNumber: i, number: 1, color: "green" });
    expect(p.status).toBe("busted");
    expect(p.balance).toBe(0);
  });
  it("pays 1.5x on violet colour wins", () => {
    let p = newPlan(10, 1, "30s", "color")!;
    p = settleBet(placeBet(p, "1", "Red"), { issueNumber: "1", number: 0, color: "red,violet" });
    expect(p.balance).toBe(15);
  });
});
