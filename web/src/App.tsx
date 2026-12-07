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
  const [preset, setPreset] = useState<Preset>("all");
  const [range, setRange] = useState({ from: Date.now() - 7 * 86400e3, to: Date.now() });
  const base = useRef<{ from: number; to: number; preset: Preset } | null>(null);
  const touched = useRef(false);

  useEffect(() => {
    const ac = new AbortController();
    api
      .meta(ac.signal)
      .then((m) => {
        setMeta(m);
        // The default window is the whole dataset, which only meta knows.
        if (!touched.current) setRange({ from: m.range.min, to: m.range.max });
      })
      .catch(() => {});
    return () => ac.abort();
  }, []);

  const apply = (id: (typeof PRESETS)[number]["id"]) => {
    const p = PRESETS.find((x) => x.id === id)!;
    touched.current = true;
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

  const setTime = (id: (typeof PRESETS)[number]["id"] | "all") => {
    if (id === "all") {
      if (!meta) return;
      touched.current = true;
      base.current = null;
      setPreset("all");
      setRange({ from: meta.range.min, to: meta.range.max });
      return;
    }
    apply(id);
  };

  return (
    <div className="min-h-full">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-[1440px] items-center gap-6 px-5 py-3">
          <span className="text-[15px] font-semibold tracking-tight">analytics</span>
        </div>
      </header>

      <Audience
        from={range.from}
        to={range.to}
        preset={preset}
        hasAll={!!meta}
        onPreset={setTime}
        onZoom={zoom}
        onReset={reset}
      />
    </div>
  );
}
