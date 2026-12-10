import type { LucideIcon } from "lucide-react";

export type Mark =
  | { kind: "image"; src: string; scale?: number }
  | { kind: "icon"; icon: LucideIcon }
  | { kind: "unknown" };

export const markImage = (src: string, scale?: number): Mark => ({
  kind: "image",
  src,
  scale,
});
