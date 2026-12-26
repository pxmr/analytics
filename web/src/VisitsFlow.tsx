import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { colorOf, fmt, type AudienceVisits, type VisitPath } from "./api";
import { ReferrerIcon } from "./referrers";

const FLOW_STEPS = 5;
const TOP_NODES = 6;
const OTHER = "\u0000other";
const NODE_W = 148;
const COL_GAP = 44;
const HEADER = 24;
const FLOW_HEIGHT = 330;
const NODE_GAP = 7;
const MIN_NODE_H = 18;

type ColumnEntry = { count: number; exits: number; continues: number };

type ColumnNode = {
  key: string;
  label: string;
  count: number;
  exits: number;
  continues: number;
};

type FlowNode = ColumnNode & {
  id: string;
  other: boolean;
  column: number;
  x: number;
  y: number;
  h: number;
  color: string;
};

type FlowLink = {
  id: string;
  d: string;
  width: number;
  color: string;
};

type Flow = {
  nodes: FlowNode[];
  links: FlowLink[];
  headers: string[];
  width: number;
  height: number;
  continues: number;
};

type AllColumns = {
  headers: string[];
  columns: ColumnNode[][];
};

/** Give every visible node a fair share of the column height, with a floor
 *  so one-visit nodes remain readable. */
function layoutHeights(
  counts: number[],
  target: number,
  gap: number,
  minHeight: number,
): number[] {
  const n = counts.length;
  if (!n) return [];
  const usable = Math.max(target - gap * (n - 1), n * minHeight);
  const order = counts
    .map((count, i) => ({ count, i }))
    .sort((a, b) => a.count - b.count || a.i - b.i);
  const heights = new Array<number>(n).fill(0);
  let remainingCount = counts.reduce((a, b) => a + b, 0) || 1;
  let remainingHeight = usable;
  for (let k = 0; k < order.length; k++) {
    const { count, i } = order[k];
    if (k === order.length - 1) {
      heights[i] = remainingHeight;
      break;
    }
    const share = (count / remainingCount) * remainingHeight;
    const h = Math.max(minHeight, share);
    heights[i] = h;
    remainingHeight = Math.max(0, remainingHeight - h);
    remainingCount = Math.max(0, remainingCount - count);
  }
  return heights;
}

function flowedHeaders() {
  return ["entry source", ...Array.from({ length: FLOW_STEPS }, (_, i) => `page ${i + 1}`)];
}

function collectColumns(data: AudienceVisits) {
  const columns = FLOW_STEPS + 1;
  const counts: Map<string, ColumnEntry>[] = Array.from(
    { length: columns },
    () => new Map(),
  );
  for (const source of data.sources) {
    counts[0].set(source.key, { count: source.count, exits: 0, continues: 0 });
  }
  for (const path of data.paths) {
    const len = Math.min(path.paths.length, FLOW_STEPS);
    for (let i = 0; i < len; i++) {
      const key = path.paths[i];
      const entry = counts[i + 1].get(key) ?? { count: 0, exits: 0, continues: 0 };
      entry.count += path.count;
      if (path.paths.length === i + 1) entry.exits += path.count;
      if (i + 1 === FLOW_STEPS && path.paths.length > FLOW_STEPS) {
        entry.continues += path.count;
      }
      counts[i + 1].set(key, entry);
    }
  }
  return counts;
}

