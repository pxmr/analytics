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

const COLUMNS = (
  <colgroup>
    <col style={{ width: 120 }} />
    <col style={{ width: 60 }} />
    <col style={{ width: 60 }} />
    <col style={{ width: 150 }} />
    <col style={{ width: 130 }} />
    <col style={{ width: 110 }} />
    <col style={{ width: 120 }} />
    <col style={{ width: 140 }} />
    <col style={{ width: 170 }} />
    <col />
  </colgroup>
);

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
    <section className="col-span-full flex h-[352px] flex-col overflow-hidden rounded border border-line bg-panel">
      <div className="shrink-0 border-b border-line px-3 py-2">
        <h2 className="font-mono text-[12px] tracking-widest text-muted uppercase">
          sessions
          <span className="text-muted"> · {fmt(total)}</span>
        </h2>
      </div>
      <div className="min-h-0 flex-1 overflow-x-auto">
        <div className="flex h-full min-w-[1240px] flex-col">
          <table className="w-full table-fixed border-collapse font-mono text-[12px]">
            {COLUMNS}
            <thead className="shrink-0">
              <tr className="border-b border-line text-left text-muted">
                <th className="px-3 py-1.5 font-normal">last seen</th>
                <th className="px-2 py-1.5 text-right font-normal">visits</th>
                <th className="px-2 py-1.5 text-right font-normal">pages</th>
                <th className="px-2 py-1.5 font-normal">browser</th>
                <th className="px-2 py-1.5 font-normal">os</th>
                <th className="px-2 py-1.5 font-normal">device</th>
                <th className="px-2 py-1.5 font-normal">screen</th>
                <th className="px-2 py-1.5 font-normal">country</th>
                <th className="px-2 py-1.5 font-normal">language</th>
                <th className="px-2 py-1.5 font-normal">latest referrer</th>
              </tr>
            </thead>
          </table>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <table className="w-full table-fixed border-collapse font-mono text-[12px]">
              {COLUMNS}
              <tbody>
                {sessions.length === 0 && (
                  <tr>
                    <td colSpan={10} className="px-3 py-8 text-center text-muted">
                      {loading ? "loading sessions…" : "no sessions"}
                    </td>
                  </tr>
                )}
                {sessions.map((session) => (
                  <tr
                    key={session.session}
                    className="border-b border-line/50 text-fg/80 last:border-0 hover:bg-panel-2"
                  >
                    <td className="px-3 py-1.5 whitespace-nowrap text-muted">
                      {formatTs(session.last_ts)}
                    </td>
                    <td className="px-2 py-1.5 text-right">{fmt(session.visits)}</td>
                    <td className="px-2 py-1.5 text-right">{fmt(session.pageviews)}</td>
                    <td className="overflow-hidden px-2 py-1.5">
                      <Meta
                        icon={<BrowserIcon value={session.browser} size={14} />}
                        label={browserLabel(session.browser)}
                      />
                    </td>
                    <td className="overflow-hidden px-2 py-1.5">
                      <Meta
                        icon={<OsIcon value={session.os} size={14} />}
                        label={osLabel(session.os)}
                      />
                    </td>
                    <td className="overflow-hidden px-2 py-1.5">
                      <Meta
                        icon={<DeviceIcon device={session.device ?? "unknown"} size={14} />}
                        label={deviceLabel(session.device)}
                      />
                    </td>
                    <td className="overflow-hidden px-2 py-1.5">
                      <Meta
                        icon={<ScreenIcon value={session.screen ?? "unknown"} size={14} />}
                        label={screenLabel(session.screen)}
                      />
                    </td>
                    <td className="overflow-hidden px-2 py-1.5">
                      <Meta
                        icon={<CountryIcon code={session.country ?? "??"} size={14} />}
                        label={countryLabel(session.country)}
                      />
                    </td>
                    <td className="overflow-hidden px-2 py-1.5 whitespace-nowrap">
                      {languageLabel(session.language)}
                    </td>
                    <td className="overflow-hidden px-2 py-1.5 whitespace-nowrap">
                      <Meta
                        icon={<ReferrerIcon domain={session.latest_source} size={14} />}
                        label={session.latest_source}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <div className="flex shrink-0 items-center justify-between border-t border-line px-3 py-1.5 font-mono text-[12px] text-muted">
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
    </section>
  );
}
