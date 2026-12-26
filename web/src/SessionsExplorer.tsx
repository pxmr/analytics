import { useEffect, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  api,
  fmt,
  type AudienceSessions,
  type Filter,
  type IncludeOp,
} from "./api";
import { CountryIcon, DeviceIcon, ScreenIcon, deviceLabel, screenLabel } from "./brands";
import { BrowserIcon } from "./browsers";
import { browserLabel } from "./browser-data";
import { countryLabel } from "./countries";
import { languageLabel } from "./languages";
import { OsIcon } from "./os";
import { osLabel } from "./os-data";
import { ReferrerIcon } from "./referrers";

const LIMIT = 100;

const GRID_COLS =
  "grid-cols-[minmax(92px,1.05fr)_76px_76px_minmax(88px,1fr)_minmax(72px,0.9fr)_minmax(72px,0.85fr)_minmax(90px,1fr)_minmax(92px,1fr)_minmax(96px,1.05fr)_minmax(120px,1.35fr)]";

function formatFullTs(ms: number) {
  return new Date(ms).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "short",
  });
}

function formatSeen(ms: number) {
  const diff = Date.now() - ms;
  if (diff >= 0 && diff < 60_000) return "just now";
  if (diff >= 0 && diff < 3_600_000) return `${Math.floor(diff / 60_000)} min ago`;
  if (diff >= 0 && diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} h ago`;
  if (diff >= 0 && diff < 7 * 86_400_000) {
    const days = Math.floor(diff / 86_400_000);
    return `${days} ${days === 1 ? "day" : "days"} ago`;
  }
  const date = new Date(ms);
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
  });
}

function Meta({
  icon,
  label,
  title,
}: {
  icon: ReactNode;
  label: string;
  title?: string;
}) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 whitespace-nowrap" title={title ?? label}>
      <span className="flex h-4 w-4 shrink-0 items-center justify-center">{icon}</span>
      <span className="truncate">{label}</span>
    </span>
  );
}

export function SessionsExplorer({
  from,
  to,
  filters,
  op,
}: {
  from: number;
  to: number;
  filters: Record<string, Filter>;
  op: IncludeOp;
}) {
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<AudienceSessions | null>(null);
  const [loading, setLoading] = useState(false);
  const filtersKey = JSON.stringify(filters);

  useEffect(() => {
    setOffset(0);
  }, [from, to, filtersKey, op]);

  useEffect(() => {
    const ac = new AbortController();
    setLoading(true);
    api
      .audienceSessions(from, to, filters, op, "", LIMIT, offset, ac.signal)
      .then((result) => {
        if (!ac.signal.aborted) {
          setData(result);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!ac.signal.aborted) setLoading(false);
      });
    return () => ac.abort();
    // filters is serialised through filtersKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, filtersKey, op, offset]);

  const sessions = data?.sessions ?? [];
  const total = data?.total ?? 0;
  const start = total && sessions.length ? offset + 1 : 0;
  const end = total ? Math.min(offset + sessions.length, total) : 0;

  return (
    <div className="col-span-full flex h-[352px] flex-col">
      <div className="shrink-0 px-[13px] pb-1">
        <h2 className="font-mono text-[12px] tracking-widest text-muted uppercase">
          sessions
          <span className="text-muted"> · {fmt(total)}</span>
        </h2>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto rounded border border-line bg-panel">
        {sessions.length === 0 && (
          <p className="py-8 text-center font-mono text-[12px] text-muted">
            {loading ? "loading sessions…" : "no sessions"}
          </p>
        )}
        {sessions.map((session) => (
          <div
            key={session.session}
            className={`grid ${GRID_COLS} items-center gap-x-2 border-b border-line/50 px-3 py-1.5 font-mono text-[12px] text-fg/80 last:border-0 hover:bg-panel-2`}
          >
            <span
              className="whitespace-nowrap text-muted"
              title={formatFullTs(session.last_ts)}
            >
              {formatSeen(session.last_ts)}
            </span>
            <span className="text-right whitespace-nowrap">
              {fmt(session.visits)} {session.visits === 1 ? "visit" : "visits"}
            </span>
            <span className="text-right whitespace-nowrap">
              {fmt(session.pageviews)} {session.pageviews === 1 ? "page" : "pages"}
            </span>
            <span className="overflow-hidden">
              <Meta
                icon={<BrowserIcon value={session.browser} size={14} />}
                label={browserLabel(session.browser)}
              />
            </span>
            <span className="overflow-hidden">
              <Meta
                icon={<OsIcon value={session.os} size={14} />}
                label={osLabel(session.os)}
              />
            </span>
            <span className="overflow-hidden">
              <Meta
                icon={<DeviceIcon device={session.device ?? "unknown"} size={14} />}
                label={deviceLabel(session.device)}
              />
            </span>
            <span className="overflow-hidden">
              <Meta
                icon={<ScreenIcon value={session.screen ?? "unknown"} size={14} />}
                label={screenLabel(session.screen)}
              />
            </span>
            <span className="overflow-hidden">
              <Meta
                icon={<CountryIcon code={session.country ?? "??"} size={14} />}
                label={countryLabel(session.country)}
              />
            </span>
            <span className="overflow-hidden whitespace-nowrap">
              {languageLabel(session.language)}
            </span>
            <span className="overflow-hidden">
              <Meta
                icon={<ReferrerIcon domain={session.latest_source} size={14} />}
                label={session.latest_source}
              />
            </span>
          </div>
        ))}
      </div>
      <div className="flex shrink-0 items-center justify-between px-[13px] pt-1.5 font-mono text-[12px] text-muted">
        <span>
          {total ? `${fmt(start)}–${fmt(end)} of ${fmt(total)}` : "0 sessions"}
          {loading ? " · loading" : ""}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="previous page"
            aria-label="previous page"
            disabled={offset === 0}
            onClick={() => setOffset((v) => Math.max(0, v - LIMIT))}
            className="rounded p-0.5 hover:text-fg disabled:opacity-30 disabled:hover:text-muted"
          >
            <ChevronLeft size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <button
            type="button"
            title="next page"
            aria-label="next page"
            disabled={offset + LIMIT >= total}
            onClick={() => setOffset((v) => v + LIMIT)}
            className="rounded p-0.5 hover:text-fg disabled:opacity-30 disabled:hover:text-muted"
          >
            <ChevronRight size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
