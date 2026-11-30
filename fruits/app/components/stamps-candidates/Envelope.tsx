import type { ReactNode } from "react";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import { semanticColors } from "stamps/tokens";

// The same line as `Pack`: 3 units, round ends, one ink (`currentColor`
// in the brand text colour). The stamp's box, in its own units.
const LINE = 3;

/**
 * A sealed envelope, address side up (Austin, 2026-11-30: "Maybe it's an
 * envelope. The letters are inside the envelopes. And there's a 'from'
 * and a 'to,' and that's really obvious what's there"). Who it is from
 * sits where a return address does, who it went to and what it is called
 * where the address does, a stamp in the corner and the day it was sent
 * under it like a postmark.
 *
 * `own` is the one thing that changes the drawing: the stamp is filled,
 * the way the letter on `Pack` is filled. The caller says who it is from
 * in words as well ("From you"); the fill is so it shows at a glance.
 *
 * The nearest thing in the guide is `PinnedCard`, a tilted card with a
 * title. Not used: it is taped to a wall, and tape is the Logbook's.
 *
 * It knows nothing about letters: the caller hands it the words, where
 * the title goes, and a slight lean (`tilt`, degrees; about one). What
 * the caller puts in `children` sits under the envelope, off the paper:
 * its own small lines and controls.
 */
export function Envelope({
  from,
  to,
  title,
  href,
  sent,
  own = false,
  tilt = 0,
  width = 232,
  lapped = 0,
  children,
  ...rest
}: {
  /** The return address line, e.g. "From Lucas". */
  from: string | null;
  /** The address line, e.g. "To the clients". */
  to: string | null;
  title: string;
  /** Where the paper opens, all of it; without it the paper is only paper. */
  href?: string | null;
  /** The postmark, e.g. "Sent Nov 12, 2026". */
  sent: string;
  own?: boolean;
  tilt?: number;
  width?: number;
  /** How far its right edge reaches under the next paper in a pile, in
   * px: the paper runs that much past its own column, and the stamp and
   * the words keep clear of it. What is under the envelope stays in the
   * column. */
  lapped?: number;
  children?: ReactNode;
} & Omit<React.ComponentPropsWithoutRef<"div">, "title">) {
  // The whole paper is the way in, when it opens something.
  const Face = href ? "a" : "div";
  return (
    <div data-envelope data-own={own ? "" : undefined} {...rest} style={{ flex: `0 1 ${width}px`, minWidth: 0, display: "flex", flexDirection: "column", gap: 8, ...rest.style }}>
      <Face
        {...(href ? { href } : {})}
        style={{
          textDecoration: "none",
          color: "inherit",
          position: "relative",
          minHeight: 148,
          display: "flex",
          flexDirection: "column",
          gap: 10,
          padding: `12px ${14 + lapped}px 12px 14px`,
          borderRadius: 6,
          border: `1.5px solid ${semanticColors.surfaceBorder}`,
          background: semanticColors.fieldBg,
          boxShadow: "0 1px 2px rgba(0, 0, 0, 0.06), 0 4px 10px rgba(0, 0, 0, 0.05)",
          transform: tilt ? `rotate(${tilt}deg)` : undefined,
          marginRight: lapped ? -lapped : undefined,
        }}
      >
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
          <span className={`${textSize.xs} ${sprinkles({ fontWeight: own ? "semibold" : "normal" })}`} style={{ color: own ? semanticColors.textBrand : semanticColors.textSubtle, overflowWrap: "anywhere" }} data-envelope-from>
            {from}
          </span>
          <span style={{ flex: "none", display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 2, color: semanticColors.textBrand }}>
            <svg viewBox="0 0 30 36" width={25} height={30} fill="none" stroke="currentColor" strokeWidth={LINE} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" data-envelope-stamp={own ? "filled" : "outline"}>
              <path d="M3 3 L27 3 L27 33 L3 33 Z" fill={own ? "currentColor" : "none"} />
              {!own && <path d="M9 24 L15 14 L21 24" />}
            </svg>
          </span>
        </div>
        <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", gap: 2, paddingRight: 6 }}>
          {to && (
            <span className={textSize.sm} style={{ color: semanticColors.textSubtle }} data-envelope-to>
              {to}
            </span>
          )}
          <span className={`${textSize.base} ${sprinkles({ fontWeight: "semibold" })}`} style={{ color: semanticColors.textPrimary, overflowWrap: "anywhere" }} data-envelope-title>
            {title}
          </span>
        </div>
        <span className={textSize.xs} style={{ color: semanticColors.textSubtle }} data-envelope-sent>
          {sent}
        </span>
      </Face>
      {children}
    </div>
  );
}
