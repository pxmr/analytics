export const PRESETS = [
  { id: "today", label: "today" },
  { id: "24h", label: "24h", ms: 24 * 3600e3 },
  { id: "7d", label: "7d", ms: 7 * 86400e3 },
  { id: "30d", label: "30d", ms: 30 * 86400e3 },
] as const;

export type PresetId = (typeof PRESETS)[number]["id"];

/** Midnight in the viewer's own timezone. Buckets are UTC-aligned, but "today"
 *  means the day the person is having, not the UTC date. */
export function startOfToday(now = Date.now()) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** A preset either rolls back a fixed span or starts at the local midnight. */
export function presetRange(id: PresetId, now = Date.now()) {
  const preset = PRESETS.find((p) => p.id === id)!;
  const to = now;
  const from = "ms" in preset ? to - preset.ms : startOfToday(now);
  return { from, to };
}
