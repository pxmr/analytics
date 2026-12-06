import { useEffect, useRef } from "react";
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

const axisFmt = (v: number) =>
  v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : String(Math.round(v));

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

    const series: uPlot.Series[] = [{ label: "time" }];
    data.series.forEach((s, j) => {
      series.push({
        label: s.name,
        stroke: colorOf(s.name, j),
        width: 1,
        points: { show: false },
        ...(j === 0 ? { fill: colorOf(s.name, j) + "aa" } : {}),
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
      bands: data.series.slice(1).map((s, i) => ({
        // series[0] is the upper edge, series[1] the lower one.
        series: [i + 2, i + 1] as [number, number],
        fill: colorOf(s.name, i + 1) + "aa",
        dir: -1,
      })),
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

    const p = new uPlot(opts, stack(data, hidden, mode), el);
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
    plot.current.setData(stack(data, hidden, mode));
  }, [data, hidden, mode]);

  return <div ref={host} className="w-full" />;
}
