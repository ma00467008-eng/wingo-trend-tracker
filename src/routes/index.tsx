import { queryOptions, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { ArrowLeft, BarChart3, Brain, Check, Crown, Coins, Play, Square, TrendingDown, TrendingUp, AlertTriangle, Database, Layers, Sparkles, ExternalLink, Lock, Flame, History, Info, KeyRound, Loader2, LogOut, RefreshCw, ShieldCheck, Target, Trophy, UserPlus, Wallet, X, Zap } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { z } from "zod";

import { getWingoFeed, verifyAccess } from "@/lib/wingo.functions";
import {
  analysePremium,
  ARCHIVE_LIMIT,
  PATTERN_LIBRARY,
  TREND_RULES,
  type PremiumAnalysis,
} from "@/lib/premium";
import {
  makePick,
  mergeDraws,
  resultValue,
  type SignalMode,
  type SignalRecord,
} from "@/lib/signals";
import {
  getWingoColor,
  getWingoPeriod,
  WINGO_PERIODS,
  type WingoDraw,
  type WingoGameCode,
} from "@/lib/wingo";
import type { WingoFeedResult } from "@/lib/wingo.server";
import {
  calcStages,
  maxStagesFor,
  newPlan,
  placeBet,
  settleBet,
  STAGE_OPTIONS,
  type StagePlan,
} from "@/lib/stages";

type Plan = "basic" | "premium";
const PLAN_DEPOSIT: Record<Plan, string> = { basic: "Rs 300", premium: "Rs 5,000" };

const feedQueryOptions = (gameCode: WingoGameCode, uid: string, plan: Plan) =>
  queryOptions({
    queryKey: ["wingo-feed", gameCode, uid, plan],
    queryFn: () => getWingoFeed({ data: { gameCode, uid, plan } }),
    staleTime: 4_000,
    refetchInterval: 5_000,
    refetchIntervalInBackground: false,
    retry: 1,
  });

export const Route = createFileRoute("/")({
  validateSearch: z.object({
    period: z.string().default("30s").catch("30s"),
    mode: z.enum(["color", "size"]).default("color").catch("color"),
  }),
  head: () => ({
    meta: [
      { title: "Nobita X WinGo Hack — Live signals & results" },
      {
        name: "description",
        content: "Live WinGo color and Big/Small signals with real results and win history.",
      },
      { property: "og:title", content: "Nobita X WinGo Hack" },
      { property: "og:description", content: "Live WinGo signals with real results and win rate." },
      { property: "og:image", content: "/nobita-logo.jpg" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AccessGate,
});

const HISTORY_ROWS = 10;

function useStoredDraws(gameCode: WingoGameCode, fresh: WingoDraw[], archive: WingoDraw[] = []) {
  const key = `nxw:draws:${gameCode}`;
  const [draws, setDraws] = useState<WingoDraw[]>(fresh);

  useEffect(() => {
    let saved: WingoDraw[] = [];
    try {
      saved = JSON.parse(localStorage.getItem(key) ?? "[]") as WingoDraw[];
    } catch {
      saved = [];
    }
    const merged = mergeDraws(mergeDraws(saved, archive), fresh);
    setDraws(merged);
    try {
      localStorage.setItem(key, JSON.stringify(merged));
    } catch {
      /* storage full or blocked */
    }
  }, [key, fresh, archive]);

  return draws;
}

type LockedSignal = { issueNumber: string; pick: string; strength: number; numbers?: number[]; agree?: number; seenAt: number };

/**
 * Remembers the signal shown for each round while the page is open. Nothing is saved,
 * so history starts fresh every time the user opens the website.
 */
function useSessionSignals(
  gameCode: WingoGameCode,
  mode: SignalMode,
  currentIssue: string | null,
  pick: { value: string; strength: number } | null,
  numbers?: number[],
  agree?: number,
) {
  const [locked, setLocked] = useState<Record<string, LockedSignal>>({});
  const [lockedNumbers, setLockedNumbers] = useState<Record<string, number[]>>({});
  const prefix = `${gameCode}:${mode}:`;

  useEffect(() => {
    if (!currentIssue || !pick) return;
    const key = prefix + currentIssue;
    setLocked((prev) =>
      prev[key]
        ? prev
        : {
            ...prev,
            [key]: {
              issueNumber: currentIssue,
              pick: pick.value,
              strength: pick.strength,
              ...(numbers && numbers.length > 0 ? { numbers } : {}),
              ...(agree !== undefined ? { agree } : {}),
              seenAt: Date.now(),
            },
          },
    );
  }, [prefix, currentIssue, pick, numbers, agree]);

  useEffect(() => {
    if (!currentIssue || !pick || !numbers || numbers.length === 0) return;
    const key = `${gameCode}:${currentIssue}`;
    setLockedNumbers((prev) => (prev[key] ? prev : { ...prev, [key]: numbers }));
  }, [gameCode, currentIssue, pick, numbers]);

  return useMemo(
    () =>
      Object.entries(locked)
        .filter(([key]) => key.startsWith(prefix))
        .map(([, value]) => {
          const shared = lockedNumbers[`${gameCode}:${value.issueNumber}`];
          return shared ? { ...value, numbers: shared } : value;
        }),
    [locked, prefix, lockedNumbers, gameCode],
  );
}

const UID_KEY = "nxw:uid";
const PLAN_KEY = "nxw:plan";
const WINZO_REGISTER_URL = "https://winzovip11.lovable.app/#/register?invitationCode=10772401526";
const WINZO_HOME_URL = "https://winzovip11.lovable.app/";
type AccessStatus = Awaited<ReturnType<typeof verifyAccess>>["status"];

type GateNotice =
  | { kind: "inline"; text: string }
  | { kind: "popup"; reason: "not_found" | "no_deposit"; uid?: string | undefined };

function accessNotice(status: AccessStatus | "invalid" | null, uid?: string): GateNotice | null {
  if (status === "not_found") return { kind: "popup", reason: "not_found", uid };
  if (status === "no_deposit") return { kind: "popup", reason: "no_deposit", uid };
  if (status === "invalid")
    return { kind: "inline", text: "Please enter your WinZo VIP UID using numbers only (for example 4829105)." };
  if (status === "error")
    return {
      kind: "inline",
      text: "We couldn't reach WinZo VIP to check your account. Please check your internet and tap Unlock again.",
    };
  return null;
}

function AccessGate() {
  const [uid, setUid] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [notice, setNotice] = useState<GateNotice | null>(null);
  const [chooser, setChooser] = useState(true);

  useEffect(() => {
    setUid(localStorage.getItem(UID_KEY));
    setPlan(localStorage.getItem(PLAN_KEY) === "premium" ? "premium" : "basic");
    setReady(true);
  }, []);

  if (!ready) return <main className="nx-shell" />;
  if (!uid) {
    if (!plan || chooser) return <PlanScreen onChoose={(next) => { setPlan(next); setChooser(false); }} />;
    return (
      <AccessScreen
        plan={plan}
        notice={notice}
        onBack={() => {
          setNotice(null);
          setChooser(true);
        }}
        onGranted={(value) => {
          localStorage.setItem(UID_KEY, value);
          localStorage.setItem(PLAN_KEY, plan);
          setNotice(null);
          setUid(value);
        }}
      />
    );
  }
  return (
    <Dashboard
      uid={uid}
      plan={plan ?? "basic"}
      onLocked={(next) => {
        localStorage.removeItem(UID_KEY);
        setNotice(next);
        setChooser(!next);
        setUid(null);
      }}
    />
  );
}

function PlanScreen({ onChoose }: { onChoose: (plan: Plan) => void }) {
  return (
    <main className="nx-shell">
      <div className="nx-wrap nx-gate-wrap">
        <div className="nx-card nx-gate nx-plans">
          <img src="/nobita-avatar.jpg" alt="Nobita logo" className="nx-gate-avatar" />
          <h1 className="nx-title">
            Nobita <span>X</span> WinGo Hack
          </h1>
          <p className="nx-lead">Choose the plan that fits how you play.</p>

          <button type="button" className="nx-plan is-basic" onClick={() => onChoose("basic")}>
            <div className="nx-plan-head">
              <span className="nx-plan-icon"><Zap size={20} /></span>
              <div>
                <div className="nx-plan-name">Basic</div>
                <div className="nx-plan-price">Rs 300 deposit today</div>
              </div>
              <span className="nx-plan-badge is-live">Available</span>
            </div>
            <ul className="nx-plan-list">
              <li><Check size={14} /> Red / Green colour signals</li>
              <li><Check size={14} /> Big / Small signals</li>
              <li><Check size={14} /> Recent-trend analysis</li>
              <li><Check size={14} /> Live signal strength meter</li>
              <li><Check size={14} /> Session win history and win rate</li>
              <li className="is-req"><Wallet size={14} /> Rs 300 deposited on WinZo VIP today</li>
            </ul>
            <span className="nx-gate-btn nx-plan-cta"><Zap size={16} /> Choose Basic</span>
          </button>

          <button type="button" className="nx-plan is-premium" onClick={() => onChoose("premium")}>
            <div className="nx-plan-head">
              <span className="nx-plan-icon"><Crown size={20} /></span>
              <div>
                <div className="nx-plan-name">Premium</div>
                <div className="nx-plan-price">Rs 5,000 deposit today</div>
              </div>
              <span className="nx-plan-badge is-vip">VIP</span>
            </div>
            <ul className="nx-plan-list">
              <li><Check size={14} /> Everything in Basic</li>
              <li><Check size={14} /> Number signals (0–9)</li>
              <li><Check size={14} /> Full trend memory across all past rounds</li>
              <li><Check size={14} /> Complete past-trend access and deep analysis</li>
              <li><Check size={14} /> Advanced pattern engine with streak detection</li>
              <li><Check size={14} /> Priority VIP support</li>
              <li className="is-req"><Wallet size={14} /> Rs 5,000 deposited on WinZo VIP today</li>
            </ul>
            <span className="nx-gate-btn nx-plan-cta is-premium"><Crown size={16} /> Choose Premium</span>
          </button>

          <p className="nx-gate-foot">Access resets every day at midnight (Pakistan time).</p>
        </div>
      </div>
    </main>
  );
}

function AccessPopup({
  reason,
  uid,
  plan,
  onClose,
}: {
  reason: "not_found" | "no_deposit";
  plan: Plan;
  uid?: string | undefined;
  onClose: () => void;
}) {
  const notFound = reason === "not_found";
  return (
    <div className="nx-pop-backdrop" role="dialog" aria-modal="true" aria-labelledby="nx-pop-title">
      <div className="nx-pop">
        <button type="button" className="nx-pop-close" onClick={onClose} aria-label="Close">
          <X size={18} />
        </button>
        <div className={`nx-pop-icon ${notFound ? "is-warn" : "is-gold"}`}>
          {notFound ? <UserPlus size={28} /> : <Wallet size={28} />}
        </div>
        <h2 id="nx-pop-title" className="nx-pop-title">
          {notFound ? "Account not found" : "Today's deposit needed"}
        </h2>
        <p className="nx-pop-text">
          {notFound ? (
            <>
              We couldn't find a WinZo VIP account{uid ? <> with UID <strong>{uid}</strong></> : null}.
              New here? Create your free account in a minute and come back to unlock the hack.
            </>
          ) : (
            <>
              Your account{uid ? <> <strong>{uid}</strong></> : null} is ready, but it hasn't deposited
              <strong> {PLAN_DEPOSIT[plan]}</strong> on WinZo VIP today yet. Approved deposits only count once
              confirmed.
            </>
          )}
        </p>
        <ol className="nx-pop-steps">
          {notFound && (
            <li>
              <span>1</span> <div>Create your WinZo VIP account using the button below.</div>
          </li>
          )}
          <li>
            <span>{notFound ? 2 : 1}</span> <div>Deposit at least <strong>{PLAN_DEPOSIT[plan]}</strong> today and wait
            for it to be approved.</div>
          </li>
          <li>
            <span>{notFound ? 3 : 2}</span> <div>Open your WinZo VIP profile and copy your <strong>UID</strong>.</div>
          </li>
          <li>
            <span>{notFound ? 4 : 3}</span> <div>Come back here, paste your UID and tap <strong>{plan === "premium" ? "Unlock Premium" : "Unlock hack"}</strong>.</div>
          </li>
        </ol>
        <a
          className="nx-gate-btn nx-pop-cta"
          href={notFound ? WINZO_REGISTER_URL : WINZO_HOME_URL}
          target="_blank"
          rel="noopener noreferrer"
        >
          {notFound ? <UserPlus size={16} /> : <Wallet size={16} />}
          {notFound ? "Create WinZo VIP account" : "Deposit on WinZo VIP"}
          <ExternalLink size={14} />
        </a>
        <button type="button" className="nx-pop-secondary" onClick={onClose}>
          {notFound ? "I have an account — try another UID" : "I've deposited — check again"}
        </button>
      </div>
    </div>
  );
}

function AccessScreen({
  plan,
  notice,
  onBack,
  onGranted,
}: {
  plan: Plan;
  notice: GateNotice | null;
  onBack: () => void;
  onGranted: (uid: string) => void;
}) {
  const [value, setValue] = useState(notice?.kind === "popup" ? (notice.uid ?? "") : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(notice?.kind === "inline" ? notice.text : null);
  const [popup, setPopup] = useState<Extract<GateNotice, { kind: "popup" }> | null>(
    notice?.kind === "popup" ? notice : null,
  );

  function show(next: GateNotice | null) {
    if (!next) return;
    if (next.kind === "popup") setPopup(next);
    else setError(next.text);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const uid = value.trim();
    if (!/^[0-9]{3,20}$/.test(uid)) {
      show(accessNotice("invalid"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await verifyAccess({ data: { uid, plan } });
      if (result.status === "granted") onGranted(uid);
      else show(accessNotice(result.status, uid));
    } catch {
      show(accessNotice("error"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className={`nx-shell${plan === "premium" ? " is-vip" : ""}`}>
      <div className="nx-wrap nx-gate-wrap">
        <form className="nx-card nx-gate" onSubmit={submit}>
          <button type="button" className="nx-gate-back" onClick={onBack}>
            <ArrowLeft size={14} /> Plans
          </button>
          {plan === "premium" ? (
            <span className="nx-plan-tag is-premium"><Crown size={12} /> Premium plan</span>
          ) : (
            <span className="nx-plan-tag"><Zap size={12} /> Basic plan</span>
          )}
          <img src="/nobita-avatar.jpg" alt="Nobita logo" className="nx-gate-avatar" />
          <h1 className="nx-title">
            Nobita <span>X</span> WinGo Hack
          </h1>
          <p className="nx-lead">Enter your WinZo VIP UID to unlock today's signals.</p>
          <div className="nx-gate-rule">
            <ShieldCheck size={16} />
            <span>Needs an approved deposit of at least <strong>{PLAN_DEPOSIT[plan]} today</strong> on your WinZo VIP account.</span>
          </div>
          <label className="nx-gate-label" htmlFor="uid">WinZo VIP UID</label>
          <div className={`nx-gate-input${error ? " has-error" : ""}`}>
            <KeyRound size={16} />
            <input
              id="uid"
              inputMode="numeric"
              autoComplete="off"
              placeholder="e.g. 4829105"
              value={value}
              onChange={(event) => {
                setValue(event.target.value.replace(/[^0-9]/g, ""));
                if (error) setError(null);
              }}
              maxLength={20}
            />
          </div>
          {error && (
            <div className="nx-notice" role="alert">
              <Info size={15} /> <span>{error}</span>
            </div>
          )}
          <button type="submit" className="nx-gate-btn" disabled={busy || value.length === 0}>
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Zap size={16} />}
            {busy ? "Checking your account…" : plan === "premium" ? "Unlock Premium" : "Unlock hack"}
          </button>
          <div className="nx-gate-register">
            <span>Don't have a WinZo VIP account yet?</span>
            <a href={WINZO_REGISTER_URL} target="_blank" rel="noopener noreferrer">
              <UserPlus size={14} /> Create account <ExternalLink size={12} />
            </a>
          </div>
          <p className="nx-gate-foot">Access resets every day at midnight (Pakistan time).</p>
        </form>
      </div>
      {popup && <AccessPopup reason={popup.reason} uid={popup.uid} plan={plan} onClose={() => setPopup(null)} />}
    </main>
  );
}

function Dashboard({ uid, plan, onLocked }: { uid: string; plan: Plan; onLocked: (notice: GateNotice | null) => void }) {
  const { period: rawPeriod, mode } = Route.useSearch();
  const period = getWingoPeriod(rawPeriod);
  const query = useQuery(feedQueryOptions(period.code, uid, plan));
  const result = query.data;

  useEffect(() => {
    if (result?.denied) onLocked(accessNotice(result.access.status, uid));
  }, [result, onLocked, uid]);

  if (!result || result.denied) {
    return (
      <main className={`nx-shell${plan === "premium" ? " is-vip" : ""}`}>
        <div className="nx-wrap nx-gate-wrap">
          <div className="nx-card nx-gate">
            {query.isError ? (
              <>
                <div className="nx-notice"><Info size={15} /> Couldn't load today's signals. Check your internet and tap Retry.</div>
                <button type="button" className="nx-gate-btn" onClick={() => void query.refetch()}>
                  <RefreshCw size={16} /> Retry
                </button>
              </>
            ) : (
              <p className="nx-lead"><Loader2 size={16} className="animate-spin" /> Checking your WinZo VIP access…</p>
            )}
          </div>
        </div>
      </main>
    );
  }

  return (
    <SignalsView
      uid={uid}
      plan={plan}
      data={result.feed}
      archive={result.archive}
      isFetching={query.isFetching}
      refetch={() => void query.refetch()}
      onLogout={() => onLocked(null)}
      period={period}
      mode={mode}
    />
  );
}

function SignalsView({
  uid,
  plan,
  data,
  archive,
  isFetching,
  refetch,
  onLogout,
  period,
  mode,
}: {
  uid: string;
  plan: Plan;
  data: WingoFeedResult;
  archive: WingoDraw[];
  isFetching: boolean;
  refetch: () => void;
  onLogout: () => void;
  period: ReturnType<typeof getWingoPeriod>;
  mode: SignalMode;
}) {
  const navigate = Route.useNavigate();
  const premium = plan === "premium";
  const draws = useStoredDraws(period.code, data.draws, archive);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  const remaining =
    now === null || data.closesAt === null
      ? null
      : Math.max(0, Math.ceil((data.closesAt - now) / 1000));

  const analysis = useMemo<PremiumAnalysis | null>(
    () => (premium ? analysePremium(draws, mode) : null),
    [premium, draws, mode],
  );
  const pick = useMemo(
    () => (analysis ? analysis.pick : makePick(draws, mode)),
    [analysis, draws, mode],
  );
  const liveSkip = analysis?.skip ?? false;
  const currentIssue = data.currentIssue;
  // Only fix a round's signal once the result of the round just before it has arrived.
  // Locking earlier used old results, so the stage bet could differ from the signal shown.
  const latestIssue = draws[0]?.issueNumber ?? null;
  const prevIssue = useMemo(() => {
    if (!currentIssue) return null;
    try {
      return (BigInt(currentIssue) - 1n).toString();
    } catch {
      return null;
    }
  }, [currentIssue]);
  const roundReady =
    currentIssue !== null &&
    latestIssue !== null &&
    (latestIssue === prevIssue || (remaining !== null && remaining <= 15 && latestIssue !== currentIssue));
  const [skippedIssue, setSkippedIssue] = useState<string | null>(null);
  useEffect(() => {
    if (roundReady && liveSkip && currentIssue && skippedIssue !== currentIssue) setSkippedIssue(currentIssue);
  }, [roundReady, liveSkip, currentIssue, skippedIssue]);
  const roundSkipped = currentIssue !== null && skippedIssue === currentIssue;
  // Skipped rounds are not signals, so they never count as a win or a loss.
  const shown = useSessionSignals(
    period.code,
    mode,
    currentIssue,
    roundReady && !liveSkip && !roundSkipped ? pick : null,
    analysis?.numbers,
    analysis?.agree,
  );
  const records = useMemo<ViewRecord[]>(() => {
    const byIssue = new Map(draws.map((draw) => [draw.issueNumber, draw]));
    return shown
      .flatMap((signal) => {
        const draw = byIssue.get(signal.issueNumber);
        if (!draw) return [];
        const actual = resultValue(draw, mode);
        return [
          {
            issueNumber: signal.issueNumber,
            pick: signal.pick,
            strength: signal.strength,
            resultNumber: draw.number,
            resultValue: actual,
            won: signal.pick === actual,
            // Premium signals backed by only 1–2 checks carry a warning, so they don't count.
            counted: signal.agree === undefined || signal.agree >= 3,
            ...(signal.numbers ? { numbers: signal.numbers, numberHit: signal.numbers.includes(draw.number) } : {}),
          },
        ];
      })
      .sort((a, b) => (BigInt(b.issueNumber) > BigInt(a.issueNumber) ? 1 : -1));
  }, [shown, draws, mode]);
  const recent = records.slice(0, HISTORY_ROWS);
  const scored = records.filter((record) => record.counted).slice(0, HISTORY_ROWS);
  const wins = scored.filter((record) => record.won).length;
  const losses = scored.length - wins;
  const winRate = scored.length === 0 ? 0 : Math.round((wins / scored.length) * 100);
  const streak = currentStreak(scored);

  /* ---------------- Stages plan ---------------- */
  const [stagePlan, setStagePlan] = useStagePlan(uid);
  const [view, setView] = useState<"signals" | "stages">("signals");
  const running = stagePlan?.status === "running";
  const planHere = running && stagePlan.periodKey === period.key;
  const following = planHere && stagePlan.mode === mode;
  const lockedNow = currentIssue ? shown.find((signal) => signal.issueNumber === currentIssue) : undefined;
  // Everything on screen for this round comes from the one fixed signal, so the pick,
  // strength and stage bet always match and don't flicker when new data loads.
  const skip = !lockedNow && roundSkipped;
  const shownPick = lockedNow ? { value: lockedNow.pick, strength: lockedNow.strength } : null;
  const shownNumbers = lockedNow?.numbers ?? [];
  const roundAgree = lockedNow?.agree ?? analysis?.agree ?? 0;
  // Premium players following a plan skip signals below 50% (1 of 5 checks).
  // 50/50 signals (2 of 5) are still shown and bet on, with a warning.
  // On the last stage (or a 1-stage plan) a loss ends the plan, so only sure shots
  // with 4 or 5 checks pointing the same way are bet on; everything else is skipped.
  const lastStage = Boolean(stagePlan && stagePlan.stage >= stagePlan.stages - 1);
  const minAgree = lastStage ? 4 : 2;
  const betPlacedNow = stagePlan?.pending?.issueNumber === currentIssue;
  const weakForPlan =
    following && premium && !skip && !betPlacedNow && lockedNow !== undefined && roundAgree < minAgree;
  const hideSignal = weakForPlan;

  useEffect(() => {
    if (!stagePlan || stagePlan.status !== "running" || !following || !currentIssue || stagePlan.pending) return;
    if (stagePlan.bets.some((bet) => bet.issueNumber === currentIssue)) return;
    if (remaining !== null && remaining <= 3) return; // too late for this round, wait for the next one
    if (skip || (premium && lockedNow && (lockedNow.agree ?? 0) < minAgree)) {
      if (stagePlan.lastSkipIssue !== currentIssue) {
        setStagePlan({ ...stagePlan, skipped: stagePlan.skipped + 1, lastSkipIssue: currentIssue });
      }
      return;
    }
    if (!lockedNow) return;
    const next = placeBet(stagePlan, currentIssue, lockedNow.pick);
    if (next !== stagePlan) setStagePlan(next);
  }, [stagePlan, following, currentIssue, remaining, skip, premium, lockedNow, minAgree, setStagePlan]);

  useEffect(() => {
    if (!stagePlan?.pending || stagePlan.periodKey !== period.key) return;
    const draw = draws.find((item) => item.issueNumber === stagePlan.pending!.issueNumber);
    if (draw) setStagePlan(settleBet(stagePlan, draw));
  }, [stagePlan, draws, period.key, setStagePlan]);

  const goToPlan = () => {
    if (!stagePlan) return;
    navigate({ search: (prev) => ({ ...prev, period: stagePlan.periodKey, mode: stagePlan.mode }) });
  };

  return (
    <main className={`nx-shell${premium ? " is-vip" : ""}`}>
      <div className="nx-wrap">
        <header className="nx-topbar">
          <div className="nx-brand">
            <img src="/nobita-avatar.jpg" alt="Nobita logo" className="nx-avatar" />
            <div>
              <span className="nx-brand-name">
                NOBITA <span className="nx-x">X</span> WINGO
              </span>
              <span className="nx-brand-sub">{premium ? <><Crown size={10} /> PREMIUM</> : "HACK"}</span>
            </div>
          </div>
          <div className="nx-top-right">
            {stagePlan && (
              <button type="button" className="nx-bal-chip" onClick={() => setView("signals")} title="Stages plan balance">
                <Wallet size={12} /> Rs {formatRs(stagePlan.balance)}
              </button>
            )}
            <span className={`nx-live${data.ok ? "" : " is-off"}`}>
              <span className="nx-live-dot" />
              {data.ok ? "LIVE" : "OFFLINE"}
            </span>
            <button type="button" className="nx-uid" onClick={onLogout} title="Change UID">
              UID {uid} <LogOut size={12} />
            </button>
          </div>
        </header>

        {view === "stages" ? (
          <StagesSetup
            premium={premium}
            periodKey={period.key}
            mode={mode}
            onCancel={() => setView("signals")}
            onStart={(plan) => {
              setStagePlan(plan);
              setView("signals");
              navigate({ search: (prev) => ({ ...prev, period: plan.periodKey, mode: plan.mode }) });
            }}
          />
        ) : (
        <>
        <section className="nx-hero">
          <img src="/nobita-logo.jpg" alt="Head Nobita — Trade like a king" className="nx-hero-img" />
          <div className="nx-hero-copy">
            {premium && <span className="nx-vip-ribbon"><Crown size={12} /> VIP member</span>}
            <span className="nx-eyebrow"><Crown size={14} /> {premium ? "Premium · Deep trend analysis" : "Trade like a king"}</span>
            <h1 className="nx-title">
              Nobita <span>X</span> WinGo Hack
            </h1>
            <p className="nx-lead">
              Live signals for every round, checked against the real results as they land.
            </p>
            <div className="nx-hero-stats">
              <div><strong>{winRate}%</strong><span>Win rate</span></div>
              <div><strong>{wins}</strong><span>Wins</span></div>
              <div><strong>{losses}</strong><span>Losses</span></div>
            </div>
          </div>
        </section>

        <nav className="nx-tabs" aria-label="Round length">
          {WINGO_PERIODS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`nx-tab${item.key === period.key ? " is-active" : ""}`}
              onClick={() => navigate({ search: (prev) => ({ ...prev, period: item.key }) })}
            >
              WinGo {item.label}
            </button>
          ))}
        </nav>

        <div className="nx-mode" role="tablist" aria-label="Signal type">
          {(
            [
              { key: "color", label: "Color signals" },
              { key: "size", label: "Big / Small" },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={mode === item.key}
              className={`nx-mode-btn${mode === item.key ? " is-active" : ""}`}
              onClick={() => navigate({ search: (prev) => ({ ...prev, mode: item.key }) })}
            >
              {item.label}
            </button>
          ))}
        </div>

        <StagesPanel
          plan={stagePlan}
          premium={premium}
          here={Boolean(following)}
          currentIssue={currentIssue}
          weak={weakForPlan}
          lastStage={lastStage}
          onSetup={() => setView("stages")}
          onGoToPlan={goToPlan}
          onCancel={() => stagePlan && setStagePlan({ ...stagePlan, pending: null, status: "cancelled" })}
          onClose={() => setStagePlan(null)}
        />

        {!data.ok && data.message && (
          <div className="nx-notice" role="status">
            <Info size={15} /> {data.message}
          </div>
        )}

        <section className="nx-signal-grid">
          <article className="nx-card nx-signal">
            <div className="nx-card-head">
              <span><Target size={15} /> Next round signal</span>
              <span className="nx-period">#{data.currentIssue ?? "—"}</span>
            </div>
            <div className="nx-signal-body">
              {skip || hideSignal ? (
                <div className="nx-pick is-skip">SKIP</div>
              ) : (
                <div className={`nx-pick ${pickClass(shownPick?.value)}`}>
                  {shownPick?.value ?? "Waiting…"}
                </div>
              )}
              <StrengthRing value={skip || hideSignal ? 0 : (shownPick?.strength ?? 0)} />
            </div>
            {hideSignal && (
              <p className="nx-confirm is-skip">
                {lastStage
                  ? `Skip this round — only ${roundAgree} of 5 checks agree. ${stagePlan && stagePlan.stages === 1 ? "Your plan has 1 stage" : "You're on the last stage"}, so a loss would end the plan. Waiting for a sure shot with 4 or 5 checks pointing the same way.`
                  : `Skip this round — the win chance is below 50% (${roundAgree} of 5 checks). Your stages plan skips these rounds, so the stage stays the same.`}
              </p>
            )}
            {analysis && !hideSignal && (skip || lockedNow) && (
              <p className={`nx-confirm${skip ? " is-skip" : roundAgree === 1 ? " is-risk" : roundAgree === 2 ? " is-warn" : ""}`}>
                {skip
                  ? `Skip this round — ${(analysis.skipReason ?? "none of the checks point a clear way").toLowerCase()}. Wait for the next signal.`
: roundAgree === 2
                    ? following && premium
                      ? "⚠ 50/50 — only 2 of 5 checks agree, so win and loss chances are about equal. Your stages plan still bets this round — take care."
                      : "⚠ 50/50 — only 2 of 5 checks agree, so win and loss chances are about equal. Bet small or skip this round."
                    : roundAgree === 1
                    ? "⚠ High risk — only 1 of 5 checks backs this signal and loss chances are high. Take the risk with a small bet, or skip this round."
                    : `${roundAgree} of 5 checks agree${roundAgree >= 4 ? " — strong signal" : roundAgree === 3 ? " — medium signal" : " — weak signal, bet small"}.`}
              </p>
            )}
            {analysis && (
              <div className="nx-numbers">
                <span className="nx-muted"><Sparkles size={13} /> Shared number signal</span>
                <div className="nx-numbers-balls">
                  {shownNumbers.length === 0 || hideSignal ? (
                    <span className="nx-muted">{draws.length < 3 || (!lockedNow && !skip) ? "Waiting for results…" : skip || hideSignal ? "Skipped" : "No clear shared pick"}</span>
                  ) : (
                    shownNumbers.map((n) => (
                      <span key={n} className={`nx-ball is-lg ${n % 2 === 0 ? "is-red" : "is-green"}${n === 0 || n === 5 ? " has-violet" : ""}`}>{n}</span>
                    ))
                  )}
                </div>
              </div>
            )}
            {following && stagePlan && (
              <div className={`nx-betline${stagePlan.pending?.issueNumber === currentIssue ? " is-on" : ""}`}>
                <Coins size={14} />
                {stagePlan.pending?.issueNumber === currentIssue ? (
                  <span>
                    Bet <strong>Rs {formatRs(stagePlan.pending.amount)}</strong> on{" "}
                    <span className={`nx-chip ${pickClass(stagePlan.pending.pick)}`}>{stagePlan.pending.pick}</span> · Stage {stagePlan.pending.stage}/{stagePlan.stages}
                  </span>
                ) : stagePlan.pending ? (
                  <span>Waiting for result of #{stagePlan.pending.issueNumber.slice(-6)}…</span>
                ) : skip || hideSignal ? (
                  <span>No bet this round — stage {stagePlan.stage + 1} waits for the next signal.</span>
                ) : (
                  <span>Next bet: <strong>Rs {formatRs(stagePlan.amounts[stagePlan.stage] ?? 0)}</strong> · Stage {stagePlan.stage + 1}/{stagePlan.stages} — placing on the next signal</span>
                )}
              </div>
            )}
            <div className="nx-signal-foot">
              <div>
                <span className="nx-muted">Time left</span>
                <strong className="nx-countdown">
                  {remaining === null ? "--:--" : formatCountdown(remaining)}
                </strong>
              </div>
              <button
                type="button"
                className="nx-refresh"
                onClick={refetch}
                disabled={isFetching}
              >
                <RefreshCw size={14} className={isFetching ? "animate-spin" : undefined} />
                {isFetching ? "Updating" : "Refresh"}
              </button>
            </div>
          </article>

          <article className="nx-card nx-stats">
            <div className="nx-card-head">
              <span><Trophy size={15} /> Performance</span>
              <span className="nx-muted">{scored.length === 0 ? (premium ? "3+ check signals" : "This visit") : premium ? `Last ${scored.length} · 3+ checks` : `Last ${scored.length} this visit`}</span>
            </div>
            <div className="nx-rate">
              <div className="nx-rate-bar">
                <span style={{ width: `${winRate}%` }} />
              </div>
              <strong>{winRate}%</strong>
            </div>
            <div className="nx-stat-row">
              <div className="nx-stat is-win"><span>Wins</span><strong>{wins}</strong></div>
              <div className="nx-stat is-loss"><span>Losses</span><strong>{losses}</strong></div>
              <div className="nx-stat">
                <span><Flame size={12} /> Streak</span>
                <strong>{streak.count > 0 ? `${streak.count} ${streak.won ? "W" : "L"}` : "—"}</strong>
              </div>
            </div>
            <div className="nx-recent">
              <span className="nx-muted">Latest results</span>
              <div className="nx-balls">
                {draws.slice(0, 10).map((draw) => (
                  <Ball key={draw.issueNumber} draw={draw} />
                ))}
              </div>
            </div>
          </article>
        </section>

        {analysis && <PremiumPanels analysis={analysis} draws={draws} mode={mode} hidePick={hideSignal} />}

        <section className="nx-card nx-history">
          <div className="nx-card-head">
            <span><History size={15} /> Last 10 signals</span>
            <span className="nx-muted">
              {mode === "color" ? "Color" : "Big / Small"} · WinGo {period.label}
            </span>
          </div>
          <div className="nx-table-wrap">
            <table className="nx-table">
              <thead>
                <tr>
                  <th>Period</th>
                  <th>Signal</th>
                  <th>Strength</th>
                  {premium && <th>Numbers</th>}
                  <th>Result</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((record) => (
                  <HistoryRow key={record.issueNumber} record={record} premium={premium} />
                ))}
                {records.length === 0 && (
                  <tr>
                    <td colSpan={premium ? 6 : 5} className="nx-empty">History starts now. Your first result shows when this round ends.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        </>
        )}

        <footer className="nx-footer">
          <Zap size={14} /> Signals follow recent trends; WinGo results are random, so no signal
          is guaranteed. History and win rate count only the signals shown since you opened this page, checked against the real results.
        </footer>
      </div>
    </main>
  );
}

type ViewRecord = SignalRecord & { counted: boolean; numbers?: number[]; numberHit?: boolean };

function currentStreak(records: ViewRecord[]) {
  const first = records[0];
  if (!first) return { count: 0, won: false };
  let count = 0;
  for (const record of records) {
    if (record.won !== first.won) break;
    count += 1;
  }
  return { count, won: first.won };
}

function pickClass(value: string | undefined) {
  if (value === "Red") return "is-red";
  if (value === "Green") return "is-green";
  if (value === "Big") return "is-big";
  if (value === "Small") return "is-small";
  return "is-empty";
}

function formatCountdown(seconds: number) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function StrengthRing({ value }: { value: number }) {
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  return (
    <div className="nx-ring" role="meter" aria-label="Signal strength" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
      <svg viewBox="0 0 100 100">
        <circle cx="50" cy="50" r={radius} className="nx-ring-track" />
        <circle
          cx="50"
          cy="50"
          r={radius}
          className="nx-ring-fill"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - value / 100)}
        />
      </svg>
      <div className="nx-ring-label">
        <strong>{value ? `${value}%` : "—"}</strong>
        <span>Agreement</span>
      </div>
    </div>
  );
}

function Ball({ draw }: { draw: WingoDraw }) {
  const color = getWingoColor(draw);
  const violet = draw.color.toLowerCase().includes("violet");
  return (
    <span className={`nx-ball ${color === "Red" ? "is-red" : "is-green"}${violet ? " has-violet" : ""}`}>
      {draw.number}
    </span>
  );
}

function HistoryRow({ record, premium }: { record: ViewRecord; premium: boolean }) {
  return (
    <tr className="nx-row">
      <td className="nx-mono">
        {record.issueNumber.slice(-6)}
      </td>
      <td><span className={`nx-chip ${pickClass(record.pick)}`}>{record.pick}</span></td>
      <td className="nx-mono">{record.strength}%</td>
      {premium && (
        <td>
          <span className={`nx-num-pick${record.numberHit ? " is-hit" : ""}`}>
            {record.numbers ? record.numbers.join(" · ") : "—"}
          </span>
        </td>
      )}
      <td>
        <span className="nx-result">
          <span className={`nx-mini-ball ${record.resultNumber % 2 === 0 ? "is-red" : "is-green"}`}>
            {record.resultNumber}
          </span>
          <span className="nx-result-text">{record.resultValue}</span>
        </span>
      </td>
      <td>
        <span className={`nx-status ${record.won ? "is-win" : record.counted ? "is-loss" : "is-skip"}`}>
          {record.won ? "WIN" : record.counted ? "LOSS" : "SKIP"}
        </span>
      </td>
    </tr>
  );
}

function RuleDots({ runs, repeat = 2 }: { runs: number[]; repeat?: number }) {
  const dots: boolean[] = [];
  let side = true;
  for (let r = 0; r < repeat; r += 1) {
    for (const length of runs) {
      for (let i = 0; i < length; i += 1) dots.push(side);
      side = !side;
    }
  }
  return (
    <span className="nx-dots">
      {dots.slice(0, 16).map((red, i) => (
        <span key={i} className={red ? "is-red" : "is-green"} />
      ))}
    </span>
  );
}

function PremiumPanels({ analysis, draws, mode, hidePick = false }: { analysis: PremiumAnalysis; draws: WingoDraw[]; mode: SignalMode; hidePick?: boolean }) {
  const { stats, layers, rule } = analysis;
  const filled = Math.min(stats.total, ARCHIVE_LIMIT);
  const maxDigit = Math.max(1, ...stats.digits);
  const pct = (part: number) => (stats.total === 0 ? 0 : Math.round((part / stats.total) * 100));
  const road = draws.slice(0, 24).reverse();
  const sideA = mode === "color" ? "Red" : "Big";
  const sideB = mode === "color" ? "Green" : "Small";

  return (
    <>
      <section className="nx-card nx-premium">
        <div className="nx-card-head">
          <span><Brain size={15} /> Why this signal</span>
          <span className="nx-premium-tag"><Crown size={11} /> Premium</span>
        </div>
        {hidePick ? (
          <p className="nx-muted nx-small">Skipped round — the checks are hidden while your stages plan skips it. They come back on the next signal your plan bets on.</p>
        ) : (
        <ul className="nx-layers">
          {layers.map((layer) => (
            <li key={layer.key} className={layer.value ? "" : "is-idle"}>
              <div>
                <strong>{layer.label}</strong>
                <span>{layer.detail}</span>
              </div>
              <span className={`nx-chip ${pickClass(layer.value ?? undefined)}`}>{layer.value ?? "—"}</span>
            </li>
          ))}
        </ul>
        )}
      </section>

      <section className="nx-card nx-premium">
        <div className="nx-card-head">
          <span><Layers size={15} /> Current trend</span>
          <span className="nx-muted">{mode === "color" ? "Red / Green" : "Big / Small"} road</span>
        </div>
        <div className="nx-road">
          {road.map((draw) => {
            const v = resultValue(draw, mode);
            return (
              <span key={draw.issueNumber} className={`nx-road-cell ${v === "Red" || v === "Big" ? "is-a" : "is-b"} ${pickClass(v)}`}>
                {mode === "color" ? draw.number : v === "Big" ? "B" : "S"}
              </span>
            );
          })}
        </div>
        {rule && !hidePick ? (
          <div className="nx-rule-hit">
            <div>
              <strong>Rule {rule.rule.id} · {rule.rule.formula}</strong>
              <span>
                {rule.matchedRuns} runs match this chart. Trend says{" "}
                <b>{rule.action === "continue" ? "continue" : "switch"}</b> → {rule.next}
              </span>
            </div>
            <RuleDots runs={rule.rule.runs} />
          </div>
        ) : (
          <p className="nx-muted nx-small">{hidePick ? "Trend pick hidden for this skipped round." : "No chart rule fits the latest runs yet. The engine relies on the archive and charts."}</p>
        )}
        {stats.currentRun && (
          <p className="nx-muted nx-small">
            Current run: {stats.currentRun.length}× {stats.currentRun.value}
            {stats.longestRun ? ` · Longest in archive: ${stats.longestRun.length}× ${stats.longestRun.value}` : ""}
          </p>
        )}
      </section>

      <section className="nx-card nx-premium">
        <div className="nx-card-head">
          <span><Database size={15} /> Archive analysis</span>
          <span className="nx-muted">{filled} / {ARCHIVE_LIMIT} results</span>
        </div>
        <div className="nx-rate">
          <div className="nx-rate-bar"><span style={{ width: `${(filled / ARCHIVE_LIMIT) * 100}%` }} /></div>
          <strong>{Math.round((filled / ARCHIVE_LIMIT) * 100)}%</strong>
        </div>
        {filled < ARCHIVE_LIMIT && (
          <p className="nx-muted nx-small">The archive fills as new rounds come in and keeps growing while you use the page.</p>
        )}
        <div className="nx-split">
          <div><span>Big</span><strong>{pct(stats.big)}%</strong></div>
          <div><span>Small</span><strong>{pct(stats.small)}%</strong></div>
          <div className="is-red"><span>Red</span><strong>{pct(stats.red)}%</strong></div>
          <div className="is-green"><span>Green</span><strong>{pct(stats.green)}%</strong></div>
        </div>
        <div className="nx-digits">
          {stats.digits.map((count, digit) => (
            <div key={digit} className="nx-digit">
              <span className="nx-digit-bar"><span style={{ height: `${(count / maxDigit) * 100}%` }} /></span>
              <span className={`nx-mini-ball ${digit % 2 === 0 ? "is-red" : "is-green"}`}>{digit}</span>
              <small>{count}</small>
            </div>
          ))}
        </div>
        <div className="nx-hotcold">
          <span><Flame size={13} /> Hot: {stats.hot.join(", ")}</span>
          <span><BarChart3 size={13} /> Cold: {stats.cold.join(", ")}</span>
        </div>
      </section>

      <details className="nx-card nx-premium nx-library">
        <summary>
          <span><Layers size={15} /> Trend library</span>
          <span className="nx-muted">{TREND_RULES.length} trend rules · {PATTERN_LIBRARY.length} number patterns · VIP charts</span>
        </summary>
        <ul className="nx-rule-list">
          {TREND_RULES.map((item) => (
            <li key={item.id} className={rule?.rule.id === item.id ? "is-active" : ""}>
              <span className="nx-rule-name">Rule {item.id} · {item.formula}</span>
              <RuleDots runs={item.runs} />
            </li>
          ))}
        </ul>
        <div className="nx-pattern-chips">
          {PATTERN_LIBRARY.map((name) => (
            <span key={name} className={analysis.patterns.some((p) => p.name.startsWith(name)) ? "is-active" : ""}>{name}</span>
          ))}
        </div>
        <p className="nx-muted nx-small">A = {sideA}, B = {sideB}. Highlighted items match the latest results.</p>
      </details>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Stages plan                                                         */
/* ------------------------------------------------------------------ */

function formatRs(value: number) {
  return Number.isInteger(value)
    ? value.toLocaleString("en-PK")
    : value.toLocaleString("en-PK", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
}

/** The player's stages plan, kept on this device so a refresh doesn't lose it. */
function useStagePlan(uid: string) {
  const key = `nxw:stages:${uid}`;
  const [plan, setPlanState] = useState<StagePlan | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      setPlanState(raw ? (JSON.parse(raw) as StagePlan) : null);
    } catch {
      setPlanState(null);
    }
  }, [key]);

  const setPlan = useMemo(
    () => (next: StagePlan | null) => {
      setPlanState(next);
      try {
        if (next) localStorage.setItem(key, JSON.stringify(next));
        else localStorage.removeItem(key);
      } catch {
        /* storage blocked */
      }
    },
    [key],
  );

  return [plan, setPlan] as const;
}

function StagesSetup({
  premium,
  periodKey,
  mode,
  onCancel,
  onStart,
}: {
  premium: boolean;
  periodKey: string;
  mode: SignalMode;
  onCancel: () => void;
  onStart: (plan: StagePlan) => void;
}) {
  const [amountText, setAmountText] = useState("");
  const [stages, setStages] = useState<number>(5);
  const [game, setGame] = useState(periodKey);
  const [kind, setKind] = useState<SignalMode>(mode);
  const amount = amountText === "" ? 0 : Number(amountText);
  const calc = amountText === "" ? null : calcStages(amount, stages);
  const maxStages = maxStagesFor(amount);

  return (
    <section className="nx-card nx-stages-setup">
      <div className="nx-card-head">
        <span><Layers size={15} /> Stages plan</span>
        <button type="button" className="nx-link-btn" onClick={onCancel}><ArrowLeft size={13} /> Back to signals</button>
      </div>
      <p className="nx-muted nx-stages-intro">
        Each stage bets double the one before (x → 2x → 4x → 8x …). A win takes you back to stage 1, a loss moves you to the next stage.
        {premium ? " Premium plans bet on 50/50 and stronger signals (50/50 ones show a warning) — rounds below 50% show SKIP. On the last stage, or with a 1-stage plan, only sure shots with 4–5 matching checks are bet on." : ""}
      </p>

      <label className="nx-gate-label" htmlFor="stage-amount">Amount you want to use (Rs)</label>
      <div className="nx-gate-input">
        <Wallet size={16} />
        <input
          id="stage-amount"
          inputMode="numeric"
          autoComplete="off"
          placeholder="e.g. 300"
          value={amountText}
          maxLength={9}
          onChange={(event) => setAmountText(event.target.value.replace(/[^0-9]/g, "").replace(/^0+/, ""))}
        />
      </div>

      <span className="nx-gate-label">Number of stages</span>
      <div className="nx-stage-pick">
        {STAGE_OPTIONS.map((n) => {
          const possible = amountText === "" || n <= maxStages;
          return (
            <button
              key={n}
              type="button"
              className={`nx-stage-opt${stages === n ? " is-active" : ""}${possible ? "" : " is-off"}`}
              onClick={() => setStages(n)}
            >
              <strong>{n}</strong>
              <small>min Rs {2 ** n - 1}</small>
            </button>
          );
        })}
      </div>

      <div className="nx-stage-row">
        <div>
          <span className="nx-gate-label">Game</span>
          <div className="nx-seg">
            {WINGO_PERIODS.map((item) => (
              <button key={item.key} type="button" className={game === item.key ? "is-active" : ""} onClick={() => setGame(item.key)}>
                {item.label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <span className="nx-gate-label">Signal type</span>
          <div className="nx-seg">
            <button type="button" className={kind === "color" ? "is-active" : ""} onClick={() => setKind("color")}>Color</button>
            <button type="button" className={kind === "size" ? "is-active" : ""} onClick={() => setKind("size")}>Big / Small</button>
          </div>
        </div>
      </div>

      {calc && !calc.ok && (
        <div className="nx-notice" role="alert">
          <AlertTriangle size={15} />
          <span>
            {calc.reason}
            {calc.maxStages > 0 && (
              <>
                {" "}
                <button type="button" className="nx-inline-btn" onClick={() => setStages(calc.maxStages)}>
                  Use {calc.maxStages} stage{calc.maxStages === 1 ? "" : "s"}
                </button>
              </>
            )}
          </span>
        </div>
      )}

      {calc?.ok && (
        <div className="nx-stage-preview">
          <ol className="nx-ladder">
            {calc.amounts.map((value, i) => (
              <li key={i}>
                <span>Stage {i + 1}</span>
                <strong>Rs {formatRs(value)}</strong>
              </li>
            ))}
          </ol>
          <div className="nx-stage-sum">
            <div><span>Starting bet</span><strong>Rs {formatRs(calc.start)}</strong></div>
            <div><span>Total for all stages</span><strong>Rs {formatRs(calc.total)}</strong></div>
            <div><span>Not used</span><strong>Rs {formatRs(calc.unused)}</strong></div>
          </div>
          <p className="nx-muted nx-small">Your plan balance starts at Rs {formatRs(amount)} and goes up and down with each win and loss.</p>
        </div>
      )}

      <button
        type="button"
        className="nx-gate-btn"
        disabled={!calc?.ok}
        onClick={() => {
          const plan = newPlan(amount, stages, game, kind);
          if (plan) onStart(plan);
        }}
      >
        <Play size={16} /> Start following the stages
      </button>
      <p className="nx-gate-foot">Bets here are tracked for you to follow on WinZo VIP — place the same bet there each round.</p>
    </section>
  );
}

function StagesPanel({
  plan,
  premium,
  here,
  currentIssue,
  weak,
  lastStage,
  onSetup,
  onGoToPlan,
  onCancel,
  onClose,
}: {
  plan: StagePlan | null;
  premium: boolean;
  here: boolean;
  currentIssue: string | null;
  weak: boolean;
  lastStage: boolean;
  onSetup: () => void;
  onGoToPlan: () => void;
  onCancel: () => void;
  onClose: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (!confirm) return;
    const timer = window.setTimeout(() => setConfirm(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirm]);

  if (!plan) {
    return (
      <section className="nx-card nx-stages-cta">
        <div>
          <strong><Layers size={15} /> Stages plan</strong>
          <span className="nx-muted">Enter an amount, pick 1–7 stages and follow the signals with automatic doubling.</span>
        </div>
        <button type="button" className="nx-refresh" onClick={onSetup}><Play size={14} /> Set up</button>
      </section>
    );
  }

  const profit = Math.round((plan.balance - plan.budget) * 100) / 100;
  const periodLabel = WINGO_PERIODS.find((item) => item.key === plan.periodKey)?.label ?? plan.periodKey;
  const kindLabel = plan.mode === "color" ? "Color" : "Big / Small";
  const ended = plan.status !== "running";

  return (
    <section className={`nx-card nx-stages${ended ? " is-ended" : ""}`}>
      <div className="nx-card-head">
        <span><Layers size={15} /> Stages plan</span>
        <span className="nx-muted">WinGo {periodLabel} · {kindLabel}</span>
      </div>

      <div className="nx-bal">
        <div>
          <span className="nx-muted">Balance</span>
          <strong className="nx-bal-amount">Rs {formatRs(plan.balance)}</strong>
          <span className="nx-muted">Started with Rs {formatRs(plan.budget)}</span>
        </div>
        <div className={`nx-pl ${profit >= 0 ? "is-up" : "is-down"}`}>
          {profit >= 0 ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
          {profit >= 0 ? "+" : "−"}Rs {formatRs(Math.abs(profit))}
        </div>
      </div>

      <ol className="nx-ladder is-live">
        {plan.amounts.map((value, i) => (
          <li
            key={i}
            className={
              !ended && i === plan.stage ? "is-now" : i < plan.stage || (plan.status === "busted" && i <= plan.stage) ? "is-lost" : ""
            }
          >
            <span>Stage {i + 1}</span>
            <strong>Rs {formatRs(value)}</strong>
          </li>
        ))}
      </ol>

      <div className="nx-stat-row">
        <div className="nx-stat is-win"><span>Wins</span><strong>{plan.wins}</strong></div>
        <div className="nx-stat is-loss"><span>Losses</span><strong>{plan.losses}</strong></div>
        <div className="nx-stat"><span>Skipped</span><strong>{plan.skipped}</strong></div>
      </div>

      {plan.status === "busted" && (
        <div className="nx-notice"><AlertTriangle size={15} /> All {plan.stages} stages lost in a row — the plan has ended.</div>
      )}
      {plan.status === "cancelled" && (
        <div className="nx-notice is-calm"><Info size={15} /> You cancelled this plan.</div>
      )}
      {!ended && !here && (
        <div className="nx-notice is-calm">
          <Info size={15} />
          <span>
            Your plan follows WinGo {periodLabel} · {kindLabel}.{" "}
            <button type="button" className="nx-inline-btn" onClick={onGoToPlan}>Go to plan signals</button>
          </span>
        </div>
      )}
      {!ended && here && (
        <p className="nx-muted nx-small">
          {plan.pending
            ? plan.pending.issueNumber === currentIssue
              ? `Bet Rs ${formatRs(plan.pending.amount)} on ${plan.pending.pick} this round (stage ${plan.pending.stage}).`
              : "Waiting for the last round's result…"
            : weak && premium
              ? lastStage
                ? "Last stage — waiting for a sure shot (4–5 matching checks). Skipping this round."
                : "Below 50% chance — skipping this round."
              : `Next bet Rs ${formatRs(plan.amounts[plan.stage] ?? 0)} on the next signal.`}
        </p>
      )}

      {plan.bets.length > 0 && (
        <div className="nx-table-wrap nx-stage-log">
          <table className="nx-table">
            <thead>
              <tr><th>Period</th><th>Stage</th><th>Bet</th><th>Result</th><th>+/−</th></tr>
            </thead>
            <tbody>
              {plan.bets.slice(0, 10).map((bet) => (
                <tr key={bet.issueNumber} className="nx-row">
                  <td className="nx-mono">{bet.issueNumber.slice(-6)}</td>
                  <td className="nx-mono">{bet.stage}</td>
                  <td>
                    <span className={`nx-chip ${pickClass(bet.pick)}`}>{bet.pick}</span>{" "}
                    <span className="nx-mono">Rs {formatRs(bet.amount)}</span>
                  </td>
                  <td>
                    {bet.result && (
                      <span className="nx-result">
                        <span className={`nx-mini-ball ${bet.result.number % 2 === 0 ? "is-red" : "is-green"}`}>{bet.result.number}</span>
                        <span className="nx-result-text">{bet.result.value}</span>
                      </span>
                    )}
                  </td>
                  <td className={`nx-mono ${bet.result?.won ? "nx-up" : "nx-down"}`}>
                    {bet.result ? `${bet.result.change >= 0 ? "+" : "−"}${formatRs(Math.abs(bet.result.change))}` : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="nx-stage-actions">
        {ended ? (
          <>
            <button type="button" className="nx-refresh" onClick={onSetup}><Play size={14} /> New plan</button>
            <button type="button" className="nx-ghost-btn" onClick={onClose}><X size={14} /> Close</button>
          </>
        ) : (
          <button
            type="button"
            className={`nx-ghost-btn is-danger${confirm ? " is-confirm" : ""}`}
            onClick={() => {
              if (confirm) {
                setConfirm(false);
                onCancel();
              } else setConfirm(true);
            }}
          >
            <Square size={13} /> {confirm ? "Tap again to cancel the plan" : "Cancel stages"}
          </button>
        )}
      </div>
    </section>
  );
}
