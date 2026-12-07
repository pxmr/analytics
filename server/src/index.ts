import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DB_PATH = process.env.DB ?? path.join(ROOT, "data/analytics.db");

const db = new DatabaseSync(DB_PATH);
const q = (sql: string, ...params: (string | number)[]) =>
  db.prepare(sql).all(...params) as Record<string, string | number | null>[];

const STEPS = [
  { max: 6 * 3600e3, step: 5 * 60e3, label: "5m" },
  { max: 48 * 3600e3, step: 3600e3, label: "1h" },
  { max: 14 * 86400e3, step: 6 * 3600e3, label: "6h" },
  { max: Infinity, step: 86400e3, label: "1d" },
];

const pickStep = (span: number) => STEPS.find((s) => span <= s.max)!;

function windowOf(c: { req: { query: (k: string) => string | undefined } }) {
  const now = Date.now();
  const to = Number(c.req.query("to")) || now;
  const from = Number(c.req.query("from")) || to - 24 * 3600e3;
  return { from: Math.min(from, to), to };
}

/** A service is a scope, not a chart dimension: unset means the whole host. */
function scopeOf(c: { req: { query: (k: string) => string | undefined } }) {
  const s = c.req.query("service");
  return s && s !== "all" ? s : null;
}

/** Dimensions a panel row can filter on. Keys are the query-line names. */
const FILTER_EXPR: Record<string, string> = {
  client: "client_type",
  platform: "coalesce(platform, 'unknown')",
  status: "(status / 100) || 'xx'",
  country: "coalesce(country, '??')",
  path: "path",
  host: "host",
  method: "method",
};

type Filters = { sql: string; params: string[]; key: string };

/** f=client:bot&f=platform:android — AND across dimensions, OR within one. */
function filtersOf(c: { req: { queries: (k: string) => string[] | undefined } }): Filters {
  const raw = c.req.queries("f") ?? [];
  const byDim = new Map<string, Set<string>>();
  for (const item of raw) {
    const i = item.indexOf(":");
    if (i < 1) continue;
    const dim = item.slice(0, i);
    const value = item.slice(i + 1);
    if (!FILTER_EXPR[dim] || value === "") continue;
    if (!byDim.has(dim)) byDim.set(dim, new Set());
    byDim.get(dim)!.add(value);
  }

  const parts: string[] = [];
  const params: string[] = [];
  const key: string[] = [];
  for (const dim of [...byDim.keys()].sort()) {
    const values = [...byDim.get(dim)!].sort();
    parts.push(`${FILTER_EXPR[dim]} IN (${values.map(() => "?").join(",")})`);
    params.push(...values);
    key.push(`${dim}=${values.join(",")}`);
  }

  return {
    sql: parts.length ? " and " + parts.join(" and ") : "",
    params,
    key: key.join("|") || "-",
  };
}

// Same window asked twice (a reload, a panel toggle, a re-render) should not
// pay for the scan again. Rows never change under a running server in the
// local snapshot, and 15s keeps a live-in-memory variant honest.
const cache = new Map<string, { at: number; body: unknown }>();
const TTL = 15_000;
function memo<T>(key: string, fn: () => T): T {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.body as T;
  const body = fn();
  cache.set(key, { at: Date.now(), body });
  if (cache.size > 64) cache.delete(cache.keys().next().value!);
  return body;
}

const app = new Hono();

app.get("/api/meta", (c) =>
  c.json(
    memo("meta", () => ({
      services: q("select name, first_seen_ms, last_seen_ms from service order by name"),
      range: q("select min(ts_ms) as min, max(ts_ms) as max from event")[0],
    })),
  ),
);

