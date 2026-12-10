import { UnknownBadge } from "./brands";
import { browserMeaning } from "./browser-data";

export function BrowserIcon({
  value,
  size = 14,
}: {
  value: string | null | undefined;
  size?: number;
}) {
  const mark = browserMeaning(value)?.mark ?? { kind: "unknown" };
  if (mark.kind === "image") {
    const side = Math.round(size * (mark.scale ?? 1));
    return (
      <img
        src={mark.src}
        width={side}
        height={side}
        alt=""
        aria-hidden="true"
        className="inline-block object-contain select-none"
      />
    );
  }
  if (mark.kind === "icon") {
    const Icon = mark.icon;
    return <Icon size={size} strokeWidth={1.75} aria-hidden="true" />;
  }
  return <UnknownBadge size={size} />;
}
