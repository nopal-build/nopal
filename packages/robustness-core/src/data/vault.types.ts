/**
 * Shared Vault types.
 *
 * This file has NO server-only imports so it is safe to import from both
 * route loaders (server) and React components (client).
 */

import type { VaultRootKey } from "./vaultRoots";
import type { VaultFolderTypeKey } from "./vaultFolderTypes";
import type { ProjectStatus } from "./project.types";

export type FileShareType = "view" | "workable" | "editable";

export type MdVersion = {
  content: string;
  date: string; // YYYY-MM-DD
};

export type FileRef = {
  id: { tb: string; id: string };
  _id: string;
  human_id: string;
  name: string;
  s3_url: string | null;
  s3_key: string | null;
  content: string | null;
  md_versions: MdVersion[];
  /** sha256 hex of the file's bytes — set on upload/replace; the basis for
   * sync change detection. Null on records that predate hashing. */
  content_hash?: string | null;
  /** Creation receipt, not an assertion about later replacements. */
  pdf_signing?: {
    signer_id: string;
    signed_at: string;
    source_id: string;
    source_hash: string;
    signed_hash: string;
    consent: string;
  };
  content_type: string;
  folder_id: string | null;
  size: number | null;
  /** Set when the file was uploaded from the Daily Log, or is itself a
   * Card's own markdown file living alongside a day's `readme.md` — see
   * the `vault` skill's Daily Log section. */
  source?: "daily_log" | "daily_log_card";
  /** YYYY-MM-DD log date — present when source is "daily_log" OR
   * "daily_log_card" (a Card belongs to exactly one day, same as the
   * day's own `readme.md`). */
  date?: string;
  /** Which project (a folder under the `projects` vault root) this Card
   * is for — only present when source === "daily_log_card". Stable even
   * if the project folder is later renamed; the CURRENT display name is
   * always resolved fresh from this id, never cached on the card itself. */
  project_folder_id?: string | null;
  /** A Card from someone whose group has no `feeds` (an Observer): it
   * feeds the project only with `taken_content`, the words a Guide last
   * took (`suggestions.server.ts`). */
  suggestion?: boolean;
  /** What a Guide last took from this Card, fed as written. */
  taken_content?: string | null;
  /** What a Guide last passed on. Later words wait again. */
  passed_content?: string | null;
  /** The Guide who last took or passed it. */
  decided_by?: string | null;
  created_at: string;
  updated_at: string;
  /** How the file is shared when accessed via a shared folder. Defaults to "view". */
  shared_type?: FileShareType;
  /** Whether this card is publicly accessible without authentication. */
  is_public?: boolean;
  /** ISO timestamp set when the file is archived; null/absent when not archived. */
  archived_at?: string | null;
  /** A letter's public link is on (`letters.server.ts`, its
   * only writer). The link is the file's own id, so off then on gives
   * the same URL. Not `is_public`: that opens the folder-browsing routes
   * too. */
  shared_at?: string | null;
  /** A letter's purpose line: the guide's one sentence of what the
   * letter is for, typed when the letter is started and written once by
   * the letters route (`letters.server.ts`). On the record, never in the
   * content, so the download, the PDF and the public page never carry
   * it; the same words go into the graph as a mark in the guide's name. */
  purpose?: string | null;
  /** A letter as it was sent (`letterSend.server.ts`, its only writer):
   * the client's copy, frozen at the click, the way a suggestion Card's
   * `taken_content` freezes what a Guide took. The draft (`content`)
   * keeps changing; nothing reaches the client until the guide sends
   * again, which replaces these. `sent_count` says whether the client is
   * reading an update. Null until the first send. */
  sent_content?: string | null;
  sent_content_hash?: string | null;
  /** The instant of the send. */
  sent_at?: string | null;
  /** The sender's own day (YYYY-MM-DD, `markDate`): what the letter says
   * it was sent and the day its words enter the graph. Kept apart from
   * `sent_at` the way a mark's `date` is, so no timezone shifts it. */
  sent_date?: string | null;
  sent_by_human_id?: string | null;
  sent_count?: number | null;
  /** The instant of the first send, written once and never moved by a
   * send again (the desk round, Austin 2026-11-30: a letter sent again
   * keeps its place in its stack). The desk orders by it; a letter sent
   * before it was kept is read by `sent_at`. */
  first_sent_at?: string | null;
  /** Who a sent letter is from, the house it came from and the house it
   * went to (`letterHouses.ts`; Austin, 2026-11-05: a letter is written
   * by a person and delivered to a house). `to_house` is written when
   * the letter is started, picked on the New letter form (the letters
   * route, `houseAtStart`); `sendLetter` writes the other two on the
   * first send, and none of the three changes after: whoever sends it
   * again and whatever becomes of that person's role. A letter sent
   * before 2026-11-05 has none and shows to everyone, as it did. They
   * decide who is shown the letter, so those are the only two writers
   * (the editor's save, Replace and copy all name their keys). */
  from_human_id?: string | null;
  from_house?: string | null;
  to_house?: string | null;
  /** A letter started by a Crafter or an Observer: its writer's alone to
   * change and to remove, as a Client's is (`isWritersAlone`). Written
   * once, when it is started. */
  writers_own?: boolean | null;
  /** A letter on a `project-n03` project: the camp its writer picked for
   * it, by the camp's folder id, or null for one about the whole project
   * (`letterCamp.server.ts`, the only writer after the start). Kept here
   * and not in the camp, so a letter never changes the route. A camp that
   * is gone reads as none. */
  letter_camp_id?: string | null;
};