function buildFlow(data: AudienceVisits): Flow {
  const counts = collectColumns(data);
  const visible: Set<string>[] = counts.map((column) => {
    const sorted = [...column.entries()].sort(
      (a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]),
    );
    return new Set(sorted.slice(0, TOP_NODES).map(([key]) => key));
  });
  const visibleKey = (column: number, key: string) =>
    visible[column].has(key) ? key : OTHER;

  const aggregate: Map<string, ColumnEntry>[] = Array.from(
    { length: counts.length },
    () => new Map(),
  );
  for (let column = 0; column < counts.length; column++) {
    for (const [key, value] of counts[column]) {
      const k = visibleKey(column, key);
      const entry = aggregate[column].get(k) ?? { count: 0, exits: 0, continues: 0 };
      entry.count += value.count;
      entry.exits += value.exits;
      entry.continues += value.continues;
      aggregate[column].set(k, entry);
    }
  }

  type RawLink = {
    fromCol: number;
    fromKey: string;
    toCol: number;
    toKey: string;
    count: number;
  };
  const linkMap = new Map<string, RawLink>();
  const addLink = (
    fromCol: number,
    fromKey: string,
    toCol: number,
    toKey: string,
    count: number,
  ) => {
    const fk = visibleKey(fromCol, fromKey);
    const tk = visibleKey(toCol, toKey);
    const id = `${fromCol}:${fk}\u0001${toCol}:${tk}`;
    const existing = linkMap.get(id);
    if (existing) existing.count += count;
    else linkMap.set(id, { fromCol, fromKey: fk, toCol, toKey: tk, count });
  };
  for (const entry of data.entries) addLink(0, entry.source, 1, entry.target, entry.count);
  for (const path of data.paths) {
    const len = Math.min(path.paths.length, FLOW_STEPS);
    for (let i = 0; i + 1 < len; i++) {
      addLink(i + 1, path.paths[i], i + 2, path.paths[i + 1], path.count);
    }
  }

  const width = counts.length * NODE_W + (counts.length - 1) * COL_GAP;
  const nodes: FlowNode[] = [];
  const positions = new Map<string, FlowNode>();

  for (let column = 0; column < counts.length; column++) {
    const keys = [...aggregate[column].keys()].sort((a, b) => {
      if (a === OTHER) return 1;
      if (b === OTHER) return -1;
      return (
        (aggregate[column].get(b)?.count ?? 0) -
          (aggregate[column].get(a)?.count ?? 0) || a.localeCompare(b)
      );
    });
    const values = keys.map((key) => aggregate[column].get(key)!);
    const heights = layoutHeights(
      values.map((v) => v.count),
      FLOW_HEIGHT,
      NODE_GAP,
      MIN_NODE_H,
    );
    let y = HEADER;
    keys.forEach((key, i) => {
      const value = values[i];
      const other = key === OTHER;
      const id = `c${column}:${key}`;
      const node: FlowNode = {
        id,
        key,
        label: other
          ? column === 0
            ? "other sources"
            : "other pages"
          : key || "(unknown)",
        count: value.count,
        exits: value.exits,
        continues: value.continues,
        other,
        column,
        x: column * (NODE_W + COL_GAP),
        y,
        h: heights[i],
        color: other ? "#3f3f46" : colorOf(key, column),
      };
      nodes.push(node);
      positions.set(id, node);
      y += heights[i] + NODE_GAP;
    });
  }

  const rawLinks = [...linkMap.values()];
  const outgoing = new Map<string, number[]>();
  const incoming = new Map<string, number[]>();
  rawLinks.forEach((link, i) => {
    const fromId = `c${link.fromCol}:${link.fromKey}`;
    const toId = `c${link.toCol}:${link.toKey}`;
    outgoing.set(fromId, [...(outgoing.get(fromId) ?? []), i]);
    incoming.set(toId, [...(incoming.get(toId) ?? []), i]);
  });
  const sourceOffset = new Map<number, number>();
  const targetOffset = new Map<number, number>();
  for (const [id, indices] of outgoing) {
    const node = positions.get(id);
    if (!node) continue;
    indices.sort(
      (a, b) =>
        (positions.get(`c${rawLinks[b].toCol}:${rawLinks[b].toKey}`)?.y ?? 0) -
        (positions.get(`c${rawLinks[a].toCol}:${rawLinks[a].toKey}`)?.y ?? 0),
    );
    let cum = 0;
    for (const i of indices) {
      sourceOffset.set(i, cum);
      cum += rawLinks[i].count / node.count;
    }
  }
  for (const [id, indices] of incoming) {
    const node = positions.get(id);
    if (!node) continue;
    indices.sort(
      (a, b) =>
        (positions.get(`c${rawLinks[b].fromCol}:${rawLinks[b].fromKey}`)?.y ?? 0) -
        (positions.get(`c${rawLinks[a].fromCol}:${rawLinks[a].fromKey}`)?.y ?? 0),
    );
    let cum = 0;
    for (const i of indices) {
      targetOffset.set(i, cum);
      cum += rawLinks[i].count / node.count;
    }
  }
  const maxLink = Math.max(1, ...rawLinks.map((l) => l.count));
  const links: FlowLink[] = rawLinks.map((link, i) => {
    const from = positions.get(`c${link.fromCol}:${link.fromKey}`)!;
    const to = positions.get(`c${link.toCol}:${link.toKey}`)!;
    const fromShare = link.count / from.count;
    const toShare = link.count / to.count;
    const y1 = from.y + from.h * ((sourceOffset.get(i) ?? 0) + fromShare / 2);
    const y2 = to.y + to.h * ((targetOffset.get(i) ?? 0) + toShare / 2);
    const x1 = from.x + NODE_W;
    const x2 = to.x;
    const mid = (x1 + x2) / 2;
    return {
      id: `${i}`,
      d: `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`,
      width: Math.max(1, Math.min(18, (link.count / maxLink) * 18)),
      color: to.color,
    };
  });

  const continues = data.paths
    .filter((p) => p.paths.length > FLOW_STEPS)
    .reduce((sum, p) => sum + p.count, 0);
  const height = Math.max(HEADER + FLOW_HEIGHT, ...nodes.map((n) => n.y + n.h)) + 8;
  return { nodes, links, headers: flowedHeaders(), width, height, continues };
}

