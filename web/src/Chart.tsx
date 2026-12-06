import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { colorOf, type SeriesData } from "./api";
import { stack, type Mode } from "./stack";

type Props = {
  data: SeriesData | null;
  hidden: Set<string>;
  mode: Mode;
  onZoom: (from: number, to: number) => void;
  onReset: () => void;
};

const HEIGHT = 320;
const MIN_BAR = 1;

const axisFmt = (v: number) =>
  v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : String(Math.round(v));

/**
 * One rectangle per bucket, spanning this band's two cumulative edges.
 * uPlot has no native stacking in 1.6.x, so the band is drawn whole instead of
 * relying on clip paths between series.
 */
function bandPaths(cols: RefObject<number[][]>, j: number) {
  return (u: uPlot, _si: number, i0: number, i1: number) => {
    const upper = cols.current?.[j];
    const lower = j > 0 ? cols.current?.[j - 1] : null;
    const p = new Path2D();
    if (!upper) return { stroke: p, fill: p };

    const xs = u.data[0];
    for (let i = i0; i <= i1; i++) {
      const xv = xs[i];
      if (xv == null) continue;

      const x = u.valToPos(xv, "x");
      const right = i < xs.length - 1 ? u.valToPos(xs[i + 1], "x") : null;
      const left = i > 0 ? u.valToPos(xs[i - 1], "x") : null;
      const span = right != null && left != null ? (right - left) / 2 : right != null ? right - x : left != null ? x - left : 12;
      const w = Math.max(MIN_BAR, span - 1);

      const top = u.valToPos(upper[i], "y");
      const bot = u.valToPos(lower ? lower[i] : 0, "y");
      if (Math.abs(bot - top) < 0.5) continue;
      p.rect(x - w / 2, Math.min(top, bot), w, Math.abs(bot - top));
    }
    return { stroke: p, fill: p };
  };
}

export function Chart({ data, hidden, mode, onZoom, onReset }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot | null>(null);
  const cols = useRef<number[][]>([]);
  const zoom = useRef(onZoom);
  const reset = useRef(onReset);
  zoom.current = onZoom;
  reset.current = onReset;

  // Rebuild only when the columns or the scale change; otherwise just setData.
  const columns = `${mode}|${data?.group ?? ""}|${data?.series.map((s) => s.name).join("|") ?? ""}`;

  useEffect(() => {
    const el = host.current;
    if (!el || !data) return;

    const series: uPlot.Series[] = [{ label: "time" }];
    data.series.forEach((s, j) => {
      series.push({
        label: s.name,
        stroke: colorOf(s.name, j),
        width: 1,
        fill: colorOf(s.name, j) + "d9",
        paths: bandPaths(cols, j),
        points: { show: false },
      });
    });

    const opts: uPlot.Options = {
      width: el.clientWidth,
      height: HEIGHT,
      padding: [12, 12, 0, 0],
      cursor: { drag: { x: true, y: false, setScale: false }, points: { size: 6 } },
      series,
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
          size: 48,
          values: (_u, splits) =>
            splits.map((v) => (mode === "share" ? `${Math.round(v)}%` : axisFmt(v))),
          grid: { stroke: "#1b1b1f", width: 1 },
          ticks: { stroke: "#29292f", width: 1 },
        },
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

    const data0 = stack(data, hidden, mode);
    cols.current = data0.slice(1) as number[][];
    const p = new uPlot(opts, data0, el);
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
    const next = stack(data, hidden, mode);
    cols.current = next.slice(1) as number[][];
    plot.current.setData(next);
  }, [data, hidden, mode]);

  return <div ref={host} className="w-full" />;
}
