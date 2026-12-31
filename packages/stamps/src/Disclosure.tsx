// packages/stamps/src/Disclosure.tsx
import type { ComponentProps, ReactNode } from "react";
import { body, caret, caretChevron, caretOpen, chevron, details, flushBody, flushDetails, flushSummary, summary, summaryContent } from "./disclosure.css";

type DisclosureProps = Omit<ComponentProps<"details">, "children" | "title"> & {
  /** The row: what you see closed, and click to open. */
  summary: ReactNode;
  /** What twirls down under it. */
  children: ReactNode;
  /** No rule under it and no room at its right edge, so rows nested in
   * rows keep one right edge: what a `Ledger` needs for its figures to
   * line up down the page. */
  flush?: boolean;
};

/**
 * The stamp twirl-down (Austin, 2026-09-29): a row in a list that opens
 * in place to show more, and closes again, without leaving the page. A
 * native `<details>`, so the keyboard, find-in-page and no JavaScript
 * all work; pass `open` and `onToggle` to control it, or leave it to the
 * browser. Stack them for a list that expands one row at a time.
 */
export function Disclosure({ summary: row, children, className, flush, ...rest }: DisclosureProps) {
  return (
    <details className={`${details} ${flush ? flushDetails : ""} ${className ?? ""}`.trim()} {...rest}>
      <summary className={`${summary} ${flush ? flushSummary : ""}`.trim()}>
        <Chevron className={chevron} />
        <span className={summaryContent}>{row}</span>
      </summary>
      <div className={`${body} ${flush ? flushBody : ""}`.trim()}>{children}</div>
    </details>
  );
}

function Chevron({ className }: { className: string }) {
  return (
    <svg className={className} width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M3 1.5 6.5 5 3 8.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * The twirl-down's caret as a button of its own, for a row that holds
 * boxes: a `Disclosure`'s whole row is its click, and a row you type in
 * can't be that. The caller owns what opens and draws it under the row.
 */
export function DisclosureCaret({ open, onToggle, label }: { open: boolean; onToggle: () => void; label: string }) {
  return (
    <button type="button" className={caret} aria-expanded={open} aria-label={label} onClick={onToggle}>
      <Chevron className={`${caretChevron} ${open ? caretOpen : ""}`.trim()} />
    </button>
  );
}
