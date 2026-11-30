import type { ReactNode } from "react";
import { semanticColors } from "stamps/tokens";

// The drawing's own box. One ink throughout, the way `SlopeGauge` is
// drawn and the mailbox before this was: a 3 unit line with round ends
// and round corners, in the brand text colour (`currentColor`), on the
// card's surface. Stamps has no line tokens yet; the numbers are here,
// and `Envelope` and `OpenSheet` beside this file use the same ones.
const W = 124;
const H = 132;
const LINE = 3;

/**
 * A pack, with a letter set on it (Austin, 2026-11-30: the project is a
 * journey, and a letter is "set on top of their pack or next to their
 * pack, for them to read when they have free time while they're on
 * their trek"). It took the mailbox's place and keeps its rules. Always
 * drawn: the letter is the only thing that changes. Waiting, it stands
 * out of the top of the pack under the strap, filled, the way the
 * mailbox's flag stood up filled; with none, the pack is all there is.
 * One letter however many wait: it carries no number and has nowhere to
 * put one. Straps and a pocket, and nothing that shows weight or how
 * full it is.
 *
 * A button: the whole drawing, letter included, opens whatever the
 * caller opens. Holds no state and knows nothing about mail: the caller
 * owns `letterWaiting` and what `onOpen` does.
 */
export function Pack({
  letterWaiting,
  onOpen,
  label,
  description,
  height = 96,
  ...rest
}: {
  letterWaiting: boolean;
  onOpen: () => void;
  /** The word under the drawing. */
  label: ReactNode;
  /** What a screen reader hears, which has to say whether a letter is waiting. */
  description: string;
  /** The drawing's height in px; the width follows. */
  height?: number;
} & Omit<React.ComponentPropsWithoutRef<"button">, "onClick" | "type" | "aria-label">) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={description}
      data-pack
      data-pack-state={letterWaiting ? "waiting" : "none"}
      {...rest}
      style={{
        display: "inline-flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 4,
        padding: 0,
        border: "none",
        background: "transparent",
        color: semanticColors.textBrand,
        cursor: "pointer",
        font: "inherit",
        ...rest.style,
      }}
    >
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width={(height * W) / H}
        height={height}
        fill="none"
        stroke="currentColor"
        strokeWidth={LINE}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {/* The shoulder straps, behind the pack. */}
        <path d="M24 62 Q8 86 24 110" />
        <path d="M100 62 Q116 86 100 110" />
        {/* The handle at the top. */}
        <path d="M50 44 A12 12 0 0 1 74 44" />
        {/* The letter, set in the top of the pack: behind the body, so
            the pack holds its lower edge. Filled, with its flap in the
            card's colour. */}
        {letterWaiting && (
          <g data-pack-letter transform="rotate(-9 66 30)">
            <path d="M36 8 L96 8 L96 52 L36 52 Z" fill="currentColor" />
            <path d="M38 11 L66 32 L94 11" stroke={semanticColors.surfaceCard} />
          </g>
        )}
        {/* The body: round shoulders, a flat base. */}
        <path d="M24 114 L24 60 A16 16 0 0 1 40 44 L84 44 A16 16 0 0 1 100 60 L100 114 A12 12 0 0 1 88 126 L36 126 A12 12 0 0 1 24 114 Z" fill={semanticColors.surfaceCard} />
        {/* The top flap's edge, its strap and buckle. */}
        <path d="M24 66 Q62 86 100 66" />
        <path d="M62 76 L62 88" />
        <path d="M56 88 L68 88 L68 96 L56 96 Z" />
        {/* The front pocket. */}
        <path d="M40 126 L40 110 A6 6 0 0 1 46 104 L78 104 A6 6 0 0 1 84 110 L84 126" />
      </svg>
      <span>{label}</span>
    </button>
  );
}
