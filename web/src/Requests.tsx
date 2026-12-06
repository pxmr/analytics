import { fmt, type RequestRow } from "./api";

const time = (ms: number) =>
  new Date(ms).toLocaleString("en-GB", {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

const statusClass = (status: number) =>
  status >= 500
    ? "text-red-400"
    : status >= 400
      ? "text-amber-400"
      : status >= 300
        ? "text-sky-400"
        : "text-fg/70";

export function Requests({ rows, total }: { rows: RequestRow[]; total: number }) {
  return (
    <section className="mt-4 rounded border border-line bg-panel">
      <div className="flex items-baseline justify-between border-b border-line px-3 py-2">
        <h2 className="font-mono text-[12px] tracking-widest text-muted uppercase">requests</h2>
        <span className="font-mono text-[12px] text-faint">
          latest {rows.length} of {fmt(total)} in this query
        </span>
      </div>

      <div className="max-h-[420px] overflow-auto">
        <table className="w-full border-collapse font-mono text-[12px]">
          <thead className="sticky top-0 bg-panel">
            <tr className="text-left text-faint">
              <th className="px-3 py-1.5 font-normal">time</th>
              <th className="px-2 py-1.5 font-normal">status</th>
              <th className="px-2 py-1.5 font-normal">client</th>
              <th className="px-2 py-1.5 font-normal">platform</th>
              <th className="px-2 py-1.5 font-normal">path</th>
              <th className="px-2 py-1.5 font-normal">ip</th>
              <th className="px-2 py-1.5 text-right font-normal">ms</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-faint">
                  no requests match this query
                </td>
              </tr>
            )}
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-line/60 hover:bg-panel-2">
                <td className="px-3 py-1 text-faint whitespace-nowrap">{time(r.ts_ms)}</td>
                <td className={`px-2 py-1 ${statusClass(r.status)}`}>{r.status}</td>
                <td className="px-2 py-1 whitespace-nowrap">
                  {r.client_type}
                  {r.client_type === "bot" && (
                    <span className="ml-1 text-faint" title={r.client_reason}>
                      {r.client_reason.replace("ua:", "")}
                    </span>
                  )}
                </td>
                <td className="px-2 py-1 text-fg/80">{r.platform ?? "—"}</td>
                <td className="max-w-[420px] truncate px-2 py-1 text-fg/90" title={r.path}>
                  <span className="text-faint">{r.method}</span> {r.path}
                </td>
                <td className="px-2 py-1 text-faint">{r.client_ip}</td>
                <td className="px-2 py-1 text-right text-faint">{Math.round(r.duration_ms)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
