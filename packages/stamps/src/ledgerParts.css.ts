// packages/stamps/src/ledgerParts.css.ts
//
// What sits around a ledger's rows (`Ledger.tsx`): the block that opens
// under a row, the labelled parts in it, the rows a ledger is edited in,
// the row of a day and a slider over it, and a document's frame. These
// were the Budget's own inline styles until 2026-12-31 (Austin: "The
// styles of budget need to make their way into stamps instead of the
// current one offs"); they are moved here as they were, for the next
// tool that is a sheet of figures to be drawn from, with no options made
// for uses that don't exist yet. One thing was made the same on the way:
// the ruled block had three margins and has one. (The same day a row's
// name went from the ledger's type to the app's own: that is in
// `ledger.css.ts`, `rowWords`, and shows on every ledger.)
//
// Classes, not components: each is one `className` on a `Stack`, a
// `Cluster` or a plain element the caller already has.
import { style, styleVariants } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";
import { semanticColors } from "./tokens";

/** A `Disclosure`'s chevron and its gap (`flushBody` in
 * `disclosure.css.ts`): what lines a block up under a row's name. */
const CHEVRON = 20;
const rule = `1px solid ${semanticColors.surfaceBorder}`;

/** The block that opens under a row: a rule down its left, its words
 * set in from it. `indent` sets it in under the row's name, for a block
 * that is not already inside a `Disclosure`'s body. */
export const inset = recipe({
  base: { borderLeft: `2px solid ${semanticColors.surfaceBorder}`, padding: "4px 0 4px 12px", margin: "6px 0 12px" },
  variants: { indent: { true: { marginLeft: CHEVRON } } },
});

/** Words or a small form under a row, set in under its name. */
export const under = style({ margin: `4px 0 8px ${CHEVRON}px` });

/** Set in under a row's name, with no room of its own. */
export const indented = style({ paddingLeft: CHEVRON });

/** A row with nothing to open, where a `Disclosure` row's name would be. */
export const plainRow = style({ padding: `5px 0 5px ${CHEVRON}px` });

/** A row's actions with no rule: already inside a ruled block. */
export const bare = style({ padding: "4px 0" });

/** A labelled part of an opened block: its label in a narrow column,
 * what it holds beside it. */
export const part = style({ display: "grid", gridTemplateColumns: "11ch minmax(0, 1fr)", columnGap: 12, alignItems: "baseline" });

/** A group of rows, ruled off from the group above. */
export const group = style({ borderTop: rule, padding: "10px 0" });

/** The foot of a panel of rows: ruled off, its buttons to the right. */
export const foot = style({ borderTop: rule, paddingTop: 10, marginTop: 10, justifyContent: "flex-end" });

/** A panel's rows, scrolling inside it. */
export const scroll = style({ maxHeight: "70vh", overflowY: "auto", paddingRight: 6 });

/** A head row with its controls at the far end. */
export const spread = style({ justifyContent: "space-between" });

/** A list with no bullets and no room. */
export const plainList = style({ listStyle: "none", padding: 0, margin: 0 });

// ── A row a ledger is edited in: a name, then three boxes in columns
// that line up down the panel. On a narrow screen the name takes its own
// line and the boxes give a little.
export const editRow = style({ padding: "2px 0" });
export const editName = style({ flex: "1 1 13rem", minWidth: 0 });
/** Where the caret sits before the name (`DisclosureCaret`). */
export const editCaret = style({ flex: `0 0 ${CHEVRON - 4}px` });
export const editFigures = style({ flex: "0 1 calc(18.25rem + 16px)", minWidth: 0, maxWidth: "100%" });
export const editCell = styleVariants({
  cost: { flex: "0 1 7rem", minWidth: 0 },
  sure: { flex: "0 1 4.5rem", minWidth: 0 },
  basis: { flex: "0 1 6.75rem", minWidth: 0 },
});
/** A figure shown where a box would be, set in to sit over the boxes' figures. */
export const editShown = style({ paddingLeft: "1.1rem" });
/** A figure shown under the "how sure" column. */
export const editSure = style({ display: "block", textAlign: "right" });

/** Can be squeezed: text that wraps or cuts rather than push its row wide. */
export const squeeze = style({ minWidth: 0 });

/** A box that takes the room left in its row. */
export const fill = styleVariants({
  box: { flex: "1 1 0", minWidth: 0 },
  words: { flex: "1 1 10rem" },
  note: { flex: "1 1 18rem" },
});

/** A box for a short number. */
export const short = styleVariants({ rate: { width: "7rem" }, amount: { width: "8rem" } });

/** A unit beside a box ("%"), on the box's own line of text. */
export const unit = style({ paddingBottom: 6 });

// ── A day and a slider over it: a button, the day in words, the slider
// taking the rest. Always one height, so nothing under it moves.
export const timeline = style({ minHeight: "2rem" });
export const timelineButton = style({ flex: "none", minWidth: "10.5rem" });
export const timelineDay = style({ flex: "none", minWidth: "8.5rem" });
/** Wide enough to drag: on a phone it takes the line under the button and the day. */
export const timelineSlider = style({ flex: "1 1 14rem", minWidth: 0, accentColor: semanticColors.textBrand });

/** A document shown in a window. */
export const frame = style({ width: "100%", height: "72vh", border: rule, borderRadius: 6, background: semanticColors.surfacePage });
