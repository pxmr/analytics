import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

/**
 * Generic fixed-row-height virtual list. The caller owns row markup and
 * styling; this component only mounts the rows intersecting the viewport plus
 * a small overscan window. That keeps DOM size O(viewport / rowHeight) instead
 * of O(items), regardless of how many rows the panel receives.
 */
export function VirtualList<T>({
  items,
  rowHeight,
  maxHeight,
  overscan = 4,
  className = "",
  resetKey,
  getKey,
  renderItem,
  empty,
}: {
  items: T[];
  rowHeight: number;
  maxHeight?: number;
  overscan?: number;
  className?: string;
  resetKey?: string | number;
  getKey: (item: T, index: number) => string | number;
  renderItem: (item: T, index: number) => ReactNode;
  empty?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const latestTop = useRef(0);
  const frame = useRef<number | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewport, setViewport] = useState(maxHeight ?? 420);
  const viewportRef = useRef(maxHeight ?? 420);
  const rangeRef = useRef({ start: -1, end: -1 });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      if (el.clientHeight > 0) {
        viewportRef.current = el.clientHeight;
        setViewport(el.clientHeight);
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (resetKey !== undefined) {
      el.scrollTop = 0;
      latestTop.current = 0;
      setScrollTop(0);
    } else if (el.scrollTop > el.scrollHeight) {
      el.scrollTop = 0;
      latestTop.current = 0;
      setScrollTop(0);
    }
  }, [items.length, resetKey]);

  const count = items.length;
  const totalHeight = count * rowHeight;
  const start = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const end = Math.min(
    count,
    Math.ceil((scrollTop + viewport) / rowHeight) + overscan,
  );
  rangeRef.current = { start, end };

  return (
    <div
      ref={ref}
      className={`overflow-y-auto ${className}`}
      style={maxHeight !== undefined ? { maxHeight } : undefined}
      onScroll={(event) => {
        latestTop.current = event.currentTarget.scrollTop;
        if (frame.current !== null) return;
        frame.current = requestAnimationFrame(() => {
          frame.current = null;
          const top = latestTop.current;
          const nextStart = Math.max(0, Math.floor(top / rowHeight) - overscan);
          const nextEnd = Math.min(
            count,
            Math.ceil((top + viewportRef.current) / rowHeight) + overscan,
          );
          const current = rangeRef.current;
          if (nextStart === current.start && nextEnd === current.end) return;
          setScrollTop(top);
        });
      }}
    >
      {count === 0 ? (
        empty
      ) : (
        <div style={{ height: totalHeight, position: "relative" }}>
          {items.slice(start, end).map((item, offset) => {
            const index = start + offset;
            return (
              <div
                key={getKey(item, index)}
                style={{
                  position: "absolute",
                  top: index * rowHeight,
                  left: 0,
                  right: 0,
                  height: rowHeight,
                }}
              >
                {renderItem(item, index)}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
