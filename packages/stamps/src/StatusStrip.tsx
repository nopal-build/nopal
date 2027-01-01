// packages/stamps/src/StatusStrip.tsx
import type { ReactNode } from "react";
import { item as itemClass, name, note, strip } from "./statusStrip.css";

export type StatusStripItem = {
  id: string;
  /** What it is called: words, or a link or a button of the caller's
   * (the strip draws no control of its own). */
  label: ReactNode;
  /** Where it stands, in a word or two. */
  note: ReactNode;
  /** The rule that says the same at a glance: `full` for done, `dashed`
   * for something outstanding, `faint` for not started. */
  mark: "full" | "dashed" | "faint";
  /** Draws the name heavier: one that still wants attention. */
  strong?: boolean;
  /** Draws the note heavier too: the one or two that are outstanding. */
  loud?: boolean;
  /** The one being looked at, when its label is a way to look at it. */
  pressed?: boolean;
};

/**
 * A short row of a fixed few things and where each stands: its name, a
 * word of status, and a rule over it that reads at a glance. Status
 * only: no counts, and nothing listed under an item. Side by side where
 * there is room, one under the other on a narrow window, never
 * shortened. `label` names the strip for a screen reader.
 */
export function StatusStrip({ items, label, ...rest }: { items: StatusStripItem[]; label: string } & Record<`data-${string}`, string>) {
  return (
    <ul className={strip} aria-label={label} {...rest}>
      {items.map((item) => (
        <li key={item.id} className={itemClass({ mark: item.mark, pressed: item.pressed })} data-status-item={item.id} data-mark={item.mark}>
          <div className={name({ strong: item.strong })}>{item.label}</div>
          <div className={note({ strong: item.loud })}>{item.note}</div>
        </li>
      ))}
    </ul>
  );
}
