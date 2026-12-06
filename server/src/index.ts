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

  const body = memo(`ov:${scope ?? "*"}:${from}:${to}`, () => {
    const sf = scope ? " and service = ?" : "";
    const sp = scope ? [scope] : [];

    const totals = q(
      `select count(*) as total, count(distinct visitor) as visitors, count(distinct client_ip) as ips
         from event where ts_ms >= ? and ts_ms <= ?${sf}`,
      from,
      to,
      ...sp,
    )[0];

    // One materialised scan, then cheap groups over it. Splitting this into a
    // query per dimension costs a table scan each (~1.2s vs ~0.6s for a week).
    const dims = q(
      `WITH f AS MATERIALIZED (
         SELECT service, client_type, platform, (status / 100) || 'xx' AS st,
                path, coalesce(country, '??') AS country
           FROM event WHERE ts_ms >= ? AND ts_ms <= ?${sf}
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
      ...sp,
    );

    // The scope chips need every service's volume even while one is selected,
    // so this one is deliberately not filtered by the current scope.
    const services = memo(`svc:${from}:${to}`, () =>
      q(
        `select service as key, count(*) as count
           from event where ts_ms >= ? and ts_ms <= ?
          group by 1 order by 2 desc`,
        from,
        to,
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
  const group = GROUPS[c.req.query("group") ?? ""] ? (c.req.query("group") as string) : "client";
  const { expr, names: fixed } = GROUPS[group];

  const body = memo(`se:${scope ?? "*"}:${group}:${from}:${to}`, () => {
    const sf = scope ? " and service = ?" : "";
    const sp = scope ? [scope] : [];

    const rows = q(
      `select ${expr} as key, (ts_ms / ${step}) * ${step} as bucket, count(*) as count
         from event
        where ts_ms >= ? and ts_ms <= ?${sf}
        group by 1, 2
        order by 2`,
      from,
      to,
      ...sp,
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
  const sf = scope ? " and service = ?" : "";
  const rows = q(
    `select ts_ms, service, method, path, status, client_type, client_reason,
            platform, country, bytes, duration_ms
       from event
      where ts_ms >= ? and ts_ms <= ?${sf}
      order by ts_ms desc limit 200`,
    from,
    to,
    ...(scope ? [scope] : []),
  );
  return c.json({ rows });
});

serve({ fetch: app.fetch, port: Number(process.env.PORT) || 8787 }, (info) => {
  console.log(`api on http://localhost:${info.port}  db=${DB_PATH}`);
});
