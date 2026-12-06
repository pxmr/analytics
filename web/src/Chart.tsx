import { useEffect, useRef } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { colorOf, type SeriesData } from "./api";

type Props = {
  data: SeriesData | null;
  hidden: Set<string>;
  mode: "count" | "share";
  onZoom: (from: number, to: number) => void;
  onReset: () => void;
};

const HEIGHT = 320;

const axisFmt = (v: number) =>
  v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : String(Math.round(v));

/**
 * Series overlaid from zero, not stacked: every line is its own magnitude.
 * Share mode turns each value into a percentage of that bucket's total.
 */
function aligned(data: SeriesData, mode: "count" | "share"): uPlot.AlignedData {
  if (mode === "count") return [data.x, ...data.series.map((s) => s.values)];

  const totals = data.x.map((_, i) =>
    data.series.reduce((sum, s) => sum + s.values[i], 0),
  );
  return [
    data.x,
    ...data.series.map((s) =>
      s.values.map((v, i) => (totals[i] ? (v / totals[i]) * 100 : 0)),
    ),
  ];
}

export function Chart({ data, hidden, mode, onZoom, onReset }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot | null>(null);
  const zoom = useRef(onZoom);
  const reset = useRef(onReset);
  zoom.current = onZoom;
  reset.current = onReset;

  // Rebuild only when the columns or the scale change; otherwise just setData.
  const columns = `${mode}|${data?.group ?? ""}|${data?.series.map((s) => s.name).join("|") ?? ""}`;

  useEffect(() => {
    const el = host.current;
    if (!el || !data) return;

    const opts: uPlot.Options = {
      width: el.clientWidth,
      height: HEIGHT,
      padding: [12, 12, 0, 0],
      cursor: { drag: { x: true, y: false, setScale: false }, points: { size: 6 } },
      scales: {
        x: { time: true },
        y: mode === "share" ? { range: () => [0, 100] as [number, number] } : {},
      },
      legend: { show: false },
      axes: [
        {
          stroke: "#6b6b75",
          font: "12px ui-sans-serif, system-ui, sans-serif",
          grid: { stroke: "#1b1b1f", width: 1 },
          ticks: { stroke: "#29292f", width: 1 },
          gap: 6,
        },
        {
          stroke: "#6b6b75",
          font: "12px 'JetBrains Mono', ui-monospace, monospace",
          size: 44,
          values: (_u, splits) =>
            splits.map((v) => (mode === "share" ? `${Math.round(v)}%` : axisFmt(v))),
          grid: { stroke: "#1b1b1f", width: 1 },
          ticks: { stroke: "#29292f", width: 1 },
        },
      ],
      series: [
        { label: "time" },
        ...data.series.map((s, i) => ({
          label: s.name,
          stroke: colorOf(s.name, i),
          width: 1.5,
          fill: colorOf(s.name, i) + "18",
          points: { show: false },
        })),
      ],
      hooks: {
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

    const p = new uPlot(opts, aligned(data, mode), el);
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
    plot.current.setData(aligned(data, mode));
  }, [data, mode]);

  useEffect(() => {
    const p = plot.current;
    if (!p || !data) return;
    data.series.forEach((s, i) => p.setSeries(i + 1, { show: !hidden.has(s.name) }));
  }, [hidden, data]);

  return <div ref={host} className="w-full" />;
}
