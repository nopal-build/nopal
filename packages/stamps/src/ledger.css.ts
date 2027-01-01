// packages/stamps/src/ledger.css.ts
//
// The ledger (`Ledger.tsx`): rows of a name and a few figures, typed,
// with the figures lined up down the page and no rules between cells.
// Figure columns have fixed widths counted in characters and sit against
// the right edge, so rows at different indents (a line inside a group
// that twirled down) still line up. On a phone the name takes its own
// row and the figures sit under it: the ones with no label first (the
// number itself), then the labelled ones on a line of their own, since
// there is no room for columns and no header to read them by.
import { createVar, style } from "@vanilla-extract/css";
import { recipe, type RecipeVariants } from "@vanilla-extract/recipes";
import { fonts, semanticColors } from "./tokens";

const phone = "(max-width: 640px)";

/** The figure columns' widths, set once on the ledger (`columns`). */
export const columnsVar = createVar();

export const ledger = style({
  vars: { [columnsVar]: "11ch 11ch 11ch" },
  fontFamily: fonts.mono,
  fontSize: "0.875rem",
  lineHeight: "1.4rem",
  fontVariantNumeric: "tabular-nums",
  // Every share (`LedgerShare`) is measured against the ledger's own
  // width (`cqw`), so a row indented inside a twirl-down is drawn to the
  // same scale as the row above it.
  containerType: "inline-size",
});

/** A row, or a block of rows, with its share drawn behind it. */
export const share = style({ position: "relative", isolation: "isolate" });

/** How tall the curve into and out of a share is, in pixels. Tall
 * enough that on a one-line row the two curves nearly meet, so a run of
 * rows reads as one flowing outline and not as steps (Austin,
 * 2026-12-08: "a flowing mountain range over jagged"). */
const SHARE_CAP = 34;


/** The drawing: against the right edge, where the figures are, as wide
 * as the ledger, in the text's own colour let down to a tint, so it
 * follows the scheme. One opacity for the whole layer: its three pieces
 * overlap by a hair and no seam shows. */
export const shareLayer = style({
  position: "absolute",
  top: 0,
  bottom: 0,
  right: 0,
  width: "100cqw",
  // Every layer keeps a sharp edge: ranges of hills in the distance,
  // each with its own clean profile. A blur was tried (2026-12-08) and
  // turned them into one faint blob; the flow comes from the tall
  // curves between rows, not from softening the line.
  zIndex: -1,
  pointerEvents: "none",
  display: "flex",
  flexDirection: "column",
  // One colour for every row, on purpose: the ranges were tried in each
  // figure's ink (guess, estimate) and read as distracting (Austin,
  // 2026-12-10). Shading says how much; the figure's ink says how firm.
  color: semanticColors.textPrimary,
  // The far range: barely there.
  opacity: 0.05,
});

/** A second drawing over the first: how much of the share is spent.
 * Same shape and edge, so the near range fills in against the far one.
 * `shareSpent` is money paid so far; `shareDone` is a row that is
 * finished. Each adds to the tint under it, and the three steps are
 * set well apart so they read as layers: about 5%, 14% and 25% of the
 * text's colour (Austin, 2026-12-08). */
export const shareSpent = style([shareLayer, { opacity: 0.09 }]);
export const shareDone = style([shareLayer, { opacity: 0.2 }]);

/** The same three for a row drawn inside another row's share (a line
 * in an open group): the group's drawing is already behind it, so
 * these only pick the line out, at about half strength. Without them
 * an open line would be twice as dark as its group. The darkest the
 * sheet gets is a closed-out line open inside a closed-out group,
 * about a third of the text's colour. */
export const shareLayerNested = style([shareLayer, { opacity: 0.03 }]);
export const shareSpentNested = style([shareLayer, { opacity: 0.045 }]);
export const shareDoneNested = style([shareLayer, { opacity: 0.1 }]);

export const shareCap = style({ display: "block", flex: `0 1 ${SHARE_CAP}px`, width: "100%", minHeight: 0 });

export const shareBody = style({ flex: "1 1 0", margin: "-0.5px 0 -0.5px auto", background: "currentColor" });

