// packages/stamps/src/Ledger.tsx
import { useId, type CSSProperties, type ReactNode } from "react";
import { figureCentered, reach, reachFigure, reachLine, reachPen, reachRight, under, underNote, columnsVar, share as shareClass, shareBody, shareCap, shareDone, shareDoneNested, shareLayer, shareLayerNested, shareSpent, shareSpentNested, figure, figureLabel, figureLabelled, headCell, ledger, phoneBreak, name as nameClass, row, type LedgerRowVariants } from "./ledger.css";

type LedgerProps = {
  /** The figure columns' widths, left to right, in any CSS length;
   * count them in characters (`"11ch"`) so typed figures line up. */
  columns: string[];
  label?: string;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
};

/**
 * A typed ledger (Budget round, 2026-12-02): rows of a name and a few
 * figures that line up down the page without a grid of ruled cells. Put
 * `LedgerRow`s in it, at any depth: inside a `Disclosure`, a `Stack`,
 * another row's twirl-down. Every row reads the column widths from the
 * nearest `Ledger`.
 */
export function Ledger({ columns, label, className, style, children }: LedgerProps) {
  // `columnsVar` is `var(--name)`; an inline style sets the name itself.
  const widths = { [columnsVar.slice(4, -1)]: columns.join(" ") } as CSSProperties;
  return (
    <div role="table" aria-label={label} className={`${ledger} ${className ?? ""}`.trim()} style={{ ...widths, ...style }}>
      {children}
    </div>
  );
}

export type LedgerFigure = {
  /** What the figure is, shown beside it on a phone, where the header
   * row is gone. Labelled figures sit together on their own line there. */
  label?: string;
  value: ReactNode;
  /** Set in the middle of its column. Left out, against the right edge. */
  align?: "center";
};

type LedgerRowProps = LedgerRowVariants & {
  name: ReactNode;
  /** One per column, in the ledger's order. An empty cell is `{ value: null }`. */
  figures: LedgerFigure[];
  className?: string;
};

/** One row: `tone` is `line` (default), `group` (heavier), `total`
 * (heaviest, under a dashed rule) or `head` (the column words, small and
 * quiet, hidden on a phone). */
export function LedgerRow({ name, figures, tone, className }: LedgerRowProps) {
  return (
    <div role="row" className={`${row({ tone })} ${className ?? ""}`.trim()}>
      <span role={tone === "head" ? "columnheader" : "rowheader"} className={nameClass}>
        {name}
      </span>
      {figures.map((f, i) =>
        // An empty cell holds its column on a wide screen and is nothing on
        // a phone. It stays a cell to a screen reader, so every row has
        // the head row's columns and a figure is read under its own word.
        f.value === null || f.value === undefined || f.value === "" ? (
          <span key={i} role={tone === "head" ? "columnheader" : "cell"} className={figure} />
        ) : (
          <span key={i} role={tone === "head" ? "columnheader" : "cell"} className={[figure, f.align === "center" && figureCentered, f.label && figureLabelled, tone === "head" && headCell].filter(Boolean).join(" ")}>
            {f.label && <span className={figureLabel}>{f.label}</span>}
            {f.value}
          </span>
        ),
      )}
      <span className={phoneBreak} aria-hidden="true" />
    </div>
  );
}

type LedgerShareProps = {
  /** How much of the ledger's width this is, 0 to 1 (more is drawn as
   * 1). The caller picks what the whole is: the Budget uses the largest
   * group within the build. */
  share: number;
  /** The shares of the rows above and below. The edge meets each
   * halfway, so a run of them reads as one outline; left out, the
   * outline comes down to nothing there. */
  before?: number;
  after?: number;
  /** How much of the ledger's width is spent, on the same scale as
   * `share`: drawn over it, darker, with the rows' above and below
   * (`spentBefore`, `spentAfter`) the way `before` and `after` are. It
   * can be more than `share`: an overrun stands out past the lighter
   * edge. Left out, nothing is drawn. */
  spent?: number;
  spentBefore?: number;
  spentAfter?: number;
  /** The row is finished: its spent drawing is a step darker. */
  done?: boolean;
  /** The row sits inside another row's share (a line in an open
   * group): drawn at about half strength over what is behind it. */
  nested?: boolean;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
};

const unit = (n: number | undefined) => (n === undefined || !Number.isFinite(n) ? 0 : Math.min(1, Math.max(0, n)));

