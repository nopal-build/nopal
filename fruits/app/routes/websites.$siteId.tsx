// app/routes/websites.$siteId.tsx
// The website editor (2026-12-16): one `website` project, outside the
// Vault. "The vault has too much built in structure": no roots, no
// breadcrumbs, no folder listings, no upload queue. Just the site's pages
// down the left and the page being written on the right, in the same
// editor the letter desk uses (`WebsitePageSplitEditor`: brief, Add
// photos, word count, status bottom right of the Preview). Opened from the
// Org page's Websites. URL: `/websites/:siteId?page=<fileId>`; no page
// opens the site's homepage (its root `README.md`).
//
// Who it opens for: anyone who can see the site (`canViewFolderOrgAware`,
// the Vault's own rule); writing takes the website content rule
// (`canActAsProjectOwner`), as everywhere else a website is written. The
// Vault still opens every file here for anything this page doesn't do
// (rename, move, delete, pictures), behind "Open in the Vault".
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { Link, redirect, useLoaderData, useNavigate, useRevalidator } from "react-router";
import { useCallback, useState } from "react";
import { getUser } from "../modules/auth/auth.server";
import { navFor } from "../data/nav.server";
import { canViewFileRef, canViewFolderOrgAware, getFileRefById, getFolderById, listFolderChildren, type VaultFolder } from "robustness-core/data/vault.server";
import { canActAsProjectOwner } from "robustness-core/data/projectSharing.server";
import { getLetterBriefForPage } from "robustness-core/data/brief.server";
import { parseWebsitePageMeta, type WebsitePublishStatus } from "robustness-core/data/website.server";
import { websiteForPage, websitePageTitle } from "robustness-core/data/websiteBrief.server";

import { CenterContent } from "stamps/CenterContent";

import { InputButtonFlow } from "stamps/InputButtonFlow";
import { Stack } from "stamps/Stack";
import { link } from "stamps/link.css";
import { sprinkles } from "stamps/sprinkles.css";
import { semanticColors } from "stamps/tokens";
import { textSize } from "stamps/typography.css";
import { AppLayout } from "../components/AppLayout";
import { SiteSettingsModal, WebsitePageSplitEditor } from "../components/WebsiteEditor";

import "../styles/website-editor.css";

/** How deep the page list looks. */
const MAX_DEPTH = 6;

/** One entry in the page list: a folder of pages, or a page. A page whose
 * name starts with `_` is the site's own plumbing (`_footer.md`), never a
 * page of its own; it's listed quietly, last. */
export type SitePageNode =
  | { kind: "folder"; id: string; name: string; children: SitePageNode[] }
  | { kind: "page"; id: string; name: string; title: string; publish: WebsitePublishStatus; plumbing: boolean; home: boolean };

export function websiteEditorPath(siteId: string, pageId?: string | null): string {
  const base = `/websites/${encodeURIComponent(siteId)}`;
  return pageId ? `${base}?page=${encodeURIComponent(pageId)}` : base;
}

export const meta: MetaFunction<typeof loader> = ({ data }) => [{ title: data ? `${data.site.name} · ${data.page?.title ?? "Website"}` : "Website" }];

async function sitePages(site: VaultFolder): Promise<SitePageNode[]> {
  const walk = async (folder: VaultFolder, depth: number): Promise<SitePageNode[]> => {
    const { folders, files } = await listFolderChildren(site.human_id, folder._id);
    const pages: SitePageNode[] = [];
    for (const f of files) {
      if (!f.name.toLowerCase().endsWith(".md") || f.archived_at) continue;
      const full = await getFileRefById(f._id);
      if (!full) continue;
      pages.push({
        kind: "page",
        id: f._id,
        name: f.name,
        title: websitePageTitle(full),
        publish: parseWebsitePageMeta(full.content ?? "").publish,
        plumbing: f.name.startsWith("_"),
        home: depth === 0 && f.name.toLowerCase() === "readme.md",
      });
    }
    // The folder's own page (its README) first, the site's plumbing last.
    const rank = (p: SitePageNode) => (p.kind === "page" && p.name.toLowerCase() === "readme.md" ? 0 : p.kind === "page" && p.plumbing ? 2 : 1);
    pages.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
    const subfolders: SitePageNode[] = [];
    if (depth < MAX_DEPTH) {
      for (const sub of folders) subfolders.push({ kind: "folder", id: sub._id, name: sub.name, children: await walk(sub, depth + 1) });
    }
    const plumbing = pages.filter((p) => p.kind === "page" && p.plumbing);
    return [...pages.filter((p) => !(p.kind === "page" && p.plumbing)), ...subfolders, ...plumbing];
  };
  return walk(site, 0);
}

