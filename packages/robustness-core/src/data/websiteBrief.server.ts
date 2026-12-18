/**
 * The brief for one page of a `website` project (2026-12-16): what the
 * Organization already knows that this page will need, read by its writer
 * before (or while) they write, the way a letter's brief is (an
 * Organization letter's, `orgBrief.server.ts`, is the nearest: a website
 * has no graph either).
 *
 * Written from what the Organization holds (`orgHoldingsLines`: its
 * Guides and teams, clients, schedulers, projects and letters), the rest
 * of the site (every published page's title and address, from the
 * sitemap walk, so the page doesn't repeat what's already said and can
 * point at it), and the page itself as it stands.
 *
 * Kept where a letter's brief is kept (`letter_briefs`, one row per file,
 * keyed by the page's file id, with the site's folder in
 * `project_folder_id`) and read by the same reader (`getLetterBriefForPage`),
 * so the editor draws it with the same component (`LetterBrief`). Run by
 * the worker as a `brief` job whose folder is the site's own anchor
 * (`packages/worker/worker.ts`).
 *
 * Who decides what. The model: the brief's words. Code: what it is handed,
 * the one trigger (a person with write access asking), where it is kept.
 * A person: the click, and judging the brief.
 */

import { AnthropicProvider, isGraphLogAgentConfigured } from "./anthropicProvider.server";
import { getLetterBriefRow, jobIsRunning, writeLetterBriefRow, writeWholeDocument, type BriefRunResult, type RequestBriefResult, type RunBriefOptions } from "./brief.server";
import { classifyGraphLogError, recordGraphLogUsage } from "./graphLogMetrics.server";
import { enqueueGraphLogJob, GraphLogCancelledError, throwIfGraphLogCancelled } from "./graphLogQueue.server";
import type { ToolDefinition } from "./llmProvider";
import { orgHoldingsLines } from "./orgBrief.server";
import { getOrganization, NOPAL_ORGANIZATION_ID } from "./organizations.server";
import { splitFrontmatter } from "./project.types";
import { getFileRefById, getFolderAncestry } from "./vault.server";
import type { FileRef, VaultFolder } from "./vault.types";
import { findWebsiteAnchor, listWebsiteSitemapEntries, parseWebsitePageMeta } from "./website.server";

/** How much of the page and the site the model is handed. */
export const WEBSITE_BRIEF_LIMITS = { pageChars: 8000, sitePages: 80 } as const;

const WEBSITE_BRIEF_MAX_OUTPUT_TOKENS = 16_000;

export const WEBSITE_BRIEF_SKILL = `Write the brief a Guide reads before writing or revising one page of their Organization's public website.

The brief is not the page. It gathers what the Organization already knows that this page will need, so the writer starts from what is true instead of from memory. Write it for the writer alone: plain, specific, in the third person, no greeting and no sign-off.

Use only what you are given below. Name where each fact comes from in passing (a project's name, a letter's title, another page's address) so the writer can go and look. When something the page will need isn't there, say so plainly rather than filling it in. Never invent a person, a date, a number, a price or a claim. This page is public: anything about a client or a project that reads as private should be flagged, not suggested.

Shape:

# What this page is for
One short paragraph: the page, who reads it, and what it has to do for them, judged from its title, its address and what it says so far.

# What the Organization already knows
The facts that bear on this page, grouped as they naturally fall (by project, by person, by topic). Leave out what doesn't bear on it, however true.

# What the rest of the site already says
The other pages this one sits beside: what to link to instead of repeating, and where this page would overlap or disagree with one.

# Open questions
What the writer may want to settle or find out before publishing. A short list; none is fine.

---

# Reference
Anything useful to have to hand that doesn't belong above: the people with their roles, the projects with their status, the site's pages with their addresses.`;

const WEBSITE_BRIEF_TOOL: ToolDefinition = {
  name: "write_brief",
  description: "The whole brief, once, as a markdown document in the shape the instructions give.",
  inputSchema: { type: "object", properties: { markdown: { type: "string", description: "The brief as a markdown document." } }, required: ["markdown"] },
};

function clip(text: string, chars: number): string {
  const t = text.trim();
  return t.length > chars ? `${t.slice(0, chars).trimEnd()}…` : t;
}

/** The site a page belongs to: its `website` anchor, or null for a file
 * that isn't a page of one (not markdown, or not under a website). */
export async function websiteForPage(file: Pick<FileRef, "folder_id" | "name">): Promise<VaultFolder | null> {
  if (!file.folder_id || !file.name.toLowerCase().endsWith(".md")) return null;
  return findWebsiteAnchor(await getFolderAncestry(file.folder_id));
}

/** The page's title as a reader sees it: its front matter's, else its
 * first heading, else its file name. */
