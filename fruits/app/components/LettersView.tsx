// The project's Letters tab, which is the desk (Austin, 2026-11-05: the
// tab "started as deliverables, as a way of being able to send a
// deliverable to a client"; this is the turn to "writing letters back
// and forth"). Where letters are written and kept: what is being
// written, then what the house has sent and received, each letter
// saying who it is from and which house it went to. No filters, no
// sorting controls, no search. The pack on the project's page is where
// mail is received and read.
//
// Drawn as a desk of paper since 2026-11-30 (Austin: "it doesn't feel
// like a desk in any way ... make these all look like paper things, like
// letters that were written"). A sent letter is a sealed envelope
// (`Envelope`); a draft is a sheet lying open (`OpenSheet`); letters
// written back to each other through "Write a letter from this" are one
// stack, spread left to right in the order they were sent, each whole
// and each opened by its own title, with how many and who wrote them
// under it (`letterStacks.ts` holds the rule and builds it, on the
// server, from what the viewer is shown). Yours say "From you" and carry
// a filled stamp. One desk: the open sheets first, then the stacks, most
// recent first. That ends the 2026-11-05 split into two headed lists
// ("On the desk" and "Letters"); drafts are still apart from letters,
// by being open paper. Everything a row carried is still here, under
// its paper. The 2026-10-29 ruling (no thread, no count of replies) is
// lifted here only: a letter's page still shows that letter alone.
//
// One markdown file each, newest change first (`letters.server.ts`),
// already filtered for the viewer (`deskRows`: a client sees their own
// drafts and the letters between the houses). Whoever may start a letter
// (`writes`: a Guide, or a client) gets New letter; a manager (a Guide on
// the project, or staff) also uploads a letter from outside and flips
// each sent letter's public link. Each row says whether the viewer may
// write it (`row.writes`: a draft's sheet opens it for writing, with Keep
// writing and Shred under it; a sent letter has Edit). Replacing a
// letter's file in place is no longer offered here; its route stands. The
// server refuses all of it for anyone else; the props only hide. Anyone but
// a Guide has a shorter form (Austin, 2026-11-05: no purpose line, no
// brief): a Client's is a title alone, and theirs goes to everyone; a
// Crafter's or an Observer's asks who it is for as well (2027-01-01).
import { useEffect, useRef, useState, type DragEvent } from "react";
import type { LetterRow } from "robustness-core/data/letters.server";
import type { LetterPdfState } from "robustness-core/data/letterPdf.server";
import type { DeskIds } from "robustness-core/data/letterStacks";
import { LETTER_SHRED } from "./letterWords";

/** A row as the tab receives it: the file, plus (for a manager, while
 * the link is on) what became of its PDF, and the first name of who a
 * housed letter is from (optional, so a caller without it still draws a
 * row). */
export type LetterTabRow = LetterRow & { pdf: LetterPdfState | null; from?: string | null; writes: boolean; /** The viewer wrote it themself (`isOwnLetter`). */ own?: boolean; /** Where it went, as a person reads it, for a house beyond the project's two sides (`houseNames`). */ toLabel?: string | null };

// Words a person reads (Nopal's voice; listed in the round's return leg).
export const LETTER_TO_EVERYONE_NOTE = "Your letter goes to everyone on the project. Say what's on your mind first, and an outline comes back to write from.";
export const LETTER_MIND_FIRST_NOTE = "Say what's on your mind first, and an outline comes back to write from.";
export const DESK_EMPTY = "Nothing on the desk yet.";
export const LETTER_FROM_YOU = "From you";
export const LETTER_KEEP_WRITING = "Keep writing";
export const LETTER_EDIT = "Edit";
export { LETTER_SHRED };
/** What a screen reader is told the desk's two lists are. Nothing is
 * drawn for them: the open sheets and the envelopes say it to the eye. */
export const DESK_DRAFTS_LABEL = "Being written";
export const DESK_LETTERS_LABEL = "Letters";
export const LETTER_FROM_GONE = "someone no longer here";
export const LETTER_TO_EVERYONE = "To everyone";
/** Who a sent letter is from, as its envelope says it. A letter from
 * before houses is from nobody, here as in the pack's list and on its
 * own page: its envelope has no "from" line. */
