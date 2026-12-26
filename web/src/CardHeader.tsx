import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export function CardHeader({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex shrink-0 items-center justify-between gap-2 px-[13px] pb-1">
      <h2 className="flex items-center gap-1.5 font-mono text-[13px] tracking-widest text-muted uppercase">
        <Icon size={14} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
        {title}
      </h2>
      {children}
    </div>
  );
}
