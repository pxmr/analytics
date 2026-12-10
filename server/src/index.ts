import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DB_PATH = process.env.DB ?? path.join(ROOT, "data", "analytics.db");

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

// Same window asked twice (a reload, a zoom, a re-render) should not pay for
// the scan again. The local snapshot does not change under a running server.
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
      range: q("select min(ts_ms) as min, max(ts_ms) as max from view")[0],
    })),
  ),
);

// ---------------------------------------------------------------------------
// Audience. Source: the temporary Umami import in `view`. Humans that ran
// JavaScript, one site for now. See scripts/umami-import.py.
// ---------------------------------------------------------------------------

/** Dimensions the audience chart can split into one line per kind, and that a
 *  legend chip can exclude from the whole query. */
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
  city: "coalesce(nullif(city, ''), 'unknown')",
  region: "coalesce(nullif(region, ''), 'unknown')",
  referrer_path: "coalesce(nullif(referrer_path, ''), '(direct)')",
  title: "coalesce(nullif(title, ''), '(no title)')",
};

/** exclude=device:mobile — an exclusion applies to every dimension and panel,
 *  not just to the line it was clicked on. */
/** A missing value is not a category: rank it last however large it is. */
const isUnknown = (key: string) => key === "??" || key.toLowerCase() === "unknown";

const byCount = (a: { key: string; count: number }, b: { key: string; count: number }) =>
  Number(isUnknown(a.key)) - Number(isUnknown(b.key)) || b.count - a.count;

function byDimOf(
  c: { req: { queries: (k: string) => string[] | undefined } },
  param: string,
): Record<string, string[]> {
  const raw = c.req.queries(param) ?? [];
  const byDim: Record<string, string[]> = {};
  for (const item of raw) {
    const i = item.indexOf(":");
    if (i < 1) continue;
    const dim = item.slice(0, i);
    const value = item.slice(i + 1);
    if (!AUD_GROUPS[dim] || value === "") continue;
    byDim[dim] = [...new Set([...(byDim[dim] ?? []), value])];
  }
  for (const dim of Object.keys(byDim)) byDim[dim].sort();
  return byDim;
}

const dimKey = (byDim: Record<string, string[]>, join: string) =>
  Object.keys(byDim)
    .sort()
    .map((d) => `${d}${join}${byDim[d].join(",")}`)
    .join("|") || "-";

/** include=device:mobile — positive selection. op decides how the dimensions
 *  combine: AND narrows, OR takes the union. Values inside one dimension are
 *  always ORed. */
function inclusionSql(
  byDim: Record<string, string[]>,
  skip?: string,
  op: "and" | "or" = "and",
) {
  const parts: string[] = [];
  const params: string[] = [];
  for (const dim of Object.keys(byDim).sort()) {
    if (dim === skip) continue;
    const values = byDim[dim];
    if (!values.length) continue;
    parts.push(`${AUD_GROUPS[dim]} IN (${values.map(() => "?").join(",")})`);
    params.push(...values);
  }
  if (!parts.length) return { sql: "", params };
  const joined = parts.join(op === "or" ? " or " : " and ");
  return { sql: ` and ${op === "or" ? `(${joined})` : joined}`, params };
}

/** exclude=device:mobile — negative selection, applied the same way. */
function exclusionSql(byDim: Record<string, string[]>, skip?: string) {
  const parts: string[] = [];
  const params: string[] = [];
  for (const dim of Object.keys(byDim).sort()) {
    if (dim === skip) continue;
    const values = byDim[dim];
    if (!values.length) continue;
    parts.push(`${AUD_GROUPS[dim]} NOT IN (${values.map(() => "?").join(",")})`);
    params.push(...values);
  }
  return { sql: parts.length ? " and " + parts.join(" and ") : "", params };
}

function audienceWindow(c: {
  req: { query: (k: string) => string | undefined; queries: (k: string) => string[] | undefined };
}) {
  const { from, to } = windowOf(c);
  const service = c.req.query("service");
  const scoped = service && service !== "all";
  const scopeSql = scoped ? " and service = ?" : "";
  const scopeParams = scoped ? [service as string] : [];
  const op = c.req.query("op") === "or" ? "or" : "and";
  const inc = byDimOf(c, "include");
  const exc = byDimOf(c, "exclude");
  const included = inclusionSql(inc, undefined, op);
  const excluded = exclusionSql(exc);
  return {
    from,
    to,
    scopeSql,
    scopeParams,
    where: scopeSql + included.sql + excluded.sql,
    params: [...scopeParams, ...included.params, ...excluded.params],
    key: `i:${dimKey(inc, "=")};op:${op};e:${dimKey(exc, "!=")}`,
    inc,
    exc,
    op,
  };
}

