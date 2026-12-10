import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  api,
  colorOf,
  fmt,
  pct,
  type AudienceGroup,
  type AudienceOverview,
  type AudienceSeries,
  type CountRow,
  type Exclusions,
  type IncludeOp,
  type Inclusions,
} from "./api";
import {
  CountryIcon,
  DeviceIcon,
  ScreenIcon,
} from "./brands";
import { BrowserIcon } from "./browsers";
import { browserLabel } from "./browser-data";
import { OsIcon } from "./os";
import { osLabel } from "./os-data";
import { countryLabel } from "./countries";
import { ReferrerIcon } from "./referrers";
import { Chart } from "./Chart";

const GROUPS: { id: AudienceGroup; label: string }[] = [
  { id: "none", label: "views / sessions" },
  { id: "country", label: "country" },
  { id: "device", label: "device" },
  { id: "browser", label: "browser" },
  { id: "os", label: "os" },
  { id: "language", label: "language" },
  { id: "referrer", label: "referrer" },
  { id: "path", label: "page" },
  { id: "screen", label: "screen" },
  { id: "query", label: "query string" },
  { id: "city", label: "city" },
  { id: "region", label: "region" },
  { id: "referrer_path", label: "referrer path" },
  { id: "title", label: "page title" },
];

const filterSignature = (inc: Inclusions, exc: Exclusions, op: IncludeOp) => {
  const part = (map: Record<string, string[]>, join: string) =>
    Object.keys(map)
      .sort()
      .map((d) => `${d}${join}${[...map[d]].sort().join(",")}`)
      .join("|") || "-";
  return `i:${part(inc, "=")};op:${op};e:${part(exc, "!=")}`;
};

type Preset = "24h" | "7d" | "30d" | "all";

type Props = {
  from: number;
  to: number;
  preset: string;
  hasAll: boolean;
  onPreset: (id: Preset) => void;
  onZoom: (from: number, to: number) => void;
  onReset: () => void;
};

