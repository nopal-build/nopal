// On a sent letter whose house is no longer on the record (a team removed
// outright), its sender or an admin sees why nobody can read it and picks
// a house that exists (`readdressLetter`, 2026-12-15). Nobody else is
// handed `choices`, so nobody else sees this.
import { useState } from "react";
import { Cluster } from "stamps/Cluster";
import { Select } from "stamps/Select";
import { Stack } from "stamps/Stack";
import { button } from "stamps/button.css";
import { semanticColors } from "stamps/tokens";
import { textSize } from "stamps/typography.css";
import type { HouseOption } from "./LettersView";

export const READDRESS_NOTE = "The team this letter went to isn't there anymore, so only you can read it. Send it to:";

export function LetterReaddress({ fileId, choices, onDone }: { fileId: string; choices: HouseOption[]; onDone: () => void }) {
  const [to, setTo] = useState(choices[0]?.key ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/letter/${fileId}/readdress`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ to }) });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "That didn't change. Try again.");
        return;
      }
      onDone();
    } catch {
      setError("That didn't change. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack gap={2} data-letter-readdress>
      <p className={textSize.sm} style={{ margin: 0, color: semanticColors.textDanger }}>
        {READDRESS_NOTE}
      </p>
      <Cluster gap={2} align="center">
        <div style={{ flex: "1 1 240px" }}>
          <Select label="Send it to" hideLabel size="small" name="to" value={to} onChange={(e) => setTo(e.target.value)} options={choices.map((c) => ({ value: c.key, label: c.label }))} />
        </div>
        <button type="button" className={button({ variant: "secondary", size: "compact" })} disabled={busy || !to} onClick={() => void go()}>
          {busy ? "Sending…" : "Send it there"}
        </button>
      </Cluster>
      {error && (
        <p className={textSize.sm} style={{ margin: 0, color: semanticColors.textDanger }} role="alert">
          {error}
        </p>
      )}
    </Stack>
  );
}
