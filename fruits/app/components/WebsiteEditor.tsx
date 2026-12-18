// app/components/WebsiteEditor.tsx
// A website page's editor and its pieces (2026-12-16): lifted out of
// `routes/vault.tsx` so the standalone website editor
// (`routes/websites.$siteId.tsx`, opened from the Org page's Websites) can
// mount the very same editor the Vault does. What's here:
//
//  - `WebsitePageSplitEditor`: the page's Markdown/Preview editor, drawn
//    like the letter editor (brief, Add photos, word count, status bottom
//    right of the Preview).
//  - `WebsitePublishToggle`: the page's Draft/Published/Archived status.
//  - `SiteSettingsModal`: the site's nav and featured button
//    (`_site-settings.json`).
//
// Nothing here knows about the Vault's tree or URL; the caller hands in the
// header, the toolbar's right side and how a save is made.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { LetterBriefForPage } from "robustness-core/data/brief.server";
import type { WebsiteLinkItem, WebsitePublishStatus, WebsiteSettings } from "robustness-core/data/website.server";
import { Badge } from "stamps/Badge";
import { Select } from "stamps/Select";
import { textSize } from "stamps/typography.css";
import { semanticColors } from "stamps/tokens";
import { WebsitePageContent } from "stamps/WebsitePageContent";
import OxRenderer from "./OxRenderer";
import { LetterBrief, isLetterOnlyItsHeading } from "./LetterBrief";
import { PhotoPickerLoader } from "./LetterSplitEditor";
import { WEBSITE_PHOTO_WORDS, type ProjectPhoto } from "./ProjectPhotoPicker";
import { MarkdownSplitEditor } from "./MarkdownSplitEditor";
import { buildNopalDirectiveRegistry } from "../oxmarkdown/nopalDirectives";
import "../styles/vault.css";

// ─── Website publish toggle ─────────────────────────────────────────────
// The `publish` front-matter flag on a page inside a `website` project
// (see the `vault` skill's "website projects" section) — a small dropdown
// (Draft/Published/Archived) when `editable`, PUTting to the dedicated
// `/api/vault/website-pages/:fileId/publish` endpoint (a targeted
// front-matter rewrite, same idea as Project Status's own dedicated
// endpoint — see `withWebsitePublish`), or a plain read-only Badge
// otherwise. A real `<Select>` (`stamps/Select`), not a two-state
// click-to-flip Badge/button like before 2026-10-25 -- that only ever
// worked for a straight binary toggle, and stopped making sense the
// moment a third `"archived"` state existed to pick (see
// `website.server.ts`'s `WebsitePublishStatus`). `WEBSITE_PUBLISH_OPTIONS`
// is hand-kept here, NOT imported from `website.server.ts`'s own
// `WEBSITE_PUBLISH_STATUSES` -- that file's `.server` suffix means ANY
// value import (not just functions) gets stripped from the client bundle
// (see this file's own header comment); only `type`-only imports from it
// are safe in component code, which is exactly what `WebsitePublishStatus`
// below already is.
const WEBSITE_PUBLISH_OPTIONS: { value: WebsitePublishStatus; label: string }[] = [
  { value: "draft", label: "Draft" },
  { value: "published", label: "Published" },
  { value: "archived", label: "Archived" },
];

function publishBadgeVariant(publish: WebsitePublishStatus): "neutral" | "success" | "warning" {
  if (publish === "published") return "success";
  if (publish === "archived") return "warning";
  return "neutral";
}

function publishLabel(publish: WebsitePublishStatus): string {
  return publish === "published" ? "Published" : publish === "archived" ? "Archived" : "Draft";
}

export function WebsitePublishToggle({
  fileId,
  publish,
  editable,
  onToggled,
}: {
  fileId: string;
  publish: WebsitePublishStatus;
  editable: boolean;
  onToggled: (next: WebsitePublishStatus) => void;
}) {
  const [saving, setSaving] = useState(false);

  if (!editable) {
    return <Badge variant={publishBadgeVariant(publish)}>{publishLabel(publish)}</Badge>;
  }

  const handleChange = async (next: WebsitePublishStatus) => {
    setSaving(true);
    try {
      const res = await fetch(`/api/vault/website-pages/${fileId}/publish`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ publish: next }),
      });
      if (res.ok) onToggled(next);
      else {
        const data = await res.json().catch(() => null);
        window.alert(data?.error ?? `Request failed (${res.status})`);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Select
      label="Publish status"
      hideLabel
      size="small"
      name="publish"
      value={publish}
      disabled={saving}
      options={WEBSITE_PUBLISH_OPTIONS}
      onChange={(e) => handleChange(e.target.value as WebsitePublishStatus)}
    />
  );
}

// ─── Site settings (nav + footer) modal ────────────────────────────────

function LinkListEditor({
  label,
  items,
  onChange,
}: {
  label: string;
  items: WebsiteLinkItem[];
  onChange: (next: WebsiteLinkItem[]) => void;
}) {
  const update = (index: number, patch: Partial<WebsiteLinkItem>) => {
    onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };
  const remove = (index: number) => {
    onChange(items.filter((_, i) => i !== index));
  };
  const add = () => {
    onChange([...items, { label: "", to: "" }]);
  };

  return (
    <div style={{ marginBottom: "12px" }}>
      <div className="text-xs font-mono" style={{ color: "var(--text-subtle)", marginBottom: "4px" }}>
        {label}
      </div>
      {items.map((item, i) => (
        <div key={i} style={{ display: "flex", gap: "4px", marginBottom: "4px" }}>
          <input
            type="text"
            value={item.label}
            onChange={(e) => update(i, { label: e.target.value })}
            placeholder="Label"
            className="text-xs font-mono"
            style={{ flex: 1, minWidth: 0, padding: "4px 6px", background: "var(--bg-secondary)", border: "1px solid var(--border)", borderRadius: "4px", color: "var(--text)" }}
          />
          <input
            type="text"
            value={item.to}
            onChange={(e) => update(i, { to: e.target.value })}
            placeholder="/v2/page or https://..."
            className="text-xs font-mono"
            style={{ flex: 2, minWidth: 0, padding: "4px 6px", background: "var(--bg-secondary)", border: "1px solid var(--border)", borderRadius: "4px", color: "var(--text)" }}
          />
          <button
            type="button"
            onClick={() => remove(i)}
            className="btn-outline text-xs font-mono px-2 rounded"
          >
            ✕
          </button>
        </div>
      ))}
      <button type="button" onClick={add} className="btn-outline text-xs font-mono px-2 py-1 rounded">
        + Add link
      </button>
    </div>
  );
}

/** `WebsiteSettings.featuredButton` — an OPTIONAL single link, not a list
 * (`LinkListEditor`'s own +/✕ row management doesn't apply here). Typing
 * into either field creates the item on the fly (starts as `undefined`);
 * the ✕ button clears it back to `undefined` entirely rather than just
 * blanking the fields, so an author can cleanly opt back out of having a
 * featured button at all. See `WebsiteHeader.tsx` (`webapp`) for how this
 * renders — a standalone `stamps/button.css` `callout` pill alongside
 * (not replacing) the main navigation above. */
function FeaturedButtonEditor({
  item,
  onChange,
}: {
  item: WebsiteLinkItem | undefined;
  onChange: (next: WebsiteLinkItem | undefined) => void;
}) {
  return (
    <div style={{ marginBottom: "12px" }}>
      <div className="text-xs font-mono" style={{ color: "var(--text-subtle)", marginBottom: "4px" }}>
        Featured button (optional)
      </div>
      <div style={{ display: "flex", gap: "4px", marginBottom: "4px" }}>
        <input
          type="text"
          value={item?.label ?? ""}
          onChange={(e) => onChange({ label: e.target.value, to: item?.to ?? "" })}
          placeholder="Label (e.g. Meet the Guides)"
          className="text-xs font-mono"
          style={{ flex: 1, minWidth: 0, padding: "4px 6px", background: "var(--bg-secondary)", border: "1px solid var(--border)", borderRadius: "4px", color: "var(--text)" }}
        />
        <input
          type="text"
          value={item?.to ?? ""}
          onChange={(e) => onChange({ label: item?.label ?? "", to: e.target.value })}
          placeholder="/v2/page or https://..."
          className="text-xs font-mono"
          style={{ flex: 2, minWidth: 0, padding: "4px 6px", background: "var(--bg-secondary)", border: "1px solid var(--border)", borderRadius: "4px", color: "var(--text)" }}
        />
        {item && (
          <button
            type="button"
            onClick={() => onChange(undefined)}
            className="btn-outline text-xs font-mono px-2 rounded"
          >
            ✕
          </button>
        )}
      </div>
      <p className="text-xs font-mono" style={{ color: "var(--text-subtle)" }}>
        Shown as its own standout pill in the header, alongside the main navigation above (not instead of it) — a page listed in "Main navigation" can also be the featured button.
      </p>
    </div>
  );
}

export function SiteSettingsModal({
  folderId,
  onClose,
  apiJson,
}: {
  folderId: string;
  onClose: () => void;
  apiJson: (url: string, options?: RequestInit) => Promise<any>;
}) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<WebsiteSettings>({
    nav: [],
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const data = await apiJson(`/api/vault/website/${folderId}/settings`);
      if (cancelled || !data) return;
      setSettings(data.settings);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [folderId, apiJson]);

  const handleSave = async () => {
    setSaving(true);
    // A `featuredButton` left half-filled-in (e.g. a label typed then
    // deleted, `to` never touched) normalizes to fully absent here rather
    // than persisting `{ label: "", to: "" }` into the JSON file --
    // `getWebsiteSettings` would drop it right back out on the next read
    // anyway (`parseLinkItem` requires both fields), so this just keeps
    // the saved file itself clean.
    const featuredButton =
      settings.featuredButton?.label && settings.featuredButton?.to ? settings.featuredButton : undefined;
    const data = await apiJson(`/api/vault/website/${folderId}/settings`, {
      method: "PUT",
      body: JSON.stringify({ settings: { ...settings, featuredButton } }),
    });
    setSaving(false);
    if (data) onClose();
  };

  return (
    <div className="vault-modal-backdrop" onClick={onClose}>
      <div className="vault-modal" onClick={(e) => e.stopPropagation()}>
        <h3 className="vault-modal-title">Site settings</h3>
        <p className="text-xs font-mono" style={{ color: "var(--text-subtle)", marginTop: "-8px", marginBottom: "16px" }}>
          Configures the main nav for this site's public pages. For a
          footer, hand-write a shared file (e.g. <code>_footer.md</code>)
          and end each page's own body with{" "}
          <code>{'::include-ox{file="./_footer.md"}'}</code>.
        </p>

        {loading ? (
          <p className="text-xs font-mono" style={{ padding: "12px" }}>
            Loading…
          </p>
        ) : (
          <>
            <LinkListEditor
              label="Main navigation"
              items={settings.nav}
              onChange={(nav) => setSettings((prev) => ({ ...prev, nav }))}
            />
            <FeaturedButtonEditor
              item={settings.featuredButton}
              onChange={(featuredButton) =>
                setSettings((prev) => ({ ...prev, featuredButton }))
              }
            />
          </>
        )}

        <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end" }}>
          <button onClick={onClose} className="btn-outline text-xs font-mono px-3 py-1.5 rounded">
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={saving || loading}
            className="btn-purple text-xs font-mono px-3 py-1.5 rounded"
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}


// A page inside a `website` project (see the `vault` skill's "website
// projects" section) -- thin wrapper around `MarkdownSplitEditor` above,
// with a preview pane that renders through the same Nopal directive
// registry the published page does (`buildNopalDirectiveRegistry`) wrapped
// in `WebsitePageContent`, so it stays visually and functionally identical
// to the real published `/v2` page (`WebsitePageView`).
//
// Drawn like the letter editor (`LetterSplitEditor`, 2026-12-16: "it
// should visually look the same, just with a folder tree on the left"):
// the word count and "Add photos" under the Markdown (a drawer of the
// site's own pictures, `/api/vault/website/:folderId/photos`; a picture
// dropped or pasted uploads beside the page), the brief as a paper over
// the Preview with its button at the end of the toolbar
// (`websiteBrief.server.ts`), and the page's publish status bottom right
// of the Preview, where a letter's To and Send sit. One deliberate
// difference stays: an explicit Save, not autosave, since a published
// page's edits go live the moment they're saved.
export function WebsitePageSplitEditor({
  fileId,
  folderId,
  siteFolderId,
  brief,
  initialContent,
  editable,
  onSave,
  publish,
  onPublishToggled,
  headerLeft,
  toolbarRight,
  expandable,
  toolbarInto,
}: {
  /** See `MarkdownSplitEditor`'s `toolbarInto`. */
  toolbarInto?: HTMLElement | null;
  /** See `MarkdownSplitEditor`'s `expandable`: off where the page already
   * gives the editor the whole window (the standalone website editor). */
  expandable?: boolean;
  /** The site's own anchor folder: where "Add photos" looks. */
  siteFolderId: string;
  /** The page's brief, as the loader read it; null for no brief papers. */
  brief: LetterBriefForPage | null;
  fileId: string;
  /** The page's own containing folder -- `current.file.folder_id` at the
   * one real call site (`VaultV2Page`). Needed to resolve
   * `::include-ox{file="..."}` relative to THIS file, exactly like the
   * real public `/v2/*` renderer does (`loadWebsitePage.server.ts`'s own
   * `resolveWebsiteIncludes` call) -- see `resolveIncludes` below. */
  folderId: string | null;
  initialContent: string;
  editable: boolean;
  onSave: (fileId: string, content: string) => Promise<unknown>;
  publish: WebsitePublishStatus;
  onPublishToggled: () => void;
  headerLeft?: ReactNode;
  toolbarRight?: ReactNode;
}) {
  // Resolves `::include-ox{file="..."}` against whatever's CURRENTLY
  // typed in the Markdown pane (not just what's saved to disk) -- the
  // real public page's own loader (`loadWebsitePage.server.ts`) does the
  // equivalent resolution server-side against the SAVED body, which this
  // preview has no access to (it needs real vault/DB access `OxRenderer`
  // never has on its own, and the body being previewed may not even be
  // saved yet). Debounced (not re-fetched on every keystroke) -- a fresh
  // `AbortController` per call so a slow, now-stale request can never
  // clobber a newer one's result after the fact (a real race, not just a
  // defensive guess: typing quickly while the first request is still in
  // flight was confirmed to otherwise sometimes let it resolve LAST and
  // overwrite the correct result with a stale one).
  const [includes, setIncludes] = useState<Record<string, string>>({});
  const resolveAbortRef = useRef<AbortController | null>(null);
  const resolveIncludes = useMemo(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    return (body: string) => {
      if (!folderId) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(async () => {
        resolveAbortRef.current?.abort();
        const controller = new AbortController();
        resolveAbortRef.current = controller;
        try {
          const res = await fetch(`/api/vault/website/${folderId}/resolve-includes`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ body }),
            signal: controller.signal,
          });
          const data = await res.json().catch(() => null);
          if (res.ok && data) setIncludes(data.includes ?? {});
        } catch {
          // Aborted (a newer call superseded this one) or a network hiccup
          // -- either way, fail soft and just keep showing whatever
          // `includes` already resolved, same convention the directive's
          // own render-time fallback (nothing at all) already uses.
        }
      }, 400);
    };
  }, [folderId]);

  // The site's pictures, fetched the first time the photo drawer opens.
  const [photos, setPhotos] = useState<ProjectPhoto[] | null>(null);
  const [photosError, setPhotosError] = useState<string | null>(null);
  const loadPhotos = useCallback(async () => {
    try {
      const res = await fetch(`/api/vault/website/${siteFolderId}/photos`);
      const data = (await res.json().catch(() => null)) as { photos?: ProjectPhoto[]; error?: string } | null;
      if (!res.ok || !data?.photos) throw new Error(data?.error ?? "The website's pictures didn't load. Try again.");
      setPhotos(data.photos);
      setPhotosError(null);
    } catch (err) {
      setPhotosError(err instanceof Error ? err.message : "The website's pictures didn't load. Try again.");
    }
  }, [siteFolderId]);

  // A picture dropped, pasted or uploaded from the drawer: stored beside
  // the page, then a standard markdown image at the cursor.
  const insertPictures = useCallback(
    async (files: File[]): Promise<string[]> => {
      if (!folderId) throw new Error("This page has no folder to keep a picture in");
      const out: string[] = [];
      for (const file of files) {
        const form = new FormData();
        form.append("file", file);
        form.append("folderId", folderId);
        const res = await fetch("/api/vault/upload", { method: "POST", body: form });
        const data = (await res.json().catch(() => null)) as { fileRef?: { _id: string }; error?: string } | null;
        if (!res.ok || !data?.fileRef?._id) throw new Error(data?.error ?? `${file.name} didn't upload. Try again.`);
        out.push(`![${file.name.replace(/\.[^.]+$/, "")}](/api/vault/view/${data.fileRef._id})`);
      }
      // A new picture is one the drawer should show next time.
      setPhotos(null);
      return out;
    },
    [folderId],
  );

  // Where the brief's button goes: the end of the toolbar, as on a letter.
  const [briefSlot, setBriefSlot] = useState<HTMLSpanElement | null>(null);
  const showBrief = !!brief && editable;

  return (
    <MarkdownSplitEditor
      fileId={fileId}
      initialContent={initialContent}
      editable={editable}
      onSave={onSave}
      showScratchPadLink
      showLength
      expandable={expandable}
      toolbarInto={toolbarInto}
      // Save beside the Status, bottom right of the Preview (2026-12-16).
      saveInPreviewFooter
      headerLeft={headerLeft}
      toolbarRight={
        <>
          {toolbarRight}
          {showBrief && <span ref={setBriefSlot} style={{ display: "contents" }} data-website-brief-button />}
        </>
      }
      onBodyChange={resolveIncludes}
      previewPapers={
        showBrief ? (
          <LetterBrief
            key={`brief-${fileId}`}
            fileId={fileId}
            initial={brief}
            briefPath={`/api/vault/website-pages/${fileId}/brief`}
            noun="page"
            againAsk="Write the brief again? It reads what the Organization holds and the rest of the site, replaces this one, and each brief costs a model run."
            hasPurpose
            withTalk={false}
            openByDefault={isLetterOnlyItsHeading(initialContent)}
            slipsInto={briefSlot}
          />
        ) : undefined
      }
      photoDrawer={
        editable
          ? ({ insert, upload, body }) => (
              <PhotoPickerLoader photos={photos} error={photosError} load={loadPhotos} insert={insert} upload={upload} body={body} words={WEBSITE_PHOTO_WORDS} />
            )
          : undefined
      }
      onInsertFiles={insertPictures}
      // The page's status, bottom right of the Preview: where a letter's Send is.
      previewFooter={
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }} data-website-publish>
          <span className={textSize.sm} style={{ color: semanticColors.textSubtle }}>
            Status
          </span>
          <WebsitePublishToggle fileId={fileId} publish={publish} editable={editable} onToggled={onPublishToggled} />
        </span>
      }
      renderPreview={(body, previewScheme) => (
        <WebsitePageContent>
          <OxRenderer
            markdown={body}
            directives={buildNopalDirectiveRegistry({ includes, forcedScheme: previewScheme })}
            // So the editor can line the Markdown up with the page, as a letter's does.
            sourceAnchors
            className="ox-no-dots ox-no-heading-marks website-page-ox"
          />
        </WebsitePageContent>
      )}
    />
  );
}
