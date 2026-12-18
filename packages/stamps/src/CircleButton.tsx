// packages/stamps/src/CircleButton.tsx
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { circleButton, type CircleButtonVariants } from "./circleButton.css";

type CircleButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  children: ReactNode;
  /** Shows the hover/pressed background + purple text — e.g. while a menu it triggers is open. */
  active?: boolean;
  /** Diameter in px. Defaults to 36. */
  size?: number;
  /** Solid-fill green, red-tinted-on-hover (`red`: red at rest too;
   * `quietRed`: subtle at rest). Defaults to the plain transparent style. */
  variant?: NonNullable<CircleButtonVariants>["variant"];
};

/**
 * A round icon-only button — transparent by default, with a tinted
 * background + purple text on hover/focus/`active`. It only owns the
 * circular hit area and interactive states, not the icon itself, so any
 * SVG (or other glyph) works as `children` — see `MoreIcon` in
 * `MoreMenu.tsx` for the "•••" example, or use your own.
 *
 * This is intentionally just a button, not a menu — pair it with your own
 * `onClick`/open-state for a dropdown trigger (see `MoreMenu`'s `trigger`
 * prop), a standalone icon action, etc. Don't reach for `<Chip>`/`<Badge>`
 * or a plain `<button>` for a round icon-only control; use this instead so
 * hover/focus states stay consistent (and dark-mode-safe) everywhere.
 */
export function CircleButton({
  children,
  active = false,
  size = 36,
  variant = "default",
  className = "",
  style,
  type = "button",
  ...rest
}: CircleButtonProps) {
  return (
    <button
      type={type}
      data-active={active ? "true" : undefined}
      className={`${circleButton({ variant })} ${className}`.trim()}
      style={{ width: size, height: size, ...style }}
      {...rest}
    >
      {children}
    </button>
  );
}

/** A plain "✓" for a confirm `CircleButton` (pair with `variant="green"`).
 * `currentColor`, so it takes the button's state colour. */
export function CheckIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3.5 8.5L6.5 11.5L12.5 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** A plain "×" for a remove `CircleButton` (pair with `variant="quietRed"`
 * or `"red"`). `currentColor`, so it takes the button's state colour. */
export function RemoveIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M4 4L12 12M12 4L4 12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
