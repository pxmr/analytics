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
  scope: string | null;
  group: Group;
  interval: string;
  step: number;
  x: number[];
  series: { name: string; total: number; values: number[] }[];
};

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

const qs = (from: number, to: number, scope: string) =>
  `from=${Math.round(from)}&to=${Math.round(to)}${
    scope && scope !== "all" ? `&service=${encodeURIComponent(scope)}` : ""
  }`;

export const api = {
  meta: (signal?: AbortSignal) => get<Meta>("/api/meta", signal),
  overview: (from: number, to: number, scope: string, signal?: AbortSignal) =>
    get<Overview>(`/api/overview?${qs(from, to, scope)}`, signal),
  series: (from: number, to: number, group: Group, scope: string, signal?: AbortSignal) =>
    get<SeriesData>(`/api/series?${qs(from, to, scope)}&group=${group}`, signal),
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
