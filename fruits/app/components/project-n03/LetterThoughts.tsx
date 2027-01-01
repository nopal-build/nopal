// A reader's thoughts on a letter, on a `project-n03` project (Austin,
// 2027-01-01: "box for adding thoughts as the first response to a
// letter"). Two papers:
// - `ThoughtsSheet`, beside the letter while it is read (under it on a
//   phone): a box that keeps what is written as it is written, for its
//   writer alone, and the way to write a letter back from it;
// - `ThoughtsBeside`, the same words on a paper beside the letter they
//   are writing back, to read and not to change.
// The older pages have `LetterReflection.tsx`: there the words are kept,
// once, onto the project's record. Here there is no record and nothing
// to press.
import { useEffect, useRef, useState } from "react";
import { InputButtonFlow } from "stamps/InputButtonFlow";
import { Stack } from "stamps/Stack";
import { button } from "stamps/button.css";
import { sprinkles } from "stamps/sprinkles.css";
import { semanticColors } from "stamps/tokens";
import { textSize } from "stamps/typography.css";
import { DictatedTextBox } from "../DictateButton";
import { REFLECT_INVITE, REFLECT_PLACEHOLDER } from "../LetterReflection";
import { PaperPile } from "../stamps-candidates/PaperPile";
import { startLetter } from "./startLetter";

// Words a person reads (Nopal's voice; listed in the round's return leg).
export const YOUR_THOUGHTS = "Your thoughts";
export const THOUGHTS_SAVED = "Saved. Only you see this.";
export const THOUGHTS_ONLY_YOU = "Only you see this.";
export const THOUGHTS_UNSAVED = "That didn't save yet. Keep this page open, it will keep trying.";
export const THOUGHTS_STOPPED = "That didn't save. Copy your words somewhere safe, then open this page again.";
export const WRITE_BACK = "Write a letter back";