app.get("/api/audience/overview", (c) => {
  const { from, to, scopeSql, scopeParams, key, inc, exc, op } = audienceWindow(c);
  const { step, label } = pickStep(to - from);

  // A panel ignores the include/exclude of its own dimension, so an active
  // selection can still be widened from the panel it came from.
  const whereFor = (skip?: string) => {
    const i = inclusionSql(inc, skip, op);
    const e = exclusionSql(exc, skip);
    return { sql: scopeSql + i.sql + e.sql, params: [...scopeParams, ...i.params, ...e.params] };
  };

  const body = memo(`aud:${key}:${from}:${to}`, () => {
    const all = whereFor();
    const totals = q(
      `select count(*) as views, count(distinct session) as sessions,
              count(distinct visit_id) as visits
         from view where ts_ms >= ? and ts_ms <= ?${all.sql}`,
      from,
      to,
      ...all.params,
    )[0];

    const depth = q(
      `select n as key, count(*) as count from (
         select session, count(*) as n from view
          where ts_ms >= ? and ts_ms <= ?${all.sql} group by 1
       ) group by 1 order by 1`,
      from,
      to,
      ...all.params,
    );

    const sessions = Number(totals.sessions) || 0;
    const bounces = depth.find((r) => Number(r.key) === 1)?.count ?? 0;
    const totalViews = depth.reduce((a, r) => a + Number(r.count) * Number(r.key), 0);

    // `count` is the panel's own scope (its dimension's filter set aside) and
    // drives the order; `matched` applies every filter, so it is the part of a
    // row that the current selection covers.
    const group = (expr: string, by: "views" | "sessions", dim: string, limit = 12) => {
      const agg = by === "sessions" ? "count(distinct session)" : "count(*)";
      // Order ignores every inclusion, so the list never reorders when a value
      // is selected; only exclusions shape it.
      const base = {
        sql: scopeSql + exclusionSql(exc).sql,
        params: [...scopeParams, ...exclusionSql(exc).params],
      };
      const full = whereFor();

      const rows = q(
        `select ${expr} as key, ${agg} as count
           from view where ts_ms >= ? and ts_ms <= ?${base.sql}
          group by 1 order by 2 desc limit ${limit}`,
        from,
        to,
        ...base.params,
      );

      const matched = q(
        `select ${expr} as key, ${agg} as count
           from view where ts_ms >= ? and ts_ms <= ?${full.sql}
          group by 1`,
        from,
        to,
        ...full.params,
      );
      const matches = new Map(matched.map((r) => [String(r.key), Number(r.count)]));

      // One segment per selected value, whatever dimension it belongs to, so a
      // row can show "firefox" and "linux" as separate shares. They are
      // marginals under the exclusions: two selections may overlap.
      // Segments are exclusive and ordered: each selected value counts only the
      // sessions not already claimed by an earlier selection, so the segments
      // never double-count and never add up past the bar.
      const incDims = Object.keys(inc).sort();
      const parts = new Map<string, { key: string; count: number }[]>();
      const previous: { dim: string; value: string }[] = [];
      for (const selDim of incDims) {
        for (const value of inc[selDim]) {
          const extra = previous.map((p) => ` and ${AUD_GROUPS[p.dim]} != ?`).join("");
          const partRows = q(
            `select ${expr} as key, ${agg} as count
               from view where ts_ms >= ? and ts_ms <= ?${base.sql}${extra}
                 and ${AUD_GROUPS[selDim]} = ?
              group by 1`,
            from,
            to,
            ...base.params,
            ...previous.map((p) => p.value),
            value,
          );
          for (const r of partRows) {
            const key = String(r.key);
            if (!parts.has(key)) parts.set(key, []);
            parts.get(key)!.push({ key: value, count: Number(r.count) });
          }
          previous.push({ dim: selDim, value });
        }
      }

      return rows
        .map((r) => {
          const key = String(r.key);
          return {
            key,
            count: Number(r.count),
            matched: matches.get(key) ?? 0,
            ...(parts.has(key) ? { parts: parts.get(key) } : {}),
          };
        })
        .sort(byCount);
    };

    const dimTotal = (dim: string, by: "views" | "sessions") => {
      const i = inclusionSql({}, dim, op);
      const e = exclusionSql(exc, dim);
      const w = { sql: scopeSql + i.sql + e.sql, params: [...scopeParams, ...i.params, ...e.params] };
      return Number(
        q(
          `select ${by === "sessions" ? "count(distinct session)" : "count(*)"} as n
             from view where ts_ms >= ? and ts_ms <= ?${w.sql}`,
          from,
          to,
          ...w.params,
        )[0].n,
      );
    };

    const panelTotals = {
      device: dimTotal("device", "sessions"),
      browser: dimTotal("browser", "sessions"),
      os: dimTotal("os", "sessions"),
      country: dimTotal("country", "sessions"),
      screen: dimTotal("screen", "sessions"),
      referrer: dimTotal("referrer", "views"),
      path: dimTotal("path", "views"),
    };

    const pathRows = group("path", "views", "path", 16);
    const titles = pathRows.length
      ? q(
          `select v.path as key,
                  (select x.title from view x
                    where x.path = v.path and x.ts_ms >= ? and x.ts_ms <= ?
                      and x.title is not null
                    order by x.ts_ms desc limit 1) as title
             from view v
            where v.ts_ms >= ? and v.ts_ms <= ?
              and v.path in (${pathRows.map(() => "?").join(",")})
            group by 1`,
          from,
          to,
          from,
          to,
          ...pathRows.map((r) => r.key),
        )
      : [];
    const titleByPath = new Map(titles.map((t) => [String(t.key), t.title]));
    const paths = pathRows.map((r) => ({ ...r, title: titleByPath.get(r.key) ?? null }));

    return {
      from,
      to,
      filters: key,
      interval: label,
      step,
      totals: {
        views: Number(totals.views),
        sessions,
        visits: Number(totals.visits),
        bounces: Number(bounces),
        pagesPerSession: sessions ? totalViews / sessions : 0,
      },
      paths,
      panelTotals,
      referrers: group(
        "coalesce(nullif(referrer_domain, ''), '(direct)')",
        "views",
        "referrer",
        16,
      ),
      device: group("coalesce(device, 'unknown')", "sessions", "device"),
      browser: group("coalesce(browser, 'unknown')", "sessions", "browser"),
      os: group("coalesce(os, 'unknown')", "sessions", "os"),
      country: group("coalesce(country, '??')", "sessions", "country"),
      screen: group("coalesce(screen, 'unknown')", "sessions", "screen"),
      language: group("coalesce(language, 'unknown')", "sessions", "language"),
      depth,
    };
  });

  return c.json(body);
});

