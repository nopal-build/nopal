import { useEffect, useRef, useState } from "react";
import type { CheckKey } from "robustness-core/data/projectN03";
import { usePlaceWrite } from "./usePlaceWrite";

/** One filing asked for: the card, and under which check (null: none). */
export type Filing = { card: string; check: CheckKey | null; filed: boolean };

/**
 * Whether the card `card` will be filed under `check` once `asks` have
 * landed, given what the page last read (`filed`). `asks` are the ones
 * not yet shown on the page, in the order made: the one on its way and
 * the ones waiting behind it. A press toggles from this, so two presses
 * of one key, however fast, ask for the card to be as it was.
 */
export function filedAfter(filed: readonly CheckKey[], asks: readonly Filing[], card: string, check: CheckKey): boolean {
  let under = filed.includes(check);
  for (const ask of asks) {
    if (ask.card !== card) continue;
    if (ask.check === null) under = false;
    else if (ask.check === check) under = ask.filed;
  }
  return under;
}

/**
 * The ask to send now, if there is one: the first of those waiting,
 * unless one is on its way already (asks go one at a time, each on a
 * project read after the one before), or it is for the card whose words
 * are being edited (`held`): that one waits, and those behind it, until
 * the card is saved or cancelled, since taking it out from under the
 * check looked at would take its editor away with what was typed.
 */
export function askToSend(waiting: readonly Filing[], onItsWay: boolean, held: string | null): Filing | null {
  const next = waiting[0];
  return !next || onItsWay || next.card === held ? null : next;
}

export type FilingQueue = {
  /** The asks not yet shown on the page: the one on its way, then the
   * ones waiting, in the order made. */
  asks: Filing[];
  ask: (filing: Filing) => void;
  /** The card whose words are being edited, or null (`askToSend`). */
  hold: (card: string | null) => void;
  /** Drops the asks still waiting for a card: it is being deleted. */
  forget: (card: string) => void;
  /** The last filing that didn't work, until a filing of that card
   * does, or it is dismissed. */
  error: { card: string; error: string } | null;
  /** Called when another place comes to be looked at: an error is about
   * a card of the place it was made on. */
  dismiss: () => void;
  /** How many filings haven't worked: it going up is one more. */
  failed: number;
};

/**
 * The filings asked for on a project's page, sent one at a time to the
 * page's own action. Held by the page and not by the place looked at
 * (`PlaceContent.tsx`), so the ones still waiting when the person goes
 * to another camp, or opens Plan route, are still sent. So nothing here
 * starts fresh with a place: `PlaceContent` dismisses the error itself.
 * Another project (`project`, its id) does start fresh: asks still
 * waiting are dropped, as they are on leaving the page, and are never
 * posted to a project they weren't made on.
 *
 * A filing that doesn't work is kept as `error`, and the asks behind it
 * are dropped: they were made on the belief that it had worked.
 */
export function useFilingQueue(project: string): FilingQueue {
  const filing = usePlaceWrite();
  const [waiting, setWaiting] = useState<Filing[]>([]);
  const [sending, setSending] = useState<Filing | null>(null);
  const [held, setHeld] = useState<string | null>(null);
  const [error, setError] = useState<FilingQueue["error"]>(null);
  const [failed, setFailed] = useState(0);
  // `flying` says the same as `sending`, at once: a key press is rendered
  // ahead of what this effect sets, so the effect can run again, on the
  // press's render, before `sending` is there to stop it. Without it the
  // first ask went twice and the press behind it was lost (driven,
  // 2026-12-28). `sending` is state set together with `waiting`, not
  // read off the fetcher, whose own state is committed later still.
  const flying = useRef(false);
  const scope = useRef(project);
  useEffect(() => {
    if (scope.current === project) return;
    scope.current = project;
    setWaiting([]);
    setHeld(null);
    setError(null);
  }, [project]);
  useEffect(() => {
    const next = askToSend(waiting, flying.current || sending !== null, held);
    if (!next) return;
    flying.current = true;
    setWaiting((asks) => asks.slice(1));
    setSending(next);
    filing.post({ intent: "file-card", card: next.card, check: next.check ?? "", filed: next.filed ? "1" : "0" });
  }, [sending, waiting, held]); // eslint-disable-line react-hooks/exhaustive-deps
  // The answer is watched here and not by `usePlaceWrite`'s `onDone`,
  // which is only told of a write that worked.
  const answer = filing.fetcher.data;
  const answered = useRef(answer);
  useEffect(() => {
    if (!sending || filing.busy || !answer || answered.current === answer) return;
    answered.current = answer;
    if (answer.ok) setError((was) => (was?.card === sending.card ? null : was));
    else {
      setError({ card: sending.card, error: answer.error });
      setWaiting([]);
      setFailed((count) => count + 1);
    }
    flying.current = false;
    setSending(null);
  }, [sending, filing.busy, answer]);

  return {
    asks: [...(sending ? [sending] : []), ...waiting],
    ask: (filing) => setWaiting((asks) => [...asks, filing]),
    hold: setHeld,
    forget: (card) => setWaiting((asks) => asks.filter((ask) => ask.card !== card)),
    error,
    dismiss: () => setError(null),
    failed,
  };
}