export function envelopeFromLine(row: Pick<LetterTabRow, "houses" | "from" | "own">): string | null {
  if (!row.houses) return null;
  if (row.own) return LETTER_FROM_YOU;
  return `From ${row.from ?? LETTER_FROM_GONE}`;
}
/** Where it went (or, for a draft, is going). A letter from before
 * houses went to everyone. */
export function envelopeToLine(row: Pick<LetterTabRow, "houses" | "toHouse" | "sentDate" | "toLabel">): string | null {
  const house = row.houses?.toHouse ?? row.toHouse;
  if (house) return `To ${row.toLabel || houseLabel(house)}`;
  return row.sentDate ? LETTER_TO_EVERYONE : null;
}
/** Under a stack of more than one: how many letters and who wrote them.
 * The writers are the stack's own (`writerIds`, built on the server:
 * each once, in the order they first wrote, nobody for a letter from
 * before houses). The viewer is "you". Each name is said once, so two
 * writers who are both gone are one "someone no longer here". A stack of
 * one says nothing. */
export function stackLine(letters: readonly Pick<LetterTabRow, "houses" | "from" | "own">[], writerIds: readonly string[]): string | null {
  if (letters.length < 2) return null;
  const names: string[] = [];
  for (const id of writerIds) {
    const letter = letters.find((l) => l.houses?.fromHumanId === id);
    if (!letter) continue;
    const name = letter.own ? "you" : (letter.from ?? LETTER_FROM_GONE);
    if (!names.includes(name)) names.push(name);
  }
  return names.length > 0 ? `${letters.length} letters · ${names.join(", ")}` : `${letters.length} letters`;
}
/** The desk when the page was handed none: every letter on its own. */
function plainDesk(rows: readonly LetterTabRow[]): DeskIds {
  return { drafts: rows.filter((r) => !r.sentDate).map((r) => r.fileId), stacks: rows.filter((r) => !!r.sentDate).map((r) => ({ letters: [r.fileId], writerIds: [], drafts: [] })) };
}
/** What the New letter form is told when it opens from "Write a letter
 * from this": the letter the writer kept a talk-through of. */
export type LetterStartFrom = { letterFileId: string; title: string; from: string | null };
export function letterStartFromLine(start: LetterStartFrom): string {
  return start.from ? `Starting from what you said about "${start.title}", from ${start.from}.` : `Starting from what you said about "${start.title}".`;
}
export const LETTER_START = "Start the letter";
export const LETTER_PURPOSE_HINT_PLAIN = "A sentence or three, in your words: what the letter is about, what it has to settle, and for whom. It goes into the project's record as yours, today.";
export const LETTER_FOR_ASK = "Who is it for?";
export const LETTER_FOR_LABEL: Record<House, string> = { clients: "The clients", guides: "The team" };
/** One house a new letter may be for: a stored key and how it reads. */
export type HouseOption = { key: string; label: string };

/** The PDF line a manager reads under a shared file. Plain words; the
 * reason is the worker's own. */
export function pdfLine(pdf: LetterPdfState): string {
  switch (pdf.state) {
    case "ready":
      return "PDF ready";
    case "preparing":
      return "PDF preparing";
    case "failed":
      return `PDF couldn't be made: ${pdf.reason}${pdf.at ? ` (${longDate(pdf.at)})` : ""}`;
    case "none":
      return "PDF not made yet. The next click asks for it.";
  }
}
import { Badge } from "stamps/Badge";
import { Envelope } from "./stamps-candidates/Envelope";
import { OpenSheet } from "./stamps-candidates/OpenSheet";
import { Input } from "stamps/Input";
import { Modal } from "stamps/Modal";
import { Cluster } from "stamps/Cluster";
import { Stack } from "stamps/Stack";
import { button } from "stamps/button.css";
import { link } from "stamps/link.css";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import { semanticColors } from "stamps/tokens";
import { houseLabel, HOUSE_NOT_CHOSEN, type House, type LetterWriterKind } from "robustness-core/data/letterHouses";
import { Select } from "stamps/Select";
import { ShareLinkControl } from "./ShareLinkControl";
import { dayLabel } from "./dayLabel";
import { BRIEF_RUN_NOTE } from "./LetterBrief";
import { localDateString } from "./TodayLog";

