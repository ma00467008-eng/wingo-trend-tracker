import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Activity, Clock3, Info, Radio, RefreshCw, Waves } from "lucide-react";
import { useEffect, useState } from "react";
import { z } from "zod";

import { getWingoFeed } from "@/lib/wingo.functions";
import {
  analyzeWingoHistory,
  getWingoColor,
  getWingoPeriod,
  type TrendSignal,
  type WingoDraw,
  type WingoGameCode,
  type WingoPeriod,
} from "@/lib/wingo";

const feedQueryOptions = (gameCode: WingoGameCode) =>
  queryOptions({
    queryKey: ["wingo-feed", gameCode],
    queryFn: () => getWingoFeed({ data: { gameCode } }),
    staleTime: 8_000,
    refetchInterval: 12_000,
    refetchIntervalInBackground: false,
    retry: 1,
  });

export const Route = createFileRoute("/")({
  validateSearch: z.object({ period: z.string().default("30s").catch("30s") }),
  loaderDeps: ({ search }) => ({ period: getWingoPeriod(search.period) }),
  loader: ({ context, deps }) =>
    context.queryClient.ensureQueryData(feedQueryOptions(deps.period.code)),
  head: () => ({
    meta: [
      { title: "Wingo Trend Desk — Live history & rolling signals" },
      {
        name: "description",
        content:
          "Review live WinGo results and history-based trend estimates across 30-second, 1-minute, 3-minute, and 5-minute draws.",
      },
      { property: "og:title", content: "Wingo Trend Desk" },
      {
        property: "og:description",
        content: "Rolling WinGo trend estimates built from published draw history.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Dashboard,
});

function Dashboard() {
  const { period: rawPeriod } = Route.useSearch();
  const period = getWingoPeriod(rawPeriod);
  const navigate = Route.useNavigate();
  const { data, dataUpdatedAt, isFetching, refetch } = useSuspenseQuery(
    feedQueryOptions(period.code),
  );
  const [now, setNow] = useState<number | null>(null);
  const analysis = analyzeWingoHistory(data.draws);
  const remaining =
    now === null || data.closesAt === null
      ? null
      : Math.max(0, Math.ceil((data.closesAt - now) / 1000));
  const newestDraw = data.draws[0];
  const updateTime = new Date(dataUpdatedAt).toISOString().slice(11, 19);

  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  const selectPeriod = (nextPeriod: WingoPeriod) => {
    navigate({ search: (previous) => ({ ...previous, period: nextPeriod.key }) });
  };

  return (
    <main className="dashboard-shell">
      <div className="dashboard-wrap">
        <header className="topbar">
          <div className="topbar-brand">
            <Activity className="brand-spark" aria-hidden="true" size={19} strokeWidth={2.2} />
            <span className="brand-name">WINGO</span>
            <span className="brand-edition">Trend desk</span>
          </div>
          <div className="topbar-actions">
            <span className="topbar-caption">PUBLIC DRAW HISTORY · READ ONLY</span>
            <span className="live-indicator">
              <span className="live-dot" />
              {data.ok ? "LIVE FEED" : "FEED ISSUE"}
            </span>
          </div>
        </header>

        <section className="intro-row" aria-labelledby="page-title">
          <div>
            <span className="eyebrow">Draw intelligence / {period.label}</span>
            <h1 className="page-title" id="page-title">
              History into signal.
            </h1>
            <p className="intro-copy">
              A rolling read on recent WinGo results. Every signal below is derived from published
              draw history, then refreshed as new results arrive.
            </p>
          </div>
          <div className="intro-meta">
            <span>Source: public WinGo draw feed</span>
            <a className="source-link" href="https://draw.ar-lottery01.com/" target="_blank" rel="noreferrer">
              View source ↗
            </a>
          </div>
        </section>

        <section className="period-bar" aria-label="Draw period selection">
          <span className="period-label">Select draw interval</span>
          <div className="period-tabs" role="tablist" aria-label="WinGo draw intervals">
            {[
              { ...period, key: "30s", label: "30 SEC", code: "WinGo_30S", seconds: 30 },
              { key: "1m", label: "1 MIN", code: "WinGo_1M", seconds: 60 },
              { key: "3m", label: "3 MIN", code: "WinGo_3M", seconds: 180 },
              { key: "5m", label: "5 MIN", code: "WinGo_5M", seconds: 300 },
            ].map((item) => {
              const selected = item.key === period.key;
              const target = getWingoPeriod(item.key);
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className="period-tab"
                  onClick={() => selectPeriod(target)}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </section>

        <section className="overview-grid" aria-label="Current draw status">
          <div className="panel round-panel">
            <div className="section-heading">
              <div className="section-title-wrap">
                <Clock3 className="section-icon" size={16} aria-hidden="true" />
                <h2 className="section-title">Current round</h2>
              </div>
              <span className="micro-label">{period.label} interval</span>
            </div>
            <div className="round-line">
              <div>
                <span className="round-kicker">Round in progress</span>
                <strong className="round-issue">{data.currentIssue ?? "Awaiting live round"}</strong>
              </div>
              <div className="countdown-box" aria-live="off">
                <strong className="countdown">{remaining === null ? "—:—" : formatCountdown(remaining)}</strong>
                <span className="countdown-caption">time remaining</span>
              </div>
            </div>
            <hr className="round-divider" />
            <div className="round-foot">
              <span>Most recent result</span>
              {newestDraw ? (
                <strong>
                  #{newestDraw.issueNumber} · {newestDraw.number} {getWingoColor(newestDraw)}
                </strong>
              ) : (
                <strong>Not available</strong>
              )}
            </div>
          </div>

          <div className="panel update-panel">
            <div className={`feed-status${data.ok ? "" : " is-error"}`}>
              <Radio size={15} aria-hidden="true" />
              {data.ok ? "Connected to public results" : "Waiting for the feed"}
            </div>
            <div className="update-main">
              <span className="micro-label">Last successful check · UTC</span>
              <strong className="update-time">{updateTime}</strong>
            </div>
            <button
              type="button"
              className="refresh-button"
              onClick={() => void refetch()}
              disabled={isFetching}
              aria-label="Refresh current period"
            >
              <RefreshCw size={14} className={isFetching ? "animate-spin" : undefined} aria-hidden="true" />
              {isFetching ? "Refreshing" : "Refresh now"}
            </button>
          </div>
        </section>

        {!data.ok && data.message && (
          <div className="notice" role="status">
            <Info size={15} aria-hidden="true" />
            <span>{data.message}</span>
          </div>
        )}

        <section className="signals-section" aria-labelledby="signals-heading">
          <div className="section-heading section-heading-main">
            <div>
              <div className="section-title-wrap">
                <Waves className="section-icon" size={17} aria-hidden="true" />
                <h2 className="section-title" id="signals-heading">Trend readout</h2>
              </div>
              <p className="section-subtitle">
                Recency-weighted lean from {analysis.sampleSize} published results
              </p>
            </div>
            <span className="micro-label">Auto-refreshes every 12 sec</span>
          </div>

          <div className="signal-grid">
            <SignalCard title="Big / Small" signal={analysis.bigSmall} tone="green" />
            <SignalCard
              title="Primary color"
              signal={analysis.color}
              tone={analysis.color.value === "Red" ? "red" : "green"}
            />
            <SignalCard title="Number" signal={analysis.number} tone="violet" />
          </div>
        </section>

        <section className="analysis-grid" aria-label="History breakdown">
          <div className="panel chart-panel">
            <div className="section-heading chart-heading">
              <div>
                <h2 className="section-title">Number frequency</h2>
                <p className="section-subtitle">Observed in the latest {analysis.sampleSize} results</p>
              </div>
              <div className="legend" aria-label="Color legend">
                <span className="legend-item"><span className="legend-dot" /> Green</span>
                <span className="legend-item"><span className="legend-dot dot-red" /> Red</span>
              </div>
            </div>
            <NumberFrequency signal={analysis.number} />
            <div className="chart-summary">
              <span>Color key follows the draw feed’s primary color.</span>
              <strong>{analysis.sampleSize} draws</strong>
            </div>
          </div>

          <div className="panel history-panel">
            <div className="table-title-row">
              <div>
                <h2 className="section-title">Published draw history</h2>
                <p className="section-subtitle">Most recent first · {period.label}</p>
              </div>
              <span className="micro-label">{data.draws.length} results</span>
            </div>
            <div className="history-table-wrap">
              <table className="history-table">
                <thead>
                  <tr>
                    <th scope="col">Period</th>
                    <th scope="col">No.</th>
                    <th scope="col">Color</th>
                    <th scope="col">Size</th>
                  </tr>
                </thead>
                <tbody>
                  {data.draws.map((draw) => <HistoryRow key={draw.issueNumber} draw={draw} />)}
                  {data.draws.length === 0 && (
                    <tr><td className="empty-row" colSpan={4}>No published results available yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <footer className="disclaimer">
          <strong>Read this as a trend tool, not a promise.</strong> Estimates summarize historical
          frequencies with more weight on recent results. Past outcomes do not determine future
          draws, and this display does not calculate guaranteed odds.
        </footer>
      </div>
    </main>
  );
}

function formatCountdown(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

function getSignalClass(value: string | null): string {
  if (value === "Red") return "tone-red";
  if (value === "Green") return "tone-green";
  if (value === "Violet") return "tone-violet";
  return "";
}

function SignalCard({
  title,
  signal,
  tone,
}: {
  title: string;
  signal: TrendSignal;
  tone: "green" | "red" | "violet";
}) {
  const selected = signal.breakdown.find((bucket) => bucket.value === signal.value);
  const share = Math.round(signal.weightedShare * 100);

  return (
    <article className={`panel signal-card signal-${tone}`}>
      <div className="signal-title-row">
        <span className="signal-name">{title}</span>
        <span className="signal-tag">History lean</span>
      </div>
      <div className="signal-value-row">
        <strong className={`signal-value ${getSignalClass(signal.value)}${signal.value === null ? " signal-empty" : ""}`}>
          {signal.value ?? "No read yet"}
        </strong>
        <span className="signal-share">{signal.value === null ? "—" : `${share}%`}</span>
      </div>
      <div className="signal-stats">
        <span>Observed <strong>{selected?.observations ?? 0} / {signal.sampleSize}</strong></span>
        <span>Historic share <strong>{Math.round((selected?.share ?? 0) * 100)}%</strong></span>
      </div>
      <div
        className="signal-meter"
        role="meter"
        aria-label={`${title} recency-weighted historical share`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={share}
      >
        <span className="signal-meter-fill" style={{ width: `${share}%` }} />
      </div>
    </article>
  );
}

function NumberFrequency({ signal }: { signal: TrendSignal }) {
  const highestCount = Math.max(1, ...signal.breakdown.map((bucket) => bucket.observations));

  return (
    <div className="number-chart" role="img" aria-label="Observed draw frequency for numbers zero to nine">
      {signal.breakdown.map((bucket) => {
        const green = Number(bucket.value) % 2 === 1 || bucket.value === "5";
        const barHeight = (bucket.observations / highestCount) * 100;
        return (
          <div className="frequency-column" key={bucket.value}>
            <span className="frequency-count">{bucket.observations}</span>
            <span className="frequency-track">
              <span
                className="frequency-bar"
                style={{
                  height: `${barHeight}%`,
                  background: green
                    ? "linear-gradient(180deg, var(--signal-green), color-mix(in oklab, var(--signal-green) 45%, transparent))"
                    : "linear-gradient(180deg, var(--signal-red), color-mix(in oklab, var(--signal-red) 45%, transparent))",
                }}
              />
            </span>
            <span className="frequency-label">{bucket.value}</span>
          </div>
        );
      })}
    </div>
  );
}

function HistoryRow({ draw }: { draw: WingoDraw }) {
  const color = getWingoColor(draw);
  const violet = draw.color.toLowerCase().includes("violet");
  const colorName = violet ? `${color} + violet` : color;
  const size = draw.number >= 5 ? "Big" : "Small";

  return (
    <tr>
      <td className="period-cell">{draw.issueNumber}</td>
      <td><span className={`number-pill ${color === "Red" ? "tone-red" : ""}`}>{draw.number}</span></td>
      <td><span className={`result-color ${violet ? "tone-violet" : color === "Red" ? "tone-red" : ""}`}>{colorName}</span></td>
      <td><span className="size-chip">{size}</span></td>
    </tr>
  );
}
