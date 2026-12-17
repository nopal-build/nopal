// The Letters section at the top of the Org page (2026-12-14): the
// Organization's sent letters as paper, the way a project's desk draws
// them: each a sealed envelope saying who it is from and where it went,
// opening the letter's page. The viewer's own drafts are behind "Drafts"
// beside New letter (2026-12-15; "My drafts" until 2026-12-16), open sheets in a window, each
// opening its desk. Someone on a team can narrow the desk to the letters
// to or from that team. A letter the viewer hasn't opened yet
// says so (its flag is up): a "New" badge under it and a count by the
// heading. Opening its page is what takes the flag down.
//
// New letter (for the Organization's Guides) is an `InputButtonFlow`
// (2026-12-16; it replaced the two-step `NewLetterFlow` modal): the
// button becomes a title field, and the check starts the letter and opens
// its desk. It starts addressed to the first house offered (the whole
// org), as the modal's dropdown did; the desk's "To:" picks another
// before sending, and its brief is written from the desk when wanted. The
// server decides who sees which letter (`orgLettersFor`) and who may
// start one (`api.org.letters.tsx`); the props only hide.
import { useState } from "react";
import type { OrgLetterLine } from "robustness-core/data/orgLetters.server";
import { Badge } from "stamps/Badge";
import { Chip } from "stamps/Chip";
import { Modal } from "stamps/Modal";
import { TimeAgo } from "stamps/TimeAgo";
import { Cluster } from "stamps/Cluster";
import { InputButtonFlow } from "stamps/InputButtonFlow";
import { Stack } from "stamps/Stack";
import { button } from "stamps/button.css";
import { sprinkles } from "stamps/sprinkles.css";
import { semanticColors } from "stamps/tokens";
import { textSize } from "stamps/typography.css";
import { dayLabel } from "./dayLabel";
import { orgLetterDeskPath } from "./letterPaths";
import type { HouseOption } from "./LettersView";

import { CardStack } from "./stamps-candidates/CardStack";
import { Envelope } from "./stamps-candidates/Envelope";
import { OpenSheet } from "./stamps-candidates/OpenSheet";
import { localDateString } from "./TodayLog";

// Words a person reads (Nopal's voice).
export const ORG_LETTERS_EMPTY = "No letters yet.";
export const ORG_LETTER_NEW = "New";
export const ORG_DRAFTS_EMPTY = "No drafts. A letter you start and haven't sent waits here.";
export const ORG_LETTERS_NONE_FOR_TEAM = "No letters to or from this team yet.";

const LEANS = [-0.8, 0.6, -0.4, 0.9, -0.6, 0.5];

/** "2 new", for the heading, or nothing. */
export function unreadLine(lines: readonly Pick<OrgLetterLine, "unread">[]): string | null {
  const n = lines.filter((l) => l.unread).length;
  return n > 0 ? `${n} new` : null;
}

/** The letters to or from a house, or all of them for no house. Pure. */
export function lettersFor(lines: readonly OrgLetterLine[], house: string | null): OrgLetterLine[] {
  return house ? lines.filter((l) => l.toHouse === house || l.fromHouse === house) : [...lines];
}

