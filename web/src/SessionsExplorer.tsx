import { useEffect, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Copy } from "lucide-react";
import {
  api,
  fmt,
  type AudienceSessions,
  type Filter,
  type IncludeOp,
  type SessionDetail,
} from "./api";
import { deviceLabel, screenLabel } from "./brands";
import { browserLabel } from "./browser-data";
import { countryLabel } from "./countries";
import { languageLabel } from "./languages";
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
  const [expanded, setExpanded] = useState<string | null>(null);
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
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
    setExpanded(null);
    setDetail(null);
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

  useEffect(() => {
    if (!expanded) {
      setDetail(null);
      return;
    }
    const ac = new AbortController();
    setDetailLoading(true);
    api
      .audienceSession(from, to, filters, op, expanded, ac.signal)
      .then((result) => {
        if (!ac.signal.aborted) {
          setDetail(result);
          setDetailLoading(false);
        }
      })
      .catch(() => {
        if (!ac.signal.aborted) {
          setDetail(null);
          setDetailLoading(false);
        }
      });
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded, from, to, filtersKey, op]);

  const toggle = (session: string) =>
    setExpanded((current) => (current === session ? null : session));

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
        {expanded && (
          <button
            type="button"
            onClick={() => setExpanded(null)}
            className="flex items-center gap-1 rounded px-1 py-0.5 font-mono text-[12px] text-faint transition-colors hover:text-fg"
          >
            <ChevronLeft size={12} strokeWidth={1.75} aria-hidden="true" />
            back
          </button>
        )}
      </div>
      {expanded ? (
        <div className="h-[285px] overflow-y-auto px-3 py-2">
          <SessionDetailView
            session={expanded}
            detail={detailLoading ? null : detail}
            loading={detailLoading}
          />
        </div>
      ) : (
        <>
          <div className="px-3 pt-2 pb-1">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="filter sessions"
              className="w-full rounded border border-line bg-ink px-2 py-1 font-mono text-[11px] text-fg placeholder:text-faint focus:border-line-2 focus:outline-none"
            />
          </div>
          <div className="px-3">
            <div className="grid grid-cols-[minmax(0,1fr)_88px_30px_30px] items-center gap-x-2 border-b border-line pb-1 font-mono text-[10px] tracking-widest text-faint uppercase">
              <span>session</span>
              <span className="text-right">last seen</span>
              <span className="text-right">visits</span>
              <span className="text-right">pages</span>
            </div>
            <div className="h-[200px] overflow-y-auto">
              {sessions.length === 0 && (
                <p className="py-6 text-center font-mono text-[12px] text-faint">
                  {loading ? "loading sessions…" : "no sessions"}
                </p>
              )}
              {sessions.map((session) => (
                <button
                  key={session.session}
                  type="button"
                  onClick={() => toggle(session.session)}
                  title={`${session.session} · last seen ${formatTs(session.last_ts)}`}
                  className="grid w-full grid-cols-[minmax(0,1fr)_88px_30px_30px] items-center gap-x-2 border-b border-line/50 py-[5px] text-left font-mono text-[11px] last:border-0 hover:bg-panel-2 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                >
                  <span className="min-w-0 truncate text-fg/90">{session.session}</span>
                  <span className="text-right text-[10px] whitespace-nowrap text-faint">
                    {formatTs(session.last_ts)}
                  </span>
                  <span className="text-right text-fg/80">{fmt(session.visits)}</span>
                  <span className="text-right text-fg/80">{fmt(session.pageviews)}</span>
                </button>
              ))}
            </div>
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
        </>
      )}
    </section>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type="button"
      title={copied ? "copied" : "copy session id"}
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => setCopied(true));
      }}
      className="rounded p-0.5 text-faint hover:text-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
    >
      {copied ? (
        <Check size={12} strokeWidth={1.75} aria-hidden="true" />
      ) : (
        <Copy size={12} strokeWidth={1.75} aria-hidden="true" />
      )}
    </button>
  );
}

function SessionDetailView({
  session,
  detail,
  loading,
}: {
  session: string;
  detail: SessionDetail | null;
  loading: boolean;
}) {
  if (loading) {
    return <p className="font-mono text-[11px] text-faint">loading session…</p>;
  }
  if (!detail) {
    return <p className="font-mono text-[11px] text-faint">could not load session</p>;
  }
  const attrs = detail.attributes;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px]">
        <span className="flex items-center gap-1 text-fg/90">
          {session}
          <CopyButton text={session} />
        </span>
        {attrs && (
          <span className="text-faint">
            {[
              attrs.device ? deviceLabel(attrs.device) : "unknown device",
              attrs.browser ? browserLabel(attrs.browser) : "unknown browser",
              attrs.os ? osLabel(attrs.os) : "unknown os",
              attrs.screen ? screenLabel(attrs.screen) : "unknown screen",
              attrs.language ? languageLabel(attrs.language) : "unknown language",
              attrs.country ? countryLabel(attrs.country) : "unknown country",
              attrs.region,
              attrs.city,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
      </div>
      <div className="mt-2 space-y-2">
        {detail.visits.length === 0 && (
          <p className="font-mono text-[11px] text-faint">no visits in this view</p>
        )}
        {detail.visits.map((visit, vi) => (
          <div key={`${visit.visit_id}:${vi}`} className="rounded border border-line bg-panel p-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px]">
              <span className="font-normal text-fg/90">{visit.source}</span>
              <span className="text-faint">
                {formatTs(visit.start_ts)}
                {visit.end_ts !== visit.start_ts ? ` – ${formatTs(visit.end_ts)}` : ""}
              </span>
              <span className="text-faint">
                {visit.steps.length} {visit.steps.length === 1 ? "page" : "pages"}
              </span>
              <span className="text-faint">visit {visit.visit_id.slice(0, 8)}</span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-1 gap-y-1 font-mono text-[11px]">
              {visit.steps.map((step, si) => (
                <span key={`${step.ts_ms}:${si}`} className="flex items-center gap-1">
                  {si > 0 && (
                    <ChevronRight
                      size={12}
                      strokeWidth={1.75}
                      className="shrink-0 text-faint"
                      aria-hidden="true"
                    />
                  )}
                  <span
                    className="text-fg/90"
                    title={`${formatTs(step.ts_ms)}${step.title ? ` · ${step.title}` : ""}`}
                  >
                    {step.path || "(unknown)"}
                  </span>
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
