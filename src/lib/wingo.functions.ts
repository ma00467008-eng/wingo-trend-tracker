import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { fetchWingoFeed } from "./wingo.server";

const gameCodeSchema = z.enum(["WinGo_30S", "WinGo_1M", "WinGo_3M", "WinGo_5M"]);

export const getWingoFeed = createServerFn({ method: "GET" })
  .inputValidator((data) => z.object({ gameCode: gameCodeSchema }).parse(data))
  .handler(async ({ data }) => fetchWingoFeed(data.gameCode));