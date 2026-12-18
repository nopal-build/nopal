// packages/stamps/src/inputButtonFlow.css.ts
//
// One field drawn two ways, keyed off the form's `data-open`: at rest it
// wears `button({ variant: "secondary", size: "compact" })`'s look (green
// fill, white text, the same padding and type), open it wears a field's
// (field fill, border, text). Only colours change on opening, never the
// box.
//
// The form is the one `position: relative` here and holds the button's box
// in the layout (its width set inline from the measured label, its height
// the compact button's). The field is laid over that box, pinned top right,
// so when the component grows it (`InputButtonFlow.tsx`) it spreads left
// and down over the page without moving anything. The check sits just past
// the box's right edge, also absolutely, taking no room.
import { style } from "@vanilla-extract/css";
import { colors, darkModeMediaQuery, semanticColors } from "./tokens";

const EASE = "180ms cubic-bezier(0.2, 0, 0, 1)";
const CONFIRM_GAP = 6;
/** Must match `InputButtonFlow.tsx`'s `CONFIRM_SIZE`. */
const CONFIRM_SIZE = 28;
/** How much of the check shows past the button's right edge at rest. */
const CONFIRM_PEEK = 4;
/** The ×'s hit area, and its gap from the check. */
const CANCEL_SIZE = 20;
const CANCEL_GAP = 4;
/** How far the check slides on opening; the × starts behind it. */
const CONFIRM_TRAVEL = CONFIRM_GAP + CONFIRM_SIZE - CONFIRM_PEEK;
const FONT_SIZE = "0.75rem";
const LINE_HEIGHT = 1.4;
const PAD_Y = 6;
const PAD_X = 12;
const BORDER = 1;

export const form = style({
  position: "relative",
  // Its own stacking context, above its neighbours: what it spreads over
  // (the growing field, the × under the check on a phone) never paints
  // under the page's later content. The pieces inside order themselves
  // (× 0, check 1, field 2).
  zIndex: 3,
  display: "inline-block",
  // Top, not the baseline: an inline-block on the baseline leaves a
  // descender's gap under it, which lifts it off centre beside a heading.
  verticalAlign: "top",
  flexShrink: 0,
  maxWidth: "100%",
  // The compact button's height: one line, its padding, its border.
  height: `calc(${FONT_SIZE} * ${LINE_HEIGHT} + ${2 * (PAD_Y + BORDER)}px)`,
  margin: 0,
});

// Same type and side padding as the field, out of the flow: what the
// component measures to size the button to its label, and the field to
// what's typed. Pinned right like the field, so a long line runs off to
// the left, where it can't make the page scroll sideways.
export const sizer = style({
  position: "absolute",
  top: 0,
  right: 0,
  visibility: "hidden",
  whiteSpace: "pre",
  pointerEvents: "none",
  fontSize: FONT_SIZE,
  lineHeight: LINE_HEIGHT,
  padding: `0 ${PAD_X}px`,
  border: `${BORDER}px solid transparent`,
});

// The field's frame, laid over the form's box and pinned top right: what
// the component grows (the field fills it), and what the label sits on.
export const frame = style({
  position: "absolute",
  top: 0,
  right: 0,
  width: "100%",
  height: "100%",
  // Over whatever it grows across, and over the check tucked behind it.
  zIndex: 2,
  transition: `opacity ${EASE}`,
  selectors: {
    // Something typed, and a person clicked away: set aside, faded back.
    [`${form}[data-idle="true"] &`]: {
      opacity: 0.55,
    },
  },
});

