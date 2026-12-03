// packages/stamps/src/switch.css.ts
//
// The switch (`Switch.tsx`): something that is on or off right now, as
// opposed to a checkbox, which is a choice saved with a form. A real
// checkbox underneath (`role="switch"`), visually hidden the way
// `checkbox.css.ts` hides its own; the track and the knob are what is
// painted, in the same plum the checkbox's border uses.
import { style } from "@vanilla-extract/css";
import { colors, semanticColors } from "./tokens";

export const wrapper = style({
  display: "inline-flex",
  alignItems: "center",
  gap: 8,
  cursor: "pointer",
  userSelect: "none",
});

export const input = style({
  position: "absolute",
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: "hidden",
  clip: "rect(0, 0, 0, 0)",
  whiteSpace: "nowrap",
  border: 0,
});

export const track = style({
  position: "relative",
  flexShrink: 0,
  boxSizing: "border-box",
  width: 38,
  height: 22,
  borderRadius: 11,
  border: `2.5px solid ${semanticColors.textBrand}`,
  background: "transparent",
  transition: "background 120ms ease",
  selectors: {
    [`${input}:checked + &`]: { background: semanticColors.textBrand },
    [`${input}:focus-visible + &`]: { boxShadow: `0 0 0 2px ${colors.pink}` },
    [`${input}:disabled + &`]: { opacity: 0.5 },
  },
});

export const knob = style({
  position: "absolute",
  top: 2,
  left: 2,
  width: 13,
  height: 13,
  borderRadius: "50%",
  background: semanticColors.textBrand,
  transition: "transform 120ms ease, background 120ms ease",
  selectors: {
    [`${input}:checked + ${track} > &`]: { transform: "translateX(16px)", background: semanticColors.surfaceCard },
  },
});
