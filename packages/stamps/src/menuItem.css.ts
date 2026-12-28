// packages/stamps/src/menuItem.css.ts
//
// Port of `.menu-item` from webapp's `root.css` — a row inside a
// dropdown/action-menu panel (see `MoreMenu`). Folds the caller's old
// `"menu-item text-sm" + (item.danger ? "red-text" : "purple-text")`
// class composition into a single `danger` variant instead.
import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";
import { semanticColors } from "./tokens";

export const menuItem = recipe({
  base: {
    display: "block",
    width: "100%",
    textAlign: "left",
    borderRadius: 4,
    padding: "8px 10px",
    fontSize: "0.875rem", // Tailwind's `text-sm`
    transition: "background 150ms",
    selectors: {
      "&:hover:not(:disabled)": {
        background: semanticColors.surfaceBorder,
      },
      "&:disabled": {
        opacity: 0.5,
        cursor: "not-allowed",
      },
    },
  },
  variants: {
    danger: {
      true: { color: semanticColors.textDanger },
      false: { color: semanticColors.textPrimary },
    },
    // An item with a tick or a key hint: its parts in a row, the hint
    // at the far end.
    split: {
      true: { display: "flex", alignItems: "baseline", gap: 8 },
    },
  },
  defaultVariants: {
    danger: false,
  },
});

/** Room for an item's tick (`MoreMenuItem.checked`), kept on every item
 * of a menu that has one. */
export const menuTick = style({ flex: "none", width: "1em" });

/** The key that does what an item does (`MoreMenuItem.hint`). */
export const menuHint = style({
  marginLeft: "auto",
  paddingLeft: 16,
  color: semanticColors.textSubtle,
  fontFamily: 'ui-monospace, SFMono-Regular, Monaco, "Andale Mono", "Ubuntu Mono", monospace',
  fontSize: "0.75rem",
});

/** The quiet line over a group of items (`MoreMenuItem.heading`). */
export const menuHeading = style({ padding: "6px 10px 2px", color: semanticColors.textSubtle, fontSize: "0.75rem" });

/** The rule between two groups of items (`MoreMenuItem.ruleBefore`). */
export const menuRule = style({ height: 1, margin: "4px 0", background: semanticColors.surfaceBorder });
