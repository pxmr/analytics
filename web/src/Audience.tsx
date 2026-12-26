import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  api,
  colorOf,
  fmt,
  pct,
  type AudienceGroup,
  type AudienceOverview,
  type AudiencePanel,
  type AudienceSeries,
  type AudienceVisits,
  type CountRow,
  type Filter,
  type Filters,
  type IncludeOp,
} from "./api";
import {
  CountryIcon,
  DeviceIcon,
  ScreenIcon,
  deviceLabel,
  screenLabel,
} from "./brands";
import { BrowserIcon } from "./browsers";
import { browserLabel } from "./browser-data";
import { OsIcon } from "./os";
import { osLabel } from "./os-data";
import { countryLabel } from "./countries";
import { languageLabel } from "./languages";
import { ReferrerIcon } from "./referrers";
import { Chart } from "./Chart";
import { VisitsFlow } from "./VisitsFlow";
import { PRESETS, type PresetId } from "./time";

const GROUPS: { id: AudienceGroup; label: string }[] = [
  { id: "service", label: "service" },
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

const byDepth = (rows: CountRow[]) =>
  [...rows].sort((a, b) => {
    const na = Number(a.key);
    const nb = Number(b.key);
    if (Number.isNaN(na)) return 1;
    if (Number.isNaN(nb)) return -1;
    return na - nb;
  });

type Props = {
  from: number;
  to: number;
  preset: string;
  hasAll: boolean;
  onPreset: (id: PresetId | "all") => void;
  onZoom: (from: number, to: number) => void;
  onReset: () => void;
};

export function Audience({
  from,
  to,
  preset,
  hasAll,
  onPreset,
  onZoom,
  onReset,
}: Props) {
  const [overview, setOverview] = useState<AudienceOverview | null>(null);
  const [series, setSeries] = useState<AudienceSeries | null>(null);
  const [visits, setVisits] = useState<AudienceVisits | null>(null);
  const [filters, setFilters] = useState<Filters>({});
  const [op, setOp] = useState<IncludeOp>("and");
  const [group, setGroup] = useState<AudienceGroup>("service");
  const [stacked, setStacked] = useState(false);
  const [hiddenMeasures, setHiddenMeasures] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const legendRef = useRef<HTMLDivElement>(null);

  const filtersKey = JSON.stringify(filters);
  const loadPanel = useCallback(
    (dim: string, signal?: AbortSignal) =>
      api.audiencePanel(from, to, dim, filters, op, signal),
    [from, to, filters, op],
  );

  useEffect(() => {
    const ac = new AbortController();
    Promise.all([
      api.audienceOverview(from, to, filters, op, ac.signal),
      api.audienceSeries(from, to, group, filters, op, ac.signal),
    ])
      .then(([o, s]) => {
        setOverview(o);
        setSeries(s);
      })
      .catch(() => {});
    return () => ac.abort();
    // filters is serialised: its identity changes on every toggle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, group, filtersKey, op]);

  useEffect(() => {
    const ac = new AbortController();
    api
      .audienceVisits(from, to, filters, op, ac.signal)
      .then(setVisits)
      .catch(() => {});
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, filtersKey, op]);

  /** A panel or legend click selects a value. The dimension's polarity decides
   *  whether that selection includes or excludes it. */
  const toggleValue = (dim: string, value: string) =>
    setFilters((prev) => {
      const next = { ...prev };
      const current = next[dim] ?? { values: [], not: false };
      const values = new Set(current.values);
      values.has(value) ? values.delete(value) : values.add(value);
      if (values.size === 0) delete next[dim];
      else next[dim] = { ...current, values: [...values] };
      return next;
    });

  const toggleMeasure = (name: string) => {
    if (!series) return;
    setHiddenMeasures((prev) => {
      const next = new Set(prev);
      if (next.has(name)) {
        next.delete(name);
      } else {
        const anotherVisible = series.series.some(
          (s) => s.name !== name && !next.has(s.name),
        );
        if (!anotherVisible) return prev;
        next.add(name);
      }
      return next;
    });
  };

  const togglePolarity = (dim: string) =>
    setFilters((prev) => {
      const current = prev[dim];
      if (!current) return prev;
      return { ...prev, [dim]: { ...current, not: !current.not } };
    });

  const clearFilters = () => setFilters({});
  const hasFilters = Object.keys(filters).length > 0;

  /** Raw tokens stay the filter keys; the screen shows what they mean. */
  const displayValue = (dim: string, value: string) =>
    dim === "browser"
      ? browserLabel(value)
      : dim === "os"
        ? osLabel(value)
        : dim === "country"
          ? countryLabel(value)
          : dim === "language"
            ? languageLabel(value)
            : dim === "device"
              ? deviceLabel(value)
              : dim === "screen"
                ? screenLabel(value)
                : dim === "depth"
                  ? value === "unknown"
                    ? "unknown"
                    : Number(value) === 1
                      ? "1 page"
                      : `${value} pages`
                  : value;

  const legend: { name: string; count: number; selected: boolean }[] = (() => {
    if (!series) return [];
    if (group === "none") {
      return series.series.map((s) => ({
        name: s.name,
        count: s.total,
        selected: !hiddenMeasures.has(s.name),
      }));
    }
    const all = series.categories ?? series.series.map((s) => ({ key: s.name, count: s.total }));
    const current = filters[group];
    // An excluded value is already gone from the data and the chart; hide it
    // from the legend too. Positive selections stay so they can be widened.
    const cats = current?.not ? all.filter((c) => !current.values.includes(c.key)) : all;
    const listed = new Set(cats.map((c) => c.key));
    if (current && !current.not) {
      for (const name of current.values) {
        if (!listed.has(name)) cats.push({ key: name, count: 0 });
      }
    }
    return cats.map((c) => ({
      name: c.key,
      count: c.count,
      selected: !current?.not && (current?.values.includes(c.key) ?? false),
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

  const visibleMeasures = legend.filter((item) => item.selected).length;
  const chartData =
    group === "none" && series
      ? {
          ...series,
          series: series.series.filter((s) => !hiddenMeasures.has(s.name)),
        }
      : series;

  const includeAll = () => {
    if (group === "none") return;
    setFilters((prev) => {
      const next = { ...prev };
      delete next[group];
      return next;
    });
  };

  const excludeAll = () => {
    if (!series || group === "none") return;
    // categories honours this dimension's own exclusion, so re-add the values
    // already excluded to keep "exclude all" exhaustive.
    const names = [
      ...new Set([
        ...(filters[group]?.values ?? []),
        ...(series.categories ?? series.series.map((s) => ({ key: s.name }))).map((c) => c.key),
      ]),
    ];
    setFilters((prev) => ({ ...prev, [group]: { values: names, not: true } }));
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

  const t = overview?.totals;

  // Positive dimensions follow the AND/OR control; negative dimensions always
  // subtract. Order them that way so the row reads like the SQL.
  const filterEntries = Object.entries(filters);
  const positive = filterEntries.filter(([, f]) => !f.not);
  const negative = filterEntries.filter(([, f]) => f.not);
  const parens = negative.length > 0 && positive.length > 1 && op === "or";

  return (
    <main className="mx-auto max-w-[1440px] px-5 pb-16">
      <div className="flex flex-wrap items-center gap-x-1.5 border-b border-line py-2 font-mono text-[12px] text-muted">
        <div className="flex items-center gap-0.5">
          {/* time presets */}
          {PRESETS.map((p) => (
            <button
              key={p.id}
              onClick={() => onPreset(p.id)}
              className={`rounded px-1.5 py-0.5 transition-colors ${
                preset === p.id ? "bg-panel-2 text-fg" : "text-muted hover:text-fg"
              }`}
            >
              {p.label}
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
          hint={fmt(t?.bounces ?? 0) + " single-page sessions"}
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
            <button onClick={includeAll} className="rounded px-1.5 py-0.5 text-muted hover:text-fg">
              include all
            </button>
            <button onClick={excludeAll} className="rounded px-1.5 py-0.5 text-muted hover:text-fg">
              exclude all
            </button>
          </div>
        )}
      </div>

      <section className="mt-2 rounded border border-line bg-panel px-2 pt-2">
        <Chart
          data={chartData}
          colours={colours}
          labelOf={
            group === "browser"
              ? browserLabel
              : group === "os"
                ? osLabel
                : group === "country"
                  ? countryLabel
                  : group === "language"
                    ? languageLabel
                    : group === "device"
                      ? deviceLabel
                      : group === "screen"
                        ? screenLabel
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

      {overview && series && (
        <>
      <div className="py-2">
        <div
          ref={legendRef}
          className={`flex items-center gap-1.5 ${
            expanded ? "max-h-[104px] flex-wrap overflow-y-auto" : "flex-nowrap overflow-hidden"
          }`}
        >
        {legend.map(({ name, count, selected }, i) => (
          <button
            key={name}
            onClick={() =>
              group === "none" ? toggleMeasure(name) : toggleValue(group, name)
            }
            aria-pressed={selected}
            title={
              group === "none"
                ? selected
                  ? visibleMeasures === 1
                    ? "at least one measure is required"
                    : "hide series"
                  : "show series"
                : undefined
            }
            className={`flex shrink-0 cursor-pointer items-center gap-1.5 rounded border px-2 py-1 font-mono text-[12px] transition-colors ${
              group === "none"
                ? selected
                  ? "border-line-2 bg-panel-2 text-fg"
                  : "border-line bg-panel text-faint opacity-60 hover:opacity-100"
                : selected
                  ? "border-accent/50 bg-accent/10 text-fg"
                  : "border-line-2 bg-panel-2 text-fg"
            }`}
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ background: colorOf(name, i) }}
            />
            {displayValue(group, name)}
            <span className="text-faint">{fmt(count)}</span>
          </button>
        ))}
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

      {/* The filter area holds only the query. Actions sit outside it so the
          expression never reads as one of its own controls. */}
      <div className="mt-4 flex min-h-[26px] items-center gap-2 font-mono text-[12px]">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1 rounded border border-line bg-panel px-2 py-1">
          {hasFilters ? (
            <>
              {parens && <span className="text-faint">(</span>}
              {positive.map(([dim, f], gi) => (
                <span key={dim} className="flex items-center gap-1">
                  {gi > 0 && (
                    <button
                      onClick={() => setOp(op === "and" ? "or" : "and")}
                      title="switch AND / OR"
                      className="rounded px-1 py-0.5 text-accent/70 uppercase hover:text-accent"
                    >
                      {op}
                    </button>
                  )}
                  <FilterChip
                    dim={dim}
                    filter={f}
                    onToggleValue={toggleValue}
                    onTogglePolarity={togglePolarity}
                    displayValue={displayValue}
                  />
                </span>
              ))}
              {parens && <span className="text-faint">)</span>}
              {negative.map(([dim, f], gi) => (
                <span key={dim} className="flex items-center gap-1">
                  {(positive.length > 0 || gi > 0) && <span className="text-faint">and</span>}
                  <FilterChip
                    dim={dim}
                    filter={f}
                    onToggleValue={toggleValue}
                    onTogglePolarity={togglePolarity}
                    displayValue={displayValue}
                  />
                </span>
              ))}
            </>
          ) : (
            <span className="text-faint">no filters</span>
          )}
        </div>
        {hasFilters && (
          <button
            onClick={clearFilters}
            className="shrink-0 px-1 py-1 text-faint transition-colors hover:text-fg"
          >
            clear filters
          </button>
        )}
      </div>

      <div className="mt-6">
        <h2 className="mb-2 font-mono text-[12px] tracking-widest text-faint uppercase">
          visitor
          <span className="ml-2 font-sans tracking-normal normal-case text-faint/70">
            fixed per session
          </span>
        </h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <Panel
            title="device"
            rows={overview?.device ?? []}
            total={overview?.panelTotals?.device ?? 0}
            size={overview?.panelSizes?.device}
            loadAll={loadPanel}
            dim="device"
            selected={filters.device?.values ?? []}
            not={filters.device?.not ?? false}
            onSelect={toggleValue}
            label={deviceLabel}
            icon={(k) => <DeviceIcon device={k} />}
          />
          <Panel
            title="browser"
            rows={overview?.browser ?? []}
            total={overview?.panelTotals?.browser ?? 0}
            size={overview?.panelSizes?.browser}
            loadAll={loadPanel}
            dim="browser"
            selected={filters.browser?.values ?? []}
            not={filters.browser?.not ?? false}
            onSelect={toggleValue}
            label={browserLabel}
            icon={(k) => <BrowserIcon value={k} />}
          />
          <Panel
            title="os"
            rows={overview?.os ?? []}
            total={overview?.panelTotals?.os ?? 0}
            size={overview?.panelSizes?.os}
            loadAll={loadPanel}
            dim="os"
            selected={filters.os?.values ?? []}
            not={filters.os?.not ?? false}
            onSelect={toggleValue}
            label={osLabel}
            icon={(k) => <OsIcon value={k} />}
          />
          <Panel
            title="country"
            rows={overview?.country ?? []}
            total={overview?.panelTotals?.country ?? 0}
            size={overview?.panelSizes?.country}
            loadAll={loadPanel}
            dim="country"
            selected={filters.country?.values ?? []}
            not={filters.country?.not ?? false}
            onSelect={toggleValue}
            label={countryLabel}
            icon={(k) => <CountryIcon code={k} />}
          />
          <Panel
            title="screen"
            rows={overview?.screen ?? []}
            total={overview?.panelTotals?.screen ?? 0}
            size={overview?.panelSizes?.screen}
            loadAll={loadPanel}
            dim="screen"
            selected={filters.screen?.values ?? []}
            not={filters.screen?.not ?? false}
            onSelect={toggleValue}
            label={screenLabel}
            icon={(k) => <ScreenIcon value={k} />}
          />
          <Panel
            title="language"
            rows={overview?.language ?? []}
            total={overview?.panelTotals?.language ?? 0}
            size={overview?.panelSizes?.language}
            loadAll={loadPanel}
            dim="language"
            selected={filters.language?.values ?? []}
            not={filters.language?.not ?? false}
            onSelect={toggleValue}
            label={languageLabel}
          />
        </div>
      </div>

      <div className="mt-6">
        <h2 className="mb-2 font-mono text-[12px] tracking-widest text-faint uppercase">
          visits
          <span className="ml-2 font-sans tracking-normal normal-case text-faint/70">
            action-driven
          </span>
        </h2>
        <VisitsFlow
          data={visits}
          onSelectPage={(path) => toggleValue("path", path)}
          onSelectReferrer={(source) => toggleValue("referrer", source)}
        />
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <Panel
            title="referrer"
            rows={overview?.referrers ?? []}
            total={overview?.panelTotals?.referrer ?? 0}
            size={overview?.panelSizes?.referrer}
            loadAll={loadPanel}
            limit={16}
            dim="referrer"
            selected={filters.referrer?.values ?? []}
            not={filters.referrer?.not ?? false}
            onSelect={toggleValue}
            icon={(k) => <ReferrerIcon domain={k} />}
          />
          <Panel
            title="session depth"
            rows={overview?.depth ?? []}
            total={overview?.panelTotals?.depth ?? 0}
            size={overview?.panelSizes?.depth}
            loadAll={loadPanel}
            sortRows={byDepth}
            limit={12}
            dim="depth"
            selected={filters.depth?.values ?? []}
            not={filters.depth?.not ?? false}
            onSelect={toggleValue}
            label={(k) =>
              k === "unknown" ? "unknown" : Number(k) === 1 ? "1 page" : `${k} pages`
            }
          />
          <div className="md:col-span-2">
            <Pages
              rows={overview?.paths ?? []}
              total={overview?.panelTotals?.path ?? 0}
              size={overview?.panelSizes?.path}
              loadAll={loadPanel}
              dim="path"
              selected={filters.path?.values ?? []}
              not={filters.path?.not ?? false}
              onSelect={toggleValue}
            />
          </div>
        </div>
      </div>
        </>
      )}
    </main>
  );
}

function FilterChip({
  dim,
  filter,
  onToggleValue,
  onTogglePolarity,
  displayValue,
}: {
  dim: string;
  filter: Filter;
  onToggleValue: (dim: string, value: string) => void;
  onTogglePolarity: (dim: string) => void;
  displayValue: (dim: string, value: string) => string;
}) {
  return (
    <span className="flex items-center gap-1">
      <span className="text-faint">{dim}</span>
      <button
        onClick={() => onTogglePolarity(dim)}
        title={filter.not ? "switch to include" : "switch to exclude"}
        aria-label={filter.not ? `include ${dim}` : `exclude ${dim}`}
        className={`rounded px-1 py-0.5 transition-colors ${
          filter.not
            ? "text-fg hover:bg-panel-2"
            : "text-accent/70 hover:bg-panel-2 hover:text-accent"
        }`}
      >
        {filter.not ? "≠" : "="}
      </button>
      {filter.values.map((value, i) => (
        <span key={value} className="flex items-center gap-1">
          {i > 0 && <span className="text-faint">{filter.not ? "nor" : "or"}</span>}
          <button
            onClick={() => onToggleValue(dim, value)}
            title={`remove filter: ${dim} ${filter.not ? "≠" : "="} ${value}`}
            className={`flex items-center gap-1 rounded px-1.5 py-0.5 transition-colors ${
              filter.not
                ? "border border-line bg-panel-2 text-fg/80 hover:bg-line"
                : "bg-accent/15 text-accent hover:bg-accent/25"
            }`}
          >
            {displayValue(dim, value)}
            <span className={filter.not ? "text-faint" : "text-accent/70"}>×</span>
          </button>
        </span>
      ))}
    </span>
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

function useFullPanel(
  dim: string | undefined,
  loadAll: ((dim: string, signal?: AbortSignal) => Promise<AudiencePanel>) | undefined,
  enabled: boolean,
) {
  const [data, setData] = useState<AudiencePanel | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!enabled || !dim || !loadAll) return;
    const ac = new AbortController();
    setLoading(true);
    loadAll(dim, ac.signal)
      .then((panel) => {
        if (!ac.signal.aborted) setData(panel);
      })
      .catch(() => {})
      .finally(() => {
        if (!ac.signal.aborted) setLoading(false);
      });
    return () => ac.abort();
  }, [enabled, dim, loadAll]);

  return { data, loading };
}

function Panel({
  title,
  rows,
  total,
  size,
  loadAll,
  sortRows,
  limit = 10,
  icon,
  label,
  dim,
  selected,
  not = false,
  onSelect,
}: {
  title: string;
  rows: CountRow[];
  total: number;
  size?: number;
  loadAll?: (dim: string, signal?: AbortSignal) => Promise<AudiencePanel>;
  sortRows?: (rows: CountRow[]) => CountRow[];
  limit?: number;
  icon?: (key: string) => ReactNode;
  label?: (key: string) => string;
  dim?: string;
  selected?: string[];
  not?: boolean;
  onSelect?: (dim: string, value: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const { data } = useFullPanel(dim, loadAll, expanded);
  const order = (rs: CountRow[]) => (sortRows ? sortRows(rs) : rs);

  // A missing value is pinned last, so reserve the final row for it rather
  // than letting the limit cut it away.
  const compact = (() => {
    const ordered = order(rows);
    const unknown = ordered.find((r) => r.key === "unknown" || r.key === "??");
    const known = unknown ? ordered.filter((r) => r !== unknown) : ordered;
    return [...known.slice(0, unknown ? limit - 1 : limit), ...(unknown ? [unknown] : [])];
  })();
  const shown = expanded && data ? order(data.rows) : compact;
  const displayTotal = expanded && data ? data.total : total;
  const sizeCount = size ?? rows.length;
  const canExpand = !!dim && !!loadAll && sizeCount > compact.length;
  const max = Math.max(1, ...shown.map((r) => r.count));

  useEffect(() => {
    if (!canExpand) setExpanded(false);
  }, [canExpand]);
  return (
    <section className="rounded border border-line bg-panel">
      <div className="flex items-baseline justify-between border-b border-line px-3 py-2">
        <h2 className="font-mono text-[12px] tracking-widest text-muted uppercase">
          {title}
          {size != null && (
            <span className="text-faint" title={`${size} values`}>
              {" "}
              · {size}
            </span>
          )}
        </h2>
        {canExpand && (
          <button
            onClick={() => setExpanded((v) => !v)}
            className="rounded px-1 py-0.5 font-mono text-[12px] text-faint transition-colors hover:text-fg"
          >
            {expanded ? "collapse" : "show all"}
          </button>
        )}
      </div>
      <div className={`px-3 py-2 ${expanded ? "max-h-[420px] overflow-y-auto" : ""}`}>
        {shown.length === 0 && (
          <p className="py-6 text-center font-mono text-[12px] text-faint">no data</p>
        )}
        {shown.map((r) => {
          const active = dim ? (selected ?? []).includes(r.key) : false;
          // A positive filter dims the values it leaves out. A negative filter
          // removes its values from the data, so the remaining rows are normal.
          const filtering = (selected ?? []).length > 0;
          const dimmed = filtering && !active && !not;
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
            </div>
            {icon && (
              <span className="relative z-10 flex h-4 w-4 shrink-0 items-center justify-center text-fg select-none">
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
              {pct(r.count, displayTotal)}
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
  size,
  loadAll,
  dim,
  selected,
  not = false,
  onSelect,
}: {
  rows: (CountRow & { title: string | null })[];
  total: number;
  size?: number;
  loadAll?: (dim: string, signal?: AbortSignal) => Promise<AudiencePanel>;
  dim?: string;
  selected?: string[];
  not?: boolean;
  onSelect?: (dim: string, value: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const { data } = useFullPanel(dim, loadAll, expanded);
  const compact = rows.slice(0, 16);
  const full = data
    ? data.rows.map((r) => ({ ...r, title: r.title ?? null }))
    : null;
  const q = query.trim().toLowerCase();
  const filtered = full
    ? full.filter(
        (r) =>
          !q ||
          r.key.toLowerCase().includes(q) ||
          (r.title ?? "").toLowerCase().includes(q),
      )
    : [];
  const shown = expanded && full ? filtered : compact;
  const displayTotal = expanded && data ? data.total : total;
  const sizeCount = size ?? rows.length;
  const canExpand = !!dim && !!loadAll && sizeCount > compact.length;
  const max = Math.max(1, ...(expanded && full ? full : compact).map((r) => r.count));

  useEffect(() => {
    if (!canExpand) setExpanded(false);
  }, [canExpand]);
  return (
    <section className="rounded border border-line bg-panel">
      <div className="flex items-baseline justify-between border-b border-line px-3 py-2">
        <h2 className="font-mono text-[12px] tracking-widest text-muted uppercase">
          pages
          {size != null && (
            <span className="text-faint" title={`${size} values`}>
              {" "}
              · {size}
            </span>
          )}
        </h2>
        {canExpand && (
          <button
            onClick={() => setExpanded((v) => !v)}
            className="rounded px-1 py-0.5 font-mono text-[12px] text-faint transition-colors hover:text-fg"
          >
            {expanded ? "collapse" : "show all"}
          </button>
        )}
      </div>
      <div className="px-3 py-2">
        {expanded && (
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="filter pages"
            className="mb-1 w-full rounded border border-line bg-ink px-2 py-1 font-mono text-[12px] text-fg placeholder:text-faint focus:border-line-2 focus:outline-none"
          />
        )}
        <div className={expanded ? "max-h-[420px] overflow-y-auto" : ""}>
          {shown.length === 0 && (
            <p className="py-6 text-center font-mono text-[12px] text-faint">
              {expanded && q ? "no matching pages" : "no data"}
            </p>
          )}
          {shown.map((r) => {
            const active = dim ? (selected ?? []).includes(r.key) : false;
            const filtering = (selected ?? []).length > 0;
            const dimmed = filtering && !active && !not;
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
                  {pct(r.count, displayTotal)}
                </span>
              </Row>
            );
          })}
        </div>
      </div>
    </section>
  );
}
