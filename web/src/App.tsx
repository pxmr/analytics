import { useEffect, useRef, useState } from "react";
import { api, type Meta } from "./api";
import { Audience } from "./Audience";

const PRESETS = [
  { id: "24h", label: "24h", ms: 24 * 3600e3 },
  { id: "7d", label: "7d", ms: 7 * 86400e3 },
  { id: "30d", label: "30d", ms: 30 * 86400e3 },
] as const;

type Preset = (typeof PRESETS)[number]["id"] | "all" | "custom";

export default function App() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [preset, setPreset] = useState<Preset>("7d");
  const [range, setRange] = useState({ from: Date.now() - 7 * 86400e3, to: Date.now() });
  const base = useRef<{ from: number; to: number; preset: Preset } | null>(null);

  useEffect(() => {
    const ac = new AbortController();
    api.meta(ac.signal).then(setMeta).catch(() => {});
    return () => ac.abort();
  }, []);

  const apply = (id: (typeof PRESETS)[number]["id"]) => {
    const p = PRESETS.find((x) => x.id === id)!;
    const to = Date.now();
    base.current = null;
    setPreset(id);
    setRange({ from: to - p.ms, to });
  };

  const zoom = (from: number, to: number) => {
    if (!base.current) base.current = { ...range, preset };
    setPreset("custom");
    setRange({ from, to });
  };

  const reset = () => {
    if (base.current) {
      setRange({ from: base.current.from, to: base.current.to });
      setPreset(base.current.preset);
      base.current = null;
    }
  };

  return (
    <div className="min-h-full">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-[1440px] items-center gap-6 px-5 py-3">
          <div className="flex items-baseline gap-3">
            <span className="text-[15px] font-semibold tracking-tight">analytics</span>
            <span className="font-mono text-[12px] text-faint">read-only · unrom</span>
          </div>

          <div className="ml-auto flex items-center gap-1">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                onClick={() => apply(p.id)}
                className={`rounded px-2.5 py-1 font-mono text-[12px] transition-colors ${
                  preset === p.id
                    ? "bg-panel-2 text-fg"
                    : "text-muted hover:bg-panel-2 hover:text-fg"
                }`}
              >
                {p.label}
              </button>
            ))}
            {meta && (
              <button
                onClick={() => {
                  base.current = null;
                  setPreset("all");
                  setRange({ from: meta.range.min, to: meta.range.max });
                }}
                className={`rounded px-2.5 py-1 font-mono text-[12px] transition-colors ${
                  preset === "all"
                    ? "bg-panel-2 text-fg"
                    : "text-muted hover:bg-panel-2 hover:text-fg"
                }`}
              >
                all
              </button>
            )}
            {preset === "custom" && (
              <button
                onClick={reset}
                className="ml-1 rounded border border-line px-2.5 py-1 font-mono text-[12px] text-accent hover:bg-panel-2"
              >
                reset zoom
              </button>
            )}
          </div>
        </div>
      </header>

      <Audience from={range.from} to={range.to} onZoom={zoom} onReset={reset} />
    </div>
  );
}