export const row = recipe({
  base: {
    display: "grid",
    gridTemplateColumns: `minmax(0, 1fr) ${columnsVar}`,
    // Small on purpose: a caller that wants figures further apart
    // makes its columns wider than what they hold, so two figures that
    // belong together can still sit close.
    columnGap: 12,
    alignItems: "baseline",
    width: "100%",
    "@media": {
      [phone]: { display: "flex", flexWrap: "wrap", columnGap: 14, rowGap: 0 },
    },
  },
  variants: {
    tone: {
      line: {},
      group: { fontWeight: 600 },
      total: { fontWeight: 600, paddingTop: 10, marginTop: 6, borderTop: `1px dashed ${semanticColors.surfaceBorder}` },
      // The row keeps the ledger's type size: the columns are counted in
      // characters, so a smaller row would be narrower columns that sit
      // off the figures under them. Its cells are small (`headCell`).
      head: {
        color: semanticColors.textSubtle,
        "@media": { [phone]: { display: "none" } },
      },
    },
  },
  defaultVariants: { tone: "line" },
});
export type LedgerRowVariants = NonNullable<RecipeVariants<typeof row>>;

/** A row's name is words, in the app's own type, like every name
 * elsewhere in the app; only the figures are typed (Austin, 2026-12-31,
 * standardizing the Budget's look). On its own for a name that is not a
 * `LedgerRow`'s (a row the ledger is edited in). */
export const rowWords = style({ fontFamily: fonts.sans, fontSize: "0.9375rem", letterSpacing: "0.3px" });

export const name = style([
  rowWords,
  {
    minWidth: 0,
    overflowWrap: "anywhere",
    "@media": { [phone]: { flex: "1 0 100%" } },
  },
]);

export const figure = style({
  textAlign: "right",
  whiteSpace: "nowrap",
  "@media": { [phone]: { textAlign: "left", fontSize: "0.8125rem", order: 1 } },
});

/** A figure set in the middle of its column (`align: "center"`). */
export const figureCentered = style({
  textAlign: "center",
  "@media": { [phone]: { textAlign: "left" } },
});

/** A head row's words: small, in columns as wide as every other row's. */
export const headCell = style({ fontSize: "0.75rem" });

/** A figure that carries a label: on a phone, on the line after the others. */
export const figureLabelled = style({
  "@media": { [phone]: { order: 3 } },
});

/** Ends the phone's first line of figures. Nothing on a wide screen. */
export const phoneBreak = style({
  display: "none",
  "@media": { [phone]: { display: "block", flex: "1 0 100%", height: 0, order: 2 } },
});

/** A figure's label, read only where there is no header: on a phone. */
export const figureLabel = style({
  display: "none",
  "@media": {
    [phone]: { display: "inline", marginRight: 4, fontSize: "0.6875rem", fontWeight: 400, color: semanticColors.textSubtle },
  },
});

/** A figure in the middle of its column with an arrow reaching out of
 * it to each side (`LedgerReach`). The figure is the one item that
 * lines up on the baseline, so the cell's baseline is the figure's; the
 * arrows sit against the top, set down to the middle of the first line,
 * so a figure with something under it (`LedgerUnder`) keeps its arrows
 * beside the figure. On a phone the arrows are gone and the figure is
 * plain text again. */
export const reach = style({
  display: "flex",
  justifyContent: "center",
  alignItems: "flex-start",
  gap: 5,
  "@media": { [phone]: { display: "inline" } },
});

export const reachFigure = style({ flex: "none", alignSelf: "baseline" });

/** One arrow: half of whatever room the figure leaves in its column. */
export const reachLine = style({
  flex: "1 1 0",
  minWidth: 0,
  height: 8,
  marginTop: "calc((1.4rem - 8px) / 2)",
  containerType: "inline-size",
  color: semanticColors.textSubtle,
  opacity: 0.55,
  "@media": { [phone]: { display: "none" } },
});

/** The pen's line. With no room for a head and one wave it is not
 * drawn: a stub of it reads as a speck beside the figure. */
export const reachPen = style({
  display: "block",
  width: "100%",
  height: 8,
  overflow: "hidden",
  "@container": { "(max-width: 19px)": { display: "none" } },
});

/** The same drawing turned round: its head on the right. */
export const reachRight = style({ transform: "scaleX(-1)" });

/** A figure with a smaller one under it, centred on it (`LedgerUnder`).
 * On a phone the two sit side by side, as two figures did. */
export const under = style({
  display: "inline-flex",
  flexDirection: "column",
  alignItems: "center",
  "@media": { [phone]: { flexDirection: "row", alignItems: "baseline", columnGap: 10 } },
});

export const underNote = style({
  fontSize: "0.75rem",
  lineHeight: "1rem",
  fontWeight: 400,
  color: semanticColors.textSubtle,
});
