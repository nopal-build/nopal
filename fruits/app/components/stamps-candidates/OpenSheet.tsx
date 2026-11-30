import type { ReactNode } from "react";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import { semanticColors } from "stamps/tokens";

/**
 * A sheet of paper lying open, partway written (Austin, 2026-11-30: a
 * draft is open paper; it has no envelope until it is sent). Taller than
 * it is wide where `Envelope` is wide, with the fold a letter has
 * and a few lines of writing that stop mid-page. No stamp, no postmark,
 * nobody it is from: only what it is called and where it is going.
 *
 * Drawn in the line `Pack` and `Envelope` use (3 units, round ends, one
 * ink), thinned out for writing. It knows nothing about letters;
 * `children` sit under the sheet, off the paper.
 */
export function OpenSheet({
  title,
  href,
  to,
  tilt = 0,
  width = 176,
  children,
  ...rest
}: {
  title: string;
  /** Where the paper opens, all of it; without it the paper is only paper. */
  href?: string | null;
  /** Where it is going, e.g. "To the clients". */
  to: string | null;
  tilt?: number;
  width?: number;
  children?: ReactNode;
} & Omit<React.ComponentPropsWithoutRef<"div">, "title">) {
  const titleStyle = { color: semanticColors.textPrimary, overflowWrap: "anywhere" } as const;
  // The whole paper is the way in, when it opens something.
  const Face = href ? "a" : "div";
  return (
    <div data-open-sheet {...rest} style={{ flex: `0 1 ${width}px`, minWidth: 0, display: "flex", flexDirection: "column", gap: 8, ...rest.style }}>
      <Face
        {...(href ? { href } : {})}
        style={{
          textDecoration: "none",
          color: "inherit",
          minHeight: 196,
          display: "flex",
          flexDirection: "column",
          gap: 8,
          padding: "14px 14px 12px",
          borderRadius: 2,
          border: `1px solid ${semanticColors.surfaceBorder}`,
          background: semanticColors.fieldBg,
          boxShadow: "0 1px 2px rgba(0, 0, 0, 0.06), 0 4px 10px rgba(0, 0, 0, 0.05)",
          transform: tilt ? `rotate(${tilt}deg)` : undefined,
        }}
      >
        <span className={`${textSize.base} ${sprinkles({ fontWeight: "semibold" })}`} style={titleStyle} data-open-sheet-title>
            {title}
          </span>
        {to && (
          <span className={textSize.xs} style={{ color: semanticColors.textSubtle }} data-open-sheet-to>
            {to}
          </span>
        )}
        {/* The fold of a letter that is about to go in an envelope, edge
            to edge under whatever is written above it; then writing that
            stops partway down the page. */}
        <div style={{ marginTop: "auto", marginLeft: -14, marginRight: -14, padding: "12px 14px 0", borderTop: `1px solid ${semanticColors.surfaceBorder}` }}>
          <svg viewBox="0 0 140 44" width="100%" height={44} preserveAspectRatio="none" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true" style={{ display: "block", color: semanticColors.textBrand, opacity: 0.45 }}>
            <path d="M2 6 L132 6" />
            <path d="M2 18 L118 18" />
            <path d="M2 30 L126 30" />
            <path d="M2 42 L54 42" />
          </svg>
        </div>
      </Face>
      {children}
    </div>
  );
}