export function OrgLetters({
  lines,
  to,
  from,
  filters = [],
}: {
  lines: OrgLetterLine[];
  to: HouseOption[];
  from: HouseOption[];
  /** The teams the viewer is on (`orgLetterFilters`); none, no filter. */
  filters?: HouseOption[];
}) {
  const [showDrafts, setShowDrafts] = useState(false);
  const [house, setHouse] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sentLines = lines.filter((l) => !l.draft);
  const drafts = lines.filter((l) => l.draft).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const shown = lettersFor(sentLines, house);
  const unread = unreadLine(sentLines);

  // `false` keeps the title field open with what was typed, beside the error.
  const create = async (name: string): Promise<boolean> => {
    setError(null);
    const toKey = to[0]?.key;
    if (!toKey) return false;
    try {
      const form = new FormData();
      form.append("name", name);
      form.append("to", toKey);
      if (from[0]) form.append("from", from[0].key);
      form.append("brief", "skip");
      form.append("date", localDateString());
      const res = await fetch("/api/org/letters", { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as { error?: string; fileId?: string };
      if (!res.ok || !data.fileId) {
        setError(data.error ?? "That didn't save. Try again.");
        return false;
      }
      window.location.assign(orgLetterDeskPath(data.fileId));
      return true;
    } catch {
      setError("That didn't save. Check your connection and try again.");
      return false;
    }
  };

  return (
    <Stack gap={3}>
      {/* One line: the heading on the left, Drafts and New letter on the
          right (2026-12-16). Neither side breaks up; only when an unread
          count beside the heading makes the two too wide for the column
          does the right side drop under, rather than spill past it. */}
      <Cluster gap={3} align="center" style={{ justifyContent: "space-between" }}>
        <Cluster gap={2} align="baseline" wrap={false}>
          <h2 className={`${textSize.lg} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>Letters</h2>
          {unread && (
            <span data-org-letters-unread style={{ whiteSpace: "nowrap" }}>
              <Badge variant="accent">{unread}</Badge>
            </span>
          )}
        </Cluster>
        {to.length > 0 && (
          <Cluster gap={2} align="center" wrap={false}>
            {/* The quieter of the two: your drafts, in a window. */}
            <button type="button" className={button({ variant: "outline", size: "compact" })} style={{ whiteSpace: "nowrap" }} onClick={() => setShowDrafts(true)} data-org-my-drafts>
              {drafts.length > 0 ? `Drafts (${drafts.length})` : "Drafts"}
            </button>
            {/* Room for half the check, as on Websites; the rest hangs
                into the gap between the columns, and the × goes under the
                check, clear of the Websites heading next door. */}
            <div style={{ marginRight: 20 }} data-org-new-letter>
              <InputButtonFlow label="New letter" fieldLabel="Title" placeholder="..." confirmLabel="Start the letter" cancelPlacement="below" onSubmit={create} />
            </div>
          </Cluster>
        )}
      </Cluster>
      {error && (
        <p className={`${textSize.xs} ${sprinkles({ m: 0 })}`} style={{ color: semanticColors.textDanger }} role="alert" data-org-new-letter-error>
          {error}
        </p>
      )}
      <Modal open={showDrafts} onClose={() => setShowDrafts(false)} title="Drafts" maxWidth={720}>
        {drafts.length === 0 ? (
          <p className={`${textSize.sm} ${sprinkles({ m: 0 })}`} style={{ color: semanticColors.textSubtle }} data-org-drafts-empty>
            {ORG_DRAFTS_EMPTY}
          </p>
        ) : (
          <div className={sprinkles({ display: "flex", flexWrap: "wrap", gap: 5 })} role="list" aria-label="Drafts" data-org-drafts>
            {drafts.map((line, i) => (
              <OpenSheet key={line.fileId} role="listitem" title={line.title} href={line.href} to={line.to ? `To ${line.to}` : null} tilt={LEANS[i % LEANS.length]} data-letter={line.fileId}>
                <span className={textSize.xs} style={{ color: semanticColors.textSubtle }}>
                  Edited <TimeAgo date={line.updatedAt} />
                </span>
              </OpenSheet>
            ))}
          </div>
        )}
      </Modal>
      {filters.length > 0 && sentLines.length > 0 && (
        <Cluster gap={2} align="center" aria-label="Show letters for" data-org-letters-filter>
          <Chip active={house === null} onClick={() => setHouse(null)}>
            All
          </Chip>
          {filters.map((f) => (
            <Chip key={f.key} active={house === f.key} onClick={() => setHouse(house === f.key ? null : f.key)}>
              {f.label}
            </Chip>
          ))}
        </Cluster>
      )}
      {shown.length === 0 ? (
        <p className={`${textSize.sm} ${sprinkles({ m: 0 })}`} style={{ color: semanticColors.textSubtle }} data-org-letters-empty>
          {house ? ORG_LETTERS_NONE_FOR_TEAM : ORG_LETTERS_EMPTY}
        </p>
      ) : (
        // One above the other beside Websites, three showing, the rest
        // scrolled to (2026-12-16).
        <CardStack aria-label="Letters" data-org-letters>
          {shown.map((line, i) => {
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
            return (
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
        </CardStack>
      )}
    </Stack>
  );
}
