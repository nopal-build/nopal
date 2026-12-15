// The New letter flow in two steps (2026-12-14): first the title and who
// it is for (a dropdown, starting on its first choice: the whole org on
// the Org page), with two ways on: "Start the letter" or "Write a brief".
// "Write a brief" turns the same panel to the brief step: a box for what
// the letter is for, and a line saying what happens next, then "Write the
// brief". Either way the letter is made and its desk opens.
//
// It knows nothing about where a letter lives: the caller hands it the
// houses to pick from, the words for what the brief reads, and `onStart`,
// which makes the letter. The Org page uses it today; a project's
// `NewLetterModal` stays the one-step form its purpose line needs.
import { useEffect, useState } from "react";
import { Cluster } from "stamps/Cluster";
import { Input } from "stamps/Input";
import { Modal } from "stamps/Modal";
import { Select } from "stamps/Select";
import { Stack } from "stamps/Stack";
import { button } from "stamps/button.css";
import { link } from "stamps/link.css";
import { semanticColors } from "stamps/tokens";
import { textSize } from "stamps/typography.css";
import type { HouseOption } from "./LettersView";

// Words a person reads (Nopal's voice).
export const NEW_LETTER_START = "Start the letter";
export const NEW_LETTER_TO_BRIEF = "Write a brief";
export const NEW_LETTER_WRITE_BRIEF = "Write the brief";
export const NEW_LETTER_PURPOSE_LABEL = "What is this letter for?";
export const NEW_LETTER_PICK_TO = "Pick who this letter is for first.";

export type NewLetterStart = { name: string; to: string; from: string | null; purpose: string | null; brief: boolean };

export function NewLetterFlow({
  open,
  busy,
  error,
  to,
  from = [],
  pickFrom = false,
  briefNote,
  onClose,
  onStart,
}: {
  open: boolean;
  busy: boolean;
  error: string | null;
  /** Where the letter may go. */
  to: readonly HouseOption[];
  /** Where it may come from. The first is used unless `pickFrom`. */
  from?: readonly HouseOption[];
  /** Show a "Who is it from?" picker when there's more than one house to
   * write from. Off: a letter from the Org page is from the whole org
   * (2026-12-14: no use yet for writing as a team; the server still
   * takes a team when asked). */
  pickFrom?: boolean;
  /** What the brief step says happens: what the brief is written from. */
  briefNote: string;
  onClose: () => void;
  onStart: (start: NewLetterStart) => void;
}) {
  const [step, setStep] = useState<"title" | "brief">("title");
  const [name, setName] = useState("");
  const firstTo = to[0]?.key ?? "";
  const [toKey, setToKey] = useState(firstTo);
  const [fromKey, setFromKey] = useState(from[0]?.key ?? "");
  const [purpose, setPurpose] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  // A form opened again starts afresh. Keyed on `open` alone: `from` is a
  // new array each render, and resetting on it would never settle.
  const firstFrom = from[0]?.key ?? "";
  useEffect(() => {
    if (!open) {
      setStep("title");
      setName("");
      setToKey(firstTo);
      setFromKey(firstFrom);
      setPurpose("");
      setProblem(null);
    }
  }, [open, firstTo, firstFrom]);

  const ready = (): boolean => {
    if (!name.trim()) {
      setProblem("Give the letter a title first.");
      return false;
    }
    if (!toKey) {
      setProblem(NEW_LETTER_PICK_TO);
      return false;
    }
    setProblem(null);
    return true;
  };
  const start = (brief: boolean) => onStart({ name: name.trim(), to: toKey, from: pickFrom && from.length > 1 ? fromKey : (from[0]?.key ?? null), purpose: purpose.trim() || null, brief });
  const shown = problem ?? error;

  return (
    <Modal open={open} onClose={onClose} title={step === "title" ? "New letter" : "The brief"} maxWidth={620}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (step === "brief") {
            if (!purpose.trim()) {
              setProblem("Say what the letter is for, so the brief has something to work from.");
              return;
            }
            start(true);
            return;
          }
          if (ready()) start(false);
        }}
        data-new-letter-step={step}
      >
        <Stack gap={3}>
          {step === "title" ? (
            <>
              <Input name="name" label="Title" required autoFocus value={name} onChange={(e) => setName(e.target.value)} />
              <Select label="Who is it for?" name="to" value={toKey} onChange={(e) => setToKey(e.target.value)} options={to.map((o) => ({ value: o.key, label: o.label }))} />
              {pickFrom && from.length > 1 && <Select label="Who is it from?" name="from" value={fromKey} onChange={(e) => setFromKey(e.target.value)} options={from.map((o) => ({ value: o.key, label: o.label }))} />}
            </>
          ) : (
            <>
              <p className={textSize.sm} style={{ margin: 0 }} data-brief-step-note>
                {briefNote}
              </p>
              <Input type="textarea" name="purpose" label={NEW_LETTER_PURPOSE_LABEL} autoFocus value={purpose} onChange={(e) => setPurpose(e.target.value)} />
              <p className={textSize.xs} style={{ margin: 0, color: semanticColors.textSubtle }}>
                A sentence or three, in your words: what the letter is about, what it has to settle, and for whom.
              </p>
            </>
          )}
          {shown && (
            <p className={textSize.sm} style={{ margin: 0, color: semanticColors.textDanger }} role="alert">
              {shown}
            </p>
          )}
          <Cluster gap={3} style={{ justifyContent: "flex-end" }}>
            {step === "title" ? (
              <>
                <button type="button" className={`${link} ${textSize.sm}`} disabled={busy} onClick={onClose}>
                  Cancel
                </button>
                <button
                  type="button"
                  className={button({ variant: "secondary" })}
                  style={{ whiteSpace: "nowrap" }}
                  disabled={busy}
                  onClick={() => {
                    if (ready()) setStep("brief");
                  }}
                  data-new-letter-to-brief
                >
                  {NEW_LETTER_TO_BRIEF}
                </button>
                <button type="submit" className={button({ variant: "purple" })} style={{ whiteSpace: "nowrap", padding: "8px 16px" }} disabled={busy} data-new-letter-start>
                  {busy ? "Starting…" : NEW_LETTER_START}
                </button>
              </>
            ) : (
              <>
                <button type="button" className={`${link} ${textSize.sm}`} disabled={busy} onClick={() => setStep("title")}>
                  ← Back
                </button>
                <button type="submit" className={button({ variant: "purple" })} style={{ whiteSpace: "nowrap", padding: "8px 16px" }} disabled={busy} data-new-letter-write-brief>
                  {busy ? "Starting…" : NEW_LETTER_WRITE_BRIEF}
                </button>
              </>
            )}
          </Cluster>
        </Stack>
      </form>
    </Modal>
  );
}
