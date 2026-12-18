import { useEffect, useRef } from "react";
import "./actionBar.css";

/** A key press, as much of it as deciding what it asks for needs. */
type KeyPress = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "repeat" | "defaultPrevented">;

/**
 * What a key pressed on the page asks the action bar to do, if anything:
 * `n` on its own is New. Held with Command, Control or Alt it is the
 * browser's or the system's, and held down it is asked once.
 */
export function actionFor(press: KeyPress): "new" | null {
  if (press.defaultPrevented || press.repeat || press.metaKey || press.ctrlKey || press.altKey) return null;
  return press.key.toLowerCase() === "n" ? "new" : null;
}

/** Whether the keyboard is somewhere letters are text to type: a field,
 * or an editor. A key pressed there is a letter, not an action. */
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

/**
 * The action bar: a pill floating at the bottom of the window, just to
 * the left of the backpack, for the things there are to do on the place
 * being looked at. Each action says the key that does the same.
 *
 * - New (n): a new card, with the keyboard in it.
 *
 * When the backpack is opened (`besideOpenBackpack`) the bar moves over
 * to stay at its left. On a narrow screen there is no room beside the
 * backpack, opened or not, and the bar sits under it instead
 * (`actionBar.css`, `backpack.css`).
 *
 * Its keys work from anywhere on the page except where letters are text
 * (a field, an editor) and while a dialog is in front of the page.
 */
export function ActionBar({ onNew, besideOpenBackpack }: { onNew: () => void; besideOpenBackpack: boolean }) {
  const latest = useRef(onNew);
  latest.current = onNew;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (actionFor(event) !== "new" || isTyping(event.target) || document.querySelector('[aria-modal="true"]')) return;
      // Or the letter would be typed into the card it just made.
      event.preventDefault();
      latest.current();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div
      className={besideOpenBackpack ? "n03-actions n03-actions--beside-open" : "n03-actions"}
      role="toolbar"
      aria-label="Actions"
      data-n03-actions
    >
      <button type="button" className="n03-actions__button" onClick={onNew} aria-keyshortcuts="n" data-n03-action="new">
        New <span className="n03-actions__key">(n)</span>
      </button>
    </div>
  );
}
