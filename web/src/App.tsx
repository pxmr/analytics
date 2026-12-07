import { useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  colorOf,
  fmt,
  pct,
  type Filters,
  type Group,
  type Meta,
  type Mode,
  type Overview,
  type RequestRow,
  type SeriesData,
} from "./api";
import { Audience } from "./Audience";
import { Chart } from "./Chart";
import { Requests } from "./Requests";

const PRESETS = [
  { id: "24h", label: "24h", ms: 24 * 3600e3 },
  { id: "7d", label: "7d", ms: 7 * 86400e3 },
  { id: "30d", label: "30d", ms: 30 * 86400e3 },
] as const;

type Preset = (typeof PRESETS)[number]["id"] | "all" | "custom";

const day = (ms: number) =>
  new Date(ms).toLocaleDateString("en-GB", { day: "2-digit", month: "short" });

export default function App() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [source, setSource] = useState<"audience" | "requests">("audience");
  const [preset, setPreset] = useState<Preset>("7d");
  const [range, setRange] = useState({ from: Date.now() - 7 * 86400e3, to: Date.now() });
  const [overview, setOverview] = useState<Overview | null>(null);
  const [series, setSeries] = useState<SeriesData | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [scope, setScope] = useState<string>("all");
  const [group, setGroup] = useState<Group>("client");
  const [mode, setMode] = useState<Mode>("count");
  const [filters, setFilters] = useState<Filters>({});
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const base = useRef<{ from: number; to: number; preset: Preset } | null>(null);

  const filterKey = JSON.stringify(filters);

  useEffect(() => {
    const ac = new AbortController();
    api.meta(ac.signal).then(setMeta).catch(() => {});
    return () => ac.abort();
  }, []);

  useEffect(() => {
    const ac = new AbortController();
    setBusy(true);
    Promise.all([
      api.overview(range.from, range.to, scope, filters, ac.signal),
      api.series(range.from, range.to, group, scope, filters, ac.signal),
    ])
      .then(([o, s]) => {
        setOverview(o);
        setSeries(s);
        setError(null);
        setBusy(false);
      })
      .catch((e) => e.name !== "AbortError" && (setError(String(e)), setBusy(false)));
    return () => ac.abort();
    // filters is serialised: the object identity changes on every edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, group, scope, filterKey]);

  useEffect(() => {
    const ac = new AbortController();
    api
      .requests(range.from, range.to, scope, filters, 50, ac.signal)
      .then((r) => setRequests(r.rows))
      .catch(() => {});
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, scope, filterKey]);

  const toggleFilter = (dim: string, value: string) =>
    setFilters((prev) => {
      const next: Filters = { ...prev };
      const values = new Set(next[dim] ?? []);
      values.has(value) ? values.delete(value) : values.add(value);
      if (values.size === 0) delete next[dim];
      else next[dim] = [...values];
      return next;
    });

  const clearFilters = () => setFilters({});

  const apply = (id: (typeof PRESETS)[number]["id"]) => {
    const p = PRESETS.find((x) => x.id === id)!;
    const to = Date.now();
    base.current = null;
    setPreset(id);
    setRange({ from: to - p.ms, to });
  };

  const zoom = (from: number, to: number) => {
    if (!base.current) base.current = { ...range, preset };
    setPreset("custom");
    setRange({ from, to });
  };

  const reset = () => {
    if (base.current) {
      setRange({ from: base.current.from, to: base.current.to });
      setPreset(base.current.preset);
      base.current = null;
    }
  };

  const toggle = (name: string) =>
    setHidden((h) => {
      const next = new Set(h);
      next.has(name) ? next.delete(name) : next.add(name);
      return next;
    });

  const selectScope = (next: string) => {
    setScope(next);
    setGroup(next === "all" ? "client" : "platform");
    setHidden(new Set());
  };

  const total = overview?.totals.total ?? 0;
  const allTotal = (overview?.services ?? []).reduce((a, s) => a + s.count, 0);
  const bots = overview?.client.find((r) => r.key === "bot")?.count ?? 0;

  const windowLabel = useMemo(() => {
    if (preset !== "custom") return preset;
    return `${day(range.from)} → ${day(range.to)}`;
  }, [preset, range]);

  // The panel for the dimension already drawn as the chart would repeat it.
  const panels = [
    { key: "platform" as Group, title: "platform", rows: overview?.platform ?? [] },
    { key: "client" as Group, title: "client type", rows: overview?.client ?? [] },
    { key: "status" as Group, title: "status", rows: overview?.status ?? [] },
  ].filter((p) => p.key !== group);

  return (
    <div className="min-h-full">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-[1440px] items-center gap-6 px-5 py-3">
          <div className="flex items-baseline gap-3">
            <span className="text-[15px] font-semibold tracking-tight">analytics</span>
            <span className="font-mono text-[12px] text-faint">read-only · caddy access logs</span>
          </div>

          <div className="ml-auto flex items-center gap-1">
            <div className="mr-2 flex rounded bg-panel-2 p-0.5">
              {(["audience", "requests"] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setSource(s)}
                  className={`rounded px-2 py-0.5 font-mono text-[12px] transition-colors ${
                    source === s ? "bg-line-2 text-fg" : "text-muted hover:text-fg"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
            {PRESETS.map((p) => (
              <button
                key={p.id}
                onClick={() => apply(p.id)}
                className={`rounded px-2.5 py-1 font-mono text-[12px] transition-colors ${
                  preset === p.id
                    ? "bg-panel-2 text-fg"
                    : "text-muted hover:bg-panel-2 hover:text-fg"
                }`}
              >
                {p.label}
              </button>
            ))}
            {meta && (
              <button
                onClick={() => {
                  base.current = null;
                  setPreset("all");
                  setRange({ from: meta.range.min, to: meta.range.max });
                }}
                className={`rounded px-2.5 py-1 font-mono text-[12px] transition-colors ${
                  preset === "all"
                    ? "bg-panel-2 text-fg"
                    : "text-muted hover:bg-panel-2 hover:text-fg"
                }`}
              >
                all
              </button>
            )}
            {preset === "custom" && (
              <button
                onClick={reset}
                className="ml-1 rounded border border-line px-2.5 py-1 font-mono text-[12px] text-accent hover:bg-panel-2"
              >
                reset zoom
              </button>
            )}
          </div>
        </div>
      </header>

      {source === "audience" ? (
        <Audience from={range.from} to={range.to} onZoom={zoom} onReset={reset} />
      ) : (
      <main className="mx-auto max-w-[1440px] px-5 pb-16">
        {/* the query on screen, stated verbatim — and editable */}
        <div className="flex flex-wrap items-center gap-x-1.5 border-b border-line py-2 font-mono text-[12px] text-muted">
          <span className="text-faint">query</span>
          <div className="flex rounded bg-panel-2 p-0.5">
            {(["count", "share"] as Mode[]).map((m) => (
              <button
                key={m}
                onClick={() => setMode(m)}
                className={`rounded px-1.5 py-0.5 transition-colors ${
                  mode === m ? "bg-line-2 text-fg" : "text-muted hover:text-fg"
                }`}
              >
                {m === "share" ? "share %" : "count"}
              </button>
            ))}
          </div>
          <span>requests</span>
          <span className="text-faint">·</span>
          <span>scope: {scope}</span>
          <span className="text-faint">·</span>
          <label className="flex items-center gap-1">
            <span className="text-faint">by</span>
            <select
              value={group}
              onChange={(e) => {
                setGroup(e.target.value as Group);
                setHidden(new Set());
              }}
              className="cursor-pointer appearance-none rounded bg-panel-2 px-1.5 py-0.5 text-fg outline-none hover:bg-line-2"
            >
              <option value="client">client type</option>
              <option value="platform">platform</option>
              <option value="status">status</option>
            </select>
          </label>
          <span className="text-faint">·</span>
          {Object.entries(filters).flatMap(([dim, values]) =>
            values.map((v) => (
              <button
                key={`${dim}:${v}`}
                onClick={() => toggleFilter(dim, v)}
                title="remove filter"
                className="flex items-center gap-1 rounded bg-accent/15 px-1.5 py-0.5 text-accent hover:bg-accent/25"
              >
                {dim}={v === "??" ? "unknown" : v}
                <span className="text-accent/70">×</span>
              </button>
            )),
          )}
          {Object.keys(filters).length === 0 && <span className="text-faint">no filters</span>}
          {Object.keys(filters).length > 0 && (
            <button onClick={clearFilters} className="text-faint hover:text-fg">
              clear
            </button>
          )}
          <span className="text-faint">·</span>
          <span>{windowLabel}</span>
          <span className="text-faint">·</span>
          <span>{overview?.interval ?? "…"} buckets</span>
          {busy && <span className="ml-2 text-accent">computing…</span>}
        </div>

        {/* scope: which service, or the whole host */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-line py-2">
          <span className="mr-1 font-mono text-[12px] text-faint">scope</span>
          {[{ key: "all", count: allTotal }, ...(overview?.services ?? [])].map(
            (s) => (
              <button
                key={s.key}
                onClick={() => selectScope(s.key)}
                className={`flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[12px] transition-colors ${
                  scope === s.key
                    ? "border-line-2 bg-panel-2 text-fg"
                    : "border-transparent text-muted hover:bg-panel-2 hover:text-fg"
                }`}
              >
                {s.key}
                <span className="text-faint">{fmt(s.count)}</span>
              </button>
            ),
          )}
        </div>

        {error && (
          <div className="mt-4 rounded border border-red-900/60 bg-red-950/30 px-3 py-2 font-mono text-[12px] text-red-300">
            {error}
          </div>
        )}

        {/* totals */}
        <div
          className={`grid grid-cols-2 gap-px border-b border-line bg-line transition-opacity duration-150 md:grid-cols-4 ${
            busy && overview ? "opacity-50" : ""
          }`}
        >
          <Kpi label="requests" value={fmt(total)} />
          <Kpi label="visitors" value={fmt(overview?.totals.visitors ?? 0)} hint="distinct/day" />
          <Kpi label="unique ips" value={fmt(overview?.totals.ips ?? 0)} />
          <Kpi label="bots" value={pct(bots, total)} hint={fmt(bots) + " requests"} />
        </div>

        {/* legend */}
        <div className="flex flex-wrap items-center gap-1.5 py-3">
          {series?.series
            .map((s, i) => ({ s, i }))
            .filter(({ s }) => s.total > 0)
            .map(({ s, i }) => {
              const off = hidden.has(s.name);
              return (
                <button
                  key={s.name}
                  onClick={() => toggle(s.name)}
                  className={`group flex items-center gap-1.5 rounded border px-2 py-1 font-mono text-[12px] transition-colors ${
                    off
                      ? "border-line text-faint"
                      : "border-line-2 bg-panel-2 text-fg hover:border-line-2"
                  }`}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ background: off ? "#3a3a42" : colorOf(s.name, i) }}
                  />
                  {s.name}
                  <span className="text-faint">{fmt(s.total)}</span>
                </button>
              );
            })}
          {hidden.size > 0 && (
            <span className="font-mono text-[12px] text-accent">chart only</span>
          )}
          <span className="ml-auto font-mono text-[12px] text-faint">
            drag to zoom · double-click to reset
          </span>
        </div>

        <section className="rounded border border-line bg-panel px-2 pt-2 pb-1">
          <Chart data={series} hidden={hidden} mode={mode} onZoom={zoom} onReset={reset} />
        </section>

        <div
          className={`mt-4 grid gap-4 transition-opacity duration-150 md:grid-cols-2 ${
            panels.length === 3 ? "xl:grid-cols-4" : "xl:grid-cols-3"
          } ${busy && overview ? "opacity-50" : ""}`}
        >
          {panels.map((p) => (
            <Panel
              key={p.key}
              dim={p.key}
              title={p.title}
              rows={p.rows}
              total={total}
              filters={filters}
              onToggle={toggleFilter}
            />
          ))}
          <Panel
            dim="country"
            title="country"
            rows={overview?.country ?? []}
            total={total}
            filters={filters}
            onToggle={toggleFilter}
            empty={overview && !overview.hasGeo ? "no GeoIP database" : undefined}
            note={
              overview && !overview.hasGeo
                ? "country is not guessed — install GeoLite2 to fill this"
                : undefined
            }
          />
        </div>

        <div className="mt-4">
          <Panel
            dim="path"
            title="path"
            rows={overview?.paths ?? []}
            total={total}
            limit={24}
            filters={filters}
            onToggle={toggleFilter}
            wide
          />
        </div>

        <Requests rows={requests} total={total} />

        <footer className="mt-8 flex flex-wrap gap-x-6 gap-y-1 border-t border-line pt-3 font-mono text-[12px] text-faint">
          <span>
            data {meta ? `${day(meta.range.min)} → ${day(meta.range.max)}` : "…"}
          </span>
          <span>{meta?.services.length ?? 0} services</span>
          <span>every request, bots included</span>
          <span className="ml-auto">times in your local zone</span>
        </footer>
      </main>
      )}
    </div>
  );
}

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="bg-ink px-4 py-3">
      <div className="font-mono text-[12px] tracking-widest text-faint uppercase">{label}</div>
      <div className="mt-1 text-2xl font-medium tracking-tight">{value}</div>
      {hint && <div className="mt-0.5 font-mono text-[12px] text-faint">{hint}</div>}
    </div>
  );
}

function Panel({
  dim,
  title,
  rows,
  total,
  empty,
  note,
  limit = 10,
  wide,
  filters,
  onToggle,
}: {
  dim?: string;
  title: string;
  rows: { key: string; count: number }[];
  total: number;
  empty?: string;
  note?: string;
  limit?: number;
  wide?: boolean;
  filters?: Filters;
  onToggle?: (dim: string, value: string) => void;
}) {
  const shown = rows.slice(0, limit);
  const max = shown[0]?.count ?? 1;
  return (
    <section className="rounded border border-line bg-panel">
      <div className="flex items-baseline justify-between border-b border-line px-3 py-2">
        <h2 className="font-mono text-[12px] tracking-widest text-muted uppercase">{title}</h2>
        <span className="font-mono text-[12px] text-faint">{fmt(total)} req</span>
      </div>
      <div className={wide ? "grid gap-x-8 px-3 py-2 md:grid-cols-2" : "px-3 py-2"}>
        {shown.length === 0 && (
          <p className="py-6 text-center font-mono text-[12px] text-faint">{empty ?? "no data"}</p>
        )}
        {shown.map((r) => {
          const active = dim ? filters?.[dim]?.includes(r.key) : false;
          return (
            <button
              key={r.key}
              onClick={() => dim && onToggle?.(dim, r.key)}
              title={dim ? `filter ${dim}=${r.key}` : undefined}
              className={`group relative flex w-full items-center gap-2 py-[3px] text-left ${
                active ? "text-accent" : ""
              }`}
            >
              <div
                className={`absolute inset-y-[3px] left-0 rounded-sm ${
                  active ? "bg-accent/20" : "bg-line/60"
                }`}
                style={{ width: `${Math.max(1, (r.count / max) * 100)}%` }}
              />
              <span className="relative z-10 min-w-0 flex-1 truncate font-mono text-[12px] text-fg/90">
                {r.key === "??" ? "unknown" : r.key}
              </span>
              <span className="relative z-10 w-14 shrink-0 text-right font-mono text-[12px] text-fg/80">
                {fmt(r.count)}
              </span>
              <span className="relative z-10 w-10 shrink-0 text-right font-mono text-[12px] text-faint">
                {pct(r.count, total)}
              </span>
            </button>
          );
        })}
      </div>
      {note && (
        <div className="border-t border-line px-3 py-1.5 font-mono text-[12px] text-faint">{note}</div>
      )}
    </section>
  );
}