app.get("/api/overview", (c) => {
  const { from, to } = windowOf(c);
  const { step, label } = pickStep(to - from);
  const scope = scopeOf(c);
  const filters = filtersOf(c);

  const body = memo(`ov:${scope ?? "*"}:${filters.key}:${from}:${to}`, () => {
    const where = (scope ? " and service = ?" : "") + filters.sql;
    const wparams = [...(scope ? [scope] : []), ...filters.params];

    const totals = q(
      `select count(*) as total, count(distinct visitor) as visitors, count(distinct client_ip) as ips
         from event where ts_ms >= ? and ts_ms <= ?${where}`,
      from,
      to,
      ...wparams,
    )[0];

    // One materialised scan, then cheap groups over it. Splitting this into a
    // query per dimension costs a table scan each (~1.2s vs ~0.6s for a week).
    const dims = q(
      `WITH f AS MATERIALIZED (
         SELECT service, client_type, platform, (status / 100) || 'xx' AS st,
                path, coalesce(country, '??') AS country
           FROM event WHERE ts_ms >= ? AND ts_ms <= ?${where}
       )
       SELECT 'client' AS dim, client_type AS key, count(*) AS count FROM f GROUP BY 2
       UNION ALL SELECT 'platform', platform, count(*) FROM f GROUP BY 2
       UNION ALL SELECT 'status', st, count(*) FROM f GROUP BY 2
       UNION ALL SELECT 'country', country, count(*) FROM f GROUP BY 2
       UNION ALL SELECT * FROM (
         SELECT 'path', path, count(*) FROM f GROUP BY 2 ORDER BY 3 DESC LIMIT 40
       )`,
      from,
      to,
      ...wparams,
    );

    // The scope chips need every service's volume even while one is selected,
    // so this is filtered by everything except the service scope.
    const services = memo(`svc:${filters.key}:${from}:${to}`, () =>
      q(
        `select service as key, count(*) as count
           from event where ts_ms >= ? and ts_ms <= ?${filters.sql}
          group by 1 order by 2 desc`,
        from,
        to,
        ...filters.params,
      ),
    );

    const pick = (dim: string) =>
      dims
        .filter((r) => r.dim === dim)
        .map((r) => ({ key: String(r.key), count: Number(r.count) }))
        .sort((a, b) => b.count - a.count);

    const country = pick("country");
    return {
      from,
      to,
      scope,
      interval: label,
      step,
      totals,
      services,
      client: pick("client"),
      platform: pick("platform"),
      status: pick("status"),
      country,
      paths: pick("path"),
      hasGeo: country.some((r) => r.key !== "??"),
    };
  });

  return c.json(body);
});

const GROUPS: Record<
  string,
  { expr: string; names: string[] | null; label: string }
> = {
  service: { expr: "service", names: null, label: "by service" },
  platform: {
    expr: "coalesce(platform, 'unknown')",
    names: ["windows", "macos", "linux", "android", "ios", "other", "unknown"],
    label: "by platform",
  },
  client: {
    expr: "client_type",
    names: ["human", "bot", "unknown"],
    label: "by client",
  },
  status: {
    expr: "(status / 100) || 'xx'",
    names: ["2xx", "3xx", "4xx", "5xx"],
    label: "by status",
  },
};

app.get("/api/series", (c) => {
  const { from, to } = windowOf(c);
  const { step, label } = pickStep(to - from);
  const scope = scopeOf(c);
  const filters = filtersOf(c);
  const group = GROUPS[c.req.query("group") ?? ""] ? (c.req.query("group") as string) : "client";
  const { expr, names: fixed } = GROUPS[group];

  const body = memo(`se:${scope ?? "*"}:${filters.key}:${group}:${from}:${to}`, () => {
    const where = (scope ? " and service = ?" : "") + filters.sql;
    const wparams = [...(scope ? [scope] : []), ...filters.params];

    const rows = q(
      `select ${expr} as key, (ts_ms / ${step}) * ${step} as bucket, count(*) as count
         from event
        where ts_ms >= ? and ts_ms <= ?${where}
        group by 1, 2
        order by 2`,
      from,
      to,
      ...wparams,
    );

    const first = Math.ceil(from / step) * step;
    const last = Math.floor(to / step) * step;
    const x: number[] = [];
    for (let t = first; t <= last; t += step) x.push(t / 1000);

    // Fixed order per dimension so a category keeps its colour as windows move.
    const names =
      fixed ??
      (q("select name from service order by name") as { name: string }[]).map((r) => r.name);

    const values = new Map<string, Map<number, number>>(names.map((n) => [n, new Map()]));
    for (const r of rows) {
      const bucket = Math.floor(Number(r.bucket) / 1000);
      const key = String(r.key);
      if (!values.has(key)) values.set(key, new Map());
      values.get(key)!.set(bucket, Number(r.count));
    }

    const series = [...values.entries()].map(([name, buckets]) => ({
      name,
      total: [...buckets.values()].reduce((a, b) => a + b, 0),
      values: x.map((t) => buckets.get(t) ?? 0),
    }));

    return { from, to, scope, group, interval: label, step, x, series };
  });

  return c.json(body);
});

