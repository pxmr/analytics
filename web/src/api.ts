export type CountRow = {
  key: string;
  count: number;
};

export type Meta = {
  range: { min: number; max: number };
  services: CountRow[];
};

export type Measure = "views" | "sessions" | "visits";

export type SeriesData = {
  x: number[];
  step?: number;
  series: { name: string; total: number; values: number[] }[];
};

export type AudienceOverview = {
  from: number;
  to: number;
  interval: string;
  step: number;
  totals: {
    views: number;
    sessions: number;
    visits: number;
    bounces: number;
    pagesPerSession: number;
    visitDuration: number;
  };
  paths: (CountRow & { title: string | null })[];
  panelTotals: Record<string, number>;
  panelSizes: Record<string, number>;
  referrers: CountRow[];
  device: CountRow[];
  browser: CountRow[];
  os: CountRow[];
  country: CountRow[];
  screen: CountRow[];
  signature: CountRow[];
  language: CountRow[];
  depth: CountRow[];
};

export type AudiencePanel = {
  from: number;
  to: number;
  dim: string;
  total: number;
  rows: (CountRow & { title?: string | null })[];
};

export type AudienceSeries = SeriesData & {
  from: number;
  to: number;
  group?: AudienceGroup;
  measure?: Measure;
  categories?: { key: string; count: number }[];
  interval: string;
  step: number;
};

export type VisitPath = {
  paths: string[];
  queries: (string | null)[];
  count: number;
  views: number;
};

export type AudienceVisits = {
  from: number;
  to: number;
  visits: number;
  pathCount: number;
  sources: CountRow[];
  entries: { source: string; target: string; count: number }[];
  paths: VisitPath[];
};

export type SignatureIssue = {
  rule: string;
  label: string;
  detail: string;
};

export type SignatureVerdict = {
  state: "coherent" | "questionable";
  issues: SignatureIssue[];
  candidates: string[];
  catalogAsOf: string;
};

export type SessionSummary = {
  session: string;
  first_ts: number;
  last_ts: number;
  pageviews: number;
  visits: number;
  entry_source: string;
  latest_source: string;
  landing: string;
  exit: string;
  device: string | null;
  browser: string | null;
  os: string | null;
  screen: string | null;
  language: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  signature: SignatureVerdict;
};

export type AudienceSessions = {
  from: number;
  to: number;
  total: number;
  limit: number;
  offset: number;
  sessions: SessionSummary[];
};

export type SessionDetail = {
  session: string;
  attributes: {
    device: string | null;
    browser: string | null;
    os: string | null;
    screen: string | null;
    language: string | null;
    country: string | null;
    region: string | null;
    city: string | null;
  } | null;
  signature: SignatureVerdict | null;
  visits: {
    visit_id: string;
    source: string;
    start_ts: number;
    end_ts: number;
    steps: { ts_ms: number; path: string; title: string | null }[];
  }[];
};

export type Filter = { values: string[]; not: boolean };
export type Filters = Record<string, Filter>;
export type IncludeOp = "and" | "or";

export type AudienceGroup =
  | "none"
  | "service"
  | "country"
  | "device"
  | "browser"
  | "os"
  | "language"
  | "referrer"
  | "path"
  | "screen"
  | "signature"
  | "query"
  | "city"
  | "region"
  | "referrer_path"
  | "title";

async function get<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json() as Promise<T>;
}

const qs = (from: number, to: number) =>
  `from=${Math.round(from)}&to=${Math.round(to)}`;

const fqs2 = (filters: Filters) =>
  Object.entries(filters)
    .flatMap(([dim, f]) =>
      f.values.map(
        (v) => `&${f.not ? "exclude" : "include"}=${dim}:${encodeURIComponent(v)}`,
      ),
    )
    .join("");