/**
 * A daily-log file is read-only once the upload date is no longer today.
 * Safe to call on both client and server — no Node-only imports.
 *
 * The file's `date` field is the user's LOCAL date (YYYY-MM-DD), while
 * Date.toISOString() always returns UTC. Users behind UTC would have their
 * "today" entry look like yesterday in UTC, causing a spurious 403.
 * We therefore allow a 1-day buffer: anything within 1 UTC day of now is
 * considered unlocked, which safely covers every UTC±14 timezone offset.
 */
export function isFileRefLocked(file: FileRef): boolean {
  if (file.source !== "daily_log") return false;
  // Prefer the explicit date field; fall back to created_at for older records.
  const logDate = file.date ?? file.created_at.slice(0, 10);
  const utcNowMs = Date.now();
  const logMs = new Date(logDate + "T00:00:00Z").getTime();
  const diffDays = (utcNowMs - logMs) / (1000 * 60 * 60 * 24);
  // Locked only when the log date is more than 2 full UTC days in the past.
  // A UTC-12 user's "today" entry sits up to 1.5 UTC days behind midnight,
  // so 2 days covers every real-world timezone offset with a safe margin.
  return diffDays > 2;
}

/** Listing-only view of a FileRef — no markdown content or version history,
 * so folder/tree listings stay light. `has_s3` says whether bytes exist in S3
 * (i.e. the file is viewable/downloadable). */
export type FileRefListing = Pick<
  FileRef,
  | "id"
  | "_id"
  | "human_id"
  | "name"
  | "content_type"
  | "content_hash"
  | "folder_id"
  | "size"
  | "source"
  | "date"
  | "created_at"
  | "updated_at"
  | "archived_at"
> & { has_s3: boolean };

