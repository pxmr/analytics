import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { compress } from "hono/compress";
import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateSignature } from "./signatures.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DB_PATH = process.env.DB ?? path.join(ROOT, "data", "analytics.db");

const db = new DatabaseSync(DB_PATH);

// Materialize the signature verdict once per snapshot instead of running a
// JavaScript function for every row of every filtered query. The column is
// kept on `view` so SQL grouping/filtering stays a plain column read.
if (!db.prepare("pragma table_info(view)").all().some((r) => r.name === "signature")) {
  db.exec("ALTER TABLE view ADD COLUMN signature TEXT");
}
{
  const rows = db
    .prepare("select id, device, browser, os, screen from view")
    .all() as { id: number; device: string | null; browser: string | null; os: string | null; screen: string | null }[];
  const cache = new Map<string, string>();
  const update = db.prepare("update view set signature = ? where id = ?");
  db.exec("begin");
  try {
    for (const row of rows) {
      const key = JSON.stringify([row.device, row.browser, row.os, row.screen]);
      let state = cache.get(key);
      if (state === undefined) {
        state = validateSignature({
          device: row.device,
          browser: row.browser,
          os: row.os,
          screen: row.screen,
        }).state;
        cache.set(key, state);
      }
      update.run(state, row.id);
    }
    db.exec("commit");
  } catch (error) {
    db.exec("rollback");
    throw error;
  }
}

db.exec(
  "pragma cache_size = -65536; pragma temp_store = memory; pragma mmap_size = 268435456;",
);

const stmtCache = new Map<string, ReturnType<typeof db.prepare>>();
const q = (sql: string, ...params: (string | number)[]) => {
  let stmt = stmtCache.get(sql);
  if (!stmt) {
    stmt = db.prepare(sql);
    if (stmtCache.size >= 256) stmtCache.delete(stmtCache.keys().next().value!);
    stmtCache.set(sql, stmt);
  }
  return stmt.all(...params) as Record<string, string | number | null>[];
};
const VIEW_COLUMNS = new Set(
  q("pragma table_info(view)").map((row) => String(row.name)),
);
const ENTRY_REFERRER = VIEW_COLUMNS.has("entry_referrer")
  ? "coalesce(nullif(entry_referrer, ''), '(direct)')"
  : "coalesce(nullif(referrer_domain, ''), '(direct)')";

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
app.use(compress());