app.get("/api/requests", (c) => {
  const { from, to } = windowOf(c);
  const scope = scopeOf(c);
  const filters = filtersOf(c);
  const limit = Math.min(500, Math.max(1, Number(c.req.query("limit")) || 50));
  const where = (scope ? " and service = ?" : "") + filters.sql;
  const params = [...(scope ? [scope] : []), ...filters.params];

  const rows = q(
    `select ts_ms, service, method, path, status, client_type, client_reason,
            platform, country, client_ip, bytes, duration_ms
       from event
      where ts_ms >= ? and ts_ms <= ?${where}
      order by ts_ms desc limit ?`,
    from,
    to,
    ...params,
    limit,
  );
  return c.json({ rows, limit });
});

// ---------------------------------------------------------------------------
// Audience views. Source: the temporary Umami import in `view`. Same window,
// same bucket rules, but a different truth: humans that ran JavaScript.
// ---------------------------------------------------------------------------

function audienceWindow(c: { req: { query: (k: string) => string | undefined } }) {
  const { from, to } = windowOf(c);
  const service = c.req.query("service");
  const scoped = service && service !== "all";
  return {
    from,
    to,
    where: scoped ? " and service = ?" : "",
    params: scoped ? [service as string] : ([] as string[]),
  };
}

app.get("/api/audience/overview", (c) => {
  const { from, to, where, params } = audienceWindow(c);
  const { step, label } = pickStep(to - from);

  const body = memo(`aud:${where}:${params.join(",")}:${from}:${to}`, () => {
    const totals = q(
      `select count(*) as views, count(distinct session) as sessions
         from view where ts_ms >= ? and ts_ms <= ?${where}`,
      from,
      to,
      ...params,
    )[0];

    const depth = q(
      `select n as key, count(*) as count from (
         select session, count(*) as n from view
          where ts_ms >= ? and ts_ms <= ?${where} group by 1
       ) group by 1 order by 1`,
      from,
      to,
      ...params,
    );

    const sessions = Number(totals.sessions) || 0;
    const bounces = depth.find((r) => Number(r.key) === 1)?.count ?? 0;
    const totalViews = depth.reduce((a, r) => a + Number(r.count) * Number(r.key), 0);

    // View-scoped dimensions count rows; session-scoped ones count visits, so
    // a panel's percentages add up against the total it is shown with.
    const group = (expr: string, by: "views" | "sessions", limit = 12) =>
      q(
        `select ${expr} as key, ${
          by === "sessions" ? "count(distinct session)" : "count(*)"
        } as count
           from view where ts_ms >= ? and ts_ms <= ?${where}
          group by 1 order by 2 desc limit ${limit}`,
        from,
        to,
        ...params,
      );

    const paths = q(
      `select v.path as key,
              (select x.title from view x
                where x.path = v.path and x.ts_ms >= ? and x.ts_ms <= ?
                  and x.title is not null
                order by x.ts_ms desc limit 1) as title,
              count(*) as count
         from view v where v.ts_ms >= ? and v.ts_ms <= ?${where.replace("service", "v.service")}
        group by 1 order by 3 desc limit 30`,
      from,
      to,
      from,
      to,
      ...params,
    );

    return {
      from,
      to,
      interval: label,
      step,
      totals: {
        views: Number(totals.views),
        sessions,
        bounces: Number(bounces),
        pagesPerSession: sessions ? totalViews / sessions : 0,
      },
      paths,
      referrers: group("coalesce(nullif(referrer_domain, ''), '(direct)')", "views"),
      device: group("coalesce(device, 'unknown')", "sessions"),
      browser: group("coalesce(browser, 'unknown')", "sessions"),
      os: group("coalesce(os, 'unknown')", "sessions"),
      country: group("coalesce(country, '??')", "sessions"),
      language: group("coalesce(language, 'unknown')", "sessions"),
      depth,
    };
  });

  return c.json(body);
});