// The open field's label ("Name"): small, green, bold. At rest it waits
// inside the field where the text goes, unseen; opening slides it up to
// sit just above the field's top left edge, in line with the text, and
// it rides along as the field grows left.
export const fieldLabel = style({
  position: "absolute",
  bottom: "100%",
  left: PAD_X,
  marginBottom: 3,
  fontSize: "0.7rem",
  fontWeight: 700,
  lineHeight: 1.2,
  color: colors.green,
  whiteSpace: "nowrap",
  transition: `opacity ${EASE}, transform 240ms cubic-bezier(0.2, 0, 0, 1)`,
  selectors: {
    [`${form}[data-open="false"] &`]: {
      opacity: 0,
      transform: `translateY(calc(100% + ${PAD_Y + BORDER + 3}px))`,
      pointerEvents: "none",
    },
    [`${form}[data-open="true"] &`]: {
      opacity: 1,
      transform: "translateY(0)",
    },
  },
  "@media": {
    "(prefers-reduced-motion: reduce)": { transition: `opacity ${EASE}` },
  },
});

// The secondary button's border in dark mode, as `outline`'s.
const SECONDARY_REST = `${form}[data-variant="secondary"][data-open="false"]`;

export const field = style({
  width: "100%",
  height: "100%",
  boxSizing: "border-box",
  margin: 0,
  display: "block",
  resize: "none",
  overflow: "hidden",
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  fontFamily: "inherit",
  fontSize: FONT_SIZE,
  lineHeight: LINE_HEIGHT,
  padding: `${PAD_Y}px ${PAD_X}px`,
  borderRadius: 8,
  border: `${BORDER}px solid transparent`,
  outline: "none",
  transition: `background-color ${EASE}, color ${EASE}, border-color ${EASE}, box-shadow ${EASE}`,
  selectors: {
    // At rest: the button.
    [`${form}[data-open="false"] &`]: {
      background: colors.green,
      color: "white",
      cursor: "pointer",
      textAlign: "center",
      caretColor: "transparent",
      userSelect: "none",
      whiteSpace: "pre",
    },
    [`${form}[data-open="false"] &:hover`]: {
      filter: "brightness(1.05)",
    },
    // At rest, `variant="secondary"`: the quieter button, drawn like
    // `button({ variant: "outline" })` (the Org page's Drafts): a thin
    // midground border and the page's own text colour. Filled with the
    // page's colour rather than nothing, which reads the same but keeps
    // the check tucked behind it from showing through. Opening turns it
    // into the same field as the primary.
    [`${form}[data-variant="secondary"][data-open="false"] &`]: {
      background: semanticColors.surfacePage,
      color: semanticColors.textPrimary,
      borderColor: colors.midground,
    },
    [`${form}[data-variant="secondary"][data-open="false"] &:hover`]: {
      filter: "none",
      background: semanticColors.surfaceInset,
    },
    [`${form}[data-open="false"] &:focus-visible`]: {
      outline: `2px solid ${colors.purpleLight}`,
      outlineOffset: 2,
    },
    // Open: the field.
    [`${form}[data-open="true"] &`]: {
      background: semanticColors.fieldBg,
      color: semanticColors.fieldText,
      borderColor: semanticColors.fieldBorder,
      cursor: "text",
      textAlign: "left",
      boxShadow: "0 4px 14px rgba(0, 0, 0, 0.08)",
    },
    [`${form}[data-open="true"] &:focus`]: {
      borderColor: colors.pink,
    },
    // The placeholder stays on the one line the button had, cut short
    // if it's longer; the field only grows for what's typed.
    "&::placeholder": {
      whiteSpace: "nowrap",
      overflow: "hidden",
      textOverflow: "ellipsis",
    },
    "&:disabled": {
      opacity: 0.5,
      cursor: "not-allowed",
    },
  },
  "@media": {
    [darkModeMediaQuery]: {
      selectors: {
        [`${SECONDARY_REST} &`]: { borderColor: colors.darkMidground },
      },
    },
  },
});

