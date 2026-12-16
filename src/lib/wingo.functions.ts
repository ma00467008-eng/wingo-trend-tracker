import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { checkAccess, uidSchema } from "./access.server";
import { fetchWingoFeed, getArchive } from "./wingo.server";

const planSchema = z.enum(["basic", "premium"]).default("basic");
const gameCodeSchema = z.enum(["WinGo_30S", "WinGo_1M", "WinGo_3M", "WinGo_5M"]);

export const verifyAccess = createServerFn({ method: "POST" })
  .inputValidator((data) => z.object({ uid: uidSchema, plan: planSchema }).parse(data))
  .handler(async ({ data }) => checkAccess(data.uid, data.plan));

/** Signals are only sent to a UID that passes today's deposit check for its plan. */
export const getWingoFeed = createServerFn({ method: "GET" })
  .inputValidator((data) => z.object({ gameCode: gameCodeSchema, uid: uidSchema, plan: planSchema }).parse(data))
  .handler(async ({ data }) => {
    const access = await checkAccess(data.uid, data.plan);
    if (access.status !== "granted") return { denied: true as const, access };
    const feed = await fetchWingoFeed(data.gameCode);
    // Premium also gets the shared archive of past results for deep analysis.
    const archive = data.plan === "premium" ? getArchive(data.gameCode) : [];
    return { denied: false as const, feed, archive };
  });
