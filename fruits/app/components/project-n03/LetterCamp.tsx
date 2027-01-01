import { useState } from "react";
import { semanticColors } from "stamps/tokens";
import { textSize } from "stamps/typography.css";
import { ChipPicker } from "../stamps-candidates/ChipPicker";

// Words a person reads (Nopal's voice; listed in the round's return leg).
export const WHOLE_PROJECT = "The whole project";

/**
 * The camp a letter is about, beside where it goes and Send (Austin,
 * 2027-01-01: "A letters camp should be selected by the writer"): any camp
 * on the route, or the whole project. Saved as it is picked. Once the
 * letter is sent it is said and not offered; the server refuses a change
 * then whatever the page shows (`setLetterCamp`).
 */
export function LetterCamp({ fileId, campId, camps, sent }: { fileId: string; campId: string | null; camps: readonly { id: string; title: string }[]; sent: boolean }) {
  const [picked, setPicked] = useState(campId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pick = async (camp: string) => {
    const was = picked;
    setPicked(camp || null);
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/letter/${fileId}/camp`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ camp }) }).catch(() => null);
    setBusy(false);
    if (res?.ok) return;
    setPicked(was);
    setError(((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? "That didn't save. Try again.");
  };
  return (
    <span className={textSize.sm} style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: 5, color: semanticColors.textSubtle }} data-letter-camp={picked ?? ""}>
      <span>Camp</span>
      {sent ? (
        <span data-letter-camp-stays>{camps.find((camp) => camp.id === picked)?.title ?? WHOLE_PROJECT}</span>
      ) : (
        <ChipPicker options={[{ key: "", label: WHOLE_PROJECT }, ...camps.map((camp) => ({ key: camp.id, label: camp.title }))]} value={picked ?? ""} onPick={(camp) => void pick(camp)} label="The camp this letter is about" disabled={busy} />
      )}
      {error && (
        <span style={{ color: semanticColors.textDanger }} role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