function firstPage(nodes: SitePageNode[]): string | null {
  for (const n of nodes) {
    if (n.kind === "page" && !n.plumbing) return n.id;
    if (n.kind === "folder") {
      const inner = firstPage(n.children);
      if (inner) return inner;
    }
  }
  return null;
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  const user = await getUser(request);
  if (!user) return redirect("/login");
  const site = params.siteId ? await getFolderById(params.siteId) : null;
  if (!site || site.folder_type !== "website" || !site.is_folder_type_root || !(await canViewFolderOrgAware(user._id, site))) {
    throw new Response("Not found", { status: 404 });
  }

  const pages = await sitePages(site);
  const asked = new URL(request.url).searchParams.get("page");
  const home = pages.find((n) => n.kind === "page" && n.home)?.id ?? null;
  const pageId = asked ?? home ?? firstPage(pages);
  const file = pageId ? await getFileRefById(pageId) : null;
  // A page that isn't this site's (or isn't there) reads as not found.
  if (pageId && (!file || (await websiteForPage(file))?._id !== site._id || !(await canViewFileRef(user._id, file)))) {
    throw new Response("Not found", { status: 404 });
  }

  const canWriteSite = await canActAsProjectOwner(user._id, site.human_id, site._id);
  return {
    user,
    site: { id: site._id, name: site.name },
    pages,
    canWriteSite,
    page: file
      ? {
          id: file._id,
          folderId: file.folder_id ?? null,
          name: file.name,
          title: websitePageTitle(file),
          content: file.content ?? "",
          updatedAt: file.updated_at ?? null,
          publish: parseWebsitePageMeta(file.content ?? "").publish,
          editable: await canActAsProjectOwner(user._id, file.human_id, file.folder_id),
        }
      : null,
    brief: file ? await getLetterBriefForPage(file._id) : null,
    ...(await navFor(user._id)),
  };
}

// Words a person reads.
export const WEBSITE_EDITOR_BACK = "Org page";
export const WEBSITE_SAVE_FAILED = "That didn't save. Keep this page open and try again in a moment.";