app.get("/api/audience/series", (c) => {
  const { from, to, where, params, key, inc, exc, op, scopeSql, scopeParams } = audienceWindow(c);
  const { step, label } = pickStep(to - from);
  const groupParam = c.req.query("group") ?? "none";
  const group = AUD_GROUPS[groupParam] ? groupParam : "none";

  const body = memo(`audse:${group}:${where}:${params.join(",")}:${key}:${from}:${to}`, () => {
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

      // Every category gets its own line. Nothing is folded into an "other"
      // bucket and nothing is dropped, however long the tail is.
      const ranked = [...totals.entries()].sort(
        (a, b) => Number(isUnknown(a[0])) - Number(isUnknown(b[0])) || b[1] - a[1],
      );
      const series = ranked.map(([name]) => {
        const values = x.map((t) => byKey.get(name)?.get(t) ?? 0);
        return { name, total: values.reduce((a, b) => a + b, 0), values };
      });

      // Counts for the legend, ignoring the exclusion of this dimension itself
      // and honouring every other one, so an excluded chip can still show what
      // it would contribute and be re-enabled.
      // The chip list for this dimension ignores its own include/exclude, so an
      // active selection can still be widened or removed.
      const self = inclusionSql(inc, group, op);
      const selfEx = exclusionSql(exc, group);
      const all = q(
        `select ${AUD_GROUPS[group]} as key, count(*) as count
           from view where ts_ms >= ? and ts_ms <= ?${scopeSql}${self.sql}${selfEx.sql}
          group by 1 order by 2 desc`,
        from,
        to,
        ...scopeParams,
        ...self.params,
        ...selfEx.params,
      );

      return {
        from,
        to,
        group,
        categories: all.map((r) => ({ key: String(r.key), count: Number(r.count) })),
        interval: label,
        step,
        x,
        series,
      };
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

    // Visits start once, like sessions, so their series sums to the KPI too.
    const visitStarts = q(
      `select (start / ${step}) * ${step} as bucket, count(*) as count from (
         select visit_id, min(ts_ms) as start from view
          where ts_ms >= ? and ts_ms <= ?${where} group by 1
       ) group by 1 order by 1`,
      from,
      to,
      ...params,
    );

    const views = new Map<number, number>();
    const sessions = new Map<number, number>();
    const visits = new Map<number, number>();
    for (const r of rows) views.set(Math.floor(Number(r.bucket) / 1000), Number(r.count));
    for (const r of starts) sessions.set(Math.floor(Number(r.bucket) / 1000), Number(r.count));
    for (const r of visitStarts) visits.set(Math.floor(Number(r.bucket) / 1000), Number(r.count));

    return {
      from,
      to,
      interval: label,
      step,
      x,
      series: [
        {
          name: "views",
          total: [...views.values()].reduce((a, b) => a + b, 0),
          values: x.map((t) => views.get(t) ?? 0),
        },
        {
          name: "sessions",
          total: [...sessions.values()].reduce((a, b) => a + b, 0),
          values: x.map((t) => sessions.get(t) ?? 0),
        },
        {
          name: "visits",
          total: [...visits.values()].reduce((a, b) => a + b, 0),
          values: x.map((t) => visits.get(t) ?? 0),
        },
      ],
    };
  });

  return c.json(body);
});

const STATIC_DIR = process.env.STATIC_DIR ?? path.join(ROOT, "web", "dist");
if (existsSync(STATIC_DIR)) {
  app.get("/", serveStatic({ root: STATIC_DIR, path: "index.html" }));
  app.get("/*", serveStatic({ root: STATIC_DIR }));
}

serve(
  {
    fetch: app.fetch,
    hostname: process.env.HOST ?? "127.0.0.1",
    port: Number(process.env.PORT) || 8787,
  },
  (info) => {
    console.log(`api on http://${info.address}:${info.port}  db=${DB_PATH}`);
  },
);
