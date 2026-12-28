// packages/stamps/src/statusStrip.css.ts
import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";
import { semanticColors } from "./tokens";

const NARROW = "screen and (max-width: 640px)";

/** The strip: its items side by side, sharing the width; one under the
 * other on a narrow window. */
export const strip = style({
  display: "grid",
  gridAutoFlow: "column",
  gridAutoColumns: "minmax(0, 1fr)",
  gap: 16,
  margin: 0,
  padding: 0,
  listStyle: "none",
  "@media": { [NARROW]: { gridAutoFlow: "row", gap: 0 } },
});

const faint = `color-mix(in srgb, ${semanticColors.textSubtle} 30%, transparent)`;

/** One item: a rule that says where it stands (over it, or down its
 * side on a narrow window), then its name and a note. */
export const item = recipe({
  base: {
    borderTopWidth: 3,
    borderTopStyle: "solid",
    borderTopColor: semanticColors.textPrimary,
    borderRadius: "0 0 6px 6px",
    padding: "8px 8px 10px",
    minWidth: 0,
    "@media": {
      [NARROW]: {
        display: "flex",
        alignItems: "baseline",
        justifyContent: "space-between",
        gap: 8,
        borderTopWidth: 0,
        borderLeftWidth: 3,
        borderLeftStyle: "solid",
        borderLeftColor: semanticColors.textPrimary,
        borderRadius: "0 6px 6px 0",
        padding: "7px 10px",
      },
    },
  },
  variants: {
    mark: {
      full: {},
      dashed: { borderTopStyle: "dashed", "@media": { [NARROW]: { borderLeftStyle: "dashed" } } },
      faint: { borderTopColor: faint, "@media": { [NARROW]: { borderLeftColor: faint } } },
    },
    pressed: {
      true: { background: `color-mix(in srgb, ${semanticColors.textSubtle} 14%, transparent)` },
    },
  },
  defaultVariants: { mark: "full" },
});

export const name = recipe({
  base: { fontSize: "0.9375rem", lineHeight: 1.3, color: semanticColors.textPrimary },
  variants: { strong: { true: { fontWeight: 600 }, false: { fontWeight: 400 } } },
  defaultVariants: { strong: false },
});

export const note = recipe({
  base: { fontSize: "0.8125rem", lineHeight: 1.5, whiteSpace: "nowrap" },
  variants: {
    strong: {
      true: { color: semanticColors.textPrimary, fontWeight: 600 },
      false: { color: semanticColors.textSubtle },
    },
  },
  defaultVariants: { strong: false },
});