export function Audience({ from, to, preset, hasAll, onPreset, onZoom, onReset }: Props) {
  const [overview, setOverview] = useState<AudienceOverview | null>(null);
  const [series, setSeries] = useState<AudienceSeries | null>(null);
  const [excluded, setExcluded] = useState<Exclusions>({});
  const [included, setIncluded] = useState<Inclusions>({});
  const [op, setOp] = useState<IncludeOp>("and");
  const [sort, setSort] = useState<"global" | "filtered">("global");
  const [group, setGroup] = useState<AudienceGroup>("none");
  const [stacked, setStacked] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const legendRef = useRef<HTMLDivElement>(null);

  const excludedKey = JSON.stringify(excluded);
  const includedKey = JSON.stringify(included);

  useEffect(() => {
    const ac = new AbortController();
    Promise.all([
      api.audienceOverview(from, to, included, excluded, op, ac.signal),
      api.audienceSeries(from, to, group, included, excluded, op, ac.signal),
    ])
      .then(([o, s]) => {
        setOverview(o);
        setSeries(s);
      })
      .catch(() => {});
    return () => ac.abort();
    // excluded is serialised: its identity changes on every toggle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, group, excludedKey, includedKey, op]);

  /** Every clickable chip is an exclusion applied to the whole query. In the
   *  ungrouped view the chips are metrics, not values, so they do not toggle. */
  const toggle = (name: string) => {
    if (group === "none") return;
    setExcluded((prev) => {
      const next: Exclusions = { ...prev };
      const values = new Set(next[group] ?? []);
      values.has(name) ? values.delete(name) : values.add(name);
      if (values.size === 0) delete next[group];
      else next[group] = [...values];
      return next;
    });
  };

  const toggleInclude = (dim: string, value: string) =>
    setIncluded((prev) => {
      const next: Inclusions = { ...prev };
      const values = new Set(next[dim] ?? []);
      values.has(value) ? values.delete(value) : values.add(value);
      if (values.size === 0) delete next[dim];
      else next[dim] = [...values];
      return next;
    });

  const clearIncludes = () => setIncluded({});
  const hasIncludes = Object.keys(included).length > 0;

  /** Raw tokens stay the filter keys; the screen shows what they mean. */
  const displayValue = (dim: string, value: string) =>
    dim === "browser"
      ? browserLabel(value)
      : dim === "os"
        ? osLabel(value)
        : dim === "country"
          ? countryLabel(value)
          : value;

  const legend: { name: string; count: number; off: boolean }[] = (() => {
    if (!series) return [];
    if (group === "none") {
      return series.series.map((s) => ({ name: s.name, count: s.total, off: false }));
    }
    const cats = series.categories ?? series.series.map((s) => ({ key: s.name, count: s.total }));
    const listed = new Set(cats.map((c) => c.key));
    for (const name of excluded[group] ?? []) {
      if (!listed.has(name)) cats.push({ key: name, count: 0 });
    }
    return cats.map((c) => ({
      name: c.key,
      count: c.count,
      off: (excluded[group] ?? []).includes(c.key),
    }));
  })();

  // Colour by rank in the unfiltered category list, so excluding one value does
  // not repaint the others.
  const colours: Record<string, string> = {};
  if (series?.categories) {
    series.categories.forEach((c, i) => {
      colours[c.key] = colorOf(c.key, i);
    });
  }

  const enableAll = () =>
    setExcluded((prev) => {
      const next = { ...prev };
      delete next[group];
      return next;
    });

  const disableAll = () => {
    if (!series || group === "none") return;
    const names = (series.categories ?? series.series.map((s) => ({ key: s.name }))).map(
      (c) => c.key,
    );
    setExcluded((prev) => ({ ...prev, [group]: names }));
  };

  // One row by default; offer the rest only when the row actually overflows.
  useEffect(() => {
    const el = legendRef.current;
    if (!el || expanded) return;
    const check = () => setOverflowing(el.scrollWidth > el.clientWidth + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [expanded, legend.length]);

  // One colour per selected value, by its position in the selection, so two
  // values from the same dimension render as two distinct segments.
  const picks = Object.entries(included).flatMap(([, values]) => values);
  const matchColours: Record<string, string> = {};
  picks.forEach((value, i) => {
    matchColours[value] = colorOf(value, i);
  });
  // One pick keeps its own colour; several picks across dimensions form a
  // single intersection, drawn in accent (same-dimension picks use `parts`).
  const matchColour =
    picks.length === 1 ? matchColours[picks[0]] : picks.length > 1 ? "#7dd3fc" : undefined;
  // Never draw a segment against a response from an older filter state: the
  // unfiltered rows have matched === count, which would paint every bar.
  const fresh = overview?.filters === filterSignature(included, excluded, op);

  const t = overview?.totals;

  return (
    <main className="mx-auto max-w-[1440px] px-5 pb-16">
      <div className="flex flex-wrap items-center gap-x-1.5 border-b border-line py-2 font-mono text-[12px] text-muted">
        <div className="flex items-center gap-0.5">
          {/* time presets */}
          {(["24h", "7d", "30d"] as const).map((id) => (
            <button
              key={id}
              onClick={() => onPreset(id)}
              className={`rounded px-1.5 py-0.5 transition-colors ${
                preset === id ? "bg-panel-2 text-fg" : "text-muted hover:text-fg"
              }`}
            >
              {id}
            </button>
          ))}
          {hasAll && (
            <button
              onClick={() => onPreset("all")}
              className={`rounded px-1.5 py-0.5 transition-colors ${
                preset === "all" ? "bg-panel-2 text-fg" : "text-muted hover:text-fg"
              }`}
            >
              all
            </button>
          )}
          {preset === "custom" && (
            <button onClick={onReset} className="rounded border border-line px-1.5 py-0.5 text-accent">
              reset
            </button>
          )}
          {group !== "none" && (
            <span className="pl-2">
              <button
                onClick={() => setStacked((v) => !v)}
                className={`rounded px-2 py-0.5 transition-colors ${
                  stacked ? "bg-panel-2 text-fg" : "text-muted hover:text-fg"
                }`}
              >
                stacked
              </button>
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-px border-b border-line bg-line md:grid-cols-5">
        <Kpi label="pageviews" value={fmt(t?.views ?? 0)} />
        <Kpi label="sessions" value={fmt(t?.sessions ?? 0)} hint="distinct visitors" />
        <Kpi label="visits" value={fmt(t?.visits ?? 0)} hint="distinct visit ids" />
        <Kpi label="pages / session" value={(t?.pagesPerSession ?? 0).toFixed(2)} />
        <Kpi
          label="bounce"
          value={pct(t?.bounces ?? 0, t?.sessions ?? 0)}
          hint={fmt(t?.bounces ?? 0) + " single-page visits"}
        />
      </div>

      <div className="flex flex-wrap items-center gap-0.5 border-b border-line py-1.5">
        {GROUPS.map((g) => (
          <button
            key={g.id}
            onClick={() => setGroup(g.id)}
            className={`rounded px-2 py-0.5 font-mono text-[12px] whitespace-nowrap transition-colors ${
              group === g.id ? "bg-panel-2 text-fg" : "text-muted hover:text-fg"
            }`}
          >
            {g.label}
          </button>
        ))}
        {group !== "none" && series && (
          <div className="ml-auto flex items-center gap-0.5 pl-2">
            <button onClick={enableAll} className="rounded px-1.5 py-0.5 text-muted hover:text-fg">
              include all
            </button>
            <button onClick={disableAll} className="rounded px-1.5 py-0.5 text-muted hover:text-fg">
              exclude all
            </button>
          </div>
        )}
      </div>

      <section className="mt-2 rounded border border-line bg-panel px-2 pt-2">
        <Chart
          data={series}
          colours={colours}
          labelOf={
            group === "browser"
              ? browserLabel
              : group === "os"
                ? osLabel
                : group === "country"
                  ? countryLabel
                  : undefined
          }
          stacked={stacked && group !== "none"}
          onZoom={onZoom}
          onReset={onReset}
        />
        <div className="pb-1 pr-1 text-right font-mono text-[12px] text-faint">
          drag to zoom · double-click to reset
        </div>
      </section>

      <div className="py-2">
        <div
          ref={legendRef}
          className={`flex items-center gap-1.5 ${
            expanded ? "max-h-[104px] flex-wrap overflow-y-auto" : "flex-nowrap overflow-hidden"
          }`}
        >
        {legend.map(({ name, count, off }, i) =>
          group === "none" ? (
            <div
              key={name}
              className="flex shrink-0 items-center gap-1.5 rounded border border-line-2 bg-panel-2 px-2 py-1 font-mono text-[12px] text-fg"
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ background: colorOf(name, i) }}
              />
              {displayValue(group, name)}
              <span className="text-faint">{fmt(count)}</span>
            </div>
          ) : (
          <button
            key={name}
            onClick={() => toggle(name)}
            className={`flex shrink-0 items-center gap-1.5 rounded border px-2 py-1 font-mono text-[12px] transition-colors ${
              off ? "border-line text-faint" : "border-line-2 bg-panel-2 text-fg"
            }`}
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ background: off ? "#3a3a42" : colorOf(name, i) }}
            />
            {displayValue(group, name)}
            <span className="text-faint">{fmt(count)}</span>
          </button>
          ),
        )}
        </div>
        {(overflowing || expanded) && (
          <div className="mt-1 text-center">
            <button
              onClick={() => setExpanded((v) => !v)}
              className="rounded px-1.5 py-0.5 font-mono text-[12px] text-muted hover:text-fg"
            >
              {expanded ? "collapse" : "expand"}
            </button>
          </div>
        )}
      </div>

      {/* Always rendered: reserving the row means a selection never shifts the
          cards below it. */}
      <div className="mt-4 flex min-h-[26px] flex-wrap items-center gap-1 font-mono text-[12px]">
          {Object.entries(included).map(([dim, values], gi) => (
            <span key={dim} className="ml-1 flex items-center gap-1">
              {gi > 0 && (
                <button
                  onClick={() => setOp(op === "and" ? "or" : "and")}
                  title="switch AND / OR"
                  className="rounded px-1 py-0.5 text-accent/70 uppercase hover:text-accent"
                >
                  {op}
                </button>
              )}
              {values.map((v, vi) => (
                <span key={v} className="flex items-center gap-1">
                  {vi > 0 && <span className="text-faint">or</span>}
                  <button
                    onClick={() => toggleInclude(dim, v)}
                    title={`remove filter: ${dim}=${v}`}
                    className="flex items-center gap-1 rounded bg-accent/15 px-1.5 py-0.5 text-accent hover:bg-accent/25"
                  >
                    {dim}={displayValue(dim, v)}
                    <span className="text-accent/70">×</span>
                  </button>
                </span>
              ))}
            </span>
          ))}
        {hasIncludes ? (
          <button onClick={clearIncludes} className="ml-1 text-faint hover:text-fg">
            clear filters
          </button>
        ) : (
          <span className="text-faint">no filters</span>
        )}
        <span className="ml-auto flex items-center gap-0.5">
          <span className="text-faint">sort</span>
          {(["global", "filtered"] as const).map((m) => (
            <button
              key={m}
              onClick={() => setSort(m)}
              className={`rounded px-1 py-0.5 ${
                sort === m ? "bg-panel-2 text-fg" : "text-muted hover:text-fg"
              }`}
            >
              {m}
            </button>
          ))}
        </span>
      </div>

      <div className="mt-6">
        <h2 className="mb-2 font-mono text-[12px] tracking-widest text-faint uppercase">
          sessions
        </h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <Panel
            title="device"
            rows={overview?.device ?? []}
            total={overview?.panelTotals?.device ?? 0}
            dim="device"
            matchColour={fresh ? matchColour : undefined}
            matchColours={fresh ? matchColours : undefined}
            selected={included.device ?? []}
            onSelect={toggleInclude}
            sort={sort}
            icon={(k) => <DeviceIcon device={k} />}
          />
          <Panel
            title="browser"
            rows={overview?.browser ?? []}
            total={overview?.panelTotals?.browser ?? 0}
            dim="browser"
            matchColour={fresh ? matchColour : undefined}
            matchColours={fresh ? matchColours : undefined}
            selected={included.browser ?? []}
            onSelect={toggleInclude}
            sort={sort}
            label={browserLabel}
            icon={(k) => <BrowserIcon value={k} />}
          />
          <Panel
            title="os"
            rows={overview?.os ?? []}
            total={overview?.panelTotals?.os ?? 0}
            dim="os"
            matchColour={fresh ? matchColour : undefined}
            matchColours={fresh ? matchColours : undefined}
            selected={included.os ?? []}
            onSelect={toggleInclude}
            sort={sort}
            label={osLabel}
            icon={(k) => <OsIcon value={k} />}
          />
          <Panel
            title="country"
            rows={overview?.country ?? []}
            total={overview?.panelTotals?.country ?? 0}
            dim="country"
            matchColour={fresh ? matchColour : undefined}
            matchColours={fresh ? matchColours : undefined}
            selected={included.country ?? []}
            onSelect={toggleInclude}
            sort={sort}
            label={countryLabel}
            icon={(k) => <CountryIcon code={k} />}
          />
          <Panel
            title="screen"
            rows={overview?.screen ?? []}
            total={overview?.panelTotals?.screen ?? 0}
            dim="screen"
            matchColour={fresh ? matchColour : undefined}
            matchColours={fresh ? matchColours : undefined}
            selected={included.screen ?? []}
            onSelect={toggleInclude}
            sort={sort}
            icon={(k) => <ScreenIcon value={k} />}
          />
          <Panel
            title="session depth"
            rows={(overview?.depth ?? []).map((r) => ({
              key: Number(r.key) === 1 ? "1 page" : `${r.key} pages`,
              count: r.count,
            }))}
            total={t?.sessions ?? 0}
            limit={8}
          />
        </div>
      </div>

      <div className="mt-6">
        <h2 className="mb-2 font-mono text-[12px] tracking-widest text-faint uppercase">views</h2>
        <div className="grid gap-4 xl:grid-cols-3">
          <Panel
            title="referrer"
            rows={overview?.referrers ?? []}
            total={overview?.panelTotals?.referrer ?? 0}
            limit={16}
            dim="referrer"
            matchColour={fresh ? matchColour : undefined}
            matchColours={fresh ? matchColours : undefined}
            selected={included.referrer ?? []}
            onSelect={toggleInclude}
            sort={sort}
            icon={(k) => <ReferrerIcon domain={k} />}
          />
          <div className="xl:col-span-2">
            <Pages
              rows={overview?.paths ?? []}
              total={overview?.panelTotals?.path ?? 0}
              dim="path"
              selected={included.path ?? []}
              onSelect={toggleInclude}
              sort={sort}
              matchColour={fresh ? matchColour : undefined}
              matchColours={fresh ? matchColours : undefined}
            />
          </div>
        </div>
      </div>

    </main>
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
  title,
  rows,
  total,
  limit = 10,
  icon,
  label,
  dim,
  selected,
  onSelect,
  matchColour,
  matchColours,
  sort = "global",
}: {
  title: string;
  rows: CountRow[];
  total: number;
  limit?: number;
  icon?: (key: string) => ReactNode;
  label?: (key: string) => string;
  dim?: string;
  selected?: string[];
  onSelect?: (dim: string, value: string) => void;
  matchColour?: string;
  matchColours?: Record<string, string>;
  sort?: "global" | "filtered";
}) {
  // A missing value is pinned last, so reserve the final row for it rather
  // than letting the limit cut it away.
  const unknown = rows.find((r) => r.key === "unknown" || r.key === "??");
  const known = unknown ? rows.filter((r) => r !== unknown) : rows;
  const ordered =
    sort === "filtered"
      ? [...known].sort((a, b) => (b.matched ?? 0) - (a.matched ?? 0) || b.count - a.count)
      : known;
  const shown = [...ordered.slice(0, unknown ? limit - 1 : limit), ...(unknown ? [unknown] : [])];
  const max = shown[0]?.count ?? 1;
  return (
    <section className="rounded border border-line bg-panel">
      <div className="flex items-baseline justify-between border-b border-line px-3 py-2">
        <h2 className="font-mono text-[12px] tracking-widest text-muted uppercase">{title}</h2>

      </div>
      <div className="px-3 py-2">
        {shown.length === 0 && (
          <p className="py-6 text-center font-mono text-[12px] text-faint">no data</p>
        )}
        {shown.map((r) => {
          const active = dim ? (selected ?? []).includes(r.key) : false;
          // In the panel whose dimension is filtered, only the selected values
          // stay active; the rest read as disabled.
          const filtering = (selected ?? []).length > 0;
          const dimmed = filtering && !active;
          const Row = onSelect ? "button" : "div";
          return (
          <Row
            key={r.key}
            onClick={onSelect ? () => onSelect(dim!, r.key) : undefined}
            className={`relative flex w-full items-center gap-2 py-[3px] text-left ${
              onSelect ? "hover:bg-panel-2" : ""
            } ${dimmed ? "opacity-40" : ""}`}
          >
            <div
              className={`absolute inset-y-[3px] right-0 ${icon ? "left-6" : "left-0"}`}
            >
              <div
                className="absolute inset-y-0 left-0 rounded-sm bg-line/60"
                style={{ width: `${Math.max(1, (r.count / max) * 100)}%` }}
              />
              {r.parts && r.parts.length > 0
                ? (() => {
                    let left = 0;
                    return r.parts!.map((p) => {
                      const width = Math.min(100 - left, (p.count / max) * 100);
                      const segment = (
                        <div
                          key={p.key}
                          className="absolute inset-y-0 rounded-sm opacity-30"
                          style={{
                            left: `${left}%`,
                            width: `${width}%`,
                            background: matchColours?.[p.key] ?? "#7dd3fc",
                          }}
                        />
                      );
                      left += width;
                      return segment;
                    });
                  })()
                : matchColour && (r.matched ?? 0) > 0 && (
                    <div
                      className="absolute inset-y-0 left-0 rounded-sm opacity-30"
                      style={{
                        width: `${Math.min(100, ((r.matched ?? 0) / max) * 100)}%`,
                        background: matchColour,
                      }}
                    />
                  )}
            </div>
            {icon && (
              <span className="relative z-10 flex h-4 w-4 shrink-0 items-center justify-center text-fg/55 select-none">
                {icon(r.key)}
              </span>
            )}
            <span className="relative z-10 min-w-0 flex-1 truncate font-mono text-[12px] text-fg/90">
              {label ? label(r.key) : r.key === "??" ? "unknown" : r.key}
            </span>
            <span className="relative z-10 w-14 shrink-0 text-right font-mono text-[12px] text-fg/80">
              {fmt(r.count)}
            </span>
            <span className="relative z-10 w-10 shrink-0 text-right font-mono text-[12px] text-faint">
              {pct(r.count, total)}
            </span>
          </Row>
          );
        })}
      </div>
    </section>
  );
}

function Pages({
  rows,
  total,
  dim,
  selected,
  onSelect,
  matchColour,
  matchColours,
  sort = "global",
}: {
  rows: (CountRow & { title: string | null })[];
  total: number;
  dim?: string;
  selected?: string[];
  onSelect?: (dim: string, value: string) => void;
  matchColour?: string;
  matchColours?: Record<string, string>;
  sort?: "global" | "filtered";
}) {
  const shown = rows.slice(0, 16);
  const max = shown[0]?.count ?? 1;
  return (
    <section className="rounded border border-line bg-panel">
      <div className="flex items-baseline justify-between border-b border-line px-3 py-2">
        <h2 className="font-mono text-[12px] tracking-widest text-muted uppercase">pages</h2>
      </div>
      <div className="px-3 py-2">
        {shown.map((r) => {
          const active = dim ? (selected ?? []).includes(r.key) : false;
          const filtering = (selected ?? []).length > 0;
          const dimmed = filtering && !active;
          const Row = onSelect ? "button" : "div";
          return (
            <Row
              key={r.key}
              onClick={onSelect ? () => onSelect(dim!, r.key) : undefined}
              className={`relative flex w-full items-center gap-2 py-[3px] text-left ${
                onSelect ? "hover:bg-panel-2" : ""
              } ${dimmed ? "opacity-40" : ""}`}
            >
              <div className="absolute inset-y-[3px] right-0 left-0">
                <div
                  className="absolute inset-y-0 left-0 rounded-sm bg-line/60"
                  style={{ width: `${Math.max(1, (r.count / max) * 100)}%` }}
                />
                {r.parts && r.parts.length > 0
                  ? (() => {
                      let left = 0;
                      return r.parts!.map((p) => {
                        const width = Math.min(100 - left, (p.count / max) * 100);
                        const segment = (
                          <div
                            key={p.key}
                            className="absolute inset-y-0 rounded-sm opacity-30"
                            style={{
                              left: `${left}%`,
                              width: `${width}%`,
                              background: matchColours?.[p.key] ?? "#7dd3fc",
                            }}
                          />
                        );
                        left += width;
                        return segment;
                      });
                    })()
                  : matchColour && (r.matched ?? 0) > 0 && (
                      <div
                        className="absolute inset-y-0 left-0 rounded-sm opacity-30"
                        style={{
                          width: `${Math.min(100, ((r.matched ?? 0) / max) * 100)}%`,
                          background: matchColour,
                        }}
                      />
                    )}
              </div>
              <span className="relative z-10 w-[300px] shrink-0 truncate font-mono text-[12px] text-fg/90">
                {r.key}
              </span>
              <span className="relative z-10 min-w-0 flex-1 truncate font-mono text-[12px] text-faint">
                {r.title ?? ""}
              </span>
              <span className="relative z-10 w-14 shrink-0 text-right font-mono text-[12px] text-fg/80">
                {fmt(r.count)}
              </span>
              <span className="relative z-10 w-10 shrink-0 text-right font-mono text-[12px] text-faint">
                {pct(r.count, total)}
              </span>
            </Row>
          );
        })}
      </div>
    </section>
  );
}
