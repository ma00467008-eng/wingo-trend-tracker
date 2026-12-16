import { z } from "zod";

/**
 * Project-revival (WinGo site) backend. These are the site's public connection values,
 * the same ones its own pages ship to every browser. Env vars override them if set.
 */
const REVIVAL_URL = (process.env["REVIVAL_SUPABASE_URL"] ?? "https://c--58ee540e-52eb-48e9-a57b-aff2e6659885-prod.lovable.cloud").replace(/\/+$/, "");
const REVIVAL_PUBLIC_KEY = process.env["REVIVAL_SUPABASE_PUBLISHABLE_KEY"] ?? "sb_publishable_3_Dx_l0FjN6YjoaJDQLAFg_V67NqGF3";

export type Plan = "basic" | "premium";

/** Approved deposit needed today for each plan. */
export const REQUIRED_DEPOSIT: Record<Plan, number> = { basic: 300, premium: 5000 };

export type AccessResult =
  | { status: "granted"; uid: string }
  | { status: "not_found"; uid: string }
  | { status: "no_deposit"; uid: string }
  | { status: "error"; uid: string; message: string };

const responseSchema = z.object({ found: z.boolean(), eligible: z.boolean() });

export const uidSchema = z
  .string()
  .trim()
  .regex(/^[0-9]{3,20}$/, "Please enter your WinZo VIP UID using numbers only.");

const cache = new Map<string, { result: AccessResult; at: number }>();
const CACHE_MS = 60_000;

/** Asks WinZo VIP whether this UID has enough approved deposits today for the plan. */
export async function checkAccess(uid: string, plan: Plan = "basic"): Promise<AccessResult> {
  const cacheKey = `${plan}:${uid}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.result;

  let result: AccessResult;
  try {
    const headers: Record<string, string> = {
      apikey: REVIVAL_PUBLIC_KEY,
      "Content-Type": "application/json",
    };
    if (!REVIVAL_PUBLIC_KEY.startsWith("sb_")) headers["Authorization"] = `Bearer ${REVIVAL_PUBLIC_KEY}`;
    const response = await fetch(`${REVIVAL_URL}/rest/v1/rpc/hack_access_check`, {
      method: "POST",
      headers,
      body: JSON.stringify(plan === "basic" ? { p_uid: uid } : { p_uid: uid, p_min: REQUIRED_DEPOSIT[plan] }),
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`Access check failed (${response.status}).`);
    const parsed = responseSchema.parse(await response.json());
    result = !parsed.found
      ? { status: "not_found", uid }
      : parsed.eligible
        ? { status: "granted", uid }
        : { status: "no_deposit", uid };
  } catch (error) {
    console.error("[access] check failed", error);
    return { status: "error", uid, message: "We couldn't reach WinZo VIP to check your account. Please try again in a moment." };
  }
  cache.set(cacheKey, { result, at: Date.now() });
  return result;
}
