import { Fragment, useEffect, useState } from "react";
import { Check, ChevronRight, Copy } from "lucide-react";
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
    <section className="mt-4 rounded border border-line bg-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
        <h2 className="font-mono text-[12px] tracking-widest text-muted uppercase">
          sessions
          <span className="text-faint"> · {fmt(total)}</span>
        </h2>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="filter sessions"
          className="w-56 rounded border border-line bg-ink px-2 py-1 font-mono text-[12px] text-fg placeholder:text-faint focus:border-line-2 focus:outline-none"
        />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1080px] border-collapse text-left font-mono text-[11px]">
          <thead>
            <tr className="border-b border-line text-[10px] tracking-widest text-faint uppercase">
              <th className="px-3 py-1.5 font-normal">session</th>
              <th className="px-2 py-1.5 font-normal">last seen</th>
              <th className="px-2 py-1.5 text-right font-normal">visits</th>
              <th className="px-2 py-1.5 text-right font-normal">pages</th>
              <th className="px-2 py-1.5 font-normal">source</th>
              <th className="px-2 py-1.5 font-normal">landing</th>
              <th className="px-2 py-1.5 font-normal">client</th>
              <th className="px-2 py-1.5 font-normal">country</th>
            </tr>
          </thead>
          <tbody>
            {sessions.length === 0 && (
              <tr>
                <td colSpan={8} className="px-3 py-8 text-center text-faint">
                  {loading ? "loading sessions…" : "no sessions"}
                </td>
              </tr>
            )}
            {sessions.map((session) => {
              const open = expanded === session.session;
              return (
                <Fragment key={session.session}>
                  <tr
                    className="cursor-pointer border-b border-line/50 hover:bg-panel-2"
                    onClick={() => toggle(session.session)}
                  >
                    <td className="px-3 py-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggle(session.session);
                        }}
                        className="flex items-center gap-1 text-fg/90 hover:text-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                      >
                        <ChevronRight
                          size={12}
                          strokeWidth={1.75}
                          className={`shrink-0 text-faint transition-transform ${open ? "rotate-90" : ""}`}
                          aria-hidden="true"
                        />
                        {session.session}
                      </button>
                    </td>
                    <td className="px-2 py-1.5 whitespace-nowrap text-faint">
                      {formatTs(session.last_ts)}
                    </td>
                    <td className="px-2 py-1.5 text-right text-fg/80">{fmt(session.visits)}</td>
                    <td className="px-2 py-1.5 text-right text-fg/80">
                      {fmt(session.pageviews)}
                    </td>
                    <td className="px-2 py-1.5 text-fg/80">{session.entry_source}</td>
                    <td
                      className="max-w-[180px] truncate px-2 py-1.5 text-fg/80"
                      title={session.landing}
                    >
                      {session.landing || "(unknown)"}
                    </td>
                    <td
                      className="max-w-[190px] truncate px-2 py-1.5 text-faint"
                      title={`${session.device ?? "unknown"} · ${session.browser ?? "unknown"} · ${session.os ?? "unknown"}`}
                    >
                      {session.device ? deviceLabel(session.device) : "unknown"} ·{" "}
                      {session.browser ? browserLabel(session.browser) : "unknown"} ·{" "}
                      {session.os ? osLabel(session.os) : "unknown"}
                    </td>
                    <td className="px-2 py-1.5 text-faint">
                      {session.country ? countryLabel(session.country) : "unknown"}
                    </td>
                  </tr>
                  {open && (
                    <tr className="border-b border-line/50">
                      <td colSpan={8} className="bg-ink/40 px-3 py-2">
                        <SessionDetailView
                          session={session.session}
                          detail={detailLoading ? null : detail}
                          loading={detailLoading}
                        />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between border-t border-line px-3 py-1.5 font-mono text-[11px] text-faint">
        <span>
          {total ? `${fmt(start)}–${fmt(end)} of ${fmt(total)}` : "0 sessions"}
          {loading ? " · loading" : ""}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={offset === 0}
            onClick={() => setOffset((v) => Math.max(0, v - LIMIT))}
            className="rounded px-1.5 py-0.5 hover:text-fg disabled:opacity-30 disabled:hover:text-faint"
          >
            prev
          </button>
          <button
            type="button"
            disabled={offset + LIMIT >= total}
            onClick={() => setOffset((v) => v + LIMIT)}
            className="rounded px-1.5 py-0.5 hover:text-fg disabled:opacity-30 disabled:hover:text-faint"
          >
            next
          </button>
        </div>
      </div>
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
      <div className="mt-2 max-h-[360px] space-y-2 overflow-y-auto">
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
