import { z } from "zod";

import type { WingoDraw, WingoGameCode } from "./wingo";

const drawSchema = z.object({
  issueNumber: z.union([z.string(), z.number()]),
  number: z.union([z.string(), z.number()]),
  color: z.string().optional(),
});

const historySchema = z.object({
  data: z.object({ list: z.array(drawSchema) }),
});

const roundSchema = z.object({
  current: z
    .object({
      issueNumber: z.union([z.string(), z.number()]).optional(),
      endTime: z.union([z.string(), z.number()]).optional(),
    })
    .optional(),
});

export type WingoFeedResult = {
  ok: boolean;
  draws: WingoDraw[];
  currentIssue: string | null;
  closesAt: number | null;
  updatedAt: string;
  message: string | null;
};

/**
 * Results seen by this server, kept per round length (newest first, up to 500). The public feed
 * only returns the latest 10, so the archive grows as rounds come in.
 */
const archives = new Map<WingoGameCode, WingoDraw[]>();
const ARCHIVE_MAX = 500;

function remember(gameCode: WingoGameCode, draws: WingoDraw[]) {
  const byIssue = new Map<string, WingoDraw>();
  for (const draw of [...(archives.get(gameCode) ?? []), ...draws]) byIssue.set(draw.issueNumber, draw);
  archives.set(
    gameCode,
    [...byIssue.values()]
      .sort((x, y) => (BigInt(y.issueNumber) > BigInt(x.issueNumber) ? 1 : -1))
      .slice(0, ARCHIVE_MAX),
  );
}

export function getArchive(gameCode: WingoGameCode): WingoDraw[] {
  return archives.get(gameCode) ?? [];
}

function fallbackColor(number: number): string {
  return number % 2 === 0 ? "red" : "green";
}

export async function fetchWingoFeed(gameCode: WingoGameCode): Promise<WingoFeedResult> {
  try {
    const root = `https://draw.ar-lottery01.com/WinGo/${gameCode}`;
    const stamp = Date.now();
    const [historyResponse, roundResponse] = await Promise.all([
      fetch(`${root}/GetHistoryIssuePage.json?ts=${stamp}`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
      }),
      fetch(`${root}.json?ts=${stamp}`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
      }),
    ]);

    if (!historyResponse.ok || !roundResponse.ok) {
      throw new Error("The public draw feed returned an unsuccessful response.");
    }

    const [historyPayload, roundPayload] = await Promise.all([
      historyResponse.json() as Promise<unknown>,
      roundResponse.json() as Promise<unknown>,
    ]);
    const parsedHistory = historySchema.safeParse(historyPayload);
    const parsedRound = roundSchema.safeParse(roundPayload);

    if (!parsedHistory.success) {
      throw new Error("The public draw history had an unexpected format.");
    }

    const draws = parsedHistory.data.data.list.flatMap((item) => {
      const number = Number(item.number);
      if (!Number.isInteger(number) || number < 0 || number > 9) return [];

      return [
        {
          issueNumber: String(item.issueNumber),
          number,
          color: item.color?.trim() || fallbackColor(number),
        },
      ];
    });

    remember(gameCode, draws);
    const currentRound = parsedRound.success ? parsedRound.data.current : undefined;
    const closeTimeValue = Number(currentRound?.endTime);

    return {
      ok: true,
      draws,
      currentIssue: currentRound?.issueNumber === undefined ? null : String(currentRound.issueNumber),
      closesAt: Number.isFinite(closeTimeValue) ? closeTimeValue : null,
      updatedAt: new Date().toISOString(),
      message: null,
    };
  } catch {
    return {
      ok: false,
      draws: [],
      currentIssue: null,
      closesAt: null,
      updatedAt: new Date().toISOString(),
      message: "Live results are temporarily unavailable. Try refreshing in a moment.",
    };
  }
}