export const api = {
  meta: (signal?: AbortSignal) => get<Meta>("/api/meta", signal),
  audienceOverview: (
    from: number,
    to: number,
    filters: Filters,
    op: IncludeOp,
    signal?: AbortSignal,
  ) =>
    get<AudienceOverview>(
      `/api/audience/overview?${qs(from, to)}${fqs2(filters)}&op=${op}`,
      signal,
    ),
  audiencePanel: (
    from: number,
    to: number,
    dim: string,
    filters: Filters,
    op: IncludeOp,
    signal?: AbortSignal,
  ) =>
    get<AudiencePanel>(
      `/api/audience/panel?${qs(from, to)}&dim=${dim}${fqs2(filters)}&op=${op}`,
      signal,
    ),
  audienceSeries: (
    from: number,
    to: number,
    group: AudienceGroup,
    filters: Filters,
    op: IncludeOp,
    measure?: Measure,
    signal?: AbortSignal,
  ) =>
    get<AudienceSeries>(
      `/api/audience/series?${qs(from, to)}&group=${group}${
        measure ? `&measure=${measure}` : ""
      }${fqs2(filters)}&op=${op}`,
      signal,
    ),
  audienceVisits: (
    from: number,
    to: number,
    filters: Filters,
    op: IncludeOp,
    signal?: AbortSignal,
  ) =>
    get<AudienceVisits>(
      `/api/audience/visits?${qs(from, to)}${fqs2(filters)}&op=${op}`,
      signal,
    ),
  audienceSessions: (
    from: number,
    to: number,
    filters: Filters,
    op: IncludeOp,
    q: string,
    limit: number | "all",
    offset: number,
    signal?: AbortSignal,
  ) =>
    get<AudienceSessions>(
      `/api/audience/sessions?${qs(from, to)}${fqs2(filters)}&op=${op}&q=${encodeURIComponent(q)}&limit=${limit}&offset=${offset}`,
      signal,
    ),
  audienceSession: (
    from: number,
    to: number,
    filters: Filters,
    op: IncludeOp,
    session: string,
    signal?: AbortSignal,
  ) =>
    get<SessionDetail>(
      `/api/audience/session?${qs(from, to)}${fqs2(filters)}&op=${op}&session=${encodeURIComponent(session)}`,
      signal,
    ),
};

export const COLORS = [
  "#7dd3fc",
  "#f472b6",
  "#34d399",
  "#fbbf24",
  "#a78bfa",
  "#fb923c",
  "#22d3ee",
  "#f87171",
  "#a3e635",
];

const GREY = "#5b5b66";

/**
 * Brand colours where a kind has one, so a line is recognisable before its
 * label is read. Anything without a rule falls back to the palette order.
 */
const EXACT: Record<string, string> = {
  android: "#3ddc84",
  "android os": "#3ddc84",
  ios: "#d4d4d8",
  "mac os": "#c7c7cc",
  macos: "#c7c7cc",
  linux: "#e8b339",
  "chrome os": "#1a73e8",
  chrome: "#4285f4",
  firefox: "#ff7139",
  safari: "#0fb5ee",
  "edge-chromium": "#0aa1a1",
  opera: "#ff1b2d",
  "samsung internet": "#1428a0",
  samsung: "#1428a0",
  "chromium-webview": "#6b8fb5",
  yandexbrowser: "#fc3f1d",
  "(direct)": GREY,
  "(none)": GREY,
};

const RULES: [RegExp, string][] = [
  [/^android/, "#3ddc84"],
  [/^windows/, "#0078d4"],
  [/^linux/, "#e8b339"],
  [/^mac os|^macos/, "#c7c7cc"],
  [/^ios/, "#d4d4d8"],
  [/^chrome os/, "#1a73e8"],
  [/^chrome/, "#4285f4"],
  [/^firefox/, "#ff7139"],
  [/^safari/, "#0fb5ee"],
  [/^edge/, "#0aa1a1"],
  [/^google/, "#4285f4"],
  [/bing/, "#008373"],
  [/duckduckgo/, "#de5833"],
  [/chatgpt|openai/, "#10a37f"],
  [/perplexity/, "#20808d"],
  [/brave/, "#fb542b"],
  [/yandex/, "#fc3f1d"],
];

/** "other" and "unknown" are not a category like the rest; keep them grey. */
export const colorOf = (name: string, i: number) => {
  if (name === "other" || name === "unknown") return GREY;
  const key = name.toLowerCase();
  if (EXACT[key]) return EXACT[key];
  for (const [pattern, colour] of RULES) {
    if (pattern.test(key)) return colour;
  }
  if (i < COLORS.length) return COLORS[i];
  // Past the palette (the uncapped language split), keep hues distinct.
  return `hsl(${Math.round((i * 137.508) % 360)} 65% 62%)`;
};

const compact = (value: number) => String(Math.round(value * 10) / 10);

/** Fast fixed-format counts. Avoids Intl/toLocaleString on every row render. */
export const fmt = (n: number) => {
  if (n >= 1_000_000) return `${compact(n / 1_000_000)}M`;
  if (n >= 10_000) return `${compact(n / 1_000)}k`;
  if (n < 1_000) return String(n);
  const digits = String(Math.trunc(n));
  return `${digits.slice(0, -3)},${digits.slice(-3)}`;
};

export const pct = (n: number, total: number) =>
  total ? ((n / total) * 100).toFixed(n / total < 0.1 ? 1 : 0) + "%" : "0%";
