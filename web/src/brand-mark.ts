import type { LucideIcon } from "lucide-react";

export type Mark =
  | { kind: "image"; src: string }
  | { kind: "icon"; icon: LucideIcon }
  | { kind: "unknown" };

export const markImage = (src: string): Mark => ({ kind: "image", src });