/** Dimensions the audience chart can split into one line per kind. */
const AUD_GROUPS: Record<string, string> = {
  country: "coalesce(country, '??')",
  device: "coalesce(device, 'unknown')",
  browser: "coalesce(browser, 'unknown')",
  os: "coalesce(os, 'unknown')",
  language: "coalesce(language, 'unknown')",
  referrer: "coalesce(nullif(referrer_domain, ''), '(direct)')",
  path: "path",
  screen: "coalesce(screen, 'unknown')",
  query: "coalesce(nullif(query, ''), '(none)')",
};

const SERIES_LIMIT = 9;

app.get("/api/audience/series", (c) => {
  const { from, to, where, params } = audienceWindow(c);
  const { step, label } = pickStep(to - from);
  const groupParam = c.req.query("group") ?? "none";
  const group = AUD_GROUPS[groupParam] ? groupParam : "none";

  const body = memo(`audse:${group}:${where}:${params.join(",")}:${from}:${to}`, () => {
    const first = Math.ceil(from / step) * step;
    const last = Math.floor(to / step) * step;
    const x: number[] = [];
    for (let t = first; t <= last; t += step) x.push(t / 1000);

    if (group !== "none") {
      const expr = AUD_GROUPS[group];
      const rows = q(
        `select ${expr} as key, (ts_ms / ${step}) * ${step} as bucket, count(*) as count
           from view where ts_ms >= ? and ts_ms <= ?${where}
          group by 1, 2 order by 2`,
        from,
        to,
        ...params,
      );

      const byKey = new Map<string, Map<number, number>>();
      const totals = new Map<string, number>();
      for (const r of rows) {
        const key = String(r.key);
        const bucket = Math.floor(Number(r.bucket) / 1000);
        const count = Number(r.count);
        if (!byKey.has(key)) byKey.set(key, new Map());
        byKey.get(key)!.set(bucket, count);
        totals.set(key, (totals.get(key) ?? 0) + count);
      }

      // One line per kind, capped so the chart stays readable. Everything past
      // the cap is folded into an explicit "other" line, never dropped.
      const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1]);
      const top = ranked.slice(0, SERIES_LIMIT).map(([key]) => key);
      const rest = ranked.slice(SERIES_LIMIT).map(([key]) => key);
      const names = [...top];
      if (rest.length) names.push("other");

      const series = names.map((name) => {
        const values = x.map((t) => {
          const bucket = t;
          if (name === "other") {
            return rest.reduce((sum, key) => sum + (byKey.get(key)?.get(bucket) ?? 0), 0);
          }
          return byKey.get(name)?.get(bucket) ?? 0;
        });
        return { name, total: values.reduce((a, b) => a + b, 0), values };
      });

      return { from, to, group, categories: ranked.length, interval: label, step, x, series };
    }

    const rows = q(
      `select (ts_ms / ${step}) * ${step} as bucket, count(*) as count
         from view where ts_ms >= ? and ts_ms <= ?${where}
        group by 1 order by 1`,
      from,
      to,
      ...params,
    );

    // Sessions are counted where they start, not in every bucket they touch,
    // so the series totals add up to the overview's distinct-session count.
    const starts = q(
      `select (start / ${step}) * ${step} as bucket, count(*) as count from (
         select session, min(ts_ms) as start from view
          where ts_ms >= ? and ts_ms <= ?${where} group by 1
       ) group by 1 order by 1`,
      from,
      to,
      ...params,
    );

    const views = new Map<number, number>();
    const sessions = new Map<number, number>();
    for (const r of rows) views.set(Math.floor(Number(r.bucket) / 1000), Number(r.count));
    for (const r of starts) sessions.set(Math.floor(Number(r.bucket) / 1000), Number(r.count));

    return {
      from,
      to,
      interval: label,
      step,
      x,
      series: [
        { name: "views", total: [...views.values()].reduce((a, b) => a + b, 0), values: x.map((t) => views.get(t) ?? 0) },
        { name: "sessions", total: [...sessions.values()].reduce((a, b) => a + b, 0), values: x.map((t) => sessions.get(t) ?? 0) },
      ],
    };
  });

  return c.json(body);
});

serve({ fetch: app.fetch, port: Number(process.env.PORT) || 8787 }, (info) => {
  console.log(`api on http://localhost:${info.port}  db=${DB_PATH}`);
});