export type VaultFolder = {
  id: { tb: string; id: string };
  _id: string;
  human_id: string;
  name: string;
  parent_folder_id: string | null;
  /**
   * Human ids this folder is shared with — a plain array only; there is no
   * "everyone" option (removed in favor of PhyLog's Sharing Roles, see
   * `projectSharing.server.ts`). For a folder under `projects`, this is a
   * DERIVED CACHE of that project's own README.md `sharing` list, kept in
   * sync (and cascaded to every descendant) by `setProjectSharing` — never
   * write this directly for a project folder.
   */
  shared_with: string[];
  /**
   * Which Vault Root Folder subtree this folder belongs to (see vaultRoots.ts).
   * Set on the root containers themselves AND denormalized onto every
   * descendant folder so policy checks never walk the parent chain.
   * Null/absent only on legacy records that predate root folders.
   */
  vault_root_key?: VaultRootKey | null;
  /**
   * Which Vault Folder Type (see vaultFolderTypes.ts) this folder carries —
   * either because it IS one (`is_folder_type_root: true`, e.g. a project's
   * own "Skills" or "Syncs" folder, or a sync connector living inside a
   * "Syncs" folder) or because it INHERITS one from the nearest typed
   * ancestor. Denormalized onto every descendant (re-stamped on move, same
   * trick `vault_root_key` uses) so policy checks stay O(1). Null/absent
   * for an ordinary, untyped folder.
   */
  folder_type?: VaultFolderTypeKey | null;
  /** True only on the folder that itself DEFINES `folder_type` (not merely
   * inherits it from an ancestor) — the anchor a human picked when they hit
   * "New folder" and chose a type. Anchors are sticky across moves (their
   * own `folder_type` is never overwritten by a new parent's) and cannot be
   * moved at all (see the vault skill) to keep the create-time singleton/
   * context rules (one `skills` + one `syncs` per project/personal; sync
   * types only directly inside a `syncs` folder) honest over time. */
  is_folder_type_root?: boolean;
  /**
   * Which Organization (see `organizations.server.ts`) this folder belongs
   * to — only ever set on a project (a direct child of the `projects` root)
   * and denormalized onto every descendant, same trick `vault_root_key`/
   * `folder_type` use. A new project gets its owner's Organization
   * (`createVaultFolder`: Nopal, for someone added to none) — null/absent
   * only for a non-project folder (`personal`, `daily-logs`, and their
   * contents) or a legacy project folder not yet backfilled.
   */
  organization_id?: string | null;
  /** Whether THIS folder (and everything inside it, recursively — resolved
   * dynamically, not cascaded onto descendants) is published to a public,
   * unauthenticated URL. See resolvePublicRootFolder in vault.server.ts. */
  is_public?: boolean;
  /**
   * A project folder's current lifecycle status (Active/Completed/Trashed
   * — see the `vault` skill's Projects section). DENORMALIZED CACHE of
   * that project's own README.md `status` front matter, kept in sync by
   * `projectStatus.server.ts`'s `setProjectStatus` — never write this
   * directly. Null/absent (treat as "active") on every non-project folder
   * and on projects that predate this field. Not cascaded to descendants—
   * unlike `shared_with`, this isn't a view-access grant.
   */
  project_status?: ProjectStatus | null;
  /** ISO timestamp of the last `setProjectStatus` call — what the 30-day
   * trash-cleanup cron (`api.vault.trash-cleanup.tsx`) measures a
   * "trashed" project's age against. */
  project_status_at?: string | null;
  /** A project's `archived` flag (garden/3-growing/
   * guide-projects-phases.md) — DENORMALIZED CACHE of that project's own
   * README.md `archived` front matter, kept in sync by
   * `projectStatus.server.ts`'s `setProjectArchived` — never write this
   * directly. Null/absent means `false` (not yet archived, or predates
   * this field). Independent of `project_status`, which `setProjectArchived`
   * recomputes alongside it (see that function's own doc). */
  project_archived?: boolean | null;
  /**
   * Whether this `project-n02` root folder (a project OR a `personal`
   * space) runs GraphLog's nightly — see `graphLogSchedule.server.ts`.
   * On by default since 2026-10-01 (ADR-030): null/absent means on, once
   * the project has a graph; only an explicit `false` turns it off.
   * Toggled only by an Admin/Super, from the Vault UI's "More Actions"
   * menu — never cascaded to descendants.
   */
  graphlog_scheduled?: boolean | null;
  /** ISO timestamp of the last `setGraphLogScheduled` call. */
  graphlog_scheduled_at?: string | null;
  /** When an Admin/Super shared this project's Efforts page by link
   * (`newspaperShare.server.ts`, the only writer); null/absent means not
   * shared. Separate from `is_public` on purpose: the link shows the
   * Efforts page alone, never the folder's files. Not cascaded. */
  newspaper_shared_at?: string | null;
  /** When graph-project-view last rebuilt this project's Efforts page:
   * the "Printed" date on the page and what the weekly print cap counts
   * from (ADR-030). Absent on projects not printed since 2026-10-01;
   * `getEffortsPrintedAt` falls back to the run history. */
  efforts_printed_at?: string | null;
  created_at: string;
  updated_at: string;
};

/** A folder is a locked Vault Root container when it sits at the true root
 * with a root key. These cannot be renamed, deleted, or shared. */
export function isVaultRootFolder(folder: VaultFolder): boolean {
  return folder.parent_folder_id === null && !!folder.vault_root_key;
}

/** Whether a folder is shared with anyone. */
export function isFolderShared(folder: VaultFolder): boolean {
  return Array.isArray(folder.shared_with) && folder.shared_with.length > 0;
}

/**
 * Whether `humanId` is allowed to view (not necessarily manage) `folder` —
 * either because they own it, or because it (or an ancestor, since sharing
 * cascades `shared_with` onto every descendant at share-time) was shared
 * with them. Mirrors `canViewFileRef` in vault.server.ts.
 */
export function canViewFolder(humanId: string, folder: VaultFolder): boolean {
  // The creator reaches everything in their own project, whatever role
  // its list gives them: project caches don't hold creators, and nothing
  // rebuilt them when the list started to override the assumption
  // (ADR-023). To see a project as a client sees it, use a test client
  // account, not your own role.
  if (folder.human_id === humanId) return true;
  return Array.isArray(folder.shared_with) && folder.shared_with.includes(humanId);
}

