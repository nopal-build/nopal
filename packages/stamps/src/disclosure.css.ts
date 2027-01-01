// packages/stamps/src/disclosure.css.ts
//
// The stamp twirl-down (`Disclosure.tsx`): a row that opens in place. The
// summary is the row; the chevron turns when it's open; the body sits
// under it with a little left room, so a stack of them reads as a list.
import { style } from "@vanilla-extract/css";
import { colors, semanticColors } from "./tokens";

export const details = style({
  borderBottom: `1px solid ${semanticColors.surfaceBorder}`,
  selectors: {
    "&:last-child": { borderBottom: "none" },
  },
});

export const summary = style({
  listStyle: "none",
  display: "flex",
  alignItems: "center",
  gap: 10,
  padding: "10px 4px",
  cursor: "pointer",
  color: "inherit",
  outline: "none",
  selectors: {
    "&::-webkit-details-marker": { display: "none" },
    "&:focus-visible": { boxShadow: `0 0 0 2px ${colors.pink}` },
  },
});

export const summaryContent = style({
  flex: "1 1 auto",
  minWidth: 0,
});

export const chevron = style({
  flex: "0 0 auto",
  color: semanticColors.textSubtle,
  transition: "transform 120ms ease",
  selectors: {
    [`${details}[open] > ${summary} > &`]: { transform: "rotate(90deg)" },
  },
});

export const body = style({
  padding: "4px 4px 14px 26px",
});

// `flush` (Budget round, 2026-12-02): rows nested in rows share one
// right edge, and nothing is ruled between them.
export const flushDetails = style({ borderBottom: "none" });
export const flushSummary = style({ padding: "5px 0", alignItems: "baseline" });
export const flushBody = style({ padding: "0 0 8px 20px" });

// `DisclosureCaret`: the chevron as a button of its own, for a row that
// can't be one big click (it holds boxes to type in). Same drawing, same
// turn.
export const caret = style({ background: "none", border: 0, padding: "2px 3px", cursor: "pointer", color: semanticColors.textSubtle, lineHeight: 0 });
export const caretChevron = style({ transition: "transform 120ms ease" });
export const caretOpen = style({ transform: "rotate(90deg)" });
