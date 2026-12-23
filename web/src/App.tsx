import { useEffect, useRef, useState } from "react";
import { api, fmt, type Meta } from "./api";
import { Audience } from "./Audience";
import { presetRange, type PresetId } from "./time";

type Preset = PresetId | "all" | "custom";

export default function App() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [service, setService] = useState("all");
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

  const apply = (id: PresetId) => {
    touched.current = true;
    base.current = null;
    setPreset(id);
    setRange(presetRange(id));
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

  const setTime = (id: PresetId | "all") => {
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
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-6 gap-y-1 px-5 py-3">
          <span className="text-[15px] font-semibold tracking-tight">analytics</span>
          {meta && (
            <nav
              aria-label="service"
              className="flex flex-wrap items-center gap-0.5 font-mono text-[12px]"
            >
              <span className="pr-1 text-faint">service</span>
              {[
                {
                  key: "all",
                  count: meta.services.reduce((n, s) => n + s.count, 0),
                },
                ...meta.services,
              ].map((s) => (
                <button
                  key={s.key}
                  onClick={() => setService(s.key)}
                  title={`${fmt(s.count)} views`}
                  className={`rounded px-1.5 py-0.5 transition-colors ${
                    service === s.key ? "bg-panel-2 text-fg" : "text-muted hover:text-fg"
                  }`}
                >
                  {s.key}
                </button>
              ))}
            </nav>
          )}
        </div>
      </header>

      <Audience
        from={range.from}
        to={range.to}
        service={service}
        onService={setService}
        preset={preset}
        hasAll={!!meta}
        onPreset={setTime}
        onZoom={zoom}
        onReset={reset}
      />
    </div>
  );
}