/**
 * A row's share of the whole, drawn behind it (Austin, 2026-12-02: "a
 * subtle bar graph with opacity that lives behind the numbers", the bars
 * blending "into a wave or mountain range turned on its side"). Wrap a
 * row, or a row and what twirls down under it, and give its neighbours'
 * shares: the bars stand on the right edge and their ends curve into
 * each other. It is a picture of the figures beside it and says nothing
 * they don't; it is hidden from a screen reader.
 */
export function LedgerShare({ share, before, after, spent, spentBefore, spentAfter, done, nested, className, style, children }: LedgerShareProps) {
  const spentClass = nested ? (done ? shareDoneNested : shareSpentNested) : done ? shareDone : shareSpent;
  return (
    <div className={`${shareClass} ${className ?? ""}`.trim()} style={style}>
      <ShareDrawing className={nested ? shareLayerNested : shareLayer} share={share} before={before} after={after} />
      {spent !== undefined && <ShareDrawing className={spentClass} share={spent} before={spentBefore} after={spentAfter} />}
      {children}
    </div>
  );
}

/** One outline: a body as wide as the share, its ends curving halfway
 * to the rows above and below. */
function ShareDrawing({ className, share, before, after }: { className: string; share: number; before?: number; after?: number }) {
  const s = unit(share);
  const top = before === undefined ? 0 : (unit(before) + s) / 2;
  const bottom = after === undefined ? 0 : (unit(after) + s) / 2;
  if (!(s > 0 || top > 0 || bottom > 0)) return null;
  // Drawn from the right edge: a share of 1 reaches x = 0.
  const x = (v: number) => (100 - v * 100).toFixed(2);
  const cap = (from: number, to: number) => `M100,0 L${x(from)},0 C${x(from)},5 ${x(to)},5 ${x(to)},10 L100,10 Z`;
  return (
    <div className={className} aria-hidden="true">
      <svg className={shareCap} viewBox="0 0 100 10" preserveAspectRatio="none">
        <path d={cap(top, s)} fill="currentColor" />
      </svg>
      <div className={shareBody} style={{ width: `${s * 100}%` }} />
      <svg className={shareCap} viewBox="0 0 100 10" preserveAspectRatio="none">
        <path d={cap(s, bottom)} fill="currentColor" />
      </svg>
    </div>
  );
}

function ReachArrow({ right }: { right?: boolean }) {
  const wave = `reach-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <span className={`${reachLine} ${right ? reachRight : ""}`.trim()} aria-hidden="true">
      <svg className={reachPen} focusable="false">
        <defs>
          {/* A shallow wave (Austin, 2026-12-10: the first was "a little too much"). */}
          <pattern id={wave} x="11" width="12" height="8" patternUnits="userSpaceOnUse">
            <path d="M0 4 Q3 2.6 6 4 T12 4" fill="none" stroke="currentColor" strokeWidth="1" />
          </pattern>
        </defs>
        <rect x="11" width="100%" height="8" fill={`url(#${wave})`} />
        {/* The head on a straight shaft: the wave starts clear of it. */}
        <path d="M5 1.5 L1 4 L5 6.5 M1 4 L11 4" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

/**
 * A figure in the middle of its column with a squiggly arrow reaching
 * out of it to each side (Austin, 2026-12-10: yay! to oops "still read
 * as a wall of numbers"; an arrow from the cost out to each end says
 * the three are one range). Put it round a figure's value, in a column
 * wider than the figure: each arrow takes half the room left over, and
 * with too little room it is not drawn. It is the same pen as the
 * site's `::line` (one pixel, round), drawn here as a repeating wave so
 * it needs no measuring and is there on the first paint. Hidden from a
 * screen reader, and gone on a phone, where the figures carry their
 * labels.
 */
export function LedgerReach({ children }: { children: ReactNode }) {
  return (
    <span className={reach}>
      <ReachArrow />
      <span className={reachFigure}>{children}</span>
      <ReachArrow right />
    </span>
  );
}

/**
 * A figure with a smaller one centred under it (Austin, 2026-12-10: the
 * Budget's confidence under its cost, so a row is two lines and "easier
 * to digest" than five figures in a line). The row's baseline is the
 * figure's. On a phone the two sit side by side.
 */
export function LedgerUnder({ note, children }: { note: ReactNode; children: ReactNode }) {
  return (
    <span className={under}>
      <span>{children}</span>
      {note !== null && note !== undefined && note !== "" && <span className={underNote}>{note}</span>}
    </span>
  );
}
