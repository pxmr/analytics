import { memo, useCallback, useEffect, useState, type ReactNode } from "react";
import {
  AppWindow,
  Building2,
  ChartLine,
  Cpu,
  ExternalLink,
  FileText,
  Globe,
  Languages,
  Layers,
  Map,
  MonitorSmartphone,
  Ratio,
  Route,
  Search,
  ShieldCheck,
  Type,
  type LucideIcon,
} from "lucide-react";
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
  type Measure,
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
import { CardHeader } from "./CardHeader";
import { Chart } from "./Chart";
import { SessionsExplorer } from "./SessionsExplorer";
import { SignatureStatusIcon, signatureLabel } from "./SignatureBadge";
import { VirtualList } from "./VirtualList";
import { VisitsFlow } from "./VisitsFlow";
import { PRESETS, type PresetId } from "./time";

const ROW_HEIGHT = 26;
const EMPTY_SELECTED: string[] = [];
const renderDeviceIcon = (key: string) => <DeviceIcon device={key} />;
const renderBrowserIcon = (key: string) => <BrowserIcon value={key} />;
const renderOsIcon = (key: string) => <OsIcon value={key} />;
const renderCountryIcon = (key: string) => <CountryIcon code={key} />;
const renderScreenIcon = (key: string) => <ScreenIcon value={key} />;
const renderSignatureIcon = (key: string) => <SignatureStatusIcon state={key} />;

const GROUPS: { id: AudienceGroup; label: string; icon: LucideIcon }[] = [
  { id: "service", label: "service", icon: Layers },
  { id: "country", label: "country", icon: Globe },
  { id: "device", label: "device", icon: MonitorSmartphone },
  { id: "browser", label: "browser", icon: AppWindow },
  { id: "os", label: "os", icon: Cpu },
  { id: "language", label: "language", icon: Languages },
  { id: "referrer", label: "referrer", icon: ExternalLink },
  { id: "path", label: "page", icon: FileText },
  { id: "screen", label: "screen", icon: Ratio },
  { id: "signature", label: "signature", icon: ShieldCheck },
  { id: "query", label: "query string", icon: Search },
  { id: "city", label: "city", icon: Building2 },
  { id: "region", label: "region", icon: Map },
  { id: "referrer_path", label: "referrer path", icon: Route },
  { id: "title", label: "page title", icon: Type },
];

const MEASURES: { id: Measure; label: string }[] = [
  { id: "sessions", label: "sessions" },
  { id: "visits", label: "visits" },
  { id: "views", label: "views" },
];

function defaultMeasureFor(group: AudienceGroup): Measure {
  if (group === "referrer" || group === "referrer_path") return "visits";
  if (group === "path" || group === "query" || group === "title") {
    return "views";
  }
  return "sessions";
}

type Props = {
  from: number;
  to: number;
  preset: string;
  hasAll: boolean;
  onPreset: (id: PresetId | "all") => void;
  onZoom: (from: number, to: number) => void;
  onReset: () => void;
};

