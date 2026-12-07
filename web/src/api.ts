export type CountRow = { key: string; count: number; visitors?: number };

export type Overview = {
  from: number;
  to: number;
  scope: string | null;
  interval: string;
  step: number;
  totals: { total: number; visitors: number; ips: number };
  services: CountRow[];
  client: CountRow[];
  platform: CountRow[];
  status: CountRow[];
  country: CountRow[];
  paths: CountRow[];
  hasGeo: boolean;
};

export type SeriesData = {
  from: number;
  to: number;
  scope?: string | null;
  group?: string;
  interval: string;
  step: number;
  x: number[];
  series: { name: string; total: number; values: number[] }[];
};

export type AudienceOverview = {
  from: number;
  to: number;
  interval: string;
  step: number;
  totals: { views: number; sessions: number; bounces: number; pagesPerSession: number };
  paths: { key: string; title: string | null; count: number }[];
  referrers: CountRow[];
  device: CountRow[];
  browser: CountRow[];
  os: CountRow[];
  country: CountRow[];
  language: CountRow[];
  depth: CountRow[];
};

export type AudienceSeries = {
  from: number;
  to: number;
  group?: AudienceGroup;
  categories?: number;
  interval: string;
  step: number;
  x: number[];
  series: { name: string; total: number; values: number[] }[];
};

export type AudienceGroup =
  | "none"
  | "country"
  | "device"
  | "browser"
  | "os"
  | "language"
  | "referrer"
  | "path"
  | "screen"
  | "query";

export type Group = "service" | "platform" | "client" | "status";
export type Mode = "count" | "share";

export type Meta = {
  services: { name: string; first_seen_ms: number; last_seen_ms: number }[];
  range: { min: number; max: number };
};

async function get<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json() as Promise<T>;
}

/** Panel-row filters: dimension -> accepted values. AND across, OR within. */
export type Filters = Record<string, string[]>;

const fqs = (filters: Filters) =>
  Object.entries(filters)
    .flatMap(([dim, values]) => values.map((v) => `&f=${dim}:${encodeURIComponent(v)}`))
    .join("");

const qs = (from: number, to: number, scope: string, filters: Filters) =>
  `from=${Math.round(from)}&to=${Math.round(to)}${
    scope && scope !== "all" ? `&service=${encodeURIComponent(scope)}` : ""
  }${fqs(filters)}`;

export type RequestRow = {
  ts_ms: number;
  service: string;
  method: string;
  path: string;
  status: number;
  client_type: string;
  client_reason: string;
  platform: string | null;
  country: string | null;
  client_ip: string;
  bytes: number | null;
  duration_ms: number;
};

export const api = {
  meta: (signal?: AbortSignal) => get<Meta>("/api/meta", signal),
  overview: (from: number, to: number, scope: string, filters: Filters, signal?: AbortSignal) =>
    get<Overview>(`/api/overview?${qs(from, to, scope, filters)}`, signal),
  series: (
    from: number,
    to: number,
    group: Group,
    scope: string,
    filters: Filters,
    signal?: AbortSignal,
  ) => get<SeriesData>(`/api/series?${qs(from, to, scope, filters)}&group=${group}`, signal),
  requests: (
    from: number,
    to: number,
    scope: string,
    filters: Filters,
    limit: number,
    signal?: AbortSignal,
  ) =>
    get<{ rows: RequestRow[]; limit: number }>(
      `/api/requests?${qs(from, to, scope, filters)}&limit=${limit}`,
      signal,
    ),
  audienceOverview: (from: number, to: number, signal?: AbortSignal) =>
    get<AudienceOverview>(`/api/audience/overview?${qs(from, to, "all", {})}`, signal),
  audienceSeries: (from: number, to: number, group: AudienceGroup, signal?: AbortSignal) =>
    get<AudienceSeries>(
      `/api/audience/series?${qs(from, to, "all", {})}&group=${group}`,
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

/** "other" and "unknown" are not a category like the rest; keep them grey. */
export const colorOf = (name: string, i: number) =>
  name === "other" || name === "unknown" ? "#5b5b66" : COLORS[i % COLORS.length];

export const fmt = (n: number) =>
  n >= 1_000_000
    ? (n / 1_000_000).toFixed(1).replace(/\.0$/, "") + "M"
    : n >= 10_000
      ? (n / 1_000).toFixed(1).replace(/\.0$/, "") + "k"
      : n.toLocaleString("en-US");

export const pct = (n: number, total: number) =>
  total ? ((n / total) * 100).toFixed(n / total < 0.1 ? 1 : 0) + "%" : "0%";