export default function WebsiteEditorRoute() {
  const { site, pages, canWriteSite, page, brief } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const [problem, setProblem] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Where the editor draws its buttons: the title row's right.
  const [toolbarSlot, setToolbarSlot] = useState<HTMLDivElement | null>(null);

  const apiJson = useCallback(async (url: string, options: RequestInit = {}) => {
    const res = await fetch(url, { ...options, headers: { "Content-Type": "application/json", ...(options.headers ?? {}) } });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      setProblem((data as { error?: string } | null)?.error ?? `That didn't go through (${res.status}).`);
      return null;
    }
    setProblem(null);
    return data;
  }, []);

  // The page's own save: a content PATCH, as the Vault's is. No reload, so
  // the editor keeps its place; a failure says so on the page.
  const save = useCallback(
    async (fileId: string, content: string) => {
      try {
        const res = await fetch(`/api/vault/${fileId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content }) });
        if (!res.ok) {
          const data = (await res.json().catch(() => null)) as { error?: string } | null;
          setProblem(data?.error ?? WEBSITE_SAVE_FAILED);
          return null;
        }
        setProblem(null);
        return true;
      } catch {
        setProblem(WEBSITE_SAVE_FAILED);
        return null;
      }
    },
    [],
  );

  // A new page beside the one open (or at the site's root), opened at once.
  const createPage = async (name: string): Promise<boolean> => {
    const data = (await apiJson("/api/vault/files", { method: "POST", body: JSON.stringify({ name, folder_id: page?.folderId ?? site.id }) })) as { file?: { _id: string } } | null;
    if (!data?.file) return false;
    navigate(websiteEditorPath(site.id, data.file._id));
    return true;
  };

  return (
    <AppLayout>
      <CenterContent maxWidth="none" style={{ background: semanticColors.surfaceCard, minHeight: "100%", paddingTop: 24, paddingBottom: 24 }}>
        <Stack gap={4} data-website-editor={site.id}>
          {/* The page's title: where you are on the left, the editor's
              buttons on the right (drawn here by the editor,
              `toolbarInto`), with New page and the page list under it. */}
          <div className="website-editor-title-row">
            <Crumbs siteId={site.id} siteName={site.name} pageTitle={page?.title ?? null} />
            <div ref={setToolbarSlot} className="website-editor-toolbar-slot" data-website-toolbar />
          </div>
          {problem && (
            <p className={textSize.sm} style={{ margin: 0, color: semanticColors.textDanger }} role="alert" data-website-problem>
              {problem}
            </p>
          )}
          <div className="website-editor">
            <div className="website-editor-side">
              {/* Outside the scrolling list, so New page's focus ring and
                  its check and × are never clipped by it. */}
              <div className="website-editor-pages-head">
                {canWriteSite && <InputButtonFlow label="New page" variant="secondary" fieldLabel="Name" placeholder="..." confirmLabel="Create page" cancelPlacement="beside" onSubmit={createPage} />}
              </div>
              <nav className="website-editor-pages" aria-label={`${site.name} pages`}>
                <PageList nodes={pages} siteId={site.id} activeId={page?.id ?? null} />
                <a href={page ? `/vault?file=${encodeURIComponent(page.id)}&focus=${encodeURIComponent(site.id)}` : `/vault?folder=${encodeURIComponent(site.id)}&focus=${encodeURIComponent(site.id)}`} className={`${link} ${textSize.xs}`} data-website-vault>
                  Open in the Vault
                </a>
              </nav>
            </div>
            <div className="website-editor-main">
              {page ? (
                <WebsitePageSplitEditor
                  key={`${page.id}-${page.updatedAt}`}
                  fileId={page.id}
                  folderId={page.folderId}
                  siteFolderId={site.id}
                  brief={brief}
                  initialContent={page.content}
                  editable={page.editable}
                  onSave={save}
                  publish={page.publish}
                  onPublishToggled={() => revalidator.revalidate()}
                  expandable={false}
                  toolbarInto={toolbarSlot}
                  // Left of "The brief", at the end of the toolbar.
                  toolbarRight={
                    canWriteSite ? (
                      <button type="button" className="vault-toolbar-btn" onClick={() => setSettingsOpen(true)} data-website-settings>
                        Site settings
                      </button>
                    ) : undefined
                  }
                />
              ) : (
                <p className={textSize.sm} style={{ margin: 0, color: semanticColors.textSubtle }}>
                  This website has no pages yet.
                </p>
              )}
            </div>
          </div>
        </Stack>
      </CenterContent>
      {settingsOpen && <SiteSettingsModal folderId={site.id} onClose={() => setSettingsOpen(false)} apiJson={apiJson} />}
    </AppLayout>
  );
}

/** Where you are, as the page's title across the top (2026-12-16; it
 * replaced a row of its own for the way back, the site's name over the
 * page list, and the page's title in the editor's header):
 * `← Org page / nopal-web / Home`. The Org page is the way back; the
 * site's name opens its homepage. */
function Crumbs({ siteId, siteName, pageTitle }: { siteId: string; siteName: string; pageTitle: string | null }) {
  const sep = (
    <span aria-hidden="true" style={{ color: semanticColors.textSubtle }}>
      /
    </span>
  );
  return (
    <nav aria-label="Breadcrumb" className={`website-editor-crumbs ${textSize.lg}`} data-website-crumbs>
      <Link to="/org" className={link} data-website-back>
        ← {WEBSITE_EDITOR_BACK}
      </Link>
      {sep}
      {pageTitle ? (
        <Link to={websiteEditorPath(siteId)} className="website-editor-crumb" data-website-name>
          {siteName}
        </Link>
      ) : (
        <span className={sprinkles({ fontWeight: "semibold" })} aria-current="page" data-website-name>
          {siteName}
        </span>
      )}
      {pageTitle && (
        <>
          {sep}
          <span className={sprinkles({ fontWeight: "semibold" })} aria-current="page" data-website-page-title>
            {pageTitle}
          </span>
        </>
      )}
    </nav>
  );
}

/** Whether a folder holds the page being written, anywhere inside it. */
function holdsPage(nodes: SitePageNode[], id: string | null): boolean {
  return !!id && nodes.some((n) => (n.kind === "page" ? n.id === id : holdsPage(n.children, id)));
}

function countPages(nodes: SitePageNode[]): number {
  return nodes.reduce((sum, n) => sum + (n.kind === "page" ? 1 : countPages(n.children)), 0);
}

/** The site's pages down the left: each folder a heading that folds, open
 * when it holds the page being written; the open page lit, a draft marked. */
function PageList({ nodes, siteId, activeId, depth = 0 }: { nodes: SitePageNode[]; siteId: string; activeId: string | null; depth?: number }) {
  return (
    <ul className="website-editor-page-list" style={depth ? { paddingLeft: 12 } : undefined}>
      {nodes.map((node) =>
        node.kind === "folder" ? (
          <li key={node.id}>
            {/* Keyed on the open page, so moving into a folder opens it. */}
            <details key={activeId ?? ""} className="website-editor-folder-group" open={holdsPage(node.children, activeId)}>
              <summary className="website-editor-folder">
                {node.name} <span className="website-editor-folder-count">{countPages(node.children)}</span>
              </summary>
              <PageList nodes={node.children} siteId={siteId} activeId={activeId} depth={depth + 1} />
            </details>
          </li>
        ) : (
          <li key={node.id}>
            <Link
              to={websiteEditorPath(siteId, node.id)}
              className="website-editor-page"
              data-active={node.id === activeId ? "true" : undefined}
              data-plumbing={node.plumbing ? "true" : undefined}
              aria-current={node.id === activeId ? "page" : undefined}
              title={node.name}
            >
              <span className="website-editor-page-title">{node.home ? "Home" : node.title}</span>
              {node.publish !== "published" && <span className="website-editor-page-state">{node.publish === "archived" ? "archived" : "draft"}</span>}
            </Link>
          </li>
        ),
      )}
    </ul>
  );
}