function fmtDuration(ms: number) {
  const total = Math.max(0, Math.round(ms / 1000));
  if (total < 60) return `${total}s`;
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (minutes < 60) return seconds ? `${minutes}m ${seconds}s` : `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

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
  const [filters, setFilters] = useState<Filters>(() => ({
    signature: { values: ["coherent"], not: false },
  }));
  const [op, setOp] = useState<IncludeOp>("and");
  const [group, setGroup] = useState<AudienceGroup>("service");
  const [measure, setMeasure] = useState<Measure>(() => defaultMeasureFor("service"));
  const [stacked, setStacked] = useState(false);
  const [hiddenMeasures, setHiddenMeasures] = useState<Set<string>>(
    () => new Set(["views", "visits"]),
  );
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
      api.audienceSeries(
        from,
        to,
        group,
        filters,
        op,
        group === "none" ? undefined : measure,
        ac.signal,
      ),
    ])
      .then(([o, s]) => {
        setOverview(o);
        setSeries(s);
      })
      .catch(() => {});
    return () => ac.abort();
    // filters is serialised: its identity changes on every toggle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, group, measure, filtersKey, op]);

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
  const toggleValue = useCallback(
    (dim: string, value: string) =>
      setFilters((prev) => {
        const next = { ...prev };
        const current = next[dim] ?? { values: [], not: false };
        const values = new Set(current.values);
        values.has(value) ? values.delete(value) : values.add(value);
        if (values.size === 0) delete next[dim];
        else next[dim] = { ...current, values: [...values] };
        return next;
      }),
    [],
  );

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

  const togglePolarity = useCallback(
    (dim: string) =>
      setFilters((prev) => {
        const current = prev[dim];
        if (!current) return prev;
        return { ...prev, [dim]: { ...current, not: !current.not } };
      }),
    [],
  );

  const clearFilters = useCallback(() => setFilters({}), []);
  const hasFilters = Object.keys(filters).length > 0;
  const onSelectPage = useCallback(
    (path: string) => toggleValue("path", path),
    [toggleValue],
  );
  const onSelectReferrer = useCallback(
    (source: string) => toggleValue("referrer", source),
    [toggleValue],
  );

  const selectGroup = (next: AudienceGroup) => {
    if (next === group) return;
    setGroup(next);
    setMeasure(defaultMeasureFor(next));
  };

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
                : dim === "signature"
                  ? signatureLabel(value)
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

  const t = overview?.totals;

  // Positive dimensions follow the AND/OR control; negative dimensions always
  // subtract. Order them that way so the row reads like the SQL.
  const filterEntries = Object.entries(filters);
  const positive = filterEntries.filter(([, f]) => !f.not);
  const negative = filterEntries.filter(([, f]) => f.not);
  const parens = negative.length > 0 && positive.length > 1 && op === "or";

  return (
    <main className="mx-auto max-w-[1440px] px-5 pb-16">
      <div className="flex flex-wrap items-center gap-x-1.5 border-b border-line py-2 font-mono text-[13px] text-muted">
        <div className="flex items-center gap-0.5">
          {/* time presets */}
          {PRESETS.map((p) => (
            <button
              key={p.id}
              onClick={() => onPreset(p.id)}
              className={`rounded px-1.5 py-0.5  ${
                preset === p.id ? "bg-panel-2 text-fg" : "text-muted hover:text-fg"
              }`}
            >
              {p.label}
            </button>
          ))}
          {hasAll && (
            <button
              onClick={() => onPreset("all")}
              className={`rounded px-1.5 py-0.5  ${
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
                className={`rounded px-2 py-0.5  ${
                  stacked ? "bg-panel-2 text-fg" : "text-muted hover:text-fg"
                }`}
              >
                stacked
              </button>
            </span>
          )}
          <span className="pl-2">
            <button
              onClick={() => setGroup("none")}
              className={`rounded px-2 py-0.5  ${
                group === "none" ? "bg-panel-2 text-fg" : "text-muted hover:text-fg"
              }`}
            >
              measures
            </button>
          </span>
          {group !== "none" && (
            <span className="flex items-center gap-0.5 pl-2">
              <span className="text-faint">measure</span>
              {MEASURES.map((m) => (
                <button
                  key={m.id}
                  onClick={() => setMeasure(m.id)}
                  className={`rounded px-1.5 py-0.5  ${
                    measure === m.id ? "bg-panel-2 text-fg" : "text-muted hover:text-fg"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-px border-b border-line bg-line md:grid-cols-5">
        <Kpi label="visitors" value={fmt(t?.sessions ?? 0)} />
        <Kpi label="visits" value={fmt(t?.visits ?? 0)} />
        <Kpi label="views" value={fmt(t?.views ?? 0)} />
        <Kpi
          label="bounce rate"
          value={pct(t?.bounces ?? 0, t?.visits ?? 0)}
          hint={`one-page visits / visits (${fmt(t?.bounces ?? 0)} / ${fmt(t?.visits ?? 0)})`}
        />
        <Kpi
          label="visit duration"
          value={fmtDuration(t?.visitDuration ?? 0)}
          hint="average first-to-last pageview per visit; one-page visits count as 0"
        />
      </div>

      <div className="flex flex-wrap items-center gap-0.5 border-b border-line py-1.5">
        {GROUPS.map((g) => (
          <button
            key={g.id}
            onClick={() => selectGroup(g.id)}
            className={`flex items-center gap-1.5 rounded px-2 py-0.5 font-mono text-[13px] whitespace-nowrap  ${
              group === g.id ? "bg-panel-2 text-fg" : "text-muted hover:text-fg"
            }`}
          >
            <g.icon size={14} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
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

      <div className="mt-2 flex flex-col">
        <CardHeader icon={ChartLine} title="chart">
          {group !== "none" && series?.measure && (
            <span className="font-mono text-[13px] text-faint">{series.measure}</span>
          )}
        </CardHeader>
        <section className="rounded border border-line bg-panel px-2 pt-2">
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
                          : group === "signature"
                            ? signatureLabel
                            : undefined
            }
            stacked={stacked && group !== "none"}
            onZoom={onZoom}
            onReset={onReset}
          />
        </section>
        <div className="px-[13px] pt-1.5 text-right font-mono text-[13px] text-faint">
          drag to zoom · double-click to reset
        </div>
      </div>

      {overview && series && (
        <>
      <div className="py-2">
        <div className="flex max-h-[104px] flex-wrap items-center gap-1.5 overflow-y-auto">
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
            className={`flex shrink-0 cursor-pointer items-center gap-1.5 rounded border px-2 py-1 font-mono text-[13px]  ${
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
      </div>

      {/* The filter area holds only the query. Actions sit outside it so the
          expression never reads as one of its own controls. */}
      <div className="mt-4 flex min-h-[26px] items-center gap-2 font-mono text-[13px]">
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
            className="shrink-0 px-1 py-1 text-faint  hover:text-fg"
          >
            clear filters
          </button>
        )}
      </div>

      <div className="mt-6">
        <h2 className="mb-2 font-mono text-[13px] tracking-widest text-faint uppercase">
          visitor
        </h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <SessionsExplorer
            from={from}
            to={to}
            filters={filters}
            op={op}
            onSelect={toggleValue}
          />
          <Panel
            title="devices"
            headingIcon={MonitorSmartphone}
            rows={overview?.device ?? []}
            total={overview?.panelTotals?.device ?? 0}
            size={overview?.panelSizes?.device}
            loadAll={loadPanel}
            dim="device"
            selected={filters.device?.values}
            not={filters.device?.not ?? false}
            onSelect={toggleValue}
            label={deviceLabel}
            icon={renderDeviceIcon}
          />
          <Panel
            title="browsers"
            headingIcon={AppWindow}
            rows={overview?.browser ?? []}
            total={overview?.panelTotals?.browser ?? 0}
            size={overview?.panelSizes?.browser}
            loadAll={loadPanel}
            dim="browser"
            selected={filters.browser?.values}
            not={filters.browser?.not ?? false}
            onSelect={toggleValue}
            label={browserLabel}
            icon={renderBrowserIcon}
          />
          <Panel
            title="operating systems"
            headingIcon={Cpu}
            rows={overview?.os ?? []}
            total={overview?.panelTotals?.os ?? 0}
            size={overview?.panelSizes?.os}
            loadAll={loadPanel}
            dim="os"
            selected={filters.os?.values}
            not={filters.os?.not ?? false}
            onSelect={toggleValue}
            label={osLabel}
            icon={renderOsIcon}
          />
          <Panel
            title="countries"
            headingIcon={Globe}
            rows={overview?.country ?? []}
            total={overview?.panelTotals?.country ?? 0}
            size={overview?.panelSizes?.country}
            loadAll={loadPanel}
            dim="country"
            selected={filters.country?.values}
            not={filters.country?.not ?? false}
            onSelect={toggleValue}
            label={countryLabel}
            icon={renderCountryIcon}
          />
          <Panel
            title="screens"
            headingIcon={Ratio}
            rows={overview?.screen ?? []}
            total={overview?.panelTotals?.screen ?? 0}
            size={overview?.panelSizes?.screen}
            loadAll={loadPanel}
            dim="screen"
            selected={filters.screen?.values}
            not={filters.screen?.not ?? false}
            onSelect={toggleValue}
            label={screenLabel}
            icon={renderScreenIcon}
          />
          <Panel
            title="languages"
            headingIcon={Languages}
            rows={overview?.language ?? []}
            total={overview?.panelTotals?.language ?? 0}
            size={overview?.panelSizes?.language}
            loadAll={loadPanel}
            dim="language"
            selected={filters.language?.values}
            not={filters.language?.not ?? false}
            onSelect={toggleValue}
            label={languageLabel}
          />
          <Panel
            title="signature check"
            headingIcon={ShieldCheck}
            rows={overview?.signature ?? []}
            total={overview?.panelTotals?.signature ?? 0}
            size={overview?.panelSizes?.signature}
            loadAll={loadPanel}
            dim="signature"
            selected={filters.signature?.values}
            not={filters.signature?.not ?? false}
            onSelect={toggleValue}
            label={signatureLabel}
            icon={renderSignatureIcon}
          />
        </div>
      </div>

      <div className="mt-6">
        <h2 className="mb-2 font-mono text-[13px] tracking-widest text-faint uppercase">
          visits
        </h2>
        <VisitsFlow
          data={visits}
          onSelectPage={onSelectPage}
          onSelectReferrer={onSelectReferrer}
        />
        <Pages
          rows={overview?.paths ?? []}
          total={overview?.panelTotals?.page ?? 0}
          size={overview?.panelSizes?.page}
          loadAll={loadPanel}
          dim="page"
          selected={filters.page?.values}
          not={filters.page?.not ?? false}
          onSelect={toggleValue}
        />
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
        className={`rounded px-1 py-0.5  ${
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
            className={`flex items-center gap-1 rounded px-1.5 py-0.5  ${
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

function Kpi({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="bg-ink px-4 py-3" title={hint}>
      <div className="font-mono text-[13px] tracking-widest text-muted uppercase">{label}</div>
      <div className="mt-1 text-2xl font-medium tracking-tight">{value}</div>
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

const PanelRow = memo(function PanelRow({
  row,
  max,
  total,
  selectedValues,
  dim,
  not,
  icon,
  label,
  onSelect,
}: {
  row: CountRow;
  max: number;
  total: number;
  selectedValues: string[];
  dim?: string;
  not: boolean;
  icon?: (key: string) => ReactNode;
  label?: (key: string) => string;
  onSelect?: (dim: string, value: string) => void;
}) {
  const active = dim ? selectedValues.includes(row.key) : false;
  const dimmed = selectedValues.length > 0 && !active && !not;
  const Row = onSelect ? "button" : "div";
  return (
    <Row
      onClick={onSelect ? () => onSelect(dim!, row.key) : undefined}
      className={`relative flex h-full w-full items-center gap-2 text-left ${
        onSelect ? "hover:bg-panel-2" : ""
      } ${dimmed ? "opacity-40" : ""}`}
    >
      <div
        className={`absolute inset-y-[3px] right-0 ${icon ? "left-6" : "left-0"}`}
      >
        <div
          className="absolute inset-y-0 left-0 rounded-sm bg-line/60"
          style={{ width: `${Math.max(1, (row.count / max) * 100)}%` }}
        />
      </div>
      {icon && (
        <span className="relative z-10 flex h-4 w-4 shrink-0 items-center justify-center text-fg select-none">
          {icon(row.key)}
        </span>
      )}
      <span className="relative z-10 min-w-0 flex-1 truncate font-mono text-[13px] text-fg/90">
        {label ? label(row.key) : row.key === "??" ? "unknown" : row.key}
      </span>
      <span className="relative z-10 w-14 shrink-0 text-right font-mono text-[13px] text-fg/80">
        {fmt(row.count)}
      </span>
      <span className="relative z-10 w-10 shrink-0 text-right font-mono text-[13px] text-faint">
        {pct(row.count, total)}
      </span>
    </Row>
  );
});

const PagesRow = memo(function PagesRow({
  row,
  max,
  total,
  selectedValues,
  dim,
  not,
  onSelect,
}: {
  row: CountRow & { title: string | null };
  max: number;
  total: number;
  selectedValues: string[];
  dim?: string;
  not: boolean;
  onSelect?: (dim: string, value: string) => void;
}) {
  const active = dim ? selectedValues.includes(row.key) : false;
  const dimmed = selectedValues.length > 0 && !active && !not;
  const Row = onSelect ? "button" : "div";
  return (
    <Row
      onClick={onSelect ? () => onSelect(dim!, row.key) : undefined}
      className={`relative flex h-full w-full items-center gap-2 text-left ${
        onSelect ? "hover:bg-panel-2" : ""
      } ${dimmed ? "opacity-40" : ""}`}
    >
      <div className="absolute inset-y-[3px] right-0 left-0">
        <div
          className="absolute inset-y-0 left-0 rounded-sm bg-line/60"
          style={{ width: `${Math.max(1, (row.count / max) * 100)}%` }}
        />
      </div>
      <span className="relative z-10 w-[300px] shrink-0 truncate font-mono text-[13px] text-fg/90">
        {row.key}
      </span>
      <span className="relative z-10 min-w-0 flex-1 truncate font-mono text-[13px] text-faint">
        {row.title ?? ""}
      </span>
      <span className="relative z-10 w-14 shrink-0 text-right font-mono text-[13px] text-fg/80">
        {fmt(row.count)}
      </span>
      <span className="relative z-10 w-10 shrink-0 text-right font-mono text-[13px] text-faint">
        {pct(row.count, total)}
      </span>
    </Row>
  );
});

const Panel = memo(function Panel({
  title,
  headingIcon,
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
  headingIcon: LucideIcon;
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
  // When the overview already carries every value, don't refetch the panel.
  const needsFull = size === undefined || size > rows.length;
  const { data } = useFullPanel(dim, loadAll, needsFull);
  const order = (rs: CountRow[]) => (sortRows ? sortRows(rs) : rs);

  // A missing value is pinned last, so reserve the final row for it rather
  // than letting the limit cut it away.
  const compact = (() => {
    const ordered = order(rows);
    const unknown = ordered.find((r) => r.key === "unknown" || r.key === "??");
    const known = unknown ? ordered.filter((r) => r !== unknown) : ordered;
    return [...known.slice(0, unknown ? limit - 1 : limit), ...(unknown ? [unknown] : [])];
  })();
  const shown = data ? order(data.rows) : compact;
  const displayTotal = data ? data.total : total;
  const max = shown.reduce((m, r) => Math.max(m, r.count), 1);
  const selectedValues = selected ?? EMPTY_SELECTED;

  return (
    <div className="flex min-h-0 flex-col">
      <CardHeader icon={headingIcon} title={title} />
      <section className="min-h-0 flex-1 rounded border border-line bg-panel">
        <VirtualList
          items={shown}
          rowHeight={ROW_HEIGHT}
          maxHeight={420}
          className="px-3 py-2"
          getKey={(r) => r.key}
          empty={
            <p className="py-6 text-center font-mono text-[13px] text-faint">no data</p>
          }
          renderItem={(r) => (
            <PanelRow
              row={r}
              max={max}
              total={displayTotal}
              selectedValues={selectedValues}
              dim={dim}
              not={not}
              icon={icon}
              label={label}
              onSelect={onSelect}
            />
          )}
        />
      </section>
    </div>
  );
});

const Pages = memo(function Pages({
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
  const needsFull = size === undefined || size > rows.length;
  const { data } = useFullPanel(dim, loadAll, needsFull);
  const compact = rows.slice(0, 16);
  const full = data
    ? data.rows.map((r) => ({ ...r, title: r.title ?? null }))
    : null;
  const shown = full ?? compact;
  const displayTotal = data ? data.total : total;
  const max = shown.reduce((m, r) => Math.max(m, r.count), 1);
  const selectedValues = selected ?? EMPTY_SELECTED;

  return (
    <div className="flex min-h-0 flex-col">
      <CardHeader icon={FileText} title="pages" />
      <section className="min-h-0 flex-1 rounded border border-line bg-panel">
        <div className="px-3 py-2">
          <VirtualList
            items={shown}
            rowHeight={ROW_HEIGHT}
            maxHeight={420}
            getKey={(r) => r.key}
            empty={
              <p className="py-6 text-center font-mono text-[13px] text-faint">no data</p>
            }
            renderItem={(r) => (
              <PagesRow
                row={r}
                max={max}
                total={displayTotal}
                selectedValues={selectedValues}
                dim={dim}
                not={not}
                onSelect={onSelect}
              />
            )}
          />
        </div>
      </section>
    </div>
  );
});
