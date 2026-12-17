import { useEffect, useRef, useState } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { colorOf, fmt, type SeriesData } from "./api";

type Props = {
  data: SeriesData | null;
  colours?: Record<string, string>;
  labelOf?: (name: string) => string;
  stacked?: boolean;
  onZoom: (from: number, to: number) => void;
  onReset: () => void;
};

const HEIGHT = 320;

const axisFmt = (v: number) =>
  v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : String(Math.round(v));

/** Overlaid lines, one per kind, each drawn on its own from zero. */
const aligned = (data: SeriesData): uPlot.AlignedData => [
  data.x,
  ...data.series.map((s) => s.values),
];

/** Stacked: each line is the running sum of the series below it, per bucket. */
function stackedAligned(data: SeriesData): uPlot.AlignedData {
  const len = data.x.length;
  const acc = new Array(len).fill(0);
  const columns = data.series.map((s) => {
    const col = new Array(len);
    for (let i = 0; i < len; i++) {
      acc[i] += s.values[i];
      col[i] = acc[i];
    }
    return col;
  });
  return [data.x, ...columns];
}

export function Chart({ data, colours, labelOf, stacked, onZoom, onReset }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot | null>(null);
  const zoom = useRef(onZoom);
  const reset = useRef(onReset);
  const [tip, setTip] = useState<{ i: number; left: number; top: number } | null>(null);
  zoom.current = onZoom;
  reset.current = onReset;

  const colourOfName = (name: string, i: number) => colours?.[name] ?? colorOf(name, i);
  const columns = `${data?.series.map((s) => s.name).join("|") ?? ""}#${Object.values(colours ?? {}).join(",")}#${stacked}`;

  useEffect(() => {
    const el = host.current;
    if (!el || !data) return;

    const opts: uPlot.Options = {
      width: el.clientWidth,
      height: HEIGHT,
      padding: [12, 12, 0, 0],
      cursor: { drag: { x: true, y: false, setScale: false }, points: { size: 6 } },
      scales: { x: { time: true } },
      legend: { show: false },
      axes: [
        {
          stroke: "#6b6b75",
          font: "12px 'Geist Variable', ui-sans-serif, system-ui, sans-serif",
          grid: { stroke: "#1b1b1f", width: 1 },
          ticks: { stroke: "#29292f", width: 1 },
          gap: 6,
        },
        {
          stroke: "#6b6b75",
          font: "12px 'Geist Mono Variable', ui-monospace, monospace",
          size: 44,
          values: (_u, splits) => splits.map((v) => axisFmt(v)),
          grid: { stroke: "#1b1b1f", width: 1 },
          ticks: { stroke: "#29292f", width: 1 },
        },
      ],
      series: [
        { label: "time" },
        ...data.series.map((s, i) => ({
          label: labelOf ? labelOf(s.name) : s.name,
          stroke: colourOfName(s.name, i),
          width: stacked ? 1 : 1.5,
          ...(stacked
            ? i === 0
              ? { fill: colourOfName(s.name, i) + "66" }
              : {}
            : { fill: colourOfName(s.name, i) + "18" }),
          points: { show: false },
        })),
      ],
      bands: stacked
        ? data.series.slice(1).map((s, i) => ({
            series: [i + 2, i + 1] as [number, number],
            fill: colourOfName(s.name, i + 1) + "66",
            dir: -1 as const,
          }))
        : undefined,
      hooks: {
        setCursor: [
          (u) => {
            const i = u.cursor.idx;
            if (i == null || u.data[0][i] == null) {
              setTip(null);
              return;
            }
            setTip({ i, left: u.valToPos(u.data[0][i], "x"), top: u.cursor.top ?? 0 });
          },
        ],
        setSelect: [
          (u) => {
            const { left, width } = u.select;
            if (width < 10) return;
            const a = u.posToVal(left, "x") * 1000;
            const b = u.posToVal(left + width, "x") * 1000;
            u.setSelect({ left: 0, top: 0, width: 0, height: 0 }, false);
            zoom.current(a, b);
          },
        ],
      },
    };

    const p = new uPlot(opts, stacked ? stackedAligned(data) : aligned(data), el);
    plot.current = p;

    const ro = new ResizeObserver(() => p.setSize({ width: el.clientWidth, height: HEIGHT }));
    ro.observe(el);
    const onDouble = () => reset.current();
    el.addEventListener("dblclick", onDouble);

    return () => {
      ro.disconnect();
      el.removeEventListener("dblclick", onDouble);
      p.destroy();
      plot.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columns]);

  useEffect(() => {
    if (!plot.current || !data) return;
    plot.current.setData(stacked ? stackedAligned(data) : aligned(data));
  }, [data, stacked]);


  const daily = (data?.step ?? 0) >= 86400e3;
  const when =
    tip && data
      ? new Date(data.x[tip.i] * 1000).toLocaleString("en-GB", {
          weekday: "short",
          day: "2-digit",
          month: "short",
          ...(daily ? {} : { hour: "2-digit", minute: "2-digit" }),
        })
      : "";

  const rows =
    tip && data
      ? data.series
          .map((s, i) => ({
            name: s.name,
            label: labelOf ? labelOf(s.name) : s.name,
            value: s.values[tip.i] ?? 0,
            colour: colourOfName(s.name, i),
          }))
          .filter((r) => r.value > 0)
          .sort((a, b) => b.value - a.value)
      : [];
  const shown = rows.slice(0, 8);
  const total = rows.reduce((a, r) => a + r.value, 0);
  const maxLeft = (wrap.current?.clientWidth ?? 720) - 230;
  const left = tip ? Math.min(Math.max(tip.left + 14, 8), Math.max(8, maxLeft)) : 0;

  return (
    <div ref={wrap} className="relative w-full">
      <div ref={host} className="w-full" style={{ height: HEIGHT }} />
      {tip && data && (
        <div
          className="pointer-events-none absolute z-10 w-[218px] rounded border border-line-2 bg-panel-2/95 p-2 font-mono text-[12px] shadow-lg backdrop-blur"
          style={{ left, top: 8 }}
        >
          <div className="mb-1 border-b border-line pb-1 text-faint">
            {when}
            <span className="float-right text-fg/80">{fmt(total)}</span>
          </div>
          {shown.map((r) => (
            <div key={r.name} className="flex items-center gap-1.5 py-[1px]">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: r.colour }} />
              <span className="min-w-0 flex-1 truncate text-fg/85">{r.label}</span>
              <span className="shrink-0 text-fg/80">{fmt(r.value)}</span>
            </div>
          ))}
          {rows.length > shown.length && (
            <div className="mt-1 text-faint">+{rows.length - shown.length} more</div>
          )}
          {rows.length === 0 && <div className="text-faint">no data in this bucket</div>}
        </div>
      )}
    </div>
  );
}
