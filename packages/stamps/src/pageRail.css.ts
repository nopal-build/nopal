import { style } from "@vanilla-extract/css";
import { semanticColors } from "./tokens";

export const rail = style({
  position: "relative",
  flex: "0 0 clamp(64px, 15%, 120px)",
  overflowY: "auto",
  padding: 6,
  background: semanticColors.surfaceInset,
});

export const item = style({
  display: "block",
  width: "100%",
  cursor: "pointer",
  padding: 4,
  marginBottom: 8,
  borderRadius: 4,
  color: semanticColors.textPrimary,
  border: "2px solid transparent",
  background: "transparent",
  selectors: {
    "&:hover": { borderColor: semanticColors.fieldBorder },
    '&[aria-current="page"]': {
      borderColor: semanticColors.textBrand,
      color: semanticColors.textBrand,
      background: semanticColors.navActiveBg,
      fontWeight: 700,
    },
  },
});