app.get("/api/meta", (c) =>
  c.json(
    memo("meta", () => ({
      range: q("select min(ts_ms) as min, max(ts_ms) as max from view")[0],
      services: q(
        "select service as key, count(*) as count from view group by 1 order by 2 desc, 1",
      ).map((r) => ({ key: String(r.key), count: Number(r.count) })),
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
  service: "service",
  country: "coalesce(country, '??')",
  device: "coalesce(device, 'unknown')",
  browser: "coalesce(browser, 'unknown')",
  os: "coalesce(os, 'unknown')",
  language: "coalesce(language, 'unknown')",
  referrer: ENTRY_REFERRER,
  path: "path",
  page: "path || case when query is not null and query <> '' then '?' || query else '' end",
  screen: "coalesce(screen, 'unknown')",
  signature: "coalesce(signature, 'unknown')",
  query: "coalesce(nullif(query, ''), '(none)')",
  city: "coalesce(nullif(city, ''), 'unknown')",
  region: "coalesce(nullif(region, ''), 'unknown')",
  referrer_path: "coalesce(nullif(referrer_path, ''), '(direct)')",
  title: "coalesce(nullif(title, ''), '(no title)')",
  depth: "coalesce(cast(depth as text), 'unknown')",
};

/** Dimensions that have a panel, and whether the panel counts views or
 *  sessions. The panel endpoint returns all rows for an expanded card. */
type AudienceGrain = "views" | "sessions" | "visits";
const grainSql = (by: AudienceGrain) =>
  by === "sessions"
    ? "count(distinct session)"
    : by === "visits"
      ? "count(distinct visit_id)"
      : "count(*)";

const PANEL_DIMS: Record<string, { by: AudienceGrain }> = {
  device: { by: "sessions" },
  browser: { by: "sessions" },
  os: { by: "sessions" },
  country: { by: "sessions" },
  screen: { by: "sessions" },
  signature: { by: "sessions" },
  language: { by: "sessions" },
  depth: { by: "sessions" },
  referrer: { by: "visits" },
  path: { by: "views" },
  page: { by: "views" },
};

/** Grouped chart lines count the same grain as the matching panel: visitor
 *  dimensions count sessions, referrer dimensions count visits, page
 *  dimensions count views. */
const SERIES_GRAINS: Record<string, AudienceGrain> = {
  service: "sessions",
  country: "sessions",
  device: "sessions",
  browser: "sessions",
  os: "sessions",
  language: "sessions",
  screen: "sessions",
  signature: "sessions",
  city: "sessions",
  region: "sessions",
  depth: "sessions",
  referrer: "visits",
  referrer_path: "visits",
  path: "views",
  page: "views",
  query: "views",
  title: "views",
};

/** exclude=device:mobile. An exclusion applies to every dimension and panel,
 *  not just to the line it was clicked on. */
/** A missing value is not a category: rank it last however large it is. */
const isUnknown = (key: string) => key === "??" || key.toLowerCase() === "unknown";

const byCount = (a: { key: string; count: number }, b: { key: string; count: number }) =>
  Number(isUnknown(a.key)) - Number(isUnknown(b.key)) ||
  b.count - a.count ||
  (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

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

/** include=device:mobile. Positive selection. op decides how the dimensions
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

/** exclude=device:mobile. Negative selection, applied the same way. */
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
    scope: scoped ? (service as string) : "all",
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

app.get("/api/audience/visits", (c) => {
  const { from, to, scope, key, where, params } = audienceWindow(c);

  const body = memo(`visits:${scope}:${key}:${from}:${to}`, () => {
    const rows = q(
      `select visit_id, path, query, referrer_domain, ${
        VIEW_COLUMNS.has("entry_referrer") ? "entry_referrer" : "null as entry_referrer"
      }
         from view
        where ts_ms >= ? and ts_ms <= ?${where} and visit_id is not null
        order by visit_id, ts_ms, id`,
      from,
      to,
      ...params,
    );

    const visits = new Map<
      string,
      { source: string; steps: { path: string; query: string | null }[] }
    >();
    for (const row of rows) {
      const id = String(row.visit_id);
      let visit = visits.get(id);
      if (!visit) {
        const entry =
          typeof row.entry_referrer === "string" ? row.entry_referrer : "";
        const domain =
          entry || (typeof row.referrer_domain === "string" ? row.referrer_domain : "");
        visit = { source: domain || "(direct)", steps: [] };
        visits.set(id, visit);
      }
      const query = row.query == null ? "" : String(row.query);
      visit.steps.push({ path: String(row.path ?? ""), query: query || null });
    }

    const sourceCounts = new Map<string, number>();
    const entryCounts = new Map<string, { source: string; target: string; count: number }>();
    const pathCounts = new Map<
      string,
      { paths: string[]; queries: (string | null)[]; count: number }
    >();
    for (const visit of visits.values()) {
      sourceCounts.set(visit.source, (sourceCounts.get(visit.source) ?? 0) + 1);
      const target = visit.steps[0]?.path ?? "";
      const entryKey = JSON.stringify([visit.source, target]);
      const entry = entryCounts.get(entryKey);
      if (entry) entry.count++;
      else entryCounts.set(entryKey, { source: visit.source, target, count: 1 });
      const paths = visit.steps.map((step) => step.path);
      const queries = visit.steps.map((step) => step.query);
      const pathKey = JSON.stringify(visit.steps.map((step) => [step.path, step.query ?? ""]));
      const existing = pathCounts.get(pathKey);
      if (existing) existing.count++;
      else pathCounts.set(pathKey, { paths, queries, count: 1 });
    }

    return {
      from,
      to,
      visits: visits.size,
      pathCount: pathCounts.size,
      sources: [...sourceCounts.entries()]
        .map(([key, count]) => ({ key, count }))
        .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key)),
      entries: [...entryCounts.values()].sort(
        (a, b) =>
          b.count - a.count ||
          a.source.localeCompare(b.source) ||
          a.target.localeCompare(b.target),
      ),
      paths: [...pathCounts.values()]
        .map((p) => ({ ...p, views: p.count * p.paths.length }))
        .sort(
          (a, b) =>
            b.count - a.count ||
            b.paths.length - a.paths.length ||
            a.paths.join("\u0000").localeCompare(b.paths.join("\u0000")) ||
            a.queries.join("\u0000").localeCompare(b.queries.join("\u0000")),
        ),
    };
  });

  return c.json(body);
});

app.get("/api/audience/sessions", (c) => {
  const { from, to, scope, key, where, params } = audienceWindow(c);
  const rawQuery = (c.req.query("q") ?? "").trim();
  const limitParam = c.req.query("limit");
  const all = limitParam === "all";
  const limit = all
    ? -1
    : Math.min(200, Math.max(1, Number(limitParam) || 25));
  const offset = all ? 0 : Math.max(0, Number(c.req.query("offset")) || 0);

  const body = memo(
    `sessions:${scope}:${key}:${from}:${to}:${rawQuery}:${limit}:${offset}`,
    () => {
      const windowParams = [from, to, ...params];
      // Ordered first/last metadata is encoded with a fixed-width (ts, id)
      // prefix, then read back in SQL. This replaces two window-function passes
      // per session with one grouped aggregate over the filtered rows.
      const summary = `
        with filtered as (
          select id, ts_ms, session, visit_id, path, device, browser, os, screen,
                 language, country, region, city,
                 ${ENTRY_REFERRER} as entry_source
            from view
           where ts_ms >= ? and ts_ms <= ?${where} and session is not null
        )
        select session,
               min(ts_ms) as first_ts,
               max(ts_ms) as last_ts,
               count(*) as pageviews,
               count(distinct visit_id) as visits,
               substr(min(printf('%020d%012d', ts_ms, id) || entry_source), 33) as entry_source,
               substr(max(printf('%020d%012d', ts_ms, id) || entry_source), 33) as latest_source,
               substr(min(printf('%020d%012d', ts_ms, id) || path), 33) as landing,
               substr(max(printf('%020d%012d', ts_ms, id) || path), 33) as exit,
               max(device) as device,
               max(browser) as browser,
               max(os) as os,
               max(screen) as screen,
               max(language) as language,
               max(country) as country,
               max(region) as region,
               max(city) as city
          from filtered
         group by session
      `;
      const term = rawQuery.toLowerCase();
      const searchSql = term
        ? ` where (session like ? or landing like ? or exit like ? or entry_source like ?
                   or device like ? or browser like ? or os like ? or country like ?)`
        : "";
      const searchParams = term
        ? Array.from({ length: 8 }, () => `%${term}%`)
        : [];
      const totalSql = term
        ? `with summary as (${summary}) select count(*) as n from summary${searchSql}`
        : `select count(distinct session) as n from view
            where ts_ms >= ? and ts_ms <= ?${where} and session is not null`;
      const total = Number(q(totalSql, ...windowParams, ...searchParams)[0].n);
      const rows = q(
        `with summary as (${summary})
         select * from summary${searchSql}
          order by last_ts desc, session asc${all ? "" : " limit ? offset ?"}`,
        ...windowParams,
        ...searchParams,
        ...(all ? [] : [limit, offset]),
      );
      return {
        from,
        to,
        total,
        limit: all ? rows.length : limit,
        offset,
        sessions: rows.map((r) => {
          const device = r.device == null ? null : String(r.device);
          const browser = r.browser == null ? null : String(r.browser);
          const os = r.os == null ? null : String(r.os);
          const screen = r.screen == null ? null : String(r.screen);
          return {
            session: String(r.session),
            first_ts: Number(r.first_ts),
            last_ts: Number(r.last_ts),
            pageviews: Number(r.pageviews),
            visits: Number(r.visits),
            entry_source: String(r.entry_source ?? "(direct)"),
            latest_source: String(r.latest_source ?? r.entry_source ?? "(direct)"),
            landing: String(r.landing ?? ""),
            exit: String(r.exit ?? ""),
            device,
            browser,
            os,
            screen,
            language: r.language == null ? null : String(r.language),
            country: r.country == null ? null : String(r.country),
            region: r.region == null ? null : String(r.region),
            city: r.city == null ? null : String(r.city),
            signature: validateSignature({ device, browser, os, screen }),
          };
        }),
      };
    },
  );

  return c.json(body);
});

app.get("/api/audience/session", (c) => {
  const session = c.req.query("session") ?? "";
  if (!session) return c.json({ error: "unknown session" }, 400);
  const { from, to, scope, key, where, params } = audienceWindow(c);

  const body = memo(`session:${session}:${scope}:${key}:${from}:${to}`, () => {
    const rows = q(
      `select visit_id, ts_ms, path, title,
              ${ENTRY_REFERRER} as entry_source,
              device, browser, os, screen, language, country, region, city
         from view
        where ts_ms >= ? and ts_ms <= ?${where} and session = ?
        order by ts_ms, id`,
      from,
      to,
      ...params,
      session,
    );
    const first = rows[0];
    const visits = new Map<
      string,
      {
        visit_id: string;
        source: string;
        start_ts: number;
        end_ts: number;
        steps: { ts_ms: number; path: string; title: string | null }[];
      }
    >();
    for (const row of rows) {
      const visitId = String(row.visit_id ?? "");
      const ts = Number(row.ts_ms);
      let visit = visits.get(visitId);
      if (!visit) {
        visit = {
          visit_id: visitId,
          source: String(row.entry_source ?? "(direct)"),
          start_ts: ts,
          end_ts: ts,
          steps: [],
        };
        visits.set(visitId, visit);
      }
      visit.end_ts = ts;
      visit.steps.push({
        ts_ms: ts,
        path: String(row.path ?? ""),
        title: row.title == null ? null : String(row.title),
      });
    }
    const attributes = first
      ? {
          device: first.device == null ? null : String(first.device),
          browser: first.browser == null ? null : String(first.browser),
          os: first.os == null ? null : String(first.os),
          screen: first.screen == null ? null : String(first.screen),
          language: first.language == null ? null : String(first.language),
          country: first.country == null ? null : String(first.country),
          region: first.region == null ? null : String(first.region),
          city: first.city == null ? null : String(first.city),
        }
      : null;
    return {
      session,
      attributes,
      signature: attributes
        ? validateSignature({
            device: attributes.device,
            browser: attributes.browser,
            os: attributes.os,
            screen: attributes.screen,
          })
        : null,
      visits: [...visits.values()],
    };
  });

  return c.json(body);
});

app.get("/api/audience/overview", (c) => {
  const { from, to, scope, scopeSql, scopeParams, key, inc, exc, op } = audienceWindow(c);
  const { step, label } = pickStep(to - from);

  // The full filter, used for the totals and the depth distribution.
  const whereFor = () => {
    const i = inclusionSql(inc, undefined, op);
    const e = exclusionSql(exc);
    return { sql: scopeSql + i.sql + e.sql, params: [...scopeParams, ...i.params, ...e.params] };
  };

  const body = memo(`aud:${scope}:${key}:${from}:${to}`, () => {
    const all = whereFor();
    const totals = q(
      `select count(*) as views, count(distinct session) as sessions,
              count(distinct visit_id) as visits
         from view where ts_ms >= ? and ts_ms <= ?${all.sql}`,
      from,
      to,
      ...all.params,
    )[0];

    const sessions = Number(totals.sessions) || 0;
    // A bounce is a visit with exactly one pageview in the current window and
    // filter. Both visit KPIs share one grouped scan.
    const visitStats = q(
      `select coalesce(sum(case when views = 1 then 1 else 0 end), 0) as bounces,
              coalesce(avg(duration), 0) as duration
         from (
           select count(*) as views, max(ts_ms) - min(ts_ms) as duration
             from view where ts_ms >= ? and ts_ms <= ?${all.sql} and visit_id is not null
            group by visit_id
         )`,
      from,
      to,
      ...all.params,
    )[0];
    const visitDuration = Number(visitStats.duration) || 0;
    const bounces = Number(visitStats.bounces) || 0;

    // A panel shows the filtered data, not the global distribution. It applies
    // every filter except its own dimension's inclusion, so a positive
    // selection can still be widened from the list; exclusions always apply.
    const group = (expr: string, by: AudienceGrain, dim: string, limit = 12) => {
      const agg = grainSql(by);
      const i = inclusionSql(inc, dim, op);
      const e = exclusionSql(exc);
      const rows = q(
        `select ${expr} as key, ${agg} as count
           from view where ts_ms >= ? and ts_ms <= ?${scopeSql}${i.sql}${e.sql}
          group by 1 order by 2 desc, 1 limit ${limit}`,
        from,
        to,
        ...scopeParams,
        ...i.params,
        ...e.params,
      );
      return rows.map((r) => ({ key: String(r.key), count: Number(r.count) })).sort(byCount);
    };

    const dimScope = (dim: string) => {
      const i = inclusionSql(inc, dim, op);
      const e = exclusionSql(exc);
      return { sql: scopeSql + i.sql + e.sql, params: [...scopeParams, ...i.params, ...e.params] };
    };

    const dimStats = (dim: string, by: AudienceGrain) => {
      const w = dimScope(dim);
      const row = q(
        `select ${grainSql(by)} as total, count(distinct ${AUD_GROUPS[dim]}) as size
           from view where ts_ms >= ? and ts_ms <= ?${w.sql}`,
        from,
        to,
        ...w.params,
      )[0];
      return { total: Number(row.total) || 0, size: Number(row.size) || 0 };
    };

    const panelTotals: Record<string, number> = {};
    const panelSizes: Record<string, number> = {};
    for (const [dim, by] of [
      ["device", "sessions"],
      ["browser", "sessions"],
      ["os", "sessions"],
      ["country", "sessions"],
      ["screen", "sessions"],
      ["signature", "sessions"],
      ["language", "sessions"],
      ["depth", "sessions"],
      ["referrer", "visits"],
      ["path", "views"],
      ["page", "views"],
    ] as [string, AudienceGrain][]) {
      const stats = dimStats(dim, by);
      panelTotals[dim] = stats.total;
      panelSizes[dim] = stats.size;
    }

    const pathRows = group(AUD_GROUPS.page, "views", "page", 16);
    const rawPaths = [...new Set(pathRows.map((r) => r.key.split("?")[0]))];
    const titleScope = scopeParams.length ? " and x.service = ?" : "";
    const titles = rawPaths.length
      ? q(
          `select v.path as key,
                  (select x.title from view x
                    where x.path = v.path and x.ts_ms >= ? and x.ts_ms <= ?${titleScope}
                      and x.title is not null
                    order by x.ts_ms desc limit 1) as title
             from view v
            where v.ts_ms >= ? and v.ts_ms <= ?
              and v.path in (${rawPaths.map(() => "?").join(",")})
            group by 1`,
          from,
          to,
          ...scopeParams,
          from,
          to,
          ...rawPaths,
        )
      : [];
    const titleByPath = new Map(titles.map((t) => [String(t.key), t.title]));
    const paths = pathRows.map((r) => ({
      ...r,
      title: titleByPath.get(r.key.split("?")[0]) ?? null,
    }));

    return {
      from,
      to,
      interval: label,
      step,
      totals: {
        views: Number(totals.views),
        sessions,
        visits: Number(totals.visits),
        bounces,
        pagesPerSession: sessions ? Number(totals.views) / sessions : 0,
        visitDuration,
      },
      paths,
      panelTotals,
      panelSizes,
      referrers: group(ENTRY_REFERRER, "visits", "referrer", 16),
      device: group("coalesce(device, 'unknown')", "sessions", "device"),
      browser: group("coalesce(browser, 'unknown')", "sessions", "browser"),
      os: group("coalesce(os, 'unknown')", "sessions", "os"),
      country: group("coalesce(country, '??')", "sessions", "country"),
      screen: group("coalesce(screen, 'unknown')", "sessions", "screen"),
      signature: group(AUD_GROUPS.signature, "sessions", "signature"),
      language: group("coalesce(language, 'unknown')", "sessions", "language"),
      depth: group(AUD_GROUPS.depth, "sessions", "depth"),
    };
  });

  return c.json(body);
});

// One panel, every row. The overview stays compact; this is fetched only when
// a card is expanded.
app.get("/api/audience/panel", (c) => {
  const { from, to, scope, key, inc, exc, op, scopeSql, scopeParams } = audienceWindow(c);
  const dim = c.req.query("dim") ?? "";
  const panel = PANEL_DIMS[dim];
  if (!panel) return c.json({ error: "unknown panel" }, 400);

  const i = inclusionSql(inc, dim, op);
  const e = exclusionSql(exc);
  const where = scopeSql + i.sql + e.sql;
  const params = [...scopeParams, ...i.params, ...e.params];
  const agg = grainSql(panel.by);

  const body = memo(`panel:${dim}:${scope}:${key}:${from}:${to}`, () => {
    const total = Number(
      q(
        `select ${agg} as n from view
          where ts_ms >= ? and ts_ms <= ?${where}`,
        from,
        to,
        ...params,
      )[0].n,
    );

    const titleScope = scopeParams.length ? " and x.service = ?" : "";
    const rows =
      dim === "path"
        ? q(
            `with rows as (
               select path as key, count(*) as count
                 from view where ts_ms >= ? and ts_ms <= ?${where}
                group by 1
             )
             select rows.key as key, rows.count as count,
                    (select x.title from view x
                      where x.path = rows.key and x.ts_ms >= ? and x.ts_ms <= ?${titleScope}
                        and x.title is not null
                      order by x.ts_ms desc limit 1) as title
               from rows order by rows.count desc, rows.key`,
            from,
            to,
            ...params,
            from,
            to,
            ...scopeParams,
          )
        : q(
            `select ${AUD_GROUPS[dim]} as key, ${agg} as count
               from view where ts_ms >= ? and ts_ms <= ?${where}
              group by 1 order by 2 desc, 1`,
            from,
            to,
            ...params,
          );

    return {
      from,
      to,
      dim,
      total,
      rows: rows
        .map((r) => ({
          key: String(r.key),
          count: Number(r.count),
          ...(dim === "path" ? { title: r.title == null ? null : String(r.title) } : {}),
        }))
        .sort(byCount),
    };
  });

  return c.json(body);
});

app.get("/api/audience/series", (c) => {
  const { from, to, scope, where, params, key, inc, exc, op, scopeSql, scopeParams } =
    audienceWindow(c);
  const { step, label } = pickStep(to - from);
  const groupParam = c.req.query("group") ?? "none";
  const group = AUD_GROUPS[groupParam] ? groupParam : "none";
  const measureParam = c.req.query("measure");
  const grain: AudienceGrain =
    measureParam === "views" || measureParam === "sessions" || measureParam === "visits"
      ? measureParam
      : (SERIES_GRAINS[group] ?? "views");

  const body = memo(
    `audse:${group}:${measureParam ?? "default"}:${scope}:${where}:${params.join(",")}:${key}:${from}:${to}`,
    () => {
    const first = Math.ceil(from / step) * step;
    const last = Math.floor(to / step) * step;
    const x: number[] = [];
    for (let t = first; t <= last; t += step) x.push(t / 1000);

    if (group !== "none") {
      const expr = AUD_GROUPS[group];
      const rows =
        grain === "sessions"
          ? q(
              `select key, (start / ${step}) * ${step} as bucket, count(*) as count from (
                 select ${expr} as key, session, min(ts_ms) as start
                   from view
                  where ts_ms >= ? and ts_ms <= ?${where} and session is not null
                  group by 1, 2
               ) group by 1, 2 order by 2`,
              from,
              to,
              ...params,
            )
          : grain === "visits"
            ? q(
                `select key, (start / ${step}) * ${step} as bucket, count(*) as count from (
                   select ${expr} as key, visit_id, min(ts_ms) as start
                     from view
                    where ts_ms >= ? and ts_ms <= ?${where} and visit_id is not null
                    group by 1, 2
                 ) group by 1, 2 order by 2`,
                from,
                to,
                ...params,
              )
            : q(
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
        (a, b) =>
          Number(isUnknown(a[0])) - Number(isUnknown(b[0])) ||
          b[1] - a[1] ||
          (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0),
      );
      const series = ranked.map(([name]) => {
        const values = x.map((t) => byKey.get(name)?.get(t) ?? 0);
        return { name, total: values.reduce((a, b) => a + b, 0), values };
      });

      // The chip list ignores this dimension's own filter: positive selections
      // stay visible so they can be widened, and colour ranks stay stable. The
      // client hides values that this dimension excludes.
      const self = inclusionSql(inc, group, op);
      const selfEx = exclusionSql(exc, group);
      const all = q(
        `select ${AUD_GROUPS[group]} as key, ${grainSql(grain)} as count
           from view where ts_ms >= ? and ts_ms <= ?${scopeSql}${self.sql}${selfEx.sql}
          group by 1 order by 2 desc, 1`,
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
        measure: grain,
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
  app.get(
    "/assets/*",
    serveStatic({
      root: STATIC_DIR,
      onFound: (_path, c) => {
        c.header("Cache-Control", "public, max-age=31536000, immutable");
      },
    }),
  );
  app.get(
    "/",
    serveStatic({
      root: STATIC_DIR,
      path: "index.html",
      onFound: (_path, c) => {
        c.header("Cache-Control", "no-cache");
      },
    }),
  );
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
