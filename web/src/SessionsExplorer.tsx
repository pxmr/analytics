import { useEffect, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Languages } from "lucide-react";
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

const LIMIT = 25;

function formatTs(ms: number) {
  return new Date(ms).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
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
    <span className="inline-flex items-center gap-1" title={title ?? label}>
      <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">{icon}</span>
      <span>{label}</span>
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
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<AudienceSessions | null>(null);
  const [loading, setLoading] = useState(false);
  const filtersKey = JSON.stringify(filters);

  useEffect(() => {
    const timer = setTimeout(() => {
      setTerm(search.trim());
      setOffset(0);
    }, 200);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setOffset(0);
  }, [from, to, filtersKey, op]);

  useEffect(() => {
    const ac = new AbortController();
    setLoading(true);
    api
      .audienceSessions(from, to, filters, op, term, LIMIT, offset, ac.signal)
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
  }, [from, to, filtersKey, op, term, offset]);

  const sessions = data?.sessions ?? [];
  const total = data?.total ?? 0;
  const start = total && sessions.length ? offset + 1 : 0;
  const end = total ? Math.min(offset + sessions.length, total) : 0;

  return (
    <section className="rounded border border-line bg-panel">
      <div className="flex items-baseline justify-between border-b border-line px-3 py-2">
        <h2 className="font-mono text-[12px] tracking-widest text-muted uppercase">
          sessions
          <span className="text-faint"> · {fmt(total)}</span>
        </h2>
      </div>
      <div className="px-3 pt-2 pb-1">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="filter sessions"
          className="w-full rounded border border-line bg-ink px-2 py-1 font-mono text-[11px] text-fg placeholder:text-faint focus:border-line-2 focus:outline-none"
        />
      </div>
      <div className="h-[230px] overflow-y-auto px-3">
        {sessions.length === 0 && (
          <p className="py-6 text-center font-mono text-[12px] text-faint">
            {loading ? "loading sessions…" : "no sessions"}
          </p>
        )}
        {sessions.map((session) => (
          <div key={session.session} className="border-b border-line/50 py-1.5 last:border-0">
            <div
              className="truncate font-mono text-[11px] text-fg/90 select-all"
              title={session.session}
            >
              {session.session}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] text-faint">
              <span>{formatTs(session.last_ts)}</span>
              <span>
                {fmt(session.visits)} {session.visits === 1 ? "visit" : "visits"}
              </span>
              <span>
                {fmt(session.pageviews)} {session.pageviews === 1 ? "page" : "pages"}
              </span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] text-faint">
              <Meta
                icon={<DeviceIcon device={session.device ?? "unknown"} size={12} />}
                label={deviceLabel(session.device)}
              />
              <Meta
                icon={<BrowserIcon value={session.browser} size={12} />}
                label={browserLabel(session.browser)}
              />
              <Meta
                icon={<OsIcon value={session.os} size={12} />}
                label={osLabel(session.os)}
              />
              <Meta
                icon={<CountryIcon code={session.country ?? "??"} size={12} />}
                label={countryLabel(session.country)}
              />
              <Meta
                icon={<ScreenIcon value={session.screen ?? "unknown"} size={12} />}
                label={screenLabel(session.screen)}
              />
              <Meta
                icon={<Languages size={12} strokeWidth={1.75} aria-hidden="true" />}
                label={languageLabel(session.language)}
              />
            </div>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between border-t border-line px-3 py-1.5 font-mono text-[10px] text-faint">
        <span>
          {total ? `${fmt(start)}–${fmt(end)} of ${fmt(total)}` : "0 sessions"}
          {loading ? " · loading" : ""}
        </span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            title="previous page"
            aria-label="previous page"
            disabled={offset === 0}
            onClick={() => setOffset((v) => Math.max(0, v - LIMIT))}
            className="rounded p-0.5 hover:text-fg disabled:opacity-30 disabled:hover:text-faint"
          >
            <ChevronLeft size={13} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <button
            type="button"
            title="next page"
            aria-label="next page"
            disabled={offset + LIMIT >= total}
            onClick={() => setOffset((v) => v + LIMIT)}
            className="rounded p-0.5 hover:text-fg disabled:opacity-30 disabled:hover:text-faint"
          >
            <ChevronRight size={13} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
}
