// The Letters section at the top of the Org page (2026-12-14): the
// Organization's letters as paper, the way a project's desk draws them.
// A sent letter is a sealed envelope saying who it is from and where it
// went, and opens the letter's page; the viewer's own draft is a sheet
// lying open, and opens its desk. A letter the viewer hasn't opened yet
// says so (its flag is up): a "New" badge under it and a count by the
// heading. Opening its page is what takes the flag down.
//
// New letter (for the Organization's Guides) is the two-step flow
// (`NewLetterFlow`): a title and who it's for, then "Start the letter"
// or "Write a brief", which asks what the letter is for first. The
// server decides who sees which letter (`orgLettersFor`) and who may
// start one (`api.org.letters.tsx`); the props only hide.
import { useState } from "react";
import type { OrgLetterLine } from "robustness-core/data/orgLetters.server";
import { Badge } from "stamps/Badge";
import { Cluster } from "stamps/Cluster";
import { Stack } from "stamps/Stack";
import { button } from "stamps/button.css";
import { sprinkles } from "stamps/sprinkles.css";
import { semanticColors } from "stamps/tokens";
import { textSize } from "stamps/typography.css";
import { dayLabel } from "./dayLabel";
import { orgLetterDeskPath } from "./letterPaths";
import type { HouseOption } from "./LettersView";
import { NewLetterFlow, type NewLetterStart } from "./NewLetterFlow";
import { Envelope } from "./stamps-candidates/Envelope";
import { OpenSheet } from "./stamps-candidates/OpenSheet";
import { localDateString } from "./TodayLog";

// Words a person reads (Nopal's voice).
export const ORG_LETTERS_EMPTY = "No letters yet.";
export const ORG_LETTER_NEW = "New";

const LEANS = [-0.8, 0.6, -0.4, 0.9, -0.6, 0.5];

/** "2 new", for the heading, or nothing. */
export function unreadLine(lines: readonly Pick<OrgLetterLine, "unread">[]): string | null {
  const n = lines.filter((l) => l.unread).length;
  return n > 0 ? `${n} new` : null;
}

export function OrgLetters({ lines, to, from, orgName }: { lines: OrgLetterLine[]; to: HouseOption[]; from: HouseOption[]; orgName: string }) {
  const [starting, setStarting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unread = unreadLine(lines);

  const create = async (start: NewLetterStart) => {
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("name", start.name);
      form.append("to", start.to);
      if (start.from) form.append("from", start.from);
      if (start.purpose) form.append("purpose", start.purpose);
      form.append("brief", start.brief ? "write" : "skip");
      form.append("date", localDateString());
      const res = await fetch("/api/org/letters", { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as { error?: string; fileId?: string };
      if (!res.ok || !data.fileId) {
        setError(data.error ?? "That didn't save. Try again.");
        return;
      }
      window.location.assign(orgLetterDeskPath(data.fileId));
    } catch {
      setError("That didn't save. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap={3}>
      <Cluster gap={3} align="center" style={{ justifyContent: "space-between" }}>
        <Cluster gap={2} align="baseline">
          <h2 className={`${textSize.lg} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>Letters</h2>
          {unread && (
            <span data-org-letters-unread>
              <Badge variant="accent">{unread}</Badge>
            </span>
          )}
        </Cluster>
        {to.length > 0 && (
          <button type="button" className={button({ variant: "secondary", size: "compact" })} onClick={() => setStarting(true)} data-org-new-letter>
            New letter
          </button>
        )}
      </Cluster>
      {to.length > 0 && (
        <NewLetterFlow
          open={starting}
          busy={busy}
          error={error}
          to={to}
          from={from}
          briefNote={`A brief is written for you to read before you write: what ${orgName} already holds that this letter will need, from its Guides and teams, its clients, its meeting schedulers, the letters it has sent and received, and its projects. It takes a few minutes, and the letter opens straight away so you can start while it's written.`}
          onClose={() => {
            setStarting(false);
            setError(null);
          }}
          onStart={(start) => void create(start)}
        />
      )}
      {lines.length === 0 ? (
        <p className={`${textSize.sm} ${sprinkles({ m: 0 })}`} style={{ color: semanticColors.textSubtle }} data-org-letters-empty>
          {ORG_LETTERS_EMPTY}
        </p>
      ) : (
        <div className={sprinkles({ display: "flex", flexWrap: "wrap", gap: 5 })} aria-label="Letters" role="list" data-org-letters>
          {lines.map((line, i) => {
            const under = (
              <Cluster gap={2} align="center">
                {line.unread && (
                  <span data-letter-unread>
                    <Badge variant="accent">{ORG_LETTER_NEW}</Badge>
                  </span>
                )}
                {line.fromProject && (
                  <span className={textSize.xs} style={{ color: semanticColors.textSubtle }}>
                    From {line.fromProject}
                  </span>
                )}
              </Cluster>
            );
            return line.draft ? (
              <OpenSheet key={line.fileId} role="listitem" title={line.title} href={line.href} to={line.to ? `To ${line.to}` : null} tilt={LEANS[i % LEANS.length]} data-letter={line.fileId}>
                {under}
              </OpenSheet>
            ) : (
              <Envelope
                key={line.fileId}
                role="listitem"
                from={line.from ? (line.own ? "From you" : `From ${line.from}`) : null}
                to={line.to ? `To ${line.to}` : null}
                title={line.title}
                href={line.href}
                sent={`Sent ${dayLabel(line.sentDate!)}${line.updated ? ", updated" : ""}`}
                own={line.own}
                tilt={LEANS[i % LEANS.length]}
                data-letter={line.fileId}
                data-unread={line.unread ? "" : undefined}
              >
                {under}
              </Envelope>
            );
          })}
        </div>
      )}
    </Stack>
  );
}
