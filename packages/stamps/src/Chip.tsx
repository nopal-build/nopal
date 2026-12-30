// packages/stamps/src/Chip.tsx
import type { ReactNode } from "react";
import { chip } from "./chip.css";

type ChipProps = {
  children: ReactNode;
  onClick?: () => void;
  active?: boolean;
  /** What it says by its colour while pressed (`chip.css.ts`). */
  tone?: "plain" | "warning";
  className?: string;
};

/** Filter/category tag, single-select toggle, or an on/off toggle (it says
 * whether it is pressed). Pass `onClick` to make it
 * interactive (adds the pointer cursor + keyboard support); omit it for a
 * plain read-only tag. See `Badge` instead for a semantic status pill. */
export function Chip({ children, onClick, active = false, tone = "plain", className = "" }: ChipProps) {
  const isInteractive = typeof onClick === "function";

  return (
    <span
      role={isInteractive ? "button" : undefined}
      tabIndex={isInteractive ? 0 : undefined}
      aria-pressed={isInteractive ? active : undefined}
      onClick={onClick}
      onKeyDown={
        isInteractive
          ? (e) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              // Space would scroll the page; a key held down asks once.
              e.preventDefault();
              if (!e.repeat) onClick();
            }
          : undefined
      }
      className={`${chip({ active, interactive: isInteractive, tone })} ${className}`.trim()}
    >
      {children}
    </span>
  );
}