function buildAllColumns(data: AudienceVisits): AllColumns {
  const counts = collectColumns(data);
  const columns = counts.map((column) =>
    [...column.entries()]
      .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]))
      .map(([key, value]) => ({
        key,
        label: key || "(unknown)",
        count: value.count,
        exits: value.exits,
        continues: value.continues,
      })),
  );
  return { headers: flowedHeaders(), columns };
}

export function VisitsFlow({
  data,
  onSelectPage,
  onSelectReferrer,
}: {
  data: AudienceVisits | null;
  onSelectPage: (path: string) => void;
  onSelectReferrer: (source: string) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const [query, setQuery] = useState("");
  const flow = useMemo(() => (data ? buildFlow(data) : null), [data]);
  const all = useMemo(() => (data ? buildAllColumns(data) : null), [data]);
  if (!data || !flow || !all) return null;

  const continues = data.paths
    .filter((p) => p.paths.length > FLOW_STEPS)
    .reduce((sum, p) => sum + p.count, 0);
  const q = query.trim().toLowerCase();
  const matches = (node: ColumnNode) =>
    !q || node.key.toLowerCase().includes(q) || node.label.toLowerCase().includes(q);

  const selectNode = (column: number, key: string) =>
    column === 0 ? onSelectReferrer(key) : onSelectPage(key);

  return (
    <div className="mb-4 space-y-4">
      <div className="flex flex-col">
        <div className="flex shrink-0 items-baseline justify-between px-[13px] pb-1">
          <h2 className="font-mono text-[12px] tracking-widest text-muted uppercase">
            visit flow
          </h2>
          <button
            onClick={() => setShowAll((v) => !v)}
            className="rounded px-1 py-0.5 font-mono text-[12px] text-faint transition-colors hover:text-fg"
          >
            {showAll ? "collapse" : "show all"}
          </button>
        </div>
        <section className="rounded border border-line bg-panel">
        {showAll ? (
          <div className="px-3 py-2">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="filter pages"
              className="mb-2 w-full rounded border border-line bg-ink px-2 py-1 font-mono text-[12px] text-fg placeholder:text-faint focus:border-line-2 focus:outline-none"
            />
            <div className="overflow-x-auto">
              <div className="flex min-w-max gap-4">
                {all.headers.map((header, ci) => {
                  const nodes = all.columns[ci].filter(matches);
                  const total = all.columns[ci].reduce((sum, n) => sum + n.count, 0);
                  return (
                    <div key={header} className="w-[180px] shrink-0">
                      <div className="mb-1 flex items-baseline justify-between font-mono text-[10px] tracking-widest text-faint uppercase">
                        <span>{header}</span>
                        <span>{fmt(total)}</span>
                      </div>
                      <div className="max-h-[420px] overflow-y-auto rounded border border-line bg-ink/40">
                        {nodes.length === 0 && (
                          <p className="py-4 text-center font-mono text-[11px] text-faint">
                            no pages
                          </p>
                        )}
                        {nodes.map((node) => (
                          <button
                            key={node.key}
                            type="button"
                            onClick={() => selectNode(ci, node.key)}
                            title={`${node.key} · ${fmt(node.count)} visits${
                              node.exits ? ` · ${fmt(node.exits)} exits` : ""
                            }${
                              node.continues ? ` · ${fmt(node.continues)} continue` : ""
                            }${ci === 0 ? " · filter referrer" : " · filter page"}`}
                            className="flex w-full items-center gap-1.5 border-b border-line/50 px-2 py-[5px] text-left font-mono text-[11px] last:border-0 hover:bg-panel-2 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                          >
                            {ci === 0 && (
                              <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                                <ReferrerIcon domain={node.key} size={13} />
                              </span>
                            )}
                            <span className="min-w-0 flex-1 truncate text-fg/90">
                              {node.label}
                            </span>
                            <span className="shrink-0 text-faint">{fmt(node.count)}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto px-2 pt-2 pb-2">
              <div
                className="relative"
                style={{ width: flow.width, height: flow.height }}
              >
                <svg
                  className="pointer-events-none absolute inset-0"
                  width={flow.width}
                  height={flow.height}
                  viewBox={`0 0 ${flow.width} ${flow.height}`}
                  aria-hidden="true"
                >
                  {flow.links.map((link) => (
                    <path
                      key={link.id}
                      d={link.d}
                      fill="none"
                      stroke={link.color}
                      strokeOpacity={0.22}
                      strokeWidth={link.width}
                    />
                  ))}
                </svg>
                {flow.headers.map((header, i) => (
                  <div
                    key={header}
                    className="absolute top-0 font-mono text-[10px] tracking-widest text-faint uppercase"
                    style={{ left: i * (NODE_W + COL_GAP) + 2 }}
                  >
                    {header}
                  </div>
                ))}
                {flow.nodes.map((node) => {
                  const style = {
                    left: node.x,
                    top: node.y,
                    width: NODE_W,
                    height: node.h,
                  };
                  const inner = (
                    <>
                      <span
                        className="absolute inset-y-0 left-0 w-[2px]"
                        style={{ background: node.color }}
                      />
                      {node.column === 0 && !node.other && (
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                          <ReferrerIcon domain={node.key} size={13} />
                        </span>
                      )}
                      <span
                        className={`min-w-0 flex-1 truncate ${
                          node.other ? "text-faint" : "text-fg/90"
                        }`}
                      >
                        {node.label}
                      </span>
                      <span className="shrink-0 text-faint">{fmt(node.count)}</span>
                    </>
                  );
                  const className =
                    "flex items-center gap-1 overflow-hidden rounded-[2px] border border-line-2 bg-panel-2 px-2 text-left font-mono text-[11px] leading-none";
                  const detail = `${node.label} · ${fmt(node.count)} visits${
                    node.exits ? ` · ${fmt(node.exits)} exits` : ""
                  }${node.continues ? ` · ${fmt(node.continues)} continue` : ""}${
                    node.other
                      ? ""
                      : node.column === 0
                        ? " · filter referrer"
                        : " · filter page"
                  }`;
                  return node.other ? (
                    <div
                      key={node.id}
                      className={`${className} absolute`}
                      style={style}
                      title={detail}
                    >
                      {inner}
                    </div>
                  ) : (
                    <button
                      key={node.id}
                      type="button"
                      className={`${className} absolute hover:bg-line focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent`}
                      style={style}
                      title={detail}
                      onClick={() =>
                        node.column === 0
                          ? onSelectReferrer(node.key)
                          : onSelectPage(node.key)
                      }
                    >
                      {inner}
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}
        </section>
        <div className="px-[13px] pt-1.5 font-mono text-[11px] text-faint">
          {showAll
            ? `all pages per step · links hidden when showing all${
                continues ? ` · ${fmt(continues)} visits continue beyond page ${FLOW_STEPS}` : ""
              }`
            : `top ${TOP_NODES} pages per step + other${
                flow.continues
                  ? ` · ${fmt(flow.continues)} visits continue beyond page ${FLOW_STEPS}`
                  : ""
              }`}
        </div>
      </div>
      <TopJourneys paths={data.paths} pathCount={data.pathCount} onSelectPage={onSelectPage} />
    </div>
  );
}

function TopJourneys({
  paths,
  pathCount,
  onSelectPage,
}: {
  paths: VisitPath[];
  pathCount: number;
  onSelectPage: (path: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const compact = paths.slice(0, 12);
  const q = query.trim().toLowerCase();
  const fullPath = (page: string, query: string | null | undefined) =>
    query ? `${page}?${query}` : page;
  const all = expanded
    ? paths.filter(
        (p) =>
          !q ||
          p.paths
            .map((page, j) => fullPath(page, p.queries?.[j]))
            .join(" ")
            .toLowerCase()
            .includes(q),
      )
    : compact;
  const max = Math.max(1, ...compact.map((p) => p.count));
  const canExpand = pathCount > compact.length;
  return (
    <div className="flex flex-col">
      <div className="flex shrink-0 items-baseline justify-between px-[13px] pb-1">
        <h2 className="font-mono text-[12px] tracking-widest text-muted uppercase">
          top journeys
          <span className="text-faint"> · {fmt(pathCount)}</span>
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
      <section className="rounded border border-line bg-panel">
      <div className="px-3 py-2">
        {expanded && (
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="filter journeys"
            className="mb-1 w-full rounded border border-line bg-ink px-2 py-1 font-mono text-[12px] text-fg placeholder:text-faint focus:border-line-2 focus:outline-none"
          />
        )}
        <div
          className={`flex items-center gap-2 border-b border-line pb-1 font-mono text-[10px] tracking-widest text-faint uppercase ${expanded ? "sticky top-0 bg-panel" : ""}`}
        >
          <span className="min-w-0 flex-1">path</span>
          <span className="w-14 text-right">visits</span>
          <span className="w-14 text-right">pageviews</span>
        </div>
        <div className={expanded ? "max-h-[360px] overflow-y-auto" : ""}>
          {all.length === 0 && (
            <p className="py-6 text-center font-mono text-[12px] text-faint">no matching journeys</p>
          )}
          {all.map((path, i) => (
            <div
              key={`${path.paths.join("\u0000")}:${(path.queries ?? []).join("\u0000")}:${i}`}
              className="relative flex items-center gap-2 border-b border-line/50 py-[5px] last:border-0"
            >
              <div
                className="absolute inset-y-[4px] left-0 rounded-sm bg-line/50"
                style={{ width: `${Math.max(1, (path.count / max) * 100)}%` }}
              />
              <div className="relative z-10 flex min-w-0 flex-1 flex-wrap items-center gap-1 font-mono text-[12px]">
                {path.paths.map((page, j) => {
                  const label = fullPath(page || "(unknown)", path.queries?.[j]);
                  return (
                    <span key={`${page}:${j}`} className="flex items-center gap-1">
                      {j > 0 && (
                        <ChevronRight
                          size={12}
                          strokeWidth={1.75}
                          className="shrink-0 text-faint"
                          aria-hidden="true"
                        />
                      )}
                      <button
                        onClick={() => onSelectPage(page)}
                        title={`${label} · filter page: ${page}`}
                        className="max-w-[360px] truncate rounded px-0.5 text-left text-fg/90 hover:bg-panel-2 hover:text-accent"
                      >
                        {label}
                      </button>
                    </span>
                  );
                })}
              </div>
              <span className="relative z-10 w-14 shrink-0 text-right font-mono text-[12px] text-fg/80">
                {fmt(path.count)}
              </span>
              <span className="relative z-10 w-14 shrink-0 text-right font-mono text-[12px] text-faint">
                {fmt(path.views)}
              </span>
            </div>
          ))}
        </div>
      </div>
      </section>
      {expanded && all.length > 0 && (
        <div className="px-[13px] pt-1.5 font-mono text-[11px] text-faint">
          {fmt(all.length)} of {fmt(pathCount)} journeys
        </div>
      )}
    </div>
  );
}
