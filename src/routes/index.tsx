import { queryOptions, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Crown, Flame, History, Info, KeyRound, Loader2, LogOut, RefreshCw, ShieldCheck, Target, Trophy, Zap } from "lucide-react";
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
type AccessStatus = Awaited<ReturnType<typeof verifyAccess>>["status"];

function accessMessage(status: AccessStatus | "invalid" | null, fallback?: string) {
  if (status === "not_found") return "No WinGo account has this UID. Check it and try again.";
  if (status === "no_deposit") return "Deposit at least Rs 300 on WinGo today to unlock the hack.";
  if (status === "invalid") return "Enter the number-only UID from your WinGo account.";
  if (status === "error") return fallback ?? "Couldn't check your account right now. Try again.";
  return null;
}

function AccessGate() {
  const [uid, setUid] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setUid(localStorage.getItem(UID_KEY));
    setReady(true);
  }, []);

  if (!ready) return <main className="nx-shell" />;
  if (!uid) {
    return (
      <AccessScreen
        notice={notice}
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
      onLocked={(message) => {
        localStorage.removeItem(UID_KEY);
        setNotice(message);
        setUid(null);
      }}
    />
  );
}

function AccessScreen({ notice, onGranted }: { notice: string | null; onGranted: (uid: string) => void }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(notice);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const uid = value.trim();
    if (!/^[0-9]{3,20}$/.test(uid)) {
      setError(accessMessage("invalid"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await verifyAccess({ data: { uid } });
      if (result.status === "granted") onGranted(uid);
      else setError(accessMessage(result.status, "message" in result ? result.message : undefined));
    } catch {
      setError(accessMessage("error"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="nx-shell">
      <div className="nx-wrap nx-gate-wrap">
        <form className="nx-card nx-gate" onSubmit={submit}>
          <img src="/nobita-avatar.jpg" alt="Nobita logo" className="nx-gate-avatar" />
          <h1 className="nx-title">
            Nobita <span>X</span> WinGo Hack
          </h1>
          <p className="nx-lead">Enter your WinGo UID to unlock today's signals.</p>
          <div className="nx-gate-rule">
            <ShieldCheck size={16} /> Needs a deposit of at least <strong>Rs 300 today</strong> on
            your WinGo account.
          </div>
          <label className="nx-gate-label" htmlFor="uid">WinGo UID</label>
          <div className="nx-gate-input">
            <KeyRound size={16} />
            <input
              id="uid"
              inputMode="numeric"
              autoComplete="off"
              placeholder="e.g. 4829105"
              value={value}
              onChange={(event) => setValue(event.target.value.replace(/[^0-9]/g, ""))}
              maxLength={20}
            />
          </div>
          {error && (
            <div className="nx-notice" role="alert">
              <Info size={15} /> {error}
            </div>
          )}
          <button type="submit" className="nx-gate-btn" disabled={busy || value.length === 0}>
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Zap size={16} />}
            {busy ? "Checking…" : "Unlock hack"}
          </button>
          <p className="nx-gate-foot">
            Access resets every day at midnight (Pakistan time). Signals follow recent trends and
            are never guaranteed.
          </p>
        </form>
      </div>
    </main>
  );
}

function Dashboard({ uid, onLocked }: { uid: string; onLocked: (message: string | null) => void }) {
  const { period: rawPeriod, mode } = Route.useSearch();
  const period = getWingoPeriod(rawPeriod);
  const query = useQuery(feedQueryOptions(period.code, uid));
  const result = query.data;

  useEffect(() => {
    if (result?.denied) onLocked(accessMessage(result.access.status, "message" in result.access ? result.access.message : undefined));
  }, [result, onLocked]);

  if (!result || result.denied) {
    return (
      <main className="nx-shell">
        <div className="nx-wrap nx-gate-wrap">
          <div className="nx-card nx-gate">
            {query.isError ? (
              <>
                <div className="nx-notice"><Info size={15} /> Couldn't load signals. Try again.</div>
                <button type="button" className="nx-gate-btn" onClick={() => void query.refetch()}>
                  <RefreshCw size={16} /> Retry
                </button>
              </>
            ) : (
              <p className="nx-lead"><Loader2 size={16} className="animate-spin" /> Checking access…</p>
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
