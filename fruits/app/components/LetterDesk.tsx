// The desk with one letter on it: what the page at
// `routes/newspaper.$folderId_.letter.$fileId.tsx` draws (Austin,
// 2026-11-06: "it should feel like you are still in the project, at the
// desk and writing a letter"). The project's name, the way back to the
// desk, and the letter being written. Nothing else: no tabs, no mailbox,
// no file tree.
//
// What the letter does is `LetterWriting`, the component the Vault also
// mounts. Around it here: a save that says so on the page when it fails
// (the Vault's uses an alert), "See it as they will", and Delete on a
// letter that has never gone out (the route refuses the rest).
//
// Who decides what. A person: writing, sending, deleting a draft. Code:
// who the page opens for (the route's loader, `letterWritingFor`).
import { useCallback, useRef, useState, type MouseEvent, type ReactNode } from "react";
import type { LetterBriefForPage } from "robustness-core/data/brief.server";
import type { LetterWriterKind } from "robustness-core/data/letterHouses";
import { CenterContent } from "stamps/CenterContent";
import { Cluster } from "stamps/Cluster";
import { Stack } from "stamps/Stack";
import { link } from "stamps/link.css";
import { sprinkles } from "stamps/sprinkles.css";
import { semanticColors } from "stamps/tokens";
import { textSize } from "stamps/typography.css";
import { AppLayout } from "./AppLayout";
import type { LetterSendState } from "./LetterSendControl";
import { LetterWriting, type LetterBeingWritten } from "./LetterWriting";
import { LETTER_DELETE_DRAFT_ASK } from "./LettersView";
import { DESK_BACK, LETTER_SHRED } from "./letterWords";
import { letterPublicPath } from "./letterPaths";

// Words a person reads (Nopal's voice; listed in the round's return leg).
export { DESK_BACK } from "./letterWords";
export const LETTER_SEE_AS_SENT = "See it as they will";
export const LETTER_DELETE = LETTER_SHRED;
export const LETTER_SAVE_FAILED = "That didn't save. Keep this page open and try again in a moment.";

/** Where the desk is: a project's (its Letters tab), or an
 * Organization's (the Org page's Letters section, 2026-12-14). `href` is
 * the place's own page, `deskHref` the way back to its desk;
 * `projectFolderId` is where "Add photos" looks (none for an
 * Organization); `withTalk` is false where the talk-through and outline
 * have no project record to land on. `camps` is a `project-n03`
 * project's page (`project-n03.$folderId_.letter.$fileId.tsx`): what its
 * desk is called, the letter's own page with the way back carried, its
 * thoughts paper and its camp. There are no photos there, and its ways
 * out save first. */
export type DeskPlace = {
  title: string;
  href: string;
  deskHref: string;
  projectFolderId: string | null;
  withTalk?: boolean;
  camps?: { deskName: string; seeHref: string; papers?: (slipsInto: HTMLElement | null) => ReactNode; camp: ReactNode };
};

export function LetterDesk({
  place,
  letter,
  brief,
  send,
  writer,
  onSent,
  onDeleted,
}: {
  place: DeskPlace;
  letter: LetterBeingWritten & { title: string; goneOut: boolean };
  brief: LetterBriefForPage | null;
  send: LetterSendState | null;
  /** Whose letter (`letterWritingFor`): only a guide's has a brief block. */
  writer: LetterWriterKind;
  onSent: () => void;
  /** Given the desk's address to go back to. */
  onDeleted: (desk: string) => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const desk = place.deskHref;
  const { camps } = place;
  // Leaving within two seconds of typing would be sooner than the
  // autosave. A save that fails keeps the page open and says so.
  const saveNow = useRef<(() => Promise<boolean>) | null>(null);
  const leave = camps
    ? async (e: MouseEvent<HTMLAnchorElement>) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        const to = e.currentTarget.href;
        if (!saveNow.current || (await saveNow.current())) window.location.assign(to);
      }
    : undefined;

  // The letter's own save (`api.letter.$fileId.tsx`), behind the same
  // rule as this page. Never throws: `LetterWriting` reads a truthy
  // answer as "it landed", and a failure is said on the page.
  const save = useCallback(async (fileId: string, content: string) => {
    try {
      const res = await fetch(`/api/letter/${fileId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content }) });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setProblem(data?.error ?? LETTER_SAVE_FAILED);
        return null;
      }
      setProblem(null);
      return data ?? true;
    } catch {
      setProblem(LETTER_SAVE_FAILED);
      return null;
    }
  }, []);

  const remove = async () => {
    if (!window.confirm(LETTER_DELETE_DRAFT_ASK)) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/letter/${letter._id}/remove`, { method: "POST" });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        setProblem(data?.error ?? "That didn't delete. Try again.");
        return;
      }
      onDeleted(desk);
    } catch {
      setProblem("That didn't delete. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppLayout>
      {/* The desk has the whole window and the editor's own paper colour
          behind it, which is what the editor's full-screen button used to
          give (Austin, 2026-11-21: "the desk should feel more native and
          immersive"). The nav, the way back and a failed save stay on the
          page, which full screen covered. `minHeight` so the colour
          reaches the bottom under a short letter. */}
      <CenterContent maxWidth="none" style={{ background: semanticColors.surfaceCard, minHeight: "100%", paddingTop: 24, paddingBottom: 24 }}>
        <Stack gap={4} data-letter-desk={letter._id}>
          <Cluster gap={3} align="baseline">
            <a href={place.href} onClick={leave} className={`${textSize.sm} ${sprinkles({ fontWeight: "semibold" })}`} style={{ color: "inherit" }} data-desk-project>
              {place.title}
            </a>
            <a href={desk} onClick={leave} className={`${link} ${textSize.sm}`} data-desk-back>
              ← {camps?.deskName ?? DESK_BACK}
            </a>
          </Cluster>
          {problem && (
            <p className={textSize.sm} style={{ margin: 0, color: semanticColors.textDanger }} role="alert" data-desk-problem>
              {problem}
            </p>
          )}
          <div>
            <LetterWriting
              file={letter}
              projectFolderId={place.projectFolderId}
              withTalk={place.withTalk ?? true}
              brief={brief}
              send={send}
              writer={writer}
              editable
              expandable={false}
              headerLeft={
                <span className={`${textSize.lg} ${sprinkles({ fontWeight: "semibold" })}`} data-desk-title>
                  {letter.title}
                </span>
              }
              toolbarExtra={
                <>
                  <a href={camps?.seeHref ?? letterPublicPath(letter._id)} onClick={leave} className="vault-toolbar-btn" data-desk-see>
                    {LETTER_SEE_AS_SENT}
                  </a>
                  {!letter.goneOut && (
                    <button type="button" className="vault-toolbar-btn" disabled={busy} onClick={() => void remove()} data-desk-delete>
                      {LETTER_DELETE}
                    </button>
                  )}
                </>
              }
              save={save}
              papers={camps?.papers}
              withPhotos={!camps}
              saveNow={saveNow}
              footerLeft={camps?.camp}
              onSent={onSent}
            />
          </div>
        </Stack>
      </CenterContent>
    </AppLayout>
  );
}
