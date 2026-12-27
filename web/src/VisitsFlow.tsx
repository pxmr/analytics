import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Workflow } from "lucide-react";
import { colorOf, fmt, type AudienceVisits } from "./api";
import { CardHeader } from "./CardHeader";
import { ReferrerIcon } from "./referrers";

const NODE_W = 164;
const COL_GAP = 44;
const HEADER = 8;
const FLOW_HEIGHT = 330;
const NODE_H = 20;
const NODE_GAP = 2;

type ColumnEntry = { count: number; exits: number };

type ColumnNode = {
  key: string;
  label: string;
  count: number;
  exits: number;
};

type FlowNode = ColumnNode & {
  id: string;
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
  x1: number;
  x2: number;
  yMin: number;
  yMax: number;
};

type Flow = {
  nodes: FlowNode[];
  columns: FlowNode[][];
  links: FlowLink[];
  width: number;
  height: number;
};

function maxPathSteps(data: AudienceVisits) {
  return data.paths.reduce((max, path) => Math.max(max, path.paths.length), 1);
}

function collectColumns(data: AudienceVisits, steps: number) {
  const columns = steps + 1;
  const counts: Map<string, ColumnEntry>[] = Array.from(
    { length: columns },
    () => new Map(),
  );
  for (const source of data.sources) {
    counts[0].set(source.key, { count: source.count, exits: 0 });
  }
  for (const path of data.paths) {
    const len = Math.min(path.paths.length, steps);
    for (let i = 0; i < len; i++) {
      const key = path.paths[i];
      const entry = counts[i + 1].get(key) ?? { count: 0, exits: 0 };
      entry.count += path.count;
      if (path.paths.length === i + 1) entry.exits += path.count;
      counts[i + 1].set(key, entry);
    }
  }
  return counts;
}

function buildFlow(data: AudienceVisits, steps: number): Flow {
  const counts = collectColumns(data, steps);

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
    const id = `${fromCol}:${fromKey}\u0001${toCol}:${toKey}`;
    const existing = linkMap.get(id);
    if (existing) existing.count += count;
    else linkMap.set(id, { fromCol, fromKey, toCol, toKey, count });
  };
  for (const entry of data.entries) addLink(0, entry.source, 1, entry.target, entry.count);
  for (const path of data.paths) {
    const len = Math.min(path.paths.length, steps);
    for (let i = 0; i + 1 < len; i++) {
      addLink(i + 1, path.paths[i], i + 2, path.paths[i + 1], path.count);
    }
  }

  const width = counts.length * NODE_W + (counts.length - 1) * COL_GAP;
  const nodes: FlowNode[] = [];
  const columns: FlowNode[][] = Array.from({ length: counts.length }, () => []);
  const positions = new Map<string, FlowNode>();

  for (let column = 0; column < counts.length; column++) {
    const keys = [...counts[column].entries()]
      .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]))
      .map(([key]) => key);
    let y = HEADER;
    for (const key of keys) {
      const value = counts[column].get(key)!;
      const id = `c${column}:${key}`;
      const node: FlowNode = {
        id,
        key,
        label: key || "(unknown)",
        count: value.count,
        exits: value.exits,
        column,
        x: column * (NODE_W + COL_GAP),
        y,
        h: NODE_H,
        color: colorOf(key, column),
      };
      nodes.push(node);
      columns[column].push(node);
      positions.set(id, node);
      y += NODE_H + NODE_GAP;
    }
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
    const pad = 20;
    return {
      id: `${i}`,
      d: `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`,
      width: Math.max(1, Math.min(18, (link.count / maxLink) * 18)),
      color: to.color,
      x1,
      x2,
      yMin: Math.min(y1, y2) - pad,
      yMax: Math.max(y1, y2) + pad,
    };
  });

  const height = Math.max(HEADER + FLOW_HEIGHT, ...nodes.map((n) => n.y + n.h)) + 8;
  return { nodes, columns, links, width, height };
}

/** Each column is already sorted vertically, so intersect it with the
 *  viewport using binary search instead of scanning every node on scroll. */
function visibleNodesIn(
  columns: FlowNode[][],
  top: number,
  bottom: number,
  left: number,
  right: number,
) {
  const visible: FlowNode[] = [];
  for (const column of columns) {
    const first = column[0];
    if (!first || first.x + NODE_W < left || first.x > right) continue;
    let lo = 0;
    let hi = column.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (column[mid].y + column[mid].h < top) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < column.length && column[i].y <= bottom; i++) {
      visible.push(column[i]);
    }
  }
  return visible;
}

const FlowNodeView = memo(function FlowNodeView({
  node,
  onSelectPage,
  onSelectReferrer,
}: {
  node: FlowNode;
  onSelectPage: (path: string) => void;
  onSelectReferrer: (source: string) => void;
}) {
  const style = {
    left: node.x,
    top: node.y,
    width: NODE_W,
    height: node.h,
    borderLeft: `2px solid ${node.color}`,
  };
  const inner = (
    <>
      {node.column === 0 && (
        <span className="flex h-4 w-4 shrink-0 items-center justify-center">
          <ReferrerIcon domain={node.key} size={14} />
        </span>
      )}
      <span className="min-w-0 flex-1 truncate text-fg/90">{node.label}</span>
      <span className="shrink-0 text-faint">{fmt(node.count)}</span>
    </>
  );
  const className =
    "flex items-center gap-1 overflow-hidden rounded-[2px] border border-line-2 bg-panel-2 px-2 text-left font-mono text-[13px] leading-none";
  const detail = `${node.label} · ${fmt(node.count)} visits${
    node.exits ? ` · ${fmt(node.exits)} exits` : ""
  }${node.column === 0 ? " · filter referrer" : " · filter page"}`;
  return (
    <button
      type="button"
      className={`${className} absolute hover:bg-line focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent`}
      style={style}
      title={detail}
      onClick={() =>
        node.column === 0 ? onSelectReferrer(node.key) : onSelectPage(node.key)
      }
    >
      {inner}
    </button>
  );
});

