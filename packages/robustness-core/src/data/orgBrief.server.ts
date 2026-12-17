/**
 * The brief for a letter written from an Organization (2026-12-14): what
 * the Organization already knows that one letter will need, read by its
 * writer before they write. A project's brief (`brief.server.ts`) is
 * written from that project's graph; an Organization has no graph, so
 * this one is written from what the Organization holds, gathered here:
 * its Guides and teams, its clients, its meeting schedulers, the letters
 * it has sent and received, and its projects (each one's people, status
 * and the opening of its Project View).
 *
 * Kept where a project's brief is kept (`letter_briefs`, one row per
 * letter, `writeLetterBriefRow`) and read by the same page
 * (`getLetterBriefForPage`), so the desk draws it the same way. Run by the
 * worker as a `brief` job whose folder is the Organization's Letters
 * folder (`packages/worker/worker.ts`).
 *
 * Who decides what. The model: the brief's words. Code: what it is handed
 * (`orgBriefContext`, capped so a large Organization still fits), the one
 * trigger (a Guide asking, when the letter starts or with "Write it
 * again"), where it is kept. A person: the purpose, the click, and
 * judging the brief. Its skill is code's for now (`ORG_BRIEF_SKILL`).
 */

import { AnthropicProvider, isGraphLogAgentConfigured } from "./anthropicProvider.server";
import { getLetterBriefRow, jobIsRunning, writeLetterBriefRow, writeWholeDocument, type BriefRunResult, type RequestBriefResult, type RunBriefOptions } from "./brief.server";
import { groupOf } from "./features";
import { classifyGraphLogError, recordGraphLogUsage } from "./graphLogMetrics.server";
import { enqueueGraphLogJob, GraphLogCancelledError, throwIfGraphLogCancelled } from "./graphLogQueue.server";
import { getHumansById } from "./humans.server";
import { houseLabel, housesOf, orgHouseKey, teamHouseKey } from "./letterHouses";
import { findOrgLettersFolder, houseNames, letterPlace, listOrganizationProjects, type LetterPlace } from "./letterHouses.server";
import { letterTitle, listLettersAddressedTo, listLettersInFolder, sentCopyOf } from "./letters.server";
import type { ToolDefinition } from "./llmProvider";
import { getOrganization, getOrganizationMembers, liveTeams } from "./organizations.server";
import { splitFrontmatter } from "./project.types";
import { getProjectSharing } from "./projectSharing.server";
import { getProjectStatus } from "./projectStatus.server";
import { schedulerSettings } from "./schedulerSlots";
import { getFileRefById, getReadmeFileForFolder } from "./vault.server";
import type { FileRef, VaultFolder } from "./vault.types";

/** How much of each thing the model is handed, so an Organization with
 * many projects and letters still fits one request. */
export const ORG_BRIEF_LIMITS = { letters: 20, letterChars: 1500, projects: 30, projectViewChars: 1200 } as const;

const ORG_BRIEF_MAX_OUTPUT_TOKENS = 16_000;

export const ORG_BRIEF_SKILL = `Write the brief a Guide reads before writing one letter on behalf of their Organization.

The brief is not the letter. It gathers what the Organization already knows that this letter will need, so the writer starts from what is true instead of from memory. Write it for the writer alone: plain, specific, in the third person, no greeting and no sign-off.

Use only what you are given below. Name where each fact comes from in passing (a project's name, a letter's title, a scheduler's name) so the writer can go and look. When something the letter will need isn't there, say so plainly rather than filling it in. Never invent a person, a date, a number or a decision.

Shape:

# What this letter is for
One short paragraph: the letter, who it goes to, and what it has to do, in the writer's terms.

# What the Organization already knows
The facts that bear on this letter, grouped as they naturally fall (by project, by person, by topic). Leave out what doesn't bear on it, however true.

# Who it is going to
Who is in the receiving house and what each has already been told or asked, from the letters.

# Open questions
What the letter may have to settle, or what the writer may want to find out before sending. A short list; none is fine.

---

# Reference
Anything useful to have to hand that doesn't belong above: the people with their roles, the schedulers with how they book, the projects with their status.`;