export function ThoughtsSheet({
  fileId,
  initial,
  projectId,
  campId,
  carry,
}: {
  fileId: string;
  /** What they have written so far. */
  initial: string;
  projectId: string;
  /** The camp they were in, which a letter back starts on. */
  campId: string | null;
  carry: string;
}) {
  const [text, setText] = useState(initial);
  const [state, setState] = useState<"still" | "saving" | "saved" | "failed" | "stopped">("still");
  const [error, setError] = useState<string | null>(null);
  // What is typed and not sent to be saved yet, or null.
  const unsaved = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef<Promise<number> | null>(null);

  const save = async (leaving = false): Promise<boolean> => {
    // One at a time, so an older save can't land after a newer one; going
    // away, there is no time to wait.
    while (saving.current && !leaving) await saving.current;
    if (timer.current) clearTimeout(timer.current);
    const draft = unsaved.current;
    if (draft === null) return true;
    unsaved.current = null;
    const sent = fetch(`/api/letter/${fileId}/reflection`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ draft }),
      // Finishes after the page has gone. A browser takes 64 KB that way.
      keepalive: new Blob([draft]).size < 60_000,
      // One that hangs would hold up every save after it.
      signal: AbortSignal.timeout(20_000),
    }).then(
      (res) => res.status,
      () => 0,
    );
    saving.current = sent;
    const status = await sent;
    const ok = status >= 200 && status < 300;
    // Signed out, or the letter no longer theirs to read: asking again
    // won't help.
    const again = status === 0 || status === 429 || status >= 500;
    if (saving.current === sent) saving.current = null;
    if (!ok) {
      // Still to be saved, unless more has been typed since.
      unsaved.current ??= draft;
      if (timer.current) clearTimeout(timer.current);
      if (!leaving && again) timer.current = setTimeout(() => void latest.current(), 10_000);
    }
    setState(!ok ? (again ? "failed" : "stopped") : unsaved.current === null ? "saved" : "saving");
    return ok;
  };
  const latest = useRef(save);
  latest.current = save;
  useEffect(() => {
    const leave = () => void latest.current(true);
    // Come back to with the browser's own back: what didn't save on the
    // way out is sent again.
    const back = () => void latest.current();
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", back);
    return () => {
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", back);
      leave();
    };
  }, []);

  return (
    <section
      aria-label={YOUR_THOUGHTS}
      className={sprinkles({ p: 4 })}
      style={{ background: semanticColors.surfaceCard, border: `1px solid ${semanticColors.surfaceBorder}`, borderRadius: 2, boxShadow: "0 1px 2px rgba(0, 0, 0, 0.06), 0 4px 10px rgba(0, 0, 0, 0.05)", transform: "rotate(0.5deg)" }}
      data-letter-thoughts
    >
      <Stack gap={3}>
        <h2 className={`${textSize.sm} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>{REFLECT_INVITE}</h2>
        <DictatedTextBox
          target={{ reflectOn: fileId }}
          value={text}
          onChange={(value) => {
            setText(value);
            setState("saving");
            unsaved.current = value;
            if (timer.current) clearTimeout(timer.current);
            timer.current = setTimeout(() => void latest.current(), 1500);
          }}
          name="thoughts"
          label={YOUR_THOUGHTS}
          placeholder={REFLECT_PLACEHOLDER}
        />
        {/* There once there is something to write back from. */}
        {text.trim() && (
          <div style={{ alignSelf: "flex-start" }} data-letter-write-back>
            <InputButtonFlow
              label={WRITE_BACK}
              fieldLabel="Title"
              placeholder="..."
              confirmLabel="Start the letter"
              cancelPlacement="below"
              maxWidth={200}
              onSubmit={async (name) => {
                setError(null);
                if (!(await save())) return false;
                const refused = await startLetter({ projectId, name, campId, carry, from: fileId });
                setError(refused);
                return !refused;
              }}
            />
          </div>
        )}
        <p className={`${textSize.xs} ${sprinkles({ m: 0 })}`} style={{ color: state === "failed" || state === "stopped" ? semanticColors.textDanger : semanticColors.textSubtle }} role="status" data-thoughts-state={state}>
          {state === "failed" ? THOUGHTS_UNSAVED : state === "stopped" ? THOUGHTS_STOPPED : state === "saving" ? "Saving…" : state === "saved" ? THOUGHTS_SAVED : THOUGHTS_ONLY_YOU}
        </p>
        {error && (
          <p className={`${textSize.sm} ${sprinkles({ m: 0 })}`} style={{ color: semanticColors.textDanger }} role="alert">
            {error}
          </p>
        )}
      </Stack>
    </section>
  );
}

/** At the top of a letter, to the sheet when it is under it. */
export function ThoughtsJump({ onJump }: { onJump: () => void }) {
  return (
    <button type="button" className={button({ variant: "secondary", size: "compact" })} onClick={onJump} data-letter-thoughts-jump>
      {YOUR_THOUGHTS}
    </button>
  );
}

export function ThoughtsBeside({ thoughts, slipsInto }: { thoughts: { text: string; about: string }; slipsInto: HTMLElement | null }) {
  const [up, setUp] = useState<string | null>(null);
  return (
    <PaperPile
      under="Preview"
      up={up}
      onUp={setUp}
      slipsInto={slipsInto}
      aria-label={YOUR_THOUGHTS}
      sheets={[
        {
          key: "thoughts",
          label: YOUR_THOUGHTS,
          content: (
            <Stack gap={2} data-letter-thoughts-beside>
              <p className={`${textSize.xs} ${sprinkles({ m: 0 })}`} style={{ color: semanticColors.textSubtle }}>
                On &ldquo;{thoughts.about}&rdquo;. {THOUGHTS_ONLY_YOU}
              </p>
              <p className={`${textSize.base} ${sprinkles({ m: 0 })}`} style={{ whiteSpace: "pre-wrap" }}>
                {thoughts.text}
              </p>
            </Stack>
          ),
        },
      ]}
    />
  );
}
