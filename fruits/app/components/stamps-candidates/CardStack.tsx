import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

// `useLayoutEffect` warns when rendered on the server; the measuring only
// matters in the browser anyway.
const useBrowserLayoutEffect = typeof window === "undefined" ? () => {} : useLayoutEffect;

// What a card is guessed to need before it's been measured (an `Envelope`
// with a line under it), so the first paint is already about the right
// height instead of the whole list.
const GUESSED_CARD = 176;

/**
 * Cards one above the other down a column, showing `maxVisible` of them
 * (three by default) and scrolling the rest inside itself (the Org page's
 * Letters and Websites, side by side, 2026-12-16). Built for `Envelope`
 * and the like: each child is a card of its own height, and the column is
 * cut at the bottom of the last card that fits, measured, so a card is
 * never sliced partway whatever its height.
 *
 * The padding is room for what a card draws past its own edges (a lean,
 * a shadow), which a scrolling box would otherwise clip. While there's
 * more below, the bottom edge fades out, so the column reads as one that
 * goes on rather than one that ends at three.
 */
export function CardStack({
  children,
  maxVisible = 3,
  gap = 16,
  ...rest
}: {
  children: ReactNode;
  maxVisible?: number;
  /** Between cards, in px. */
  gap?: number;
} & Omit<React.ComponentPropsWithoutRef<"div">, "children">) {
  const ref = useRef<HTMLDivElement>(null);
  const [maxHeight, setMaxHeight] = useState<number | null>(null);
  const [moreBelow, setMoreBelow] = useState(false);
  const checkMoreBelow = () => {
    const el = ref.current;
    if (el) setMoreBelow(el.scrollHeight - el.scrollTop - el.clientHeight > 4);
  };

  useBrowserLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const cards = el.children;
      if (cards.length <= maxVisible) return setMaxHeight(null);
      const last = cards[maxVisible - 1] as HTMLElement;
      const padBottom = parseFloat(getComputedStyle(el).paddingBottom) || 0;
      setMaxHeight(last.offsetTop + last.offsetHeight + padBottom);
    };
    const update = () => {
      measure();
      requestAnimationFrame(checkMoreBelow);
    };
    update();
    // A card's height changes with the column's width (its title wraps).
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [children, maxVisible]);

  const count = Array.isArray(children) ? children.filter(Boolean).length : children ? 1 : 0;
  const fallback = count > maxVisible ? maxVisible * (GUESSED_CARD + gap) : undefined;
  const cut = maxHeight ?? fallback;
  const fade = cut != null && moreBelow ? "linear-gradient(to bottom, black calc(100% - 64px), transparent)" : undefined;

  return (
    <div
      ref={ref}
      role="list"
      onScroll={checkMoreBelow}
      {...rest}
      style={{
        position: "relative",
        display: "grid",
        gap,
        alignContent: "start",
        padding: "6px 8px",
        margin: "-6px -8px",
        overflowY: cut != null ? "auto" : undefined,
        maxHeight: cut,
        overscrollBehavior: "contain",
        maskImage: fade,
        WebkitMaskImage: fade,
        ...rest.style,
      }}
    >
      {children}
    </div>
  );
}
