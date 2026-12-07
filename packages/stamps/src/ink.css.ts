// packages/stamps/src/ink.css.ts
//
// Ink: text colours that say what a figure is, each with its night pair
// so a reader in either scheme sees four inks (at night the estimate's
// pink and the invoice's periwinkle are near each other and near the
// quiet text: the palette has no other rungs pale enough for the night
// card, so the word matters more there). Made for
// the Budget sheet (2026-12-02), where a number's colour follows what it
// is based on: a guess in ochre pencil, an estimate in the cactus
// flower's purple, an invoice in blue, a paid one in green. Colour is
// never the only signal: say the word somewhere near (the Budget shows
// the basis when a line is open).
//
// No basis is the page's own plum (`textPrimary`). A figure with no ink
// is a sum of mixed bases (a group, the Total), so an estimate must not
// be plum too: until 2026-12-07 it was, and read as "the default", and
// the invoice's navy (moonlight 800) sat too near plum to tell apart.
// Day rungs are picked for at least 4.5:1 on the card, except the guess
// (3.7:1, the only ochre between a yellow too pale and a brown).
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
      invoice: pair(palette.moonlight[700], palette.moonlight[500]),
      paid: pair(palette.cactus[700], palette.cactus[300]),
    },
  },
});
export type InkVariants = NonNullable<RecipeVariants<typeof ink>>;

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