import { letterDeskPath, letterPublicPath } from "./letterPaths";

export const LETTER_DELETE_DRAFT_ASK = "Shred this draft? It goes for good, with its talk-through and outline.";

// The same words on the server and in any browser (`timeZone: "UTC"`,
// as `dayLabel` says an instant must): a file changed late in the
// evening is already tomorrow on the server, and a page whose words
// differ between the two is thrown away and redrawn without its styles
// (seen 2026-11-30 on a draft changed at 9pm).
function longDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function LettersView({
  projectFolderId,
  rows,
  desk,
  manage,
  writes,
  writer = "guide",
  asksHouse = false,
  sides = ["clients", "guides"],
  ownHouses,
  otherHouses = [],
  startFrom = null,
  onChanged,
}: {
  projectFolderId: string;
  rows: LetterTabRow[];
  /** How those rows sit on the desk, by letter id: open sheets, and
   * stacks of letters written back to each other (`deskForViewer`, on
   * the server, from what the viewer is shown). Without it every letter
   * is a stack of one. An id with no row is not drawn. */
  desk?: DeskIds | null;
  /** Upload and the share switch. */
  manage: boolean;
  /** New letter (`mayStartLetter`). */
  writes: boolean;
  /** Who the viewer is as a letter's writer (`letterWriterKind`): what
   * the form asks them. */
  writer?: LetterWriterKind;
  /** A new letter says who it is for: the project has clients, or
   * houses beyond it (`otherHouses`) to pick from. */
  asksHouse?: boolean;
  /** The project's own sides on offer: the clients only when it has some. */
  sides?: readonly House[];
  /** The project's own houses, labelled (`ownProjectChoices`: the whole
   * project, "→ Clients", "→ Team"); when given, used instead of `sides`. */
  ownHouses?: readonly HouseOption[];
  /** Houses beyond the project a Guide may write to: its Organization and
   * the teams in it (`projectOrgChoices`). */
  otherHouses?: readonly HouseOption[];
  /** Arrived from "Write a letter from this" on a letter's page: the
   * letter the viewer kept a talk-through of (the project page's loader
   * has checked it is theirs to start from). The form opens by itself. */
  startFrom?: LetterStartFrom | null;
  onChanged: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  // After an upload from outside: the picture paths the markdown named
  // that weren't in the upload, so the Guide knows what to add in the
  // editor. Shown once, cleared by the next upload.
  const [unmatched, setUnmatched] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const uploadInput = useRef<HTMLInputElement>(null);

  const send = async (url: string, form: FormData): Promise<{ fileId?: string; unmatched?: string[] } | null> => {
    setBusy(true);
    setError(null);
    setUnmatched([]);
    try {
      const res = await fetch(url, { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as { error?: string; fileId?: string; unmatched?: string[] };
      if (!res.ok) {
        setError(data.error ?? "That didn't save. Try again.");
        return null;
      }
      setUnmatched(data.unmatched ?? []);
      onChanged();
      return data;
    } catch {
      setError("That didn't save. Check your connection and try again.");
      return null;
    } finally {
      setBusy(false);
    }
  };

  /** One markdown file with its pictures, picked or dropped together. */
  const upload = (files: File[]) => {
    if (files.length === 0) return;
    const form = new FormData();
    for (const f of files) form.append("file", f);
    void send(`/api/projects/${projectFolderId}/letters`, form);
  };

  // "New letter" asks for a title and what the letter is for (Austin,
  // 2026-10-22). The purpose line is the guide's words: the route keeps
  // it on the letter and puts it in the graph in their name, dated the
  // day on this device, the daily log's rule.
  // Opened by itself from "Write a letter from this", but only once the
  // page is ready: a form drawn open by the server can be submitted
  // before its handlers exist, and would post nothing.
  const [starting, setStarting] = useState(false);
  useEffect(() => {
    if (startFrom) setStarting(true);
  }, [startFrom]);
  // The form stays "from what you said" only while it is the one that
  // opened that way; closed and opened again it is a plain new letter.
  const [from, setFrom] = useState<LetterStartFrom | null>(startFrom ?? null);

  /** An empty letter with a title and a purpose, opened in the editor. */
  const create = async (name: string, purpose: string, withBrief: boolean, to: string | null) => {
    const form = new FormData();
    form.append("name", name);
    form.append("purpose", purpose);
    if (to) form.append("to", to);
    if (from) form.append("from", from.letterFileId);
    if (!withBrief || from) form.append("brief", "skip");
    form.append("date", localDateString());
    const data = await send(`/api/projects/${projectFolderId}/letters`, form);
    if (data?.fileId) window.location.assign(letterDeskPath(projectFolderId, data.fileId));
  };

  const onDrop = (e: DragEvent<HTMLElement>) => {
    if (!manage) return;
    e.preventDefault();
    upload(Array.from(e.dataTransfer.files));
  };

  return (
    <section
      className={sprinkles({ display: "flex", flexDirection: "column", gap: 4, marginBottom: 8 })}
      aria-label="Letters"
      onDragOver={manage ? (e) => e.preventDefault() : undefined}
      onDrop={manage ? onDrop : undefined}
    >
      {writes && (
        <div className={sprinkles({ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 3 })}>
          <button type="button" className={button({ variant: "secondary", size: "compact" })} disabled={busy} onClick={() => setStarting(true)}>
            New letter
          </button>
          {manage && (
            <>
              <input
                ref={uploadInput}
                type="file"
                multiple
                accept=".md,text/markdown,image/*"
                style={{ display: "none" }}
                onChange={(e) => {
                  const files = Array.from(e.currentTarget.files ?? []);
                  e.currentTarget.value = "";
                  upload(files);
                }}
              />
              <button type="button" className={button({ variant: "secondary", size: "compact" })} disabled={busy} onClick={() => uploadInput.current?.click()}>
                Upload a letter
              </button>
              <span className={textSize.xs} style={{ color: semanticColors.textSubtle }}>
                A markdown file, with its pictures alongside. Or drop them here.
              </span>
            </>
          )}
        </div>
      )}
      {writes && (
        <NewLetterModal
          open={starting}
          busy={busy}
          error={error}
          onClose={() => {
            setStarting(false);
            setFrom(null);
          }}
          asksHouse={asksHouse}
          houses={[...(ownHouses ?? sides.map((side) => ({ key: side, label: LETTER_FOR_LABEL[side] }))), ...otherHouses]}
          writer={writer}
          startFrom={from}
          onStart={(name, purpose, withBrief, to) => void create(name, purpose, withBrief, to)}
        />
      )}
      {error && !starting && (
        <p className={textSize.sm} style={{ color: semanticColors.textDanger }} role="alert">
          {error}
        </p>
      )}
      {unmatched.length > 0 && (
        <p className={textSize.sm} style={{ color: semanticColors.textDanger }} role="status" data-unmatched-pictures>
          {unmatched.length === 1 ? "One picture wasn't in the upload" : `${unmatched.length} pictures weren't in the upload`}: {unmatched.join(", ")}. Add them in the editor.
        </p>
      )}
      {rows.length === 0 ? (
        <p className={textSize.sm} style={{ color: semanticColors.textSubtle }} data-desk-empty>
          {DESK_EMPTY}
        </p>
      ) : (
        <LetterDesk
          desk={desk ?? plainDesk(rows)}
          rows={rows}
          paper={(row, index, pile, item) => (
            <LetterPaper
              key={row.fileId}
              row={row}
              index={index}
              pile={pile}
              item={item}
              manage={manage}
              projectFolderId={projectFolderId}
              busy={busy}
              onDelete={() => {
                if (!window.confirm(LETTER_DELETE_DRAFT_ASK)) return;
                void send(`/api/letter/${row.fileId}/remove`, new FormData());
              }}
              onChanged={onChanged}
            />
          )}
        />
      )}
    </section>
  );
}

/** Three things and two ways in. The title names the file; the purpose
 * line is one sentence the guide writes, and it is theirs in the
 * project's record from that day; and who it is for, the clients or the
 * team (Austin, 2026-11-05: "when you sit down to write a letter, it's:
 * what is it, what's the title, why are you writing it, and who are you
 * writing it to"). All are required: a letter starts with what it is for
 * and where it is going. Who it is for is a dropdown that starts on the
 * project itself (2026-12-14), with its Organization and teams below. Then the guide picks: write
 * the brief first (a model run), or go straight to the letter and run
 * nothing (Austin, 2026-11-03). */
export function NewLetterModal({
  open,
  busy,
  error,
  asksHouse = false,
  houses = [
    { key: "clients", label: LETTER_FOR_LABEL.clients },
    { key: "guides", label: LETTER_FOR_LABEL.guides },
  ],
  writer = "guide",
  startFrom = null,
  onClose,
  onStart,
}: {
  open: boolean;
  busy: boolean;
  error: string | null;
  /** The form asks who the letter is for. */
  asksHouse?: boolean;
  /** What it may be for: the project's sides, then any house beyond it. */
  houses?: readonly HouseOption[];
  /** Whose letter. Anyone's but a guide's has no purpose line (it feeds
   * the brief, which they don't get) and no brief to choose (Austin,
   * 2026-11-05). A client's has no house to pick either: it goes to
   * everyone. */
  writer?: LetterWriterKind;
  /** The letter this one is started from what the writer said about. The
   * same three questions, nothing picked for them; no brief to choose,
   * since the letter they read stands where a brief would. */
  startFrom?: LetterStartFrom | null;
  onClose: () => void;
  onStart: (name: string, purpose: string, withBrief: boolean, to: string | null) => void;
}) {
  // Starts on the project itself (2026-12-14): its first side, the
  // clients when it has some, else the team. The Organization and its
  // teams are further down the list.
  const defaultTo = houses[0]?.key ?? null;
  const [to, setTo] = useState<string | null>(defaultTo);
  const [unpicked, setUnpicked] = useState(false);
  const guides = writer === "guide";
  // A client's letter has nowhere to pick: it goes to everyone.
  const picksHouse = asksHouse && writer !== "client";
  // A form opened again starts on the default.
  useEffect(() => {
    if (!open) {
      setTo(defaultTo);
      setUnpicked(false);
    }
  }, [open]);
  return (
    <Modal open={open} onClose={onClose} title="New letter" maxWidth={620}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const name = String(form.get("name") ?? "").trim();
          const purpose = String(form.get("purpose") ?? "").trim();
          if (!name || (!purpose && guides)) return;
          if (picksHouse && !to) {
            setUnpicked(true);
            return;
          }
          const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
          onStart(name, purpose, submitter?.value !== "skip", picksHouse ? to : null);
        }}
      >
        <Stack gap={3}>
          {startFrom && (
            <p className={textSize.sm} style={{ margin: 0 }} data-letter-start-from>
              {letterStartFromLine(startFrom)}
            </p>
          )}
          <Input name="name" label="Title" required autoFocus />
          {guides && (
            <>
              <Input type="textarea" name="purpose" label="What is this letter for?" required />
              <p className={textSize.xs} style={{ margin: 0, color: semanticColors.textSubtle }}>
                {startFrom ? LETTER_PURPOSE_HINT_PLAIN : `${LETTER_PURPOSE_HINT_PLAIN.slice(0, -1)}, and a brief is written from it.`}
              </p>
            </>
          )}
          {!guides && (
            <p className={textSize.xs} style={{ margin: 0, color: semanticColors.textSubtle }} data-letter-mind-first>
              {writer === "client" ? LETTER_TO_EVERYONE_NOTE : LETTER_MIND_FIRST_NOTE}
            </p>
          )}
          {picksHouse && (
            <fieldset style={{ border: 0, padding: 0, margin: 0 }} data-letter-for>
              <legend className={`${textSize.base} ${sprinkles({ fontWeight: "semibold" })}`} style={{ padding: 0, marginBottom: 8 }}>
                {LETTER_FOR_ASK}
              </legend>
              <Select
                label={LETTER_FOR_ASK}
                hideLabel
                name="to"
                value={to ?? ""}
                onChange={(e) => {
                  setTo(e.target.value || null);
                  setUnpicked(false);
                }}
                options={houses.map((house) => ({ value: house.key, label: house.label }))}
              />
              {unpicked && (
                <p className={textSize.sm} style={{ margin: "8px 0 0", color: semanticColors.textDanger }} role="alert">
                  {HOUSE_NOT_CHOSEN}
                </p>
              )}
            </fieldset>
          )}
          {!startFrom && guides && (
            <p className={textSize.xs} style={{ margin: 0, color: semanticColors.textSubtle }} data-brief-run-note>
              {BRIEF_RUN_NOTE}
            </p>
          )}
          {error && (
            <p className={textSize.sm} style={{ margin: 0, color: semanticColors.textDanger }} role="alert">
              {error}
            </p>
          )}
          {/* Three things in a row don't fit a narrow panel: the row wraps,
              each button whole, never a label broken over four lines or
              Cancel pushed off the panel's edge. */}
          <Cluster gap={3} style={{ justifyContent: "flex-end" }}>
            <button type="button" className={`${link} ${textSize.sm}`} disabled={busy} onClick={onClose}>
              Cancel
            </button>
            {startFrom || !guides ? (
              <button type="submit" name="start" value="skip" className={button({ variant: "purple" })} style={{ whiteSpace: "nowrap", padding: "8px 16px" }} disabled={busy} data-letter-start>
                {busy ? "Starting…" : LETTER_START}
              </button>
            ) : (
            <>
            <button type="submit" name="start" value="skip" className={button({ variant: "secondary" })} style={{ whiteSpace: "nowrap" }} disabled={busy}>
              Go straight to the letter
            </button>
            {/* Stamps' `primary` is the page-sized call to action (16px by
                32px of padding); `secondary` is half that. Side by side they
                read as two different kinds of button. `purple` is primary's
                colour with no size of its own, so the two here are one
                size, told apart by colour alone. */}
            <button type="submit" name="start" value="brief" className={button({ variant: "purple" })} style={{ whiteSpace: "nowrap", padding: "8px 16px" }} disabled={busy}>
              {busy ? "Starting…" : "Write the brief first"}
            </button>
            </>
            )}
          </Cluster>
        </Stack>
      </form>
    </Modal>
  );
}

/** How far a paper leans, in degrees: about one, by where it sits, so a
 * desk of them is never a grid. */
export const LEANS = [-0.9, 0.7, -0.4, 1, -0.6, 0.5];
/** A thing to do under a paper: Stamps' small outlined button, one size
 * and one look for all of them. */
const ACTION = `${button({ variant: "outline", size: "compact" })} ${sprinkles({ whiteSpace: "nowrap" })}`;
/** A draft's sheet: wide enough that its two buttons, Keep writing and
 * Shred, sit on one line under it (Austin, 2026-11-30). */
const SHEET_WIDTH = 204;
/** How far one envelope in a stack lies over the one before it. */
export const OVERLAP = 22;
/** A stack is a grid of columns, one a letter: full width where the desk
 * is wide, and narrow enough for two across on a phone, so a stack
 * still reads as letters lying over each other and not as a list. No
 * breakpoint. Each letter is two rows of that grid, its paper and what
 * sits under it, so the papers in a line are one height and every block
 * of small text starts on one line, in its own column (Austin,
 * 2026-11-30: "the text underneath needs better alignment with the
 * letter next to it and to avoid overlap"). The paper alone runs past
 * its column, under the next one. */
export const STACK_COLUMN = "clamp(140px, 44%, 210px)";

/** The desk: the open sheets that are on no stack, then each stack. A
 * stack is its envelopes left to right in the order they were sent,
 * each lying a little over the one before and wrapping where the desk
 * is narrow, with the viewer's own draft back to it as a loose sheet at
 * its end, and under it how many letters and who wrote them. Stacks do
 * not touch each other. */
function LetterDesk({ desk, rows, paper }: { desk: DeskIds; rows: readonly LetterTabRow[]; paper: (row: LetterTabRow, index: number, pile: number | null, item: boolean) => React.ReactNode }) {
  const byId = new Map(rows.map((r) => [r.fileId, r]));
  const papers = (ids: readonly string[]) => ids.flatMap((id) => byId.get(id) ?? []);
  const drafts = papers(desk.drafts);
  const stacks = desk.stacks.map((s) => ({ letters: papers(s.letters), drafts: papers(s.drafts), writerIds: s.writerIds })).filter((s) => s.letters.length > 0);
  let placed = 0;
  // Two lists to a screen reader, the way the two headed lists were
  // before this was drawn as paper: what is being written, and the
  // letters, where a stack of several is a list of its own, named by
  // its line.
  return (
    <Stack gap={8} data-desk>
      {drafts.length > 0 && (
        <Cluster gap={6} align="flex-start" role="list" aria-label={DESK_DRAFTS_LABEL} data-desk-drafts>
          {drafts.map((row) => paper(row, placed++, null, true))}
        </Cluster>
      )}
      {stacks.length > 0 && (
        <Stack gap={8} role="list" aria-label={DESK_LETTERS_LABEL}>
          {stacks.map((stack) => {
            const line = stackLine(stack.letters, stack.writerIds);
            const all = [...stack.letters, ...stack.drafts];
            return (
              <Stack gap={3} key={stack.letters[0].fileId} role="listitem" data-desk-stack={stack.letters.length}>
                {all.length > 1 ? (
                  <div role="list" aria-label={line ?? undefined} style={{ display: "grid", gridTemplateColumns: `repeat(auto-fill, ${STACK_COLUMN})`, rowGap: 8, paddingRight: OVERLAP }}>
                    {all.map((row, i) => paper(row, placed++, i, true))}
                  </div>
                ) : (
                  <Cluster align="flex-start">{paper(all[0], placed++, null, false)}</Cluster>
                )}
                {line && (
                  <p className={textSize.sm} style={{ margin: 0, color: semanticColors.textSubtle }} aria-hidden="true" data-desk-stack-line>
                    {line}
                  </p>
                )}
              </Stack>
            );
          })}
        </Stack>
      )}
    </Stack>
  );
}

function LetterPaper({
  row,
  index,
  pile = null,
  item = false,
  manage,
  projectFolderId,
  busy,
  onDelete,
  onChanged,
}: {
  row: LetterTabRow;
  /** Where it sits on the desk, for its lean. */
  index: number;
  /** Its place in a stack of more than one, first sent first; null
   * for a paper on its own. */
  pile?: number | null;
  /** It is one of a list of papers (the drafts, or a stack of several). */
  item?: boolean;
  manage: boolean;
  projectFolderId: string;
  busy: boolean;
  onDelete: () => void;
  onChanged: () => void;
}) {
  const publicPath = letterPublicPath(row.fileId);
  // Writing happens at the desk, in the project (Austin, 2026-11-06).
  const deskPath = letterDeskPath(projectFolderId, row.fileId);
  // Only a draft can be deleted here: one that was sent, or whose link
  // was ever on, is in someone's hands. The route refuses the rest.
  const draft = !row.sentDate && !row.sharedAt;
  // What the paper opens (Austin, 2026-11-30, over two asks on the
  // walk): a letter being written opens where it is written, at the
  // desk, for whoever may write it ("when working on a letter that
  // should be 'keep writing' or just clicking on the letter tile"); a
  // letter that has been sent opens its page, to be read ("'read' should
  // only be a main option for a letter sent to us, not one we are working
  // on"). That page is also where a letter is talked through, and it has
  // its own way back here. A draft that isn't yours to write opens
  // nothing. Whoever may write a sent letter still gets to the desk with
  // it, by Edit under the envelope: a sent letter can be edited and sent
  // again. Replace is gone from here (every letter so far was written
  // in the app; the route stays).
  const href = row.sentDate ? publicPath : row.writes ? deskPath : null;
  const tilt = LEANS[index % LEANS.length];
  // In a stack: two rows of the stack's grid (the paper, then what is
  // under it), later letters lying over earlier ones.
  const inPile = pile === null ? undefined : ({ display: "grid", gridTemplateRows: "subgrid", gridRow: "span 2", position: "relative", zIndex: pile, minWidth: 0 } as const);
  // What sits under the paper, off it, and only what the paper does not
  // already say (Austin, 2026-11-30: "too many words that I feel like I
  // need to read ... if it's on the letter or the envelope, it doesn't
  // need to be in the words below"). So no file name (the title is on
  // the paper) and no "updated" day; a draft no longer explains that
  // the link comes after Send, it just has no link to offer. What is
  // left: the purpose line, what state it is in, and the things to do,
  // as buttons ("so it's more obvious that those are actions").
  const under = (
    <div className={sprinkles({ display: "flex", flexDirection: "column", gap: 1.5 })} style={{ paddingRight: pile === null ? 0 : 14, paddingBottom: pile === null ? 0 : 14 }}>
      {/* The things to do come first, straight under the paper, so they
          sit on one line across a row of letters whether or not a letter
          has words under it (Austin, 2026-11-30). */}
      {(manage || row.writes) && (
        <div className={sprinkles({ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 2 })} data-letter-actions>
          {/* The link is the manager's, on a sent letter. */}
          {manage && row.sentDate && <ShareLinkControl what="this letter" path={publicPath} endpoint={`/api/letter/${row.fileId}/share`} sharedAt={row.sharedAt} onChanged={onChanged} asButtons />}
          {row.writes && (
            <a href={deskPath} className={ACTION} style={{ textDecoration: "none" }} data-letter-write>
              {row.sentDate ? LETTER_EDIT : LETTER_KEEP_WRITING}
            </a>
          )}
          {row.writes && draft && (
            <button type="button" className={ACTION} style={{ color: semanticColors.textDanger }} disabled={busy} onClick={onDelete} data-letter-delete>
              {LETTER_SHRED}
            </button>
          )}
        </div>
      )}
      {((row.writes && row.editedSinceSent) || row.sharedAt) && (
        <div className={sprinkles({ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: 2 })}>
          {row.writes && row.editedSinceSent && (
            <span className={textSize.xs} style={{ color: semanticColors.textSubtle }} data-letter-edited-since>
              edited since
            </span>
          )}
          {row.sharedAt && <Badge variant="neutral">Link on</Badge>}
        </div>
      )}
      {row.purpose && (
        <p className={textSize.sm} style={{ margin: 0, color: semanticColors.textSubtle }} data-letter-purpose>
          {row.purpose}
        </p>
      )}
      {manage && row.pdf && (
        <p className={textSize.xs} style={{ margin: 0, color: row.pdf.state === "failed" ? semanticColors.textDanger : semanticColors.textSubtle }} data-pdf-state={row.pdf.state}>
          {pdfLine(row.pdf)}
        </p>
      )}
    </div>
  );
  // A sent letter is a sealed envelope: who it is from, where it went,
  // what it is called and the day it was sent. A draft is a sheet lying
  // open, saying where it is going.
  return row.sentDate ? (
    <Envelope
      role={item ? "listitem" : undefined}
      data-letter={row.fileId}
      from={envelopeFromLine(row)}
      to={envelopeToLine(row)}
      title={row.title}
      href={href}
      sent={`Sent ${dayLabel(row.sentDate)}${row.sentCount > 1 ? ", updated" : ""}`}
      own={!!row.own}
      tilt={tilt}
      lapped={pile === null ? 0 : OVERLAP}
      style={inPile}
    >
      {under}
    </Envelope>
  ) : (
    <OpenSheet role={item ? "listitem" : undefined} data-letter={row.fileId} data-letter-draft title={row.title} href={href} to={envelopeToLine(row)} tilt={tilt} width={SHEET_WIDTH} style={inPile}>
      {under}
    </OpenSheet>
  );
}