const ORG_BRIEF_TOOL: ToolDefinition = {
  name: "write_brief",
  description: "The whole brief, once, as a markdown document in the shape the instructions give.",
  inputSchema: { type: "object", properties: { markdown: { type: "string", description: "The brief as a markdown document." } }, required: ["markdown"] },
};

function clip(text: string, chars: number): string {
  const t = text.trim();
  return t.length > chars ? `${t.slice(0, chars).trimEnd()}…` : t;
}

/** Everything the brief is written from, as one block of plain text. */
export async function orgBriefContext(orgId: string, letter: FileRef): Promise<string> {
  const orgName = (await getOrganization(orgId))?.name ?? "the Organization";
  const names = await houseNames([letter.from_house, letter.to_house]);
  const lines: string[] = [];
  lines.push(`Organization: ${orgName}`);
  lines.push(`Today's date: ${new Date().toISOString().slice(0, 10)}`);
  lines.push("");
  lines.push("## The letter being written");
  lines.push(`Title: "${letterTitle(letter)}"`);
  lines.push(`From: ${houseLabel(letter.from_house, names) || orgName}`);
  lines.push(`To: ${houseLabel(letter.to_house, names) || "(not yet chosen)"}`);
  lines.push(`What it is for, in the writer's words: ${letter.purpose?.trim() || "(not given; write from the title)"}`);
  lines.push("");
  const ownFolder = (await letterPlace(letter))?.folder ?? null;
  lines.push(...(await orgHoldingsLines(orgId, { ownLettersFolder: ownFolder, skipLetterId: letter._id })));
  return lines.join("\n");
}

/**
 * What the Organization holds, as the lines a brief is written from: its
 * Guides and teams, its clients, its meeting schedulers, its projects,
 * and the letters it has sent and received. Shared by a letter's brief
 * (above) and a website page's (`websiteBrief.server.ts`, 2026-12-16).
 * `ownLettersFolder` is the Organization's Letters folder, when known
 * (found otherwise); `skipLetterId` leaves out the letter being written.
 */