export function websitePageTitle(file: Pick<FileRef, "name" | "content">): string {
  const content = file.content ?? "";
  const meta = parseWebsitePageMeta(content);
  if (meta.title?.trim()) return meta.title.trim();
  const heading = splitFrontmatter(content).body.match(/^#\s+(.+)$/m)?.[1]?.trim();
  return heading || file.name.replace(/\.md$/i, "");
}

/** Everything the brief is written from, as one block of plain text. */
export async function websiteBriefContext(site: VaultFolder, page: FileRef): Promise<string> {
  const orgId = site.organization_id || NOPAL_ORGANIZATION_ID;
  const orgName = (await getOrganization(orgId))?.name ?? "the Organization";
  const meta = parseWebsitePageMeta(page.content ?? "");
  const body = splitFrontmatter(page.content ?? "").body;
  const pages = (await listWebsiteSitemapEntries(site)).slice(0, WEBSITE_BRIEF_LIMITS.sitePages);

  const lines: string[] = [];
  lines.push(`Organization: ${orgName}`);
  lines.push(`Website: ${site.name}`);
  lines.push(`Today's date: ${new Date().toISOString().slice(0, 10)}`);
  lines.push("");
  lines.push("## The page being written");
  lines.push(`Title: "${websitePageTitle(page)}"`);
  lines.push(`File: ${page.name}`);
  if (meta.description) lines.push(`Description: ${meta.description}`);
  lines.push(`Published: ${meta.publish}`);
  lines.push("What it says so far:");
  lines.push(body.trim() ? clip(body, WEBSITE_BRIEF_LIMITS.pageChars) : "(nothing yet)");
  lines.push("");
  lines.push(`## The site's published pages (${pages.length})`);
  if (pages.length === 0) lines.push("(none yet)");
  for (const p of pages) lines.push(`- ${p.title}: ${p.path}${p.section ? ` (${p.section})` : ""}`);
  lines.push("");
  lines.push(...(await orgHoldingsLines(orgId)));
  return lines.join("\n");
}

/** The page this brief is for, when it is one of this site's. */
async function pageForBrief(site: VaultFolder, fileId: string): Promise<{ ok: true; file: FileRef } | { ok: false; error: string }> {
  const file = await getFileRefById(fileId);
  const anchor = file && !file.archived_at ? await websiteForPage(file) : null;
  if (!file || !anchor || anchor._id !== site._id) return { ok: false, error: "That page is not one of this website's" };
  return { ok: true, file };
}

/** Writes one website page's brief and keeps it. */
export async function runWebsitePageBrief(site: VaultFolder, fileId: string, actingHumanId: string, opts: RunBriefOptions = {}): Promise<BriefRunResult> {
  const log = opts.log ?? (() => {});
  const started = Date.now();
  if (!opts.provider && !isGraphLogAgentConfigured()) return { ok: false, error: "GraphLog isn't configured (missing ANTHROPIC_API_KEY)" };
  const page = await pageForBrief(site, fileId);
  if (!page.ok) return page;
  const title = websitePageTitle(page.file);
  const context = await websiteBriefContext(site, page.file);
  log(`brief: writing the brief for the page "${title}" (${context.length} characters of context).`);
  try {
    const result = await writeWholeDocument({
      provider: opts.provider ?? AnthropicProvider.forStage("brief"),
      system: [
        "You are writing the brief a Guide reads before writing one page of their Organization's website, per the instructions below. You work only through the tool: write_brief, the whole brief in one call. Write nothing outside the tool call.",
        "",
        WEBSITE_BRIEF_SKILL,
        "",
        "---",
        "",
        "Everything you may write from:",
        "",
        context,
      ].join("\n"),
      firstMessage: `Write the brief for the page "${title}", whole, in one write_brief call.`,
      tool: WEBSITE_BRIEF_TOOL,
      notes: () => ({ hard: [], soft: [] }),
      what: "brief",
      maxTokens: WEBSITE_BRIEF_MAX_OUTPUT_TOKENS,
      log,
      checkCancelled: () => throwIfGraphLogCancelled(site._id),
    });
    await recordGraphLogUsage({
      runId: opts.runId,
      humanId: actingHumanId,
      projectFolderId: site._id,
      stage: "brief",
      kind: "brief",
      model: result.model ?? undefined,
      usage: result.usage,
      durationMs: Date.now() - started,
      outcome: result.incomplete.length > 0 ? "error" : "success",
      errorKind: result.incomplete.length > 0 ? "incomplete" : undefined,
    });
    await writeLetterBriefRow(fileId, {
      letter_file_id: fileId,
      project_folder_id: site._id,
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
    log(`brief: page "${title}": ${result.turns} turn(s)${result.incomplete.length ? `; not finished: ${result.incomplete.join("; ")}` : ""}.`);
    return { ok: true, sections: [], bounced: [], unmatched: [], incomplete: result.incomplete };
  } catch (err) {
    if (err instanceof GraphLogCancelledError) throw err;
    await recordGraphLogUsage({ runId: opts.runId, humanId: actingHumanId, projectFolderId: site._id, stage: "brief", kind: "brief", durationMs: Date.now() - started, outcome: "error", errorKind: classifyGraphLogError(err) });
    throw err;
  }
}

/** Asks the worker for a website page's brief. The route has already
 * asked who may write the page. */
export async function requestWebsitePageBrief(site: VaultFolder, page: FileRef, actingHumanId: string): Promise<RequestBriefResult> {
  const row = await getLetterBriefRow(page._id);
  if (await jobIsRunning(row?.pending_job_id)) return { ok: false, status: 409, error: "The brief is being written. Give it a few minutes." };
  const jobId = await enqueueGraphLogJob("brief", { actingHumanId, projectFolderId: site._id, fileId: page._id });
  await writeLetterBriefRow(page._id, { letter_file_id: page._id, project_folder_id: site._id, pending_job_id: jobId });
  return { ok: true, jobId };
}
