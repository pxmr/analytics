import type uPlot from "uplot";
import type { SeriesData } from "./api";

export type Mode = "count" | "share";

/** Cumulative columns for a stacked bar chart; normalised to 100 when mode=share. */
export function stack(data: SeriesData, hidden: Set<string>, mode: Mode): uPlot.AlignedData {
  const len = data.x.length;
  const sums = new Array(len).fill(0);
  for (const s of data.series) {
    if (hidden.has(s.name)) continue;
    for (let i = 0; i < len; i++) sums[i] += s.values[i];
  }

  const acc = new Array(len).fill(0);
  const columns: number[][] = [];
  for (const s of data.series) {
    const col = new Array(len);
    for (let i = 0; i < len; i++) {
      if (!hidden.has(s.name)) acc[i] += s.values[i];
      col[i] = mode === "share" ? (sums[i] ? (acc[i] / sums[i]) * 100 : 0) : acc[i];
    }
    columns.push(col);
  }
  return [data.x, ...columns];
}
