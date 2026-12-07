export type CountRow = { key: string; count: number };

export type Meta = {
  range: { min: number; max: number };
};

export type SeriesData = {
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

export type AudienceSeries = SeriesData & {
  from: number;
  to: number;
  group?: AudienceGroup;
  categories?: number;
  interval: string;
  step: number;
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

async function get<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json() as Promise<T>;
}

const qs = (from: number, to: number) =>
  `from=${Math.round(from)}&to=${Math.round(to)}`;

export const api = {
  meta: (signal?: AbortSignal) => get<Meta>("/api/meta", signal),
  audienceOverview: (from: number, to: number, signal?: AbortSignal) =>
    get<AudienceOverview>(`/api/audience/overview?${qs(from, to)}`, signal),
  audienceSeries: (from: number, to: number, group: AudienceGroup, signal?: AbortSignal) =>
    get<AudienceSeries>(`/api/audience/series?${qs(from, to)}&group=${group}`, signal),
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
