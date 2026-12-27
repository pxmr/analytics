import { memo, useEffect, useState, type ReactNode } from "react";
import { Users } from "lucide-react";
import { CardHeader } from "./CardHeader";
import {
  api,
  fmt,
  type AudienceSessions,
  type Filter,
  type IncludeOp,
} from "./api";
import { CountryIcon, DeviceIcon, deviceLabel } from "./brands";
import { BrowserIcon } from "./browsers";
import { browserLabel } from "./browser-data";
import { countryLabel } from "./countries";
import { OsIcon } from "./os";
import { osLabel } from "./os-data";
import { ReferrerIcon } from "./referrers";
import { SignatureBadge } from "./SignatureBadge";
import { VirtualList } from "./VirtualList";

const ROW_HEIGHT = 30;

const GRID_COLS =
  "grid-cols-[18px_88px_88px_minmax(110px,1.1fr)_minmax(88px,1fr)_minmax(72px,0.9fr)_minmax(72px,0.85fr)_minmax(130px,1.35fr)_minmax(96px,1fr)]";

const FULL_TS_FORMAT = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZoneName: "short",
});
const DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "long",
});
const DATE_YEAR_FORMAT = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "long",
  year: "numeric",
});
const fullTsCache = new Map<number, string>();
function formatFullTs(ms: number) {
  let value = fullTsCache.get(ms);
  if (value === undefined) {
    value = FULL_TS_FORMAT.format(ms);
    if (fullTsCache.size >= 4096) fullTsCache.clear();
    fullTsCache.set(ms, value);
  }
  return value;
}

function formatSeen(ms: number) {
  const diff = Date.now() - ms;
  if (diff >= 0 && diff < 60_000) return "just now";
  if (diff >= 0 && diff < 3_600_000) {
    const minutes = Math.floor(diff / 60_000);
    return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;
  }
  if (diff >= 0 && diff < 86_400_000) {
    const hours = Math.floor(diff / 3_600_000);
    return `about ${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  }
  if (diff >= 0 && diff < 7 * 86_400_000) {
    const days = Math.floor(diff / 86_400_000);
    return `${days} ${days === 1 ? "day" : "days"} ago`;
  }
  const date = new Date(ms);
  return (date.getFullYear() === new Date().getFullYear()
    ? DATE_FORMAT
    : DATE_YEAR_FORMAT
  ).format(date);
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

const SessionRow = memo(function SessionRow({
  session,
  filters,
  onSelect,
}: {
  session: AudienceSessions["sessions"][number];
  filters: Record<string, Filter>;
  onSelect: (dim: string, value: string) => void;
}) {
  const propClass = (dim: string, value: string) => {
    const current = filters[dim];
    const active = current?.values.includes(value) ?? false;
    const dimmed = !!current?.values.length && !active && !current?.not;
    return `flex h-full min-w-0 w-full items-center overflow-hidden text-left hover:bg-panel-2 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent ${
      dimmed ? "opacity-40" : ""
    }`;
  };
  return (
    <div
      className={`grid ${GRID_COLS} h-full items-center gap-x-2 border-b border-line/50 px-3 font-mono text-[13px] text-fg/80`}
    >
      <span className="flex h-full items-center justify-center">
        <SignatureBadge
          verdict={session.signature}
          fields={{
            device: session.device,
            browser: session.browser,
            os: session.os,
            screen: session.screen,
          }}
        />
      </span>
      <span className="flex h-full items-center justify-end gap-1 whitespace-nowrap">
        <span className="w-[3ch] text-right">{fmt(session.visits)}</span>
        <span className="w-[6ch] text-left">
          {session.visits === 1 ? "visit" : "visits"}
        </span>
      </span>
      <span className="flex h-full items-center justify-end gap-1 whitespace-nowrap">
        <span className="w-[3ch] text-right">{fmt(session.pageviews)}</span>
        <span className="w-[5ch] text-left">
          {session.pageviews === 1 ? "view" : "views"}
        </span>
      </span>
      <button
        type="button"
        title={`filter country: ${countryLabel(session.country)}`}
        onClick={() => onSelect("country", session.country ?? "??")}
        className={propClass("country", session.country ?? "??")}
      >
        <Meta
          icon={<CountryIcon code={session.country ?? "??"} size={14} />}
          label={countryLabel(session.country)}
        />
      </button>
      <button
        type="button"
        title={`filter browser: ${browserLabel(session.browser)}`}
        onClick={() => onSelect("browser", session.browser ?? "unknown")}
        className={propClass("browser", session.browser ?? "unknown")}
      >
        <Meta
          icon={<BrowserIcon value={session.browser} size={14} />}
          label={browserLabel(session.browser)}
        />
      </button>
      <button
        type="button"
        title={`filter os: ${osLabel(session.os)}`}
        onClick={() => onSelect("os", session.os ?? "unknown")}
        className={propClass("os", session.os ?? "unknown")}
      >
        <Meta icon={<OsIcon value={session.os} size={14} />} label={osLabel(session.os)} />
      </button>
      <button
        type="button"
        title={`filter device: ${deviceLabel(session.device)}`}
        onClick={() => onSelect("device", session.device ?? "unknown")}
        className={propClass("device", session.device ?? "unknown")}
      >
        <Meta
          icon={<DeviceIcon device={session.device ?? "unknown"} size={14} />}
          label={deviceLabel(session.device)}
        />
      </button>
      <button
        type="button"
        title={`filter referrer: ${session.latest_source}`}
        onClick={() => onSelect("referrer", session.latest_source)}
        className={propClass("referrer", session.latest_source)}
      >
        <Meta
          icon={<ReferrerIcon domain={session.latest_source} size={14} />}
          label={session.latest_source}
        />
      </button>
      <span
        className="flex h-full items-center justify-end whitespace-nowrap text-muted"
        title={formatFullTs(session.last_ts)}
      >
        {formatSeen(session.last_ts)}
      </span>
    </div>
  );
});

export const SessionsExplorer = memo(function SessionsExplorer({
  from,
  to,
  filters,
  op,
  onSelect,
}: {
  from: number;
  to: number;
  filters: Record<string, Filter>;
  op: IncludeOp;
  onSelect: (dim: string, value: string) => void;
}) {
  const [data, setData] = useState<AudienceSessions | null>(null);
  const [loading, setLoading] = useState(false);
  const filtersKey = JSON.stringify(filters);

  useEffect(() => {
    const ac = new AbortController();
    setLoading(true);
    api
      .audienceSessions(from, to, filters, op, "", "all", 0, ac.signal)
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
  }, [from, to, filtersKey, op]);

  const sessions = data?.sessions ?? [];
  const total = data?.total ?? 0;

  return (
    <div className="col-span-full flex h-[376px] flex-col">
      <CardHeader icon={Users} title="sessions" />
      <VirtualList
        items={sessions}
        rowHeight={ROW_HEIGHT}
        resetKey={`${from}:${to}:${filtersKey}:${op}`}
        className="min-h-0 flex-1 rounded border border-line bg-panel"
        getKey={(session) => session.session}
        empty={
          <p className="py-8 text-center font-mono text-[13px] text-muted">
            {loading ? "loading sessions…" : "no sessions"}
          </p>
        }
        renderItem={(session) => (
          <SessionRow session={session} filters={filters} onSelect={onSelect} />
        )}
      />
      <div className="flex shrink-0 items-center justify-between px-[13px] pt-1.5 font-mono text-[13px] text-muted">
        <span>
          {total ? `${fmt(total)} sessions` : "0 sessions"}
          {loading ? " · loading" : ""}
        </span>
      </div>
    </div>
  );
});
