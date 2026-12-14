import { describe, expect, it } from "vitest";

import { analyzeWingoHistory, getWingoColor, type WingoDraw } from "@/lib/wingo";

const history: WingoDraw[] = [
  { issueNumber: "10", number: 8, color: "red" },
  { issueNumber: "9", number: 7, color: "green" },
  { issueNumber: "8", number: 6, color: "red" },
  { issueNumber: "7", number: 3, color: "green" },
  { issueNumber: "6", number: 2, color: "red" },
  { issueNumber: "5", number: 1, color: "green" },
];

describe("WinGo history analysis", () => {
  it("reports the most recent trend for size, primary color, and exact number", () => {
    const analysis = analyzeWingoHistory(history);

    expect(analysis.sampleSize).toBe(6);
    expect(analysis.bigSmall.value).toBe("Big");
    expect(analysis.bigSmall.breakdown.find((bucket) => bucket.value === "Big")?.observations).toBe(3);
    expect(analysis.color.value).toBe("Red");
    expect(analysis.number.value).toBe("8");
  });

  it("gives newer outcomes more weight when historical counts are tied", () => {
    const analysis = analyzeWingoHistory([
      { issueNumber: "2", number: 2, color: "red" },
      { issueNumber: "1", number: 7, color: "green" },
    ]);

    expect(analysis.bigSmall.value).toBe("Small");
    expect(analysis.color.value).toBe("Red");
    expect(analysis.number.value).toBe("2");
  });

  it("leaves signals empty when no valid results are present", () => {
    const analysis = analyzeWingoHistory([
      { issueNumber: "bad", number: 10, color: "red" },
    ]);

    expect(analysis.sampleSize).toBe(0);
    expect(analysis.bigSmall.value).toBeNull();
    expect(analysis.color.value).toBeNull();
    expect(analysis.number.value).toBeNull();
  });

  it("uses the feed's primary color when a result has a violet overlay", () => {
    expect(getWingoColor({ issueNumber: "0", number: 0, color: "red,violet" })).toBe("Red");
    expect(getWingoColor({ issueNumber: "5", number: 5, color: "green,violet" })).toBe("Green");
  });
});