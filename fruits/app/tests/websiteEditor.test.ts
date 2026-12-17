/**
 * The website editor outside the Vault (2026-12-16): the Org page opens a
 * site at `/websites/:siteId`, which mounts the same page editor the Vault
 * does (`components/WebsiteEditor.tsx`), drawn like the letter editor.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { websitePageTitle } from "robustness-core/data/websiteBrief.server";
import { websitePathFor } from "../components/OrgWebsites";

const here = path.dirname(new URL(import.meta.url).pathname);
const app = (p: string) => readFileSync(path.join(here, "..", p), "utf8");

describe("the website editor", () => {
  it("names a page by its front matter's title, else its first heading, else its file name", () => {
    expect(websitePageTitle({ name: "about.md", content: "---\ntitle: Who We Are\n---\n# About\n" })).toBe("Who We Are");
    expect(websitePageTitle({ name: "contact.md", content: "# Contact\n\nWrite to us." })).toBe("Contact");
    expect(websitePageTitle({ name: "terrain.md", content: "" })).toBe("terrain");
  });

  it("opens from the Org page, outside the Vault, and says where you are in one breadcrumb back to it", () => {
    expect(websitePathFor("abc")).toBe("/websites/abc");
    expect(app("components/OrgWebsites.tsx")).not.toContain("/vault?");
    const route = app("routes/websites.$siteId.tsx");
    expect(route).toContain('export const WEBSITE_EDITOR_BACK = "Org page";');
    // The page's title, across the top, not inside the editor's header.
    expect(route).toContain("<Crumbs siteId={site.id} siteName={site.name} pageTitle={page?.title ?? null} />");
    expect(route).not.toContain("headerLeft={<Crumbs");
    // The editor's buttons on the title's line (`toolbarInto`), so the panes start higher.
    expect(route).toContain("toolbarInto={toolbarSlot}");
    expect(app("components/MarkdownSplitEditor.tsx")).toContain("createPortal(toolbar, toolbarInto)");
    // No Organization name on the page any more.
    expect(route).not.toContain("orgTitle");
  });

  it("is one editor in two places, with the letter editor's brief, Add photos and word count", () => {
    expect(app("routes/websites.$siteId.tsx")).toContain("<WebsitePageSplitEditor");
    expect(app("routes/vault.tsx")).toContain("<WebsitePageSplitEditor");
    expect(app("routes/vault.tsx")).not.toMatch(/function (WebsitePageSplitEditor|WebsitePublishToggle|SiteSettingsModal)\(/);
    const editor = app("components/WebsiteEditor.tsx");
    expect(editor).toContain("<LetterBrief");
    expect(editor).toContain("/api/vault/website-pages/${fileId}/brief");
    expect(editor).toContain("photoDrawer=");
    expect(editor).toContain("showLength");
  });
});
