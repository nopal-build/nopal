import { useEffect, useRef } from "react";
import { useFetcher } from "react-router";

/** What the project page's action answers a write with: that it was
 * done, with the card it made (to open); or why it wasn't. A write that
 * changes which place is looked at (a place made, a place deleted) is
 * answered with a redirect instead, which the page follows by itself. */
export type PlaceWriteResult = { ok: true; cardId?: string } | { ok: false; error: string };
type Done = Extract<PlaceWriteResult, { ok: true }>;

/**
 * A write to the project page's own action, from one of the page's
 * parts. `post` sends it; the page then reads the project again, so what
 * is shown is what was saved. Once that has happened `onDone` is called
 * with the answer (each answer once).
 */
export function usePlaceWrite(onDone?: (result: Done) => void) {
  const fetcher = useFetcher<PlaceWriteResult>();
  const answered = useRef<PlaceWriteResult | undefined>(undefined);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const result = fetcher.data;
    if (fetcher.state !== "idle" || !result || answered.current === result) return;
    answered.current = result;
    if (result.ok) done.current?.(result);
  }, [fetcher.state, fetcher.data]);

  return {
    fetcher,
    post: (fields: Record<string, string>) => fetcher.submit(fields, { method: "post" }),
    busy: fetcher.state !== "idle",
    error: fetcher.data && !fetcher.data.ok ? fetcher.data.error : null,
  };
}