// The check: just off
// The check, centred on the box's first line. At rest it's tucked behind
// the button with its last 4px showing past the right edge; opening slides
// it out to sit just off the field's right edge, where it stays while the
// field grows (left and down).
export const confirm = style({
  position: "absolute",
  top: "50%",
  left: `calc(100% + ${CONFIRM_GAP}px)`,
  zIndex: 1,
  display: "inline-flex",
  transition: `transform ${EASE}`,
  selectors: {
    [`${form}[data-open="false"] &`]: {
      transform: `translate(${-CONFIRM_TRAVEL}px, -50%)`,
      pointerEvents: "none",
    },
    [`${form}[data-open="true"] &`]: {
      transform: "translate(0, -50%)",
    },
  },
  "@media": {
    "(prefers-reduced-motion: reduce)": { transition: "none" },
  },
});

// The check's own colour, over `CircleButton`'s green: `--green-light` (light
// mode) or `--yellow-light` (dark mode) at rest and whenever it can't be pressed yet (open with nothing typed,
// or saving), at full strength rather than the usual half-faded disabled;
// green only once it's ready. The circle's own background transition runs
// the change, so it turns green as the first character is typed.
// The ×: a plain glyph, no circle, just right of the check. At rest it's
// tucked behind the check (itself behind the button), and opening slides
// it out from there a beat after the check, so it comes from behind it.
// Quiet until hovered, then red. Where there's no room beside the check
// (`data-cancel="below"`, decided by the component), it slides down from
// behind the check to sit under it instead.
export const cancel = style({
  position: "absolute",
  top: "50%",
  left: `calc(100% + ${CONFIRM_GAP + CONFIRM_SIZE + CANCEL_GAP}px)`,
  zIndex: 0,
  width: CANCEL_SIZE,
  height: CANCEL_SIZE,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 0,
  border: 0,
  background: "none",
  color: semanticColors.textSubtle,
  cursor: "pointer",
  borderRadius: 4,
  transition: `transform ${EASE}, color 120ms ease`,
  selectors: {
    [`${form}[data-open="false"] &`]: {
      transform: `translate(${-(CONFIRM_TRAVEL + CONFIRM_SIZE + CANCEL_GAP)}px, -50%)`,
      pointerEvents: "none",
    },
    [`${form}[data-open="true"] &`]: {
      transform: "translate(0, -50%)",
      transition: `transform ${EASE} 60ms, color 120ms ease`,
    },
    // Under the check: centred on it, starting from behind it.
    [`${form}[data-cancel="below"] &`]: {
      left: `calc(100% + ${CONFIRM_GAP + (CONFIRM_SIZE - CANCEL_SIZE) / 2}px)`,
    },
    [`${form}[data-cancel="below"][data-open="false"] &`]: {
      transform: `translate(${-CONFIRM_TRAVEL}px, -50%)`,
    },
    [`${form}[data-cancel="below"][data-open="true"] &`]: {
      transform: `translate(0, calc(-50% + ${CONFIRM_SIZE / 2 + CANCEL_GAP + CANCEL_SIZE / 2}px))`,
    },
    "&:hover, &:focus-visible": {
      color: colors.red,
    },
    "&:focus-visible": {
      outline: `2px solid ${colors.purpleLight}`,
      outlineOffset: 1,
    },
    "&:disabled": {
      opacity: 0.5,
      cursor: "not-allowed",
    },
  },
  "@media": {
    "(prefers-reduced-motion: reduce)": {
      transition: "color 120ms ease",
      selectors: {
        [`${form}[data-open="true"] &`]: { transition: "color 120ms ease" },
      },
    },
  },
});

const CONFIRM_WAITING = `${form}[data-open="false"] &, ${form} &:disabled`;

export const confirmButton = style({
  selectors: {
    [CONFIRM_WAITING]: {
      background: colors.greenLight,
      color: "white",
      opacity: 1,
      filter: "none",
      cursor: "default",
    },
  },
  "@media": {
    [darkModeMediaQuery]: {
      selectors: {
        // Plum on the pale yellow: white barely shows on it.
        [CONFIRM_WAITING]: { background: colors.yellowLight, color: colors.purple },
      },
    },
  },
});
