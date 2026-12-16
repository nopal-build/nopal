import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { button } from "stamps/button.css";
import { useStickyPaneMaxHeight } from "stamps/useStickyPaneMaxHeight";
import "./paperPile.css";

export type PaperSheet = {
  key: string;
  /** What the slip says. */
  label: ReactNode;
  /** A few quiet words after the label ("writing…"). */
  status?: ReactNode;
  /** The paper itself, drawn only while it is up. */
  content: ReactNode;
};

/**
 * Papers kept at the edge of a desk, for things to look at while doing
 * something else: a row of slips that stays in view as the page scrolls.
 * What sits under the pile (`under`, "Preview") shows unless a paper is
 * picked up; it has no slip of its own (2026-12-15: a "Preview" slip
 * beside the papers read as one more paper). Picking a paper's slip lays
 * its sheet over what is under; one sheet is up at a time, and only that
 * one is drawn. Three ways back: the raised paper's own slip again, the
 * button at the sheet's top right, and Escape.
 *
 * Put it first inside the column it should cover: it sticks to the top of
 * that column and its sheet is as wide as it. Which sheet is up is the
 * caller's to hold (`up`, `onUp`).
 *
 * `slipsInto` puts the slips somewhere else on the page (an element the
 * caller owns, e.g. a toolbar), with `slipClassName` (slips by default),
 * while the sheets still open over the column (2026-12-15: a letter's
 * "The brief" sits in its toolbar, and the Preview keeps the space).
 */
export function PaperPile({
  under,
  sheets,
  up,
  onUp,
  slipsInto,
  slipClassName,
  ...rest
}: {
  /** Draw the slips into this element instead of above the column
   * (`null` while it isn't on the page yet). */
  slipsInto?: HTMLElement | null;
  /** The slips' class when drawn elsewhere (`slipsInto`). */
  slipClassName?: string;
  /** The name of what the pile sits on, for the sheet's way back to it. */
  under: string;
  sheets: PaperSheet[];
  up: string | null;
  onUp: (key: string | null) => void;
} & Omit<React.ComponentPropsWithoutRef<"section">, "children">) {
  const pile = useRef<HTMLElement | null>(null);
  const room = useStickyPaneMaxHeight(pile);
  const sheet = sheets.find((s) => s.key === up) ?? null;
  const isUp = !!sheet;
  useEffect(() => {
    if (!isUp) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onUp(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isUp, onUp]);
  const elsewhere = slipsInto !== undefined;
  const slipButtons = (className: string) =>
    sheets.map((s) => (
      <button key={s.key} type="button" className={className} aria-pressed={s.key === sheet?.key} onClick={() => onUp(s.key === sheet?.key ? null : s.key)} data-slip={s.key}>
        {s.label}
        {s.status != null && <span className="paper-pile__status">{s.status}</span>}
      </button>
    ));
  return (
    <section ref={pile} className={`paper-pile${elsewhere ? " paper-pile--slips-elsewhere" : ""}`} data-up={sheet?.key ?? ""} style={room != null ? ({ "--paper-pile-room": `${room}px` } as React.CSSProperties) : undefined} {...rest}>
      {/* `null` is a place asked for and not on the page yet: nothing until it is. */}
      {elsewhere ? slipsInto && createPortal(slipButtons(slipClassName ?? "paper-pile__slip"), slipsInto) : <div className="paper-pile__slips">{slipButtons("paper-pile__slip")}</div>}
      {sheet && (
        <div className="paper-pile__sheet" data-sheet={sheet.key}>
          <div className="paper-pile__scroll">
            <div className="paper-pile__back">
              <button type="button" className={button({ variant: "outline", size: "compact" })} onClick={() => onUp(null)} data-sheet-down>
                Back to {under} ✕
              </button>
            </div>
            {sheet.content}
          </div>
        </div>
      )}
    </section>
  );
}
