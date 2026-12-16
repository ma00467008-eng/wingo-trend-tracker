import { queryOptions, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { ArrowLeft, Check, Crown, ExternalLink, Lock, Flame, History, Info, KeyRound, Loader2, LogOut, RefreshCw, ShieldCheck, Target, Trophy, UserPlus, Wallet, X, Zap } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { z } from "zod";

import { getWingoFeed, verifyAccess } from "@/lib/wingo.functions";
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

const feedQueryOptions = (gameCode: WingoGameCode, uid: string) =>
  queryOptions({
    queryKey: ["wingo-feed", gameCode, uid],
    queryFn: () => getWingoFeed({ data: { gameCode, uid } }),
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

function useStoredDraws(gameCode: WingoGameCode, fresh: WingoDraw[]) {
  const key = `nxw:draws:${gameCode}`;
  const [draws, setDraws] = useState<WingoDraw[]>(fresh);

  useEffect(() => {
    let saved: WingoDraw[] = [];
    try {
      saved = JSON.parse(localStorage.getItem(key) ?? "[]") as WingoDraw[];
    } catch {
      saved = [];
    }
    const merged = mergeDraws(saved, fresh);
    setDraws(merged);
    try {
      localStorage.setItem(key, JSON.stringify(merged));
    } catch {
      /* storage full or blocked */
    }
  }, [key, fresh]);

  return draws;
}

type LockedSignal = { issueNumber: string; pick: string; strength: number; seenAt: number };

/**
 * Remembers the signal shown for each round while the page is open. Nothing is saved,
 * so history starts fresh every time the user opens the website.
 */
function useSessionSignals(
  gameCode: WingoGameCode,
  mode: SignalMode,
  currentIssue: string | null,
  pick: { value: string; strength: number } | null,
) {
  const [locked, setLocked] = useState<Record<string, LockedSignal>>({});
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
              seenAt: Date.now(),
            },
          },
    );
  }, [prefix, currentIssue, pick]);

  return useMemo(
    () =>
      Object.entries(locked)
        .filter(([key]) => key.startsWith(prefix))
        .map(([, value]) => value),
    [locked, prefix],
  );
}

const UID_KEY = "nxw:uid";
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
  const [plan, setPlan] = useState<"basic" | null>(null);
  const [notice, setNotice] = useState<GateNotice | null>(null);

  useEffect(() => {
    setUid(localStorage.getItem(UID_KEY));
    setReady(true);
  }, []);

  if (!ready) return <main className="nx-shell" />;
  if (!uid) {
    if (!plan && !notice) return <PlanScreen onBasic={() => setPlan("basic")} />;
    return (
      <AccessScreen
        notice={notice}
        onBack={() => {
          setNotice(null);
          setPlan(null);
        }}
        onGranted={(value) => {
          localStorage.setItem(UID_KEY, value);
          setNotice(null);
          setUid(value);
        }}
      />
    );
  }
  return (
    <Dashboard
      uid={uid}
      onLocked={(next) => {
        localStorage.removeItem(UID_KEY);
        setNotice(next);
        setPlan(next ? "basic" : null);
        setUid(null);
      }}
    />
  );
}

function PlanScreen({ onBasic }: { onBasic: () => void }) {
  return (
    <main className="nx-shell">
      <div className="nx-wrap nx-gate-wrap">
        <div className="nx-card nx-gate nx-plans">
          <img src="/nobita-avatar.jpg" alt="Nobita logo" className="nx-gate-avatar" />
          <h1 className="nx-title">
            Nobita <span>X</span> WinGo Hack
          </h1>
          <p className="nx-lead">Choose the plan that fits how you play.</p>

          <button type="button" className="nx-plan is-basic" onClick={onBasic}>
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

          <div className="nx-plan is-premium" aria-disabled="true">
            <div className="nx-plan-head">
              <span className="nx-plan-icon"><Crown size={20} /></span>
              <div>
                <div className="nx-plan-name">Premium</div>
                <div className="nx-plan-price">Rs 5,000 deposit</div>
              </div>
              <span className="nx-plan-badge">Coming soon</span>
            </div>
            <ul className="nx-plan-list">
              <li><Check size={14} /> Everything in Basic</li>
              <li><Check size={14} /> Number signals (0–9)</li>
              <li><Check size={14} /> Full trend memory across all past rounds</li>
              <li><Check size={14} /> Complete past-trend access and deep analysis</li>
              <li><Check size={14} /> Advanced pattern engine with streak detection</li>
              <li><Check size={14} /> Priority VIP support</li>
              <li className="is-req"><Wallet size={14} /> Rs 5,000 deposited on WinZo VIP</li>
            </ul>
            <span className="nx-plan-soon"><Lock size={14} /> Coming soon</span>
          </div>

          <p className="nx-gate-foot">Access resets every day at midnight (Pakistan time).</p>
        </div>
      </div>
    </main>
  );
}

