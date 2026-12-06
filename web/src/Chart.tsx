import { useEffect, useRef } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { COLORS, type SeriesData } from "./api";

type Props = {
  data: SeriesData | null;
  hidden: Set<string>;
  onZoom: (from: number, to: number) => void;
  onReset: () => void;
};

const HEIGHT = 320;

export function Chart({ data, hidden, onZoom, onReset }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot | null>(null);
  const zoom = useRef(onZoom);
  const reset = useRef(onReset);
  zoom.current = onZoom;
  reset.current = onReset;

  // Columns are stable for a given set of services; rebuild only if that
  // set changes, otherwise just swap the data.
  const columns = data?.series.map((s) => s.name).join("|") ?? "";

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
            splits.map((v) => (v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : String(v))),
          grid: { stroke: "#1b1b1f", width: 1 },
          ticks: { stroke: "#29292f", width: 1 },
        },
      ],
      series: [
        { label: "time" },
        ...data.series.map((s, i) => ({
          label: s.name,
          stroke: COLORS[i % COLORS.length],
          width: 1.5,
          fill: COLORS[i % COLORS.length] + "18",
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

    const aligned: uPlot.AlignedData = [data.x, ...data.series.map((s) => s.values)];
    const p = new uPlot(opts, aligned, el);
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
    plot.current.setData([data.x, ...data.series.map((s) => s.values)]);
  }, [data]);

  useEffect(() => {
    const p = plot.current;
    if (!p || !data) return;
    data.series.forEach((s, i) => p.setSeries(i + 1, { show: !hidden.has(s.name) }));
  }, [hidden, data]);

  return <div ref={host} className="w-full" />;
}