export async function orgHoldingsLines(orgId: string, opts: { ownLettersFolder?: VaultFolder | null; skipLetterId?: string } = {}): Promise<string[]> {
  const org = await getOrganization(orgId);
  const members = await getOrganizationMembers(orgId);
  const teams = liveTeams(org);
  const schedulers = org?.schedulers ?? [];
  const projects = (await listOrganizationProjects(orgId)).slice(0, ORG_BRIEF_LIMITS.projects);
  const projectPeople = new Map<string, { human: string; role: string }[]>();
  for (const p of projects) projectPeople.set(p._id, await getProjectSharing(p));

  // The letters the Organization has: its own, and the ones sent to it or a team in it.
  const ownFolder = opts.ownLettersFolder === undefined ? await findOrgLettersFolder(orgId) : opts.ownLettersFolder;
  const own = ownFolder ? (await listLettersInFolder(ownFolder)).filter((r) => !!r.sentDate && r.fileId !== opts.skipLetterId) : [];
  const arrived = (await listLettersAddressedTo([orgHouseKey(orgId), ...teams.map((t) => teamHouseKey(orgId, t.id))])).map((a) => a.row);
  const letterRows = [...new Map([...own, ...arrived].map((r) => [r.fileId, r])).values()].sort((a, b) => (b.sentDate ?? "").localeCompare(a.sentDate ?? "")).slice(0, ORG_BRIEF_LIMITS.letters);

  const ids = new Set<string>([...members.map((m) => m.human_id), ...schedulers.flatMap((s) => s.humanIds), ...[...projectPeople.values()].flat().map((e) => e.human), ...letterRows.flatMap((r) => (r.houses ? [r.houses.fromHumanId] : []))]);
  const humans = new Map((await getHumansById([...ids])).map((h) => [h._id, h]));
  const nameOf = (id: string) => humans.get(id)?.name || humans.get(id)?.email || "someone no longer here";
  const names = await houseNames(letterRows.map((r) => r.houses?.toHouse ?? r.toHouse));

  const lines: string[] = [];
  lines.push("## Guides");
  for (const m of members.filter((m) => m.role === "Guide")) {
    const on = teams.filter((t) => t.humanIds.includes(m.human_id)).map((t) => t.name);
    lines.push(`- ${nameOf(m.human_id)}${on.length ? ` (teams: ${on.join(", ")})` : ""}`);
  }
  lines.push("");
  lines.push("## Teams");
  if (teams.length === 0) lines.push("(none)");
  for (const t of teams) lines.push(`- ${t.name}: ${t.humanIds.map(nameOf).join(", ") || "nobody yet"}`);
  lines.push("");
  lines.push("## Clients and other members of the Organization");
  const others = members.filter((m) => m.role !== "Guide");
  if (others.length === 0) lines.push("(none)");
  for (const m of others) lines.push(`- ${nameOf(m.human_id)}: ${m.role}`);
  lines.push("");
  lines.push("## Meeting schedulers");
  if (schedulers.length === 0) lines.push("(none)");
  for (const s of schedulers) {
    const set = schedulerSettings(s);
    lines.push(`- ${s.name}: ${s.humanIds.map(nameOf).join(", ") || "nobody yet"}; ${set.visibility}; ${set.location ? `held at ${set.location}; ` : ""}meetings of ${set.durations.join(", ") || "no"} minutes`);
  }
  lines.push("");
  lines.push(`## Projects (${projects.length})`);
  for (const p of projects) {
    const people = (projectPeople.get(p._id) ?? []).map((e) => `${nameOf(e.human)} (${groupOf(e.role) ?? e.role})`).join(", ");
    const readme = await getReadmeFileForFolder(p.human_id, p._id);
    const view = readme?.content ? clip(splitFrontmatter(readme.content).body, ORG_BRIEF_LIMITS.projectViewChars) : "";
    lines.push(`### ${p.name}`);
    lines.push(`Status: ${getProjectStatus(p)}. People: ${people || "(none listed)"}.`);
    if (view) lines.push(`Project View, opening:\n${view}`);
    lines.push("");
  }
  lines.push(`## Letters the Organization has sent and received (${letterRows.length}, newest first)`);
  if (letterRows.length === 0) lines.push("(none yet)");
  for (const r of letterRows) {
    const file = await getFileRefById(r.fileId);
    const sent = file ? sentCopyOf(file) : null;
    const houses = file ? housesOf(file) : null;
    lines.push(`### "${r.title}", sent ${r.sentDate}${houses ? `, from ${nameOf(houses.fromHumanId)} to ${houseLabel(houses.toHouse, names)}` : ""}`);
    if (sent) lines.push(clip(splitFrontmatter(sent.content).body, ORG_BRIEF_LIMITS.letterChars));
    lines.push("");
  }
  return lines;
}

/** The letter this brief is for, when it lives in this Organization's
 * Letters folder. */
async function orgLetterForBrief(folder: VaultFolder, letterFileId: string): Promise<{ ok: true; file: FileRef; place: Extract<LetterPlace, { kind: "org" }> } | { ok: false; error: string }> {
  const file = await getFileRefById(letterFileId);
  const place = file && !file.archived_at ? await letterPlace(file) : null;
  if (!file || place?.kind !== "org" || place.folder._id !== folder._id) return { ok: false, error: "That letter is not one of this Organization's" };
  return { ok: true, file, place };
}