function AccessPopup({
  reason,
  uid,
  onClose,
}: {
  reason: "not_found" | "no_deposit";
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
              <strong> Rs 300</strong> on WinZo VIP today yet. Approved deposits only count once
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
            <span>{notFound ? 2 : 1}</span> <div>Deposit at least <strong>Rs 300</strong> today and wait
            for it to be approved.</div>
          </li>
          <li>
            <span>{notFound ? 3 : 2}</span> <div>Open your WinZo VIP profile and copy your <strong>UID</strong>.</div>
          </li>
          <li>
            <span>{notFound ? 4 : 3}</span> <div>Come back here, paste your UID and tap <strong>Unlock hack</strong>.</div>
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
  notice,
  onBack,
  onGranted,
}: {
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
      const result = await verifyAccess({ data: { uid } });
      if (result.status === "granted") onGranted(uid);
      else show(accessNotice(result.status, uid));
    } catch {
      show(accessNotice("error"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="nx-shell">
      <div className="nx-wrap nx-gate-wrap">
        <form className="nx-card nx-gate" onSubmit={submit}>
          <button type="button" className="nx-gate-back" onClick={onBack}>
            <ArrowLeft size={14} /> Plans
          </button>
          <span className="nx-plan-tag"><Zap size={12} /> Basic plan</span>
          <img src="/nobita-avatar.jpg" alt="Nobita logo" className="nx-gate-avatar" />
          <h1 className="nx-title">
            Nobita <span>X</span> WinGo Hack
          </h1>
          <p className="nx-lead">Enter your WinZo VIP UID to unlock today's signals.</p>
          <div className="nx-gate-rule">
            <ShieldCheck size={16} />
            <span>Needs an approved deposit of at least <strong>Rs 300 today</strong> on your WinZo VIP account.</span>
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
            {busy ? "Checking your account…" : "Unlock hack"}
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
      {popup && <AccessPopup reason={popup.reason} uid={popup.uid} onClose={() => setPopup(null)} />}
    </main>
  );
}

function Dashboard({ uid, onLocked }: { uid: string; onLocked: (notice: GateNotice | null) => void }) {
  const { period: rawPeriod, mode } = Route.useSearch();
  const period = getWingoPeriod(rawPeriod);
  const query = useQuery(feedQueryOptions(period.code, uid));
  const result = query.data;

  useEffect(() => {
    if (result?.denied) onLocked(accessNotice(result.access.status, uid));
  }, [result, onLocked, uid]);

  if (!result || result.denied) {
    return (
      <main className="nx-shell">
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
      data={result.feed}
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
  data,
  isFetching,
  refetch,
  onLogout,
  period,
  mode,
}: {
  uid: string;
  data: WingoFeedResult;
  isFetching: boolean;
  refetch: () => void;
  onLogout: () => void;
  period: ReturnType<typeof getWingoPeriod>;
  mode: SignalMode;
}) {
  const navigate = Route.useNavigate();
  const draws = useStoredDraws(period.code, data.draws);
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

  const pick = useMemo(() => makePick(draws, mode), [draws, mode]);
  const shown = useSessionSignals(period.code, mode, data.currentIssue, pick);
  const records = useMemo<SignalRecord[]>(() => {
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
          },
        ];
      })
      .sort((a, b) => (BigInt(b.issueNumber) > BigInt(a.issueNumber) ? 1 : -1));
  }, [shown, draws, mode]);
  const recent = records.slice(0, HISTORY_ROWS);
  const wins = recent.filter((record) => record.won).length;
  const losses = recent.length - wins;
  const winRate = recent.length === 0 ? 0 : Math.round((wins / recent.length) * 100);
  const streak = currentStreak(records);

  return (
    <main className="nx-shell">
      <div className="nx-wrap">
        <header className="nx-topbar">
          <div className="nx-brand">
            <img src="/nobita-avatar.jpg" alt="Nobita logo" className="nx-avatar" />
            <div>
              <span className="nx-brand-name">
                NOBITA <span className="nx-x">X</span> WINGO
              </span>
              <span className="nx-brand-sub">HACK</span>
            </div>
          </div>
          <div className="nx-top-right">
            <span className={`nx-live${data.ok ? "" : " is-off"}`}>
              <span className="nx-live-dot" />
              {data.ok ? "LIVE" : "OFFLINE"}
            </span>
            <button type="button" className="nx-uid" onClick={onLogout} title="Change UID">
              UID {uid} <LogOut size={12} />
            </button>
          </div>
        </header>

        <section className="nx-hero">
          <img src="/nobita-logo.jpg" alt="Head Nobita — Trade like a king" className="nx-hero-img" />
          <div className="nx-hero-copy">
            <span className="nx-eyebrow"><Crown size={14} /> Trade like a king</span>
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
              <div className={`nx-pick ${pickClass(pick?.value)}`}>
                {pick?.value ?? "Waiting…"}
              </div>
              <StrengthRing value={pick?.strength ?? 0} />
            </div>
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
              <span className="nx-muted">{recent.length === 0 ? "This visit" : `Last ${recent.length} this visit`}</span>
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
                  <th>Result</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((record) => (
                  <HistoryRow key={record.issueNumber} record={record} />
                ))}
                {records.length === 0 && (
                  <tr>
                    <td colSpan={5} className="nx-empty">History starts now. Your first result shows when this round ends.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <footer className="nx-footer">
          <Zap size={14} /> Signals follow recent trends; WinGo results are random, so no signal
          is guaranteed. History and win rate count only the signals shown since you opened this page, checked against the real results.
        </footer>
      </div>
    </main>
  );
}

function currentStreak(records: SignalRecord[]) {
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
        <span>Strength</span>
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

function HistoryRow({ record }: { record: SignalRecord }) {
  return (
    <tr className="nx-row">
      <td className="nx-mono">
        {record.issueNumber.slice(-6)}
      </td>
      <td><span className={`nx-chip ${pickClass(record.pick)}`}>{record.pick}</span></td>
      <td className="nx-mono">{record.strength}%</td>
      <td>
        <span className="nx-result">
          <span className={`nx-mini-ball ${record.resultNumber % 2 === 0 ? "is-red" : "is-green"}`}>
            {record.resultNumber}
          </span>
          <span className="nx-result-text">{record.resultValue}</span>
        </span>
      </td>
      <td>
        <span className={`nx-status ${record.won ? "is-win" : "is-loss"}`}>
          {record.won ? "WIN" : "LOSS"}
        </span>
      </td>
    </tr>
  );
}
