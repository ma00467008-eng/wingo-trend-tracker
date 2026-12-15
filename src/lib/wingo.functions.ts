import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { checkAccess, uidSchema } from "./access.server";
import { fetchWingoFeed } from "./wingo.server";

const gameCodeSchema = z.enum(["WinGo_30S", "WinGo_1M", "WinGo_3M", "WinGo_5M"]);

export const verifyAccess = createServerFn({ method: "POST" })
  .inputValidator((data) => z.object({ uid: uidSchema }).parse(data))
  .handler(async ({ data }) => checkAccess(data.uid));

/** Signals are only sent to a UID that passes today's deposit check. */
export const getWingoFeed = createServerFn({ method: "GET" })
  .inputValidator((data) => z.object({ gameCode: gameCodeSchema, uid: uidSchema }).parse(data))
  .handler(async ({ data }) => {
    const access = await checkAccess(data.uid);
    if (access.status !== "granted") return { denied: true as const, access };
    return { denied: false as const, feed: await fetchWingoFeed(data.gameCode) };
  });