/** Writes one Organization letter's brief and keeps it. */
export async function runOrgBrief(folder: VaultFolder, letterFileId: string, actingHumanId: string, opts: RunBriefOptions = {}): Promise<BriefRunResult> {
  const log = opts.log ?? (() => {});
  const started = Date.now();
  if (!opts.provider && !isGraphLogAgentConfigured()) return { ok: false, error: "GraphLog isn't configured (missing ANTHROPIC_API_KEY)" };
  const letter = await orgLetterForBrief(folder, letterFileId);
  if (!letter.ok) return letter;
  const title = letterTitle(letter.file);
  const context = await orgBriefContext(letter.place.orgId, letter.file);
  log(`brief: writing the Organization's brief for "${title}" (${context.length} characters of context).`);
  try {
    const result = await writeWholeDocument({
      provider: opts.provider ?? AnthropicProvider.forStage("brief"),
      system: [
        "You are writing the brief a Guide reads before writing one letter from their Organization, per the instructions below. You work only through the tool: write_brief, the whole brief in one call. Write nothing outside the tool call.",
        "",
        ORG_BRIEF_SKILL,
        "",
        "---",
        "",
        "Everything the Organization holds that you may write from:",
        "",
        context,
      ].join("\n"),
      firstMessage: `Write the brief for the letter "${title}", whole, in one write_brief call.`,
      tool: ORG_BRIEF_TOOL,
      notes: () => ({ hard: [], soft: [] }),
      what: "brief",
      maxTokens: ORG_BRIEF_MAX_OUTPUT_TOKENS,
      log,
      checkCancelled: () => throwIfGraphLogCancelled(folder._id),
    });
    await recordGraphLogUsage({
      runId: opts.runId,
      humanId: actingHumanId,
      projectFolderId: folder._id,
      stage: "brief",
      kind: "brief",
      model: result.model ?? undefined,
      usage: result.usage,
      durationMs: Date.now() - started,
      outcome: result.incomplete.length > 0 ? "error" : "success",
      errorKind: result.incomplete.length > 0 ? "incomplete" : undefined,
    });
    await writeLetterBriefRow(letterFileId, {
      letter_file_id: letterFileId,
      project_folder_id: folder._id,
      content: result.markdown ?? "",
      written_at: new Date().toISOString(),
      by_human_id: actingHumanId,
      run_id: opts.runId ?? null,
      model: result.model,
      incomplete: result.incomplete,
      bounced: [],
      unmatched: [],
      pending_job_id: null,
    });
    log(`brief: "${title}": ${result.turns} turn(s)${result.incomplete.length ? `; not finished: ${result.incomplete.join("; ")}` : ""}.`);
    return { ok: true, sections: [], bounced: [], unmatched: [], incomplete: result.incomplete };
  } catch (err) {
    if (err instanceof GraphLogCancelledError) throw err;
    await recordGraphLogUsage({ runId: opts.runId, humanId: actingHumanId, projectFolderId: folder._id, stage: "brief", kind: "brief", durationMs: Date.now() - started, outcome: "error", errorKind: classifyGraphLogError(err) });
    throw err;
  }
}

/** Asks the worker for an Organization letter's brief. A purpose isn't
 * required: without one the brief is written from the title. The route
 * has already asked who may write the letter. */
export async function requestOrgBrief(place: Extract<LetterPlace, { kind: "org" }>, letter: FileRef, actingHumanId: string): Promise<RequestBriefResult> {
  const row = await getLetterBriefRow(letter._id);
  if (await jobIsRunning(row?.pending_job_id)) return { ok: false, status: 409, error: "The brief is being written. Give it a few minutes." };
  const jobId = await enqueueGraphLogJob("brief", { actingHumanId, projectFolderId: place.folder._id, fileId: letter._id });
  await writeLetterBriefRow(letter._id, { letter_file_id: letter._id, project_folder_id: place.folder._id, pending_job_id: jobId });
  return { ok: true, jobId };
}

/** Whether a `brief` job's folder is an Organization's Letters folder
 * (the worker's switch between the two briefs). */
export function isOrgLettersFolder(folder: Pick<VaultFolder, "vault_root_key">): boolean {
  return folder.vault_root_key === "org";
}
