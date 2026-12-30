import { useEffect, useRef, type ReactNode } from "react";
import { rail, item } from "./pageRail.css";
import { textSize } from "./typography.css";

type PageRailProps = {
  label: string;
  /** Page numbers, including those passed to callbacks, start at 1. */
  current: number;
  count: number;
  onSelect: (page: number) => void;
  preview: (page: number) => ReactNode;
};

/** A controlled thumbnail navigator. The caller supplies the preview and the available height. */
export function PageRail({ label, current, count, onSelect, preview }: PageRailProps) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const root = ref.current;
    const active = root?.children[current - 1] as HTMLElement | undefined;
    if (!root || !active) return;
    // Keep the selected item visible without scrolling the enclosing editor.
    if (active.offsetTop < root.scrollTop) root.scrollTop = active.offsetTop;
    else if (active.offsetTop + active.offsetHeight > root.scrollTop + root.clientHeight)
      root.scrollTop = active.offsetTop + active.offsetHeight - root.clientHeight;
  }, [current, count]);

  return (
    <nav ref={ref} className={rail} aria-label={label}>
      {Array.from({ length: count }, (_, index) => index + 1).map((page) => (
        <button
          type="button"
          key={page}
          className={`${item} ${textSize.sm}`}
          aria-label={`Go to page ${page}`}
          aria-current={current === page ? "page" : undefined}
          onClick={() => onSelect(page)}
        >
          <span aria-hidden="true">{preview(page)}</span>
          {page}
        </button>
      ))}
    </nav>
  );
}
