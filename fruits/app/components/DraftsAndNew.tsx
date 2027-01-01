// What starts a letter from a title, and the way to the ones not sent yet:
// "Drafts" (open sheets in a window) beside "New letter" (the button
// becomes a title field, and its check starts the letter). Lifted out of
// `OrgLetters.tsx` on 2027-01-01, unchanged, for the desk in a
// `project-n03` project's backpack (`project-n03/LettersOut.tsx`).
import { useState } from "react";
import { Cluster } from "stamps/Cluster";
import { InputButtonFlow } from "stamps/InputButtonFlow";
import { Modal } from "stamps/Modal";
import { TimeAgo } from "stamps/TimeAgo";
import { button } from "stamps/button.css";
import { sprinkles } from "stamps/sprinkles.css";
import { semanticColors } from "stamps/tokens";
import { textSize } from "stamps/typography.css";
import { OpenSheet } from "./stamps-candidates/OpenSheet";

// Words a person reads (Nopal's voice).
export const DRAFTS_EMPTY = "No drafts. A letter you start and haven't sent waits here.";

const LEANS = [-0.8, 0.6, -0.4, 0.9, -0.6, 0.5];

export function DraftsAndNew({
  drafts,
  create,
}: {
  drafts: readonly { fileId: string; title: string; href: string; to: string | null; updatedAt: string }[];
  /** Starts a letter with this title. `false` keeps the field open with
   * what was typed, beside the error the caller shows. */
  create: (title: string) => Promise<boolean>;
}) {
  const [showDrafts, setShowDrafts] = useState(false);
  return (
    <>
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
      <Modal open={showDrafts} onClose={() => setShowDrafts(false)} title="Drafts" maxWidth={720}>
        {drafts.length === 0 ? (
          <p className={`${textSize.sm} ${sprinkles({ m: 0 })}`} style={{ color: semanticColors.textSubtle }} data-org-drafts-empty>
            {DRAFTS_EMPTY}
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
    </>
  );
}
