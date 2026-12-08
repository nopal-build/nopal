// packages/stamps/src/ink.css.ts
//
// Ink: text colours that say how firm a figure is, each with its night
// pair. Made for the Budget sheet (2026-12-02), where a number's colour
// follows what it is based on. Colour is for what still needs work: a
// guess in ochre pencil, an estimate in the cactus flower's purple. An
// invoice is in the page's own ink (`textPrimary`): it is known, and
// having no colour is how it says so (Austin, 2026-12-08: "that signals
// that it's known where guess and estimate are signaling that they need
// work"). Colour is never the only signal: say the word somewhere near
// (the Budget shows the basis when a line is open).
//
// How it got here, so nobody walks it again. The estimate was once the
// page's ink and read as "the default". The invoice was a navy too near
// plum, then a brighter blue that read as a link, then a deep green
// that sat beside the site's green links (and was their twin at night).
// A figure with no ink is also the page's ink: a sum of mixed bases (a
// group, the Total). An invoice and a sum look alike in colour; a sum
// is on a heavier row with a twirl.
//
// `paid` as a basis is kept for costs saved that way before 2026-12-07
// (ADR-034); nothing new is written with it, and it has no colour of
// its own. What has been paid is a different thing with its own ink,
// `paidInk`, below.
//
// Day, on the card: guess 3.7:1 (the only ochre between a yellow too
// pale and a brown), estimate 5.9:1.
//
// `pen` is the hand: Indie Flower in the pen's red, the same pair
// OxMarkdown's margin marks use (`--ox-mark-color`). It means a person
// wrote this. Don't put a figure code worked out in it; that is `margin`,
// a small quiet typed line.
import { style } from "@vanilla-extract/css";
import { recipe, type RecipeVariants } from "@vanilla-extract/recipes";
import { colors, darkModeMediaQuery, fonts, palette, semanticColors } from "./tokens";

const pair = (day: string, night: string) => ({ color: day, "@media": { [darkModeMediaQuery]: { color: night } } });

export const ink = recipe({
  variants: {
    basis: {
      guess: pair(palette.dune[800], palette.dune[600]),
      estimate: pair(palette.bloom[700], palette.bloom[400]),
      invoice: { color: semanticColors.textPrimary },
      paid: { color: semanticColors.textPrimary },
    },
  },
});
export type InkVariants = NonNullable<RecipeVariants<typeof ink>>;

/** Money that has moved: a paid-to-date figure. Nopal's green taken
 * two rungs darker by day (cactus 700 where `--green` is cactus 500)
 * and one rung paler at night (cactus 200 where `--green-light` is
 * 300), so it is plainly the brand's green and plainly not a link,
 * which is the green itself. Both rungs are from the palette's
 * generated scale in root.css, not new colours; this is the one place
 * they are named for a job, so reach for `paidInk` and not the rungs.
 * Close to the page's ink on purpose (Austin, 2026-12-08: "a subtle
 * difference that people might pick up on"). 6.1:1 on the day card. */
export const paidInk = style(pair(palette.cactus[700], palette.cactus[200]));

/** A person's own words, handwritten in the pen. */
export const pen = style({
  fontFamily: fonts.hand,
  fontSize: "1.0625rem",
  lineHeight: 1.25,
  ...pair(colors.red, colors.redLight),
});

/** A typed line in the margin: small, quiet, worked out by code. */
export const margin = style({
  fontFamily: fonts.mono,
  fontSize: "0.75rem",
  lineHeight: "1.1rem",
  color: semanticColors.textSubtle,
});