export const VisitsFlow = memo(function VisitsFlow({
  data,
  onSelectPage,
  onSelectReferrer,
}: {
  data: AudienceVisits | null;
  onSelectPage: (path: string) => void;
  onSelectReferrer: (source: string) => void;
}) {
  const [viewport, setViewport] = useState({
    top: 0,
    left: 0,
    width: 1200,
    height: 620,
  });
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollFrame = useRef<number | null>(null);
  const latest = useRef(viewport);

  const steps = useMemo(() => (data ? maxPathSteps(data) : 1), [data]);
  const flow = useMemo(
    () => (data ? buildFlow(data, steps) : null),
    [data, steps],
  );

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = 0;
      el.scrollLeft = 0;
    }
    const next = {
      top: 0,
      left: 0,
      width: el?.clientWidth || 1200,
      height: el?.clientHeight || 620,
    };
    latest.current = next;
    setViewport(next);
  }, [data]);

  const hasFlow = !!flow;
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !hasFlow) return;
    const measure = () => {
      const next = {
        ...latest.current,
        top: el.scrollTop,
        left: el.scrollLeft,
        width: el.clientWidth,
        height: el.clientHeight,
      };
      latest.current = next;
      setViewport((prev) =>
        prev.top === next.top &&
        prev.left === next.left &&
        prev.width === next.width &&
        prev.height === next.height
          ? prev
          : next,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (scrollFrame.current !== null) {
        cancelAnimationFrame(scrollFrame.current);
        scrollFrame.current = null;
      }
    };
  }, [hasFlow]);

  const linkPad = 180;
  const linkLeft = flow ? Math.max(0, viewport.left - linkPad) : 0;
  const linkRight = flow
    ? Math.min(flow.width, viewport.left + viewport.width + linkPad)
    : 0;
  const linkTop = flow ? Math.max(0, viewport.top - linkPad) : 0;
  const linkBottom = flow
    ? Math.min(flow.height, viewport.top + viewport.height + linkPad)
    : 0;

  const linkView = useMemo(() => {
    if (!flow) {
      return {
        left: 0,
        top: 0,
        width: 1,
        height: 1,
        paths: [] as { width: number; d: string }[],
      };
    }
    const buckets = new Map<number, string[]>();
    for (const link of flow.links) {
      if (
        link.x2 < linkLeft ||
        link.x1 > linkRight ||
        link.yMax < linkTop ||
        link.yMin > linkBottom
      ) {
        continue;
      }
      const width = Math.max(1, Math.round(link.width));
      const bucket = buckets.get(width);
      if (bucket) bucket.push(link.d);
      else buckets.set(width, [link.d]);
    }
    return {
      left: linkLeft,
      top: linkTop,
      width: Math.max(1, linkRight - linkLeft),
      height: Math.max(1, linkBottom - linkTop),
      paths: [...buckets.entries()].map(([width, parts]) => ({
        width,
        d: parts.join(" "),
      })),
    };
  }, [flow, linkLeft, linkRight, linkTop, linkBottom]);

  if (!data || !flow) return null;

  const viewTop = Math.max(0, viewport.top - 140);
  const viewBottom = viewport.top + viewport.height + 140;
  const viewLeft = Math.max(0, viewport.left - 160);
  const viewRight = viewport.left + viewport.width + 160;
  const visibleNodes = visibleNodesIn(
    flow.columns,
    viewTop,
    viewBottom,
    viewLeft,
    viewRight,
  );

  return (
    <div className="mb-4 flex flex-col">
      <CardHeader icon={Workflow} title="visit flow" />
      <section className="rounded border border-line bg-panel">
        <div
          ref={scrollRef}
          className="max-h-[620px] overflow-auto px-2 pt-2 pb-2"
          onScroll={(e) => {
            const el = e.currentTarget;
            latest.current = {
              ...latest.current,
              top: el.scrollTop,
              left: el.scrollLeft,
              width: el.clientWidth,
              height: el.clientHeight,
            };
            if (scrollFrame.current !== null) return;
            scrollFrame.current = requestAnimationFrame(() => {
              scrollFrame.current = null;
              const next = latest.current;
              setViewport((prev) =>
                prev.top === next.top &&
                prev.left === next.left &&
                prev.width === next.width &&
                prev.height === next.height
                  ? prev
                  : next,
              );
            });
          }}
        >
          <div className="relative" style={{ width: flow.width, height: flow.height }}>
            <svg
              className="pointer-events-none absolute"
              style={{ left: linkView.left, top: linkView.top }}
              width={linkView.width}
              height={linkView.height}
              viewBox={`${linkView.left} ${linkView.top} ${linkView.width} ${linkView.height}`}
              aria-hidden="true"
            >
              {linkView.paths.map((link) => (
                <path
                  key={link.width}
                  d={link.d}
                  fill="none"
                  stroke="#7dd3fc"
                  strokeOpacity={0.12}
                  strokeWidth={link.width}
                />
              ))}
            </svg>
            {visibleNodes.map((node) => (
              <FlowNodeView
                key={node.id}
                node={node}
                onSelectPage={onSelectPage}
                onSelectReferrer={onSelectReferrer}
              />
            ))}
          </div>
        </div>
      </section>
    </div>
  );
});
