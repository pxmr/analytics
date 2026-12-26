import { MousePointer2 } from "lucide-react";
import desktopLogo from "./assets/device/desktop.svg";
import laptopLogo from "./assets/device/laptop.svg";
import mobileLogo from "./assets/device/mobile.svg";
import tabletLogo from "./assets/device/tablet.svg";

// Keep flags as image assets instead of bundling every React flag component
// into the main chunk. Only the flags actually on screen are requested.
const FLAG_URLS: Record<string, string> = {};
for (const [path, url] of Object.entries(
  import.meta.glob<string>("../../node_modules/country-flag-icons/3x2/*.svg", {
    eager: true,
    query: "?url",
    import: "default",
  }),
)) {
  const code = path.slice(path.lastIndexOf("/") + 1, -4);
  FLAG_URLS[code] = url;
}

/**
 * Non-brand glyphs: device icons and national flags. The branded marks live in
 * browsers.tsx, os.tsx and referrers.tsx; the unknown badge is the only
 * letterform left here.
 */

/** A neutral badge for values we cannot identify. */
export function UnknownBadge({ size = 14 }: { size?: number }) {
  return (
    <span
      className="inline-flex items-center justify-center rounded-[3px] font-bold leading-none select-none"
      style={{
        width: size,
        height: size,
        background: "#3f3f46",
        color: "#ffffff",
        fontSize: Math.round(size * 0.62),
      }}
      aria-hidden="true"
    >
      ?
    </span>
  );
}

export function DirectIcon({ size = 14 }: { size?: number }) {
  return <MousePointer2 size={size} strokeWidth={1.75} aria-hidden="true" />;
}

/** National flags are public-domain symbols, not marks. "??" stays a badge. */
export function CountryIcon({ code, size = 14 }: { code: string; size?: number }) {
  if (code === "??") return <UnknownBadge size={size} />;
  const src = FLAG_URLS[code.toUpperCase()];
  if (!src) return <UnknownBadge size={size} />;
  return (
    <span
      className="inline-flex select-none overflow-hidden rounded-[2px]"
      style={{ width: size, height: (size * 2) / 3 }}
    >
      <img
        src={src}
        width={size}
        height={size}
        alt=""
        aria-hidden="true"
        loading="lazy"
        decoding="async"
        className="h-full w-full object-contain"
      />
    </span>
  );
}

/** Presentation only; the raw `WxH` token stays the filter key. */
export function screenLabel(value: string | null | undefined): string {
  if (!value) return "Unknown";
  if (value === "unknown") return "Unknown";
  const match = /^(\d+)[xX](\d+)$/.exec(value);
  return match ? `${match[1]} × ${match[2]}` : value;
}

/** Drawn at its real aspect ratio, fitted in the icon box. Never guesses a
 *  device class from two numbers. */
export function ScreenIcon({ value, size = 14 }: { value: string; size?: number }) {
  if (value === "unknown") return <UnknownBadge size={size} />;
  const match = /^(\d+)x(\d+)$/.exec(value);
  if (!match) return <span style={{ width: size, height: size }} className="inline-block" />;
  const w = Number(match[1]);
  const h = Number(match[2]);
  const scale = Math.max(w, h);
  const width = Math.max(3, Math.round((w / scale) * size));
  const height = Math.max(3, Math.round((h / scale) * size));
  return (
    <span className="inline-flex select-none items-center justify-center" style={{ width: size, height: size }}>
      <span className="rounded-[1px] border border-current" style={{ width, height }} />
    </span>
  );
}

const DEVICES: Record<string, string> = {
  mobile: mobileLogo,
  laptop: laptopLogo,
  desktop: desktopLogo,
  tablet: tabletLogo,
};

const DEVICE_LABELS: Record<string, string> = {
  mobile: "Mobile",
  laptop: "Laptop",
  desktop: "Desktop",
  tablet: "Tablet",
};

/** Presentation only; the raw device token stays the filter key. */
export function deviceLabel(value: string | null | undefined): string {
  if (!value) return "Unknown";
  return DEVICE_LABELS[value.toLowerCase()] ?? value;
}

export function DeviceIcon({ device, size = 14 }: { device: string; size?: number }) {
  const src = DEVICES[device.toLowerCase()];
  if (!src) {
    return (
      <span
        style={{ width: size, height: size }}
        className="inline-block"
        aria-hidden="true"
      />
    );
  }
  return (
    <img
      src={src}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      className="inline-block object-contain select-none"
    />
  );
}
