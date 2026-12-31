/**
 * OxRenderer — rendering of an OxMarkdown document, static by default.
 *
 * Walks the real mdast tree from `oxmarkdown/document.ts` directly (no
 * regex placeholders, no per-paragraph independent parses — see the
 * `oxmarkdown` skill's "Build plan" step 1).
 *
 * Pass `interactive` (see `oxmarkdown/interactive.ts`) to turn on
 * Interacting-mode affordances — task checkboxes and directives become
 * real interactables (selectable, actionable) instead of plain markup.
 * `OxEditor` is the stateful wrapper that owns selection/mutation and
 * supplies this; nothing here changes when `interactive` is omitted, which
 * is what every step-1 caller (including this file's own callers so far)
 * still does.
 *
 * Visual output is intentionally NOT a port of `.nopal-content` — see
 * `styles/oxmarkdown.css` for the themable `.ox-content` system this uses
 * instead, modeled off the same design language.
 */

import { cloneElement, createContext, Fragment, isValidElement, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactElement, ReactNode } from "react";
import type { Definition, RootContent } from "mdast";
import {
  parseOxDocument,
  buildSwatchStyleSheet,
  collectSwatchRegistry,
  countBlankLines,
  directiveAttrs,
  isDirectiveNode,
  parseRefAttrs,
  refFileId,
  resolveSwatchRole,
  splitSentences,
  parseVideoOrientation,
  parseYouTubeId,
  youTubeEmbedUrl,
  youTubeThumbnailUrl,
  type OxDocument,
  type DirectiveNode,
  type SwatchRegistry,
  type SwatchRole,
} from "oxmarkdown-core";
import type { DirectiveRegistry } from "../oxmarkdown/directiveRegistry";
import { themeToStyle, type OxTheme } from "../oxmarkdown/theme";
import type { OxInteractive } from "../oxmarkdown/interactive";
import OxPopover from "../oxmarkdown/OxPopover";
import type { CardResolver, GalleryFolderResolver } from "oxmarkdown-core";
import type { UploadFileFn } from "../oxmarkdown/fileDirective";
import { posterUrl, renditionUrl } from "../oxmarkdown/mediaUrls";
import { fileKindIcon } from "./FileKindIcon";
import { MarkMargin } from "../oxmarkdown/MarkMargin";
import { useLoadFailed } from "../oxmarkdown/useLoadFailed";
import { OxEditorContext } from "../oxmarkdown/OxEditorContext";
import {
  buildAnnotationCtx,
  LogReader,
  MarkableUnit,
  MarkNotes,
  type AnnotationCtx,
  type OxAnnotations,
} from "../oxmarkdown/marks";
import { CircleButton } from "stamps/CircleButton";
import { link } from "stamps/link.css";
import { surfaceBase } from "stamps/surface.css";
import "../styles/oxmarkdown.css";

export interface OxRendererProps {
  markdown: string;
  /** Renderers for `::name{...}` / `:::name{...}` / `:name{...}` directives
   * — see `oxmarkdown/directiveRegistry.ts`. Unregistered names render a
   * visible "unknown directive" marker rather than vanishing. */
  directives?: DirectiveRegistry;
  /** Override specific theme tokens (a font, an accent color, ...) without
   * touching `oxmarkdown.css` — see `oxmarkdown/theme.ts`. */
  theme?: OxTheme;
  /** Turns on Interacting-mode rendering for checkboxes/directives — see
   * `oxmarkdown/interactive.ts`. Supplied by `OxEditor`. */
  interactive?: OxInteractive;
  /** Resolves a `::card{file="..."}` directive's `file` attribute to real
   * project/content data — see `oxmarkdown/cardDirective.ts`. Supplied by
   * `OxEditor`. */
  resolveCard?: CardResolver;
  /** Resolves a `::gallery{folder="..."}` LEAF directive's `folder`
   * attribute to that folder's images — see
   * `oxmarkdown-core/galleryDirective.ts`. Omit entirely for a page with
   * no vault-backed folder resolution at all (e.g. the styles/demo page);
   * the directive then renders nothing rather than an empty box. */
  resolveGalleryFolder?: GalleryFolderResolver;
  /** Turns on the pen: every markable thought (see
   * `oxmarkdown-core/src/markUnits.ts`) can be marked, and its marks show
   * in the margin. See `oxmarkdown/marks.tsx`. Omitted, nothing about the
   * output changes. */
  annotations?: OxAnnotations;
  /** The id each `::file{...}` is loaded by, keyed by the id the markdown
   * names (`servedFileIds`, `projectView.server.ts`): for a page that
   * shows someone else's Card, whose files a reader opens by the
   * project's copy, not the writer's original. A file with no entry is
   * drawn without its picture. The markdown is untouched. Omitted, every
   * file loads by the id it names. */
  servedFileIds?: Record<string, string>;
  /** Where a `::video{fileId="..."}` directive's own `<video src>` points,
   * given its fileId — defaults to the ordinary, login-only
   * `/api/vault/view/<id>` (`VideoDirectiveStatic`'s own prior hardcoded
   * behavior, unchanged for every caller that omits this). A public page
   * (a sent letter, `public.letter.$fileId.tsx`; the shared Efforts page,
   * `newspaper.$folderId.tsx`) passes its own no-session file route instead
   * — the server side of that route must independently allow the id too
   * (`letterFileIds`/`sharedFileIds`, both via `publicBody.ts`'s
   * `videoFileIds`), since this prop only changes what the browser asks
   * for, never what the server actually serves. */
  videoViewUrl?: (fileId: string) => string;
  /** Marks each block with the line of the markdown it came from
   * (`data-source-line`, 1-based), so a split editor can line its source
   * up with what is drawn (`components/sourceScrollLink.ts`). A block
   * that is a plain element carries the attribute itself; one drawn by a
   * component gets an empty, zero-height marker before it. Omitted,
   * nothing about the output changes. */
  sourceAnchors?: boolean;
  className?: string;
}

export default function OxRenderer({
  markdown,
  directives,
  theme,
  interactive,
  resolveCard,
  resolveGalleryFolder,
  annotations,
  servedFileIds,
  videoViewUrl,
  sourceAnchors,
  className,
}: OxRendererProps) {
  const doc = useMemo(() => parseOxDocument(markdown), [markdown]);
  const style = theme ? (themeToStyle(theme) as CSSProperties) : undefined;

  // `::swatch{...}`/`::palette{...}` (`oxmarkdown-core/src/swatchDirective.ts`
  // — see the "Oxmarkdown Colors" garden seed, Effort 2) — collected once
  // per render, same `useMemo`-on-`doc` pattern `collectDefinitions`/
  // `collectAmbiguousRefFirstNames` already use inside `OxTreeRenderer`
  // below. Owned HERE, not inside `OxTreeRenderer`, specifically so the
  // generated `<style>` tag can be scoped to a selector unique to THIS
  // `OxRenderer` instance's own real `.ox-content` element — a React
  // `useId()`-derived class, sanitized to plain `[a-zA-Z0-9]` (React's own
  // ids contain `:`, which needs escaping to use directly as a CSS class
  // selector, so it's simpler to just strip it). This matters because a
  // real page can mount more than one independent OxMarkdown document at
  // once (a Daily Log's Cards are each their own nested `OxRenderer`) — a
  // shared/reused selector would let one document's own swatch silently
  // clobber another's (see `buildSwatchStyleSheet`'s own comment for the
  // full reasoning). `OxEditor`'s Interacting-mode surface calls
  // `OxTreeRenderer` directly, bypassing this component entirely, so it
  // does NOT get swatch resolution yet — a deliberate Effort 2 scope limit
  // (no website-scoped consuming directive renders there today; see the
  // garden seed).
  const swatchScopeId = useId();
  const swatchScopeClassName = `ox-swatch-scope-${swatchScopeId.replace(/[^a-zA-Z0-9]/g, "")}`;
  const swatchRegistry = useMemo(() => collectSwatchRegistry(doc), [doc]);
  const swatchStyleSheet = useMemo(
    () => buildSwatchStyleSheet(swatchRegistry, `.${swatchScopeClassName}`),
    [swatchRegistry, swatchScopeClassName],
  );

  return (
    // `WebsiteFormProvider` -- see its own comment above -- wraps the
    // WHOLE tree so any `:::box{form-id=...}`/`::button{form-id=...}`
    // rendered anywhere inside (not just website-scoped pages; harmless
    // no-op for every other directive, which never reads this context)
    // shares ONE store scoped to this single `OxRenderer` instance.
    <WebsiteFormProvider>
      <div
        className={`ox-content ox-tokens ${swatchScopeClassName}${annotations ? " ox-annotated" : ""}${className ? ` ${className}` : ""}`}
        style={style}
      >
        {swatchStyleSheet && <style dangerouslySetInnerHTML={{ __html: swatchStyleSheet }} />}
        <div className="ox-dot-grid">
          <OxTreeRenderer
            doc={doc}
            directives={directives}
            interactive={interactive}
            resolveCard={resolveCard}
            resolveGalleryFolder={resolveGalleryFolder}
            annotations={annotations}
            servedFileIds={servedFileIds}
            videoViewUrl={videoViewUrl}
            swatchRegistry={swatchRegistry}
            sourceAnchors={sourceAnchors}
          />
        </div>
        {annotations && <MarkMargin annotations={annotations} />}
      </div>
    </WebsiteFormProvider>
  );
}

/** Ambient directive registry for content rendered OUTSIDE `OxTreeRenderer`'s
 * own render pass — specifically, `OxEditor`'s Editing-mode decorator nodes
 * (`oxmarkdown/editingNodes.tsx`), which render through Lexical's own tree,
 * not this file's `renderNodes` walk. Provided once by whichever surface
 * owns the registry; consumed by anything that needs it without a prop
 * threaded through Lexical's node model (which only holds plain data, not
 * arbitrary React props). */
export const DirectiveRegistryContext = createContext<DirectiveRegistry | undefined>(undefined);

/** Same idea as `DirectiveRegistryContext`, for `::card{...}`'s
 * `resolveCard` lookup — `OxEditor`'s Editing-mode decorator nodes
 * (`oxmarkdown/editingNodes.tsx`) need to reach it without a prop threaded
 * through Lexical's node model (which only holds plain data). */
export const CardResolverContext = createContext<CardResolver | undefined>(undefined);

/** Same idea again, for a `::card{...}` directive's nested editor to reach
 * the OUTER editor's own `onUploadFile` — a Card allows file attachments
 * (unlike a `::file{...}` caption, which deliberately doesn't), and
 * uploads should land in the exact same place the outer document's OWN
 * attachments do (e.g. that day's vault folder), not a second, divergent
 * upload path. */
export const UploadFileContext = createContext<UploadFileFn | undefined>(undefined);

// A scoped editor resolves attachments against its own upload list. An
// unknown id must never fall through to Vault, even in a nested editor.
export const FilePreviewContext = createContext<((id: string) => { src: string; thumb: string; contentType: string } | undefined) | null>(null);

function useFilePreview(fileId?: string, contentType?: string) {
  const resolvePreview = useContext(FilePreviewContext);
  const scoped = fileId && resolvePreview ? resolvePreview(fileId) : undefined;
  const type = fileId && resolvePreview ? scoped?.contentType : contentType;
  const isImage = !!type?.startsWith("image/");
  const isVideo = !!type?.startsWith("video/");
  const original = resolvePreview ? scoped?.src : fileId ? `/api/vault/view/${fileId}` : undefined;
  const remoteSrc = !original ? undefined
    : isImage ? scoped?.thumb ?? renditionUrl(original, "thumb")
    : isVideo && !scoped ? renditionUrl(original, "poster")
    : undefined;
  return { original, remoteSrc, isImage, isVideo, scoped, vaultLinks: !resolvePreview };
}

/** A plain value a `form-id`/`select-group`/`field`-style attribute can
 * write into and read back out -- see `websiteForms.tsx`'s `BoxDirective`/
 * `WebsiteFormButton`. */
export type WebsiteFormValue = string | string[];
/** Per-document, keyed first by `form-id` then by whatever key that form's
 * own elements use (`select-group` for a `box`, eventually a plain `field`
 * name for some future `input` -- see the "Box Directive + Pricing Card UI
 * Fix" garden seed's own future-payoff mockup). */
export type WebsiteFormState = Record<string, Record<string, WebsiteFormValue>>;

// Three plain, pure, ZERO-React functions -- the real update/read/payload
// rules, kept directly unit-testable with no render/hook/DOM machinery at
// all (same "zero React" testing philosophy `oxmarkdown-core`'s own
// `swatchDirective.ts` uses, just kept local to this file since Effort 2
// is fruits-only scoped, not promoted to a shared package). `WebsiteFormProvider`
// below is deliberately thin React wiring around these three, nothing more.

/** Overwrites `(formId, key)`'s own value -- radio-style mutual exclusivity
 * within one `select-group` falls out of this for free: every `box`
 * sharing the same `(formId, selectGroup)` key reads the SAME single
 * stored value, so setting a new one is already the entire "deselect every
 * other option" rule, not a separate step. */
export function setWebsiteFormValue(
  state: WebsiteFormState,
  formId: string,
  key: string,
  value: WebsiteFormValue,
): WebsiteFormState {
  return { ...state, [formId]: { ...state[formId], [key]: value } };
}

export function getWebsiteFormValue(
  state: WebsiteFormState,
  formId: string,
  key: string,
): WebsiteFormValue | undefined {
  return state[formId]?.[key];
}

/** OxMarkdown's own scope stops here -- a plain POST of whatever `formId`
 * has collected so far, as JSON, to a caller-supplied `action` URL.
 * Whatever that endpoint actually does with it (email, CRM record, a
 * scheduler redirect, ...) is explicitly out of scope (see the garden
 * seed's resolved question 7). */
export async function postWebsiteForm(state: WebsiteFormState, formId: string, action: string): Promise<void> {
  await fetch(action, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(state[formId] ?? {}),
  });
}

export type WebsiteFormApi = {
  getValue(formId: string, key: string): WebsiteFormValue | undefined;
  setValue(formId: string, key: string, value: WebsiteFormValue): void;
  submit(formId: string, action: string): Promise<void>;
};

/** Option 4 ("centralized storage, not centralized building") of the "Box
 * Directive + Pricing Card UI Fix" garden seed, Effort 2: the shared,
 * page-level key-value FORM STORE independent directive instances
 * (`:::box{form-id="..." select-group="..." value="..."}`, `::button
 * {form-id="..." action="..."}`) write into and read from, without being
 * literal siblings inside one wrapping directive. `undefined` (no
 * Provider mounted) is a real, valid state -- a directive with no
 * `form-id` at all behaves exactly as it did before this existed. */
export const WebsiteFormContext = createContext<WebsiteFormApi | undefined>(undefined);

/** Mounted ONCE per `OxRenderer` instance (see that component's own
 * return statement) -- a plain `useState`-backed component naturally gets
 * a fresh instance per mount, so two independent `OxRenderer`s on one
 * page (the Stamps Scratchpad's own Light/Dark preview pair) never share
 * form state, same isolation `swatchRegistry`'s own per-instance scope
 * class already has (see this file's header comment on `swatchScopeId`). */
function WebsiteFormProvider({ children }: { children: ReactNode }) {
  const [forms, setForms] = useState<WebsiteFormState>({});

  const setValue = useCallback((formId: string, key: string, value: WebsiteFormValue) => {
    setForms((prev) => setWebsiteFormValue(prev, formId, key, value));
  }, []);

  const getValue = useCallback((formId: string, key: string) => getWebsiteFormValue(forms, formId, key), [forms]);

  const submit = useCallback((formId: string, action: string) => postWebsiteForm(forms, formId, action), [forms]);

  const api = useMemo<WebsiteFormApi>(() => ({ getValue, setValue, submit }), [getValue, setValue, submit]);

  return <WebsiteFormContext.Provider value={api}>{children}</WebsiteFormContext.Provider>;
}

/** Renders a plain list of mdast nodes with the same static logic as
 * `OxRenderer`/`OxTreeRenderer`, but with no `interactive` — used where
 * content needs to be visible but isn't (yet) independently editable: a
 * container directive's children in Editing mode, or an `OxOpaqueNode`'s
 * passthrough content (see `oxmarkdown/editingNodes.tsx`). */
export function OxStaticNodes({
  nodes,
  directives,
}: {
  nodes: readonly unknown[];
  directives?: DirectiveRegistry;
}) {
  return <>{renderBlockNodes(nodes, { directives, definitions: new Map() })}</>;
}

export interface OxTreeRendererProps {
  /** An already-parsed document — not raw markdown. `OxEditor` uses this
   * directly (instead of `OxRenderer`) so it can hold on to the exact same
   * tree it renders, mutate a node in place on an interaction, and
   * re-serialize that same tree — rather than this component parsing its
   * own private copy that nothing outside it could reach. */
  doc: OxDocument;
  directives?: DirectiveRegistry;
  interactive?: OxInteractive;
  resolveCard?: CardResolver;
  resolveGalleryFolder?: GalleryFolderResolver;
  annotations?: OxAnnotations;
  servedFileIds?: Record<string, string>;
  /** See `OxRendererProps.videoViewUrl`. */
  videoViewUrl?: (fileId: string) => string;
  /** The page's `::swatch`/`::palette` registry — see `oxmarkdown-core`'s
   * `collectSwatchRegistry`. Supplied by `OxRenderer`, which both computes
   * it and owns the scope selector its generated `<style>` tag targets
   * (see that component's own comment). Omitted entirely by `OxEditor`'s
   * Interacting-mode surface for now (a deliberate Effort 2 scope limit,
   * not an oversight) — a directive that resolves a role with no registry
   * supplied simply always falls through to its own `fallback`, same as
   * an empty registry would (`resolveSwatchRole` tolerates `undefined`). */
  swatchRegistry?: SwatchRegistry;
  /** See `OxRendererProps.sourceAnchors`. */
  sourceAnchors?: boolean;
}

/** How the pen draws a Card for "Read the full log" (`marks.tsx`, which
 * can't import this file): plainly, with no pen of its own. A person's
 * words keep the dot grid (2026-09-28); the gutter goes, since in a box
 * this narrow it pushed the Card a full cell off the label above it
 * (2026-10-02). With the page's own `directives`, so a Card read here
 * knows the same names as the page that cites it. */
const renderCardInPen = (markdown: string, servedFileIds?: Record<string, string>, directives?: DirectiveRegistry) => (
  <OxRenderer markdown={markdown} servedFileIds={servedFileIds} directives={directives} className="ox-no-gutter" />
);

/** The actual tree walk, factored out of `OxRenderer` so `OxEditor` can
 * reuse it against a document it owns and mutates. See `OxTreeRendererProps`. */
export function OxTreeRenderer({ doc, directives, interactive, resolveCard, resolveGalleryFolder, annotations, servedFileIds, videoViewUrl, swatchRegistry, sourceAnchors }: OxTreeRendererProps) {
  const definitions = useMemo(() => collectDefinitions(doc), [doc]);
  const ambiguousRefFirstNames = useMemo(() => collectAmbiguousRefFirstNames(doc), [doc]);
  const annotationCtx = useMemo(
    () =>
      annotations
        ? buildAnnotationCtx(doc, annotations, (markdown, servedFileIds) => renderCardInPen(markdown, servedFileIds, directives))
        : undefined,
    [doc, annotations, directives],
  );
  return (
    <>
      {renderBlockNodes(doc.children, {
        directives,
        definitions,
        interactive,
        resolveCard,
        resolveGalleryFolder,
        ambiguousRefFirstNames,
        annotations: annotationCtx,
        servedFileIds,
        videoViewUrl,
        swatchRegistry,
        sourceAnchors,
      })}
    </>
  );
}

interface RenderCtx {
  directives?: DirectiveRegistry;
  definitions: Map<string, Definition>;
  interactive?: OxInteractive;
  resolveCard?: CardResolver;
  resolveGalleryFolder?: GalleryFolderResolver;
  /** First names that belong to more than one cited person IN THIS
   * DOCUMENT — those keep their full name; everyone else shortens to their
   * first name. Computed once per document (see
   * `collectAmbiguousRefFirstNames`), because a single `:ref` can't know
   * on its own whether its first name is unique. */
  ambiguousRefFirstNames?: Set<string>;
  /** The pen, when the caller turned it on. See `oxmarkdown/marks.tsx`. */
  annotations?: AnnotationCtx;
  /** See `OxRendererProps.servedFileIds`. */
  servedFileIds?: Record<string, string>;
  /** See `OxRendererProps.videoViewUrl`. */
  videoViewUrl?: (fileId: string) => string;
  /** See `OxTreeRendererProps.swatchRegistry`. */
  swatchRegistry?: SwatchRegistry;
  /** See `OxRendererProps.sourceAnchors`. Carried down with the rest of
   * the context, so blocks inside a quote, a list or a container are
   * marked too; a Card or a caption is its own document with its own
   * context and is not. */
  sourceAnchors?: boolean;
}

/** Which first names are shared by two or more cited people in this
 * document.
 *
 * A citation reads better as "Gerald" than "Gerald L", and a page carrying
 * a dozen of them reads much better. But shortening unconditionally would
 * silently merge two different people the moment a project has a Gerald L
 * and a Gerald M, which is a worse failure than a slightly long name: the
 * reader has no way to tell it happened. So the shortening is conditional,
 * and the condition needs the whole document, not one directive.
 *
 * Scoped to the rendered document rather than the project, because that is
 * what this component can actually see. Two people who share a first name
 * but never appear on the same page will each render short, which is
 * correct: there is no ambiguity for that reader to resolve. */
function collectAmbiguousRefFirstNames(doc: OxDocument): Set<string> {
  const fullNamesByFirst = new Map<string, Set<string>>();
  const visit = (node: unknown): void => {
    if (!node || typeof node !== "object") return;
    const n = node as { type?: string; name?: string; children?: unknown[] };
    if (n.type === "textDirective" && n.name === "ref") {
      const parsed = parseRefAttrs(node as DirectiveNode);
      if (parsed?.name) {
        const first = refFirstName(parsed.name);
        const set = fullNamesByFirst.get(first) ?? new Set<string>();
        set.add(parsed.name);
        fullNamesByFirst.set(first, set);
      }
    }
    if (Array.isArray(n.children)) for (const child of n.children) visit(child);
  };
  for (const node of doc.children) visit(node);
  const ambiguous = new Set<string>();
  for (const [first, fullNames] of fullNamesByFirst) {
    if (fullNames.size > 1) ambiguous.add(first);
  }
  return ambiguous;
}

function refFirstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

function collectDefinitions(doc: OxDocument): Map<string, Definition> {
  const map = new Map<string, Definition>();
  for (const node of doc.children) {
    if (node.type === "definition") map.set(node.identifier, node);
  }
  return map;
}

// ── Node dispatch ────────────────────────────────────────────────────────────

function renderNodes(nodes: readonly unknown[], ctx: RenderCtx): ReactNode {
  return (nodes as RootContent[]).map((node, i) => renderNode(node, i, ctx));
}

/** Same as `renderNodes`, but for BLOCK-level sibling lists specifically —
 * inserts ONE spacer per literal blank line in the source between two
 * blocks (`countBlankLines`, the SAME function `OxEditor`'s Editing-mode
 * import uses for its own literal "one blank line = one empty row" — see
 * the oxmarkdown skill's "Between blocks" section for the full reasoning
 * this file only summarizes).
 *
 * REVERSED DECISION, read this before ever reaching for `margin-top:
 * var(--ox-grid)` (or any per-class equivalent) as a DEFAULT/baseline
 * rule again: static rendering used to ALSO add one implied grid unit of
 * margin for the ordinary "exactly one blank line apart" case via a bare
 * CSS rule (`.ox-dot-grid > *:not(:first-child) { margin-top: var(--ox-
 * grid) }` and friends) applied UNCONDITIONALLY, on top of which this
 * function only ever added MORE spacers for blank lines BEYOND that
 * first one (`countExtraBlankLines`), plus a `cloneElement`-based
 * `ox-no-gap-before` override to claw the baseline back to zero for the
 * zero-blank-line CommonMark-interrupt case. That whole three-part
 * system is GONE now: it kept silently reappearing (a class-based
 * default plus an exception-class override is easy to half-reintroduce
 * on some new container without noticing the DEFAULT itself was the
 * actual problem) and, in its OWN right, a real page author's REAL blank
 * line was worth ZERO visible space under it (the "beyond the first one"
 * framing) — the opposite of "spacing comes entirely from the file."
 *
 * The current rule is the simplest one that actually satisfies that goal
 * literally: this function is the ONLY thing that ever adds vertical
 * space between sibling blocks, and it does so via ONE
 * `.ox-blank-line-spacer` per literal blank line, full stop — zero blank
 * lines (an ordinary CommonMark interrupt, e.g. a list directly after a
 * paragraph) means zero spacers, one blank line means one grid unit,
 * two means two, and so on, with NO reduction for "the first one is
 * free." This also means Editing mode and the static renderer now agree
 * EXACTLY on how many grid units a given blank-line count is worth —
 * they always should have, since both ultimately read `countBlankLines`
 * directly. No `cloneElement` class injection is needed anymore either,
 * so this can never again silently fail to reach whatever a block's own
 * renderer happened to return (a Fragment, an array, ...), which is
 * exactly how the old zero-gap mechanism kept quietly breaking for new
 * container types.
 *
 * NO exception for headings (reversed 2026-10-25, see `oxmarkdown-core`'s
 * `document.ts` for the full history) -- a heading gets exactly the
 * number of spacers the file's own blank-line count says, same as any
 * other block, including zero when the file runs straight into it with no
 * blank line typed. Every reading surface defers to the markdown's own
 * line breaks, full stop.
 *
 * Only meaningful for block content (root children, a blockquote's/
 * container directive's children, ...) — inline phrasing content (a
 * paragraph's own children) doesn't have this concept and should keep
 * using plain `renderNodes`. */
function renderBlockNodes(nodes: readonly unknown[], ctx: RenderCtx): ReactNode {
  const list = nodes as RootContent[];
  const out: ReactNode[] = [];
  for (let i = 0; i < list.length; i++) {
    const node = list[i];
    let rendered: ReactNode;
    // Photos in a row of `::file` lines read as one grid across the text,
    // not one small row each down the page (Austin, 2026-10-02). Only when
    // reading; a document being edited keeps a row per file.
    let run = 0;
    while (!ctx.interactive && isPhotoFileNode(list[i + run])) run++;
    if (run > 0) {
      rendered = <FilePhotoGrid key={i} nodes={list.slice(i, i + run) as DirectiveNode[]} servedFileIds={ctx.servedFileIds} directives={ctx.directives} />;
    } else {
      rendered = renderNode(node, i, ctx);
    }
    if (i > 0) {
      const units = countBlankLines(list[i - 1], node);
      for (let s = 0; s < units; s++) {
        out.push(<div key={`spacer-${i}-${s}`} className="ox-blank-line-spacer" aria-hidden="true" />);
      }
    }
    const sourceLine = ctx.sourceAnchors ? (node as { position?: { start?: { line?: number } } }).position?.start?.line : undefined;
    if (sourceLine != null && rendered != null) {
      if (isValidElement(rendered) && typeof rendered.type === "string") {
        rendered = cloneElement(rendered as ReactElement<Record<string, unknown>>, { "data-source-line": sourceLine });
      } else {
        out.push(<div key={`source-${i}`} data-source-line={sourceLine} style={{ height: 0 }} aria-hidden="true" />);
      }
    }
    out.push(rendered);
    if (run > 1) i += run - 1;
  }
  return out;
}

/** A `::file` line that is a picture with a file behind it. */
function isPhotoFileNode(node: unknown): node is DirectiveNode {
  const n = node as DirectiveNode | undefined;
  if (!n || n.type !== "leafDirective" || n.name !== "file") return false;
  const attrs = directiveAttrs(n);
  return !!attrs.fileId && !!attrs.contentType?.startsWith("image/") && attrs.uploadError !== "1";
}

/** A bare single `\n` inside a paragraph's source text parses into ONE
 * mdast text node whose `.value` contains the literal newline character
 * (confirmed against `mdast-util-from-markdown` directly — it is neither
 * stripped to a space nor split into a `break` node). This renders every
 * line as the author actually typed it, matching Editing mode's own
 * line-break handling (see `editingTransforms.ts`), instead of collapsing
 * hard-wrapped text into one flowing paragraph. */
function renderTextWithBreaks(value: string, key: number): ReactNode {
  const lines = value.split("\n");
  if (lines.length === 1) return value;
  return (
    <Fragment key={key}>
      {lines.map((line, i) => (
        <Fragment key={i}>
          {i > 0 && <br />}
          {line}
        </Fragment>
      ))}
    </Fragment>
  );
}

const HEADING_TAGS = ["h1", "h2", "h3", "h4", "h5", "h6"] as const;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function renderNode(node: any, key: number, ctx: RenderCtx): ReactNode {
  switch (node.type) {
    // Metadata — not visible body content.
    case "yaml":
    case "definition":
      return null;

    case "paragraph":
      if (ctx.annotations?.unitAt(node, 0)) return renderMarkableParagraph(node, key, ctx, ctx.annotations);
      return <p key={key}>{renderNodes(node.children, ctx)}</p>;

    case "heading": {
      const Tag = HEADING_TAGS[Math.min(node.depth, 6) - 1];
      const unit = ctx.annotations?.unitAt(node, null);
      if (unit && ctx.annotations) {
        return (
          <Tag key={key} className="ox-mark-host">
            <MarkableUnit unit={unit} ctx={ctx.annotations}>
              {renderNodes(node.children, ctx)}
            </MarkableUnit>
            <MarkNotes ctx={ctx.annotations} unitKeys={[unit.key]} />
          </Tag>
        );
      }
      return <Tag key={key}>{renderNodes(node.children, ctx)}</Tag>;
    }

    case "text":
      return renderTextWithBreaks(node.value, key);

    case "strong":
      return <strong key={key}>{renderNodes(node.children, ctx)}</strong>;

    case "emphasis":
      return <em key={key}>{renderNodes(node.children, ctx)}</em>;

    case "delete":
      return <del key={key}>{renderNodes(node.children, ctx)}</del>;

    case "mark":
      return <mark key={key}>{renderNodes(node.children, ctx)}</mark>;

    case "break":
      return <br key={key} />;

    case "thematicBreak":
      return <hr key={key} />;

    case "inlineCode":
      return <code key={key}>{node.value}</code>;

    case "code":
      return (
        <pre key={key} className="ox-code-block">
          <code className={node.lang ? `language-${node.lang}` : undefined}>
            {node.value}
          </code>
        </pre>
      );

    case "link": {
      const isExternal = /^https?:\/\//.test(node.url);
      return (
        <a
          key={key}
          href={node.url}
          title={node.title ?? undefined}
          target={isExternal ? "_blank" : undefined}
          rel={isExternal ? "noopener noreferrer" : undefined}
        >
          {renderNodes(node.children, ctx)}
        </a>
      );
    }

    // A plain picture loads its browser-sized copy, as a gallery's photos
    // do, never the original: a phone's HEIC original is one Chrome can't
    // draw at all, and the page showed the alt text in its place ("IMG_2051";
    // Austin, 2026-11-24). The rendition routes hand back the original
    // while there is no copy yet, and any other URL is left as it is.
    case "image":
      return <img key={key} src={renditionUrl(node.url, "display")} alt={node.alt ?? ""} title={node.title ?? undefined} />;

    case "linkReference": {
      const def = ctx.definitions.get(node.identifier);
      if (!def) return <Fragment key={key}>{renderNodes(node.children, ctx)}</Fragment>;
      return (
        <a key={key} href={def.url} title={def.title ?? undefined}>
          {renderNodes(node.children, ctx)}
        </a>
      );
    }

    case "imageReference": {
      const def = ctx.definitions.get(node.identifier);
      if (!def) return null;
      return <img key={key} src={renditionUrl(def.url, "display")} alt={node.alt ?? ""} title={def.title ?? undefined} />;
    }

    case "blockquote":
      return <blockquote key={key}>{renderBlockNodes(node.children, ctx)}</blockquote>;

    case "list":
      return renderList(node, key, ctx);

    case "table":
      return renderTable(node, key, ctx);

    // Raw HTML passthrough — same trust model the old rehype-raw pipeline
    // used (allowed, not sanitized). `<span>` is an approximation for
    // block-level raw HTML too; browsers tolerate the occasional invalid
    // nesting this can produce for a block element inside it.
    case "html":
      return <span key={key} dangerouslySetInnerHTML={{ __html: node.value }} />;

    case "textDirective":
    case "leafDirective":
    case "containerDirective":
      return renderDirective(node as DirectiveNode, key, ctx);

    // Intentionally unhandled for now: GFM footnotes. Not used anywhere in
    // nopal content today (the old MdxRenderer doesn't support them either
    // — no regression), so skipped rather than half-built. Renders nothing.
    default:
      return null;
  }
}

/** A paragraph with the pen on: each sentence is its own markable
 * thought (split exactly the way `computeMarkUnits` splits it, so the
 * keys agree), and each sentence's marks are written into the flow right
 * after it.
 *
 * They used to be pooled into one block at the end of the paragraph,
 * which put a note about the fourth sentence level with the first. The
 * notes float into the margin (see `.ox-mark-notes`), so where they sit
 * in the flow is where they land on the page. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function renderMarkableParagraph(node: any, key: number, ctx: RenderCtx, annotations: AnnotationCtx): ReactNode {
  const sentences = splitSentences(node.children).map((pieces, i) => ({ pieces, unit: annotations.unitAt(node, i) }));
  return (
    <p key={key} className="ox-mark-host">
      {sentences.map(({ pieces, unit }, i) =>
        unit ? (
          <Fragment key={i}>
            <MarkableUnit unit={unit} ctx={annotations}>
              {renderNodes(pieces, ctx)}
            </MarkableUnit>
            <MarkNotes ctx={annotations} unitKeys={[unit.key]} />
          </Fragment>
        ) : (
          <Fragment key={i}>{renderNodes(pieces, ctx)}</Fragment>
        ),
      )}
    </p>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function renderList(node: any, key: number, ctx: RenderCtx): ReactNode {
  const isTaskList = node.children.some((c: { checked?: boolean | null }) => c.checked != null);
  const Tag = node.ordered ? "ol" : "ul";
  const props =
    node.ordered && node.start != null && node.start !== 1 ? { start: node.start } : {};

  return (
    <Tag key={key} className={isTaskList ? "contains-task-list ox-task-list" : undefined} {...props}>
      {node.children.map((item: unknown, i: number) => renderListItem(item, i, ctx))}
    </Tag>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function renderListItem(node: any, key: number, ctx: RenderCtx): ReactNode {
  const unit = node.checked == null ? ctx.annotations?.unitAt(node, null) : undefined;
  if (unit && ctx.annotations) {
    // The bullet's own words are the thought; a nested list under it is
    // its own set of thoughts, so it sits outside the markable wrapper.
    const own = node.children.filter((c: { type: string }) => c.type !== "list");
    const nested = node.children.filter((c: { type: string }) => c.type === "list");
    return (
      <li key={key} className="ox-mark-host">
        <MarkableUnit unit={unit} ctx={ctx.annotations} as="div">
          {renderBlockNodes(own, ctx)}
        </MarkableUnit>
        <MarkNotes ctx={ctx.annotations} unitKeys={[unit.key]} />
        {nested.length > 0 && renderBlockNodes(nested, ctx)}
      </li>
    );
  }
  if (node.checked == null) {
    return <li key={key}>{renderBlockNodes(node.children, ctx)}</li>;
  }

  // Task item: unwrap the first paragraph's inline content into the label
  // (matching the old system's flat "task text" concept); any remaining
  // block children (a nested list, etc.) render normally after it.
  const [first, ...rest] = node.children;
  const labelChildren = first?.type === "paragraph" ? first.children : [first].filter(Boolean);

  return (
    <li key={key} className="ox-task-item">
      {ctx.interactive ? (
        <TaskCheckbox node={node} interactive={ctx.interactive} />
      ) : (
        <span
          className={`ox-task-checkbox${node.checked ? " checked" : ""}`}
          role="checkbox"
          aria-checked={node.checked}
        />
      )}
      <span className={`ox-task-text${node.checked ? " ox-task-text--checked" : ""}`}>
        {renderNodes(labelChildren, ctx)}
      </span>
      {rest.length > 0 && renderBlockNodes(rest, ctx)}
    </li>
  );
}

// ── Interactive: task checkbox ──────────────────────────────────────────────
// Select-then-act, per the oxmarkdown skill: a click both selects AND
// toggles in one motion (matching an ordinary HTML checkbox); once selected
// by ANY method (focus via Tab, or click), Space or Tab also toggles it as
// a separate step. Tab deliberately isn't prevented — it both toggles AND
// still moves focus to the next interactable, per the skill's explicit call.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function TaskCheckbox({ node, interactive }: { node: any; interactive: OxInteractive }) {
  const selected = interactive.isSelected(node);
  const checked = !!node.checked;

  return (
    <span
      className={`ox-task-checkbox${checked ? " checked" : ""}${selected ? " ox-selected" : ""}`}
      role="checkbox"
      aria-checked={checked}
      tabIndex={0}
      onFocus={() => interactive.select(node)}
      onBlur={() => interactive.select(null)}
      onClick={() => interactive.toggleTask(node)}
      onKeyDown={(e) => {
        if (e.key === " ") {
          e.preventDefault();
          interactive.toggleTask(node);
        } else if (e.key === "Tab" && !e.shiftKey) {
          interactive.toggleTask(node);
        }
      }}
    />
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function renderTable(node: any, key: number, ctx: RenderCtx): ReactNode {
  const align: (string | null)[] = node.align ?? [];
  const [headerRow, ...bodyRows] = node.children;
  const cellStyle = (i: number): CSSProperties | undefined => {
    const a = align[i];
    return a ? { textAlign: a as CSSProperties["textAlign"] } : undefined;
  };

  return (
    <table key={key}>
      <thead>
        <tr>
          {headerRow.children.map((cell: { children: unknown[] }, i: number) => (
            <th key={i} style={cellStyle(i)}>
              {renderNodes(cell.children, ctx)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {bodyRows.map((row: { children: { children: unknown[] }[] }, ri: number) => (
          <tr key={ri}>
            {row.children.map((cell, ci: number) => (
              <td key={ci} style={cellStyle(ci)}>
                {renderNodes(cell.children, ctx)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Splits a `:::grid{...}` container's own children into cells on `::col`
 * leaf-directive markers — the marker itself is a pure break, never
 * rendered on its own. Content before the first `::col` is always the
 * first cell, so a `:::grid` with no `::col` at all degrades to one
 * full-width cell rather than an error. */
function splitGridCells(children: readonly unknown[]): RootContent[][] {
  const cells: RootContent[][] = [[]];
  for (const child of children as RootContent[]) {
    if ((child as DirectiveNode).type === "leafDirective" && (child as DirectiveNode).name === "col") {
      cells.push([]);
      continue;
    }
    cells[cells.length - 1].push(child);
  }
  return cells;
}

const MAX_GRID_COLUMNS = 6;

/** The `columns` attribute wins when present (clamped to a sane range so a
 * typo can't blow out the layout); otherwise defaults to one column per
 * cell, so the common case — "split content into N groups, lay them out
 * side by side" — needs no attribute at all. */
function clampGridColumns(columnsAttr: string | undefined, cellCount: number): number {
  const parsed = columnsAttr ? parseInt(columnsAttr, 10) : NaN;
  const base = Number.isFinite(parsed) && parsed > 0 ? parsed : cellCount;
  return Math.min(Math.max(base, 1), MAX_GRID_COLUMNS);
}

interface GalleryImage {
  url: string;
  alt: string | null;
  title: string | null;
  kind: "image" | "video";
  /** Source offset of the image/link node, which is how the pen finds the
   * photo's markable unit. Absent for a folder-resolved gallery. */
  offset?: number;
}

// A video URL carries this marker as its own query parameter so a plain
// image/link URL never has to be sniffed or looked up to tell them apart
// -- the WRITER (e.g. `sync-graph`'s own attachment handling) already
// knows the real content type, so it's encoded once, at write time,
// rather than guessed at render time. `/api/vault/view/:fileId` itself
// ignores unknown query params, so this never affects what actually gets
// served.
const VIDEO_MARKER = "type=video";

function stripVideoMarker(url: string): string {
  return url
    .replace(/[?&]type=video&/, (m) => (m.startsWith("?") ? "?" : "&"))
    .replace(/[?&]type=video$/, "");
}

/** Extracts the plain text of a link's own children ("Watch the video" in
 * `[Watch the video](url)`) -- a link's own "alt text" equivalent, since
 * an mdast `link` node (unlike `image`) has no `alt` attribute of its
 * own, only child inline content. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function linkText(node: any): string | null {
  const parts: string[] = [];
  const visit = (n: any) => {
    if (!n) return;
    if (n.type === "text" && typeof n.value === "string") parts.push(n.value);
    if (Array.isArray(n.children)) n.children.forEach(visit);
  };
  visit(node);
  const text = parts.join("").trim();
  return text.length > 0 ? text : null;
}

/** Recursively collects every photo/video found within a `:::gallery{...}`
 * container's children -- no new custom directive needed for either kind.
 * A PHOTO is an ordinary `image` mdast node (`![alt](url)`); a VIDEO is an
 * ordinary `link` mdast node (`[alt](url)`) whose URL carries
 * `VIDEO_MARKER` -- a real, playable link even in a renderer that's never
 * heard of this convention, which is what makes it degrade gracefully
 * (unlike an `<img>` pointed at a video file, which would just be a
 * broken image). Anything else inside the container (a plain link to a
 * non-media file, ordinary prose) is deliberately left uncollected -- the
 * gallery only ever holds photos and videos; everything else belongs
 * outside it, as a normal part of the surrounding text. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function collectGalleryMedia(nodes: readonly unknown[]): GalleryImage[] {
  const media: GalleryImage[] = [];
  const visit = (node: any) => {
    if (!node || typeof node !== "object") return;
    if (node.type === "image") {
      media.push({ url: node.url, alt: node.alt ?? null, title: node.title ?? null, kind: "image", offset: node.position?.start?.offset });
      return;
    }
    if (node.type === "link" && typeof node.url === "string" && node.url.includes(VIDEO_MARKER)) {
      media.push({ url: stripVideoMarker(node.url), alt: linkText(node), title: node.title ?? null, kind: "video", offset: node.position?.start?.offset });
      return;
    }
    if (Array.isArray(node.children)) node.children.forEach(visit);
  };
  (nodes as RootContent[]).forEach(visit);
  return media;
}

// 3 is the most columns the gallery layout supports at all right now —
// `max-columns` can only ever bring this DOWN, never raise it.
const GALLERY_COLUMN_CAP = 3;

/** The gallery's own fixed breakpoints: 1 photo → 1 column, 2–6 → 2, 7+ →
 * 3 — then capped by the `max-columns` attribute (default/hard ceiling
 * `GALLERY_COLUMN_CAP`). */
function computeGalleryColumns(photoCount: number, maxColumnsAttr: string | undefined): number {
  const auto = photoCount <= 1 ? 1 : photoCount <= 6 ? 2 : 3;
  const parsed = maxColumnsAttr ? parseInt(maxColumnsAttr, 10) : NaN;
  const maxColumns =
    Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, GALLERY_COLUMN_CAP) : GALLERY_COLUMN_CAP;
  return Math.min(auto, maxColumns);
}

/** The actual grid markup, shared by both the container (`:::gallery{...}`)
 * and leaf (`::gallery{folder="..."}`) forms — same visual result either
 * way, they only differ in WHERE `images` came from. `title` is only ever
 * non-null from the leaf form today (the container form has no attribute
 * for it — a caller who wants a heading just writes one in the
 * surrounding markdown, same as any other block). */
function renderGalleryGrid(
  images: GalleryImage[],
  maxColumnsAttr: string | undefined,
  key: number,
  title: string | null,
  annotations?: AnnotationCtx,
): ReactNode {
  const columns = computeGalleryColumns(images.length, maxColumnsAttr);
  // One video on its own keeps its own shape (Austin, 2026-11-21, of a
  // letter's "Read it to them" recording, which is exactly this: "always
  // square but most recordings are not square"). The square cell is
  // there to keep a grid of several even (`oxmarkdown.css`,
  // `.ox-gallery-item video`); with one item there is no grid to keep,
  // and the square only letterboxed the recording. Capped to the window's
  // height so an upright phone recording doesn't run off the screen.
  const loneVideo = images.length === 1 && images[0].kind === "video";
  const grid = (
    <div
      className="ox-gallery-directive"
      style={{ "--ox-gallery-columns": columns } as CSSProperties}
    >
      {images.map((img, i) => {
        // The cell loads a browser-sized rendition, never the original:
        // a phone photo is several MB and a grid of them on cell data was
        // a grid of empty boxes. The markdown URL is untouched (the pen
        // keys a photo off it). No link to the original here, because a
        // click on a photo is already the pen's; the files view links.
        const media = (
          <>
            {img.kind === "video" ? (
              <video
                src={img.url}
                poster={posterUrl(img.url)}
                title={img.title ?? undefined}
                controls
                preload="metadata"
                style={loneVideo ? { aspectRatio: "auto", height: "auto", maxHeight: "85vh" } : undefined}
              />
            ) : (
              <GalleryPhoto src={renditionUrl(img.url, "display")} alt={img.alt ?? ""} title={img.title ?? undefined} />
            )}
            {img.alt && <figcaption>{img.alt}</figcaption>}
          </>
        );
        const unit =
          annotations && img.offset != null ? annotations.unitAt({ position: { start: { offset: img.offset } } }, null) : undefined;
        if (unit && annotations) {
          return (
            <figure key={i} className="ox-gallery-item ox-mark-host">
              <MarkableUnit unit={unit} ctx={annotations} as="div">
                {media}
              </MarkableUnit>
              <MarkNotes ctx={annotations} unitKeys={[unit.key]} />
            </figure>
          );
        }
        return (
          <figure key={i} className="ox-gallery-item">
            {media}
          </figure>
        );
      })}
    </div>
  );
  if (!title) return <Fragment key={key}>{grid}</Fragment>;
  return (
    <div key={key}>
      <div className="ox-directive-title">{title}</div>
      {grid}
    </div>
  );
}

/** A gallery's photo, or its empty frame when it will not load
 * (`useLoadFailed`): never the browser's broken-image icon. */
function GalleryPhoto({ src, alt, title }: { src: string; alt: string; title?: string }) {
  const load = useLoadFailed(src);
  if (load.failed) return <div className="ox-photo-missing" role="img" aria-label={alt || "A photo that didn't load"} title={title} />;
  return <img ref={load.ref} onError={load.onError} src={src} alt={alt} title={title} loading="lazy" />;
}

/** The YouTube half of `::video{url="..."}` — a "lite embed" facade:
 * renders a plain poster image + play button first, and only mounts the
 * real `-nocookie` iframe once clicked. Deliberately NOT a bare always-on
 * `<iframe>` — this keeps a page with several embedded videos cheap to
 * load (no YouTube JS/iframe cost paid until a viewer actually wants to
 * watch), and doubles as the `poster="..."` override mechanism, since a
 * YouTube iframe has no `poster` attribute of its own to give it one. */
function YouTubeFacade({ id, poster }: { id: string; poster?: string }) {
  const [activated, setActivated] = useState(false);
  if (activated) {
    return (
      <iframe
        className="ox-video-media"
        src={youTubeEmbedUrl(id)}
        title="YouTube video player"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        allowFullScreen
      />
    );
  }
  return (
    <button
      type="button"
      className="ox-video-facade ox-video-media"
      style={{ backgroundImage: `url(${poster ?? youTubeThumbnailUrl(id)})` }}
      onClick={() => setActivated(true)}
      aria-label="Play video"
    >
      <span className="ox-video-play" aria-hidden="true" />
    </button>
  );
}

/** `::video{url="..."}` (external, YouTube today) / `::video{fileId="..."}`
 * (self-hosted, an ordinary vault file) — see `oxmarkdown-core/
 * videoDirective.ts`'s header for the full scope/rules. `url` wins when
 * both are given. Renders nothing (not an error marker) when: neither
 * attribute is given; `url` isn't a recognized YouTube URL shape; or a
 * `fileId`'s own `contentType` attribute is given and isn't a video —
 * `contentType` is optional (nothing resolves a bare `fileId` server-side
 * here, unlike `::gallery{folder="..."}`), so it's only ever a safety net
 * against an author pointing `::video` at a non-video file, not a real
 * lookup. */
function VideoDirectiveStatic({
  node,
  directives,
  videoViewUrl,
}: {
  node: DirectiveNode;
  directives?: DirectiveRegistry;
  videoViewUrl?: (fileId: string) => string;
}) {
  const attrs = directiveAttrs(node);
  const orientation = parseVideoOrientation(attrs.orientation);
  const captionDoc = attrs.caption ? parseOxDocument(attrs.caption) : null;

  let media: ReactNode;
  if (attrs.url) {
    const youTubeId = parseYouTubeId(attrs.url);
    if (!youTubeId) return null;
    media = <YouTubeFacade id={youTubeId} poster={attrs.poster} />;
  } else if (attrs.fileId) {
    if (attrs.contentType && !attrs.contentType.startsWith("video/")) return null;
    const src = (videoViewUrl ?? ((id: string) => `/api/vault/view/${id}`))(attrs.fileId);
    media = (
      <video className="ox-video-media" src={src} poster={attrs.poster ?? posterUrl(src)} controls preload="metadata" />
    );
  } else {
    return null;
  }

  return (
    <div className="ox-video-directive" data-orientation={orientation} contentEditable={false}>
      {media}
      {captionDoc && (
        <div className="ox-video-caption">
          <OxStaticNodes nodes={captionDoc.children} directives={directives} />
        </div>
      )}
    </div>
  );
}

/** Binds `ctx.swatchRegistry` into the shape a registered directive
 * actually calls (`DirectiveRenderProps.resolveSwatchRole` — see
 * `directiveRegistry.ts`) so a website-scoped registry entry
 * (`websiteDirectives.tsx`'s `section`/`section-title`, today unchanged;
 * a future `::box`, ...) never needs to import `oxmarkdown-core`'s
 * `SwatchRegistry` type or handle "no registry at all" itself —
 * `resolveSwatchRole` (core) already tolerates an `undefined` registry,
 * always falling straight through to `fallback`. */
function boundResolveSwatchRole(ctx: RenderCtx) {
  return (opts: { role: SwatchRole; explicit?: string; palette?: string; fallback?: string }): string | undefined =>
    resolveSwatchRole({ ...opts, registry: ctx.swatchRegistry });
}

function renderDirective(node: DirectiveNode, key: number, ctx: RenderCtx): ReactNode {
  // `::swatch{...}`/`::palette{...}` — the shared color-theming framework
  // (`oxmarkdown-core/src/swatchDirective.ts`, see the "Oxmarkdown Colors"
  // garden seed). Registering one is a pure side effect of a document
  // containing it (collected once, up front, by `OxRenderer` via
  // `collectSwatchRegistry` — see that component's own comment); these
  // directives themselves always render NOTHING, wherever they appear —
  // including nested inside a container directive's own body, where
  // (round 13) they still render nothing but are never actually
  // collected into the registry either. Handled here, before the
  // registry lookup, so they can never be shadowed by (or fall through to
  // the generic "unknown directive" marker because of) a caller's own
  // registry having no "swatch"/"palette" entry.
  if (node.type === "leafDirective" && (node.name === "swatch" || node.name === "palette")) {
    return null;
  }

  // `::file{...}` is a BUILT-IN interactable, not a caller-registered
  // directive (same category as task checkboxes, not "gallery"/"csv-table")
  // — see `oxmarkdown/fileDirective.ts`'s header. Handled before the
  // registry lookup so it can't be shadowed by a caller's own "file" entry.
  if (node.type === "leafDirective" && node.name === "file") {
    return <FileDirectiveStatic key={key} node={node} directives={ctx.directives} servedFileIds={ctx.servedFileIds} />;
  }

  // `:ref{...}` — same built-in category, see
  // `oxmarkdown-core/src/refDirective.ts`. A TEXT directive (inline, no
  // children) rather than a leaf/container one, since it's a citation
  // sitting inline in a sentence, not its own row. Never editable — no
  // `ctx.interactive` branch at all, unlike the generic directive-attrs
  // popover other directives get further down.
  if (node.type === "textDirective" && node.name === "ref") {
    return <RefDirectiveStatic key={key} node={node} ambiguousFirstNames={ctx.ambiguousRefFirstNames} annotations={ctx.annotations} />;
  }

  // `::card{file="..."}` — same category, see `oxmarkdown/cardDirective.ts`.
  if (node.type === "leafDirective" && node.name === "card") {
    return (
      <CardDirectiveStatic
        key={key}
        node={node}
        directives={ctx.directives}
        interactive={ctx.interactive}
        resolveCard={ctx.resolveCard}
      />
    );
  }

  // `:::toggle{collapsed="true"}` — same built-in category as `::file`/
  // `::card` above, see `oxmarkdown/OxToggleNode.ts`'s header. Native
  // `<details>`/`<summary>` gives real click-to-collapse/expand for free,
  // with zero JS dependency — unlike checkbox toggling, this works even
  // in a fully passive/non-interactive render (no `ctx.interactive`
  // needed at all). The directive's OWN first child is always the title
  // (see `convertToggle`/`convertBlock`'s mirror in `editingTransforms.ts`);
  // collapse state here is deliberately EPHEMERAL (native `<details>`'s own
  // browser-managed `open` state, seeded from the saved `collapsed`
  // attribute) — NOT re-saved back to the markdown the way Editing mode's
  // own toggle persists, matching how a native disclosure widget's open/
  // closed state is ordinarily per-view, not part of a document's content.
  if (node.type === "containerDirective" && node.name === "toggle") {
    const [titleNode, ...bodyNodes] = node.children;
    const isTitleParagraph = (titleNode as { type?: string } | undefined)?.type === "paragraph";
    const titleChildren = isTitleParagraph
      ? ((titleNode as { children?: unknown[] }).children ?? [])
      : [];
    const bodySource = isTitleParagraph ? bodyNodes : node.children;
    const toggleAttrs = directiveAttrs(node);
    // Optional per-toggle accent, backed by the SAME `::swatch`/`::palette`
    // framework `::box` already uses (round-promoted from "website-scoped"
    // adoption to a core built-in — see the "FAQ toggle design" garden
    // seed) — `border="..."` / `palette="..."` attrs, resolved against
    // THIS document's own registry, falling all the way back to today's
    // existing global default (`--ox-color-accent`) when neither resolves,
    // so a plain `:::toggle` with no attributes renders byte-for-byte the
    // same as before this existed. Deliberately NOT modeled on
    // `OxToggleNode` (Editing mode) at all — these two attrs are silently
    // dropped if a toggle using them is ever opened and re-saved through
    // the WYSIWYG editor, same as `:::grid`'s own un-modeled attributes
    // while editing (see the `oxmarkdown` skill) — acceptable because the
    // real authoring surface for this (website pages, including FAQs) is
    // the raw-markdown split editor, never the WYSIWYG one.
    const toggleAccent = resolveSwatchRole({
      role: "border",
      explicit: toggleAttrs.border,
      palette: toggleAttrs.palette,
      registry: ctx.swatchRegistry,
      fallback: "var(--ox-color-accent)",
    });
    return (
      <details
        key={key}
        className="ox-toggle"
        open={toggleAttrs.collapsed !== "true"}
        style={{ "--ox-toggle-accent": toggleAccent } as CSSProperties}
      >
        <summary className="ox-toggle-summary">{renderNodes(titleChildren, ctx)}</summary>
        <div className="ox-toggle-body">{renderBlockNodes(bodySource, ctx)}</div>
      </details>
    );
  }

  // `:::grid{columns="N"}` / `::col` — a basic side-by-side layout, built
  // the same way `:::toggle` is: a first-class, always-available built-in
  // (not a caller-registered directive from `oxmarkdown/directiveRegistry.ts`),
  // so it works out of the box on any page with no wiring. STATIC/
  // Interacting-mode ONLY — Editing mode has no dedicated preview for it
  // and falls back to the same generic "Unknown block" placeholder any
  // other unregistered container directive shows there (`editingNodes.tsx`'s
  // `OxDirectiveDecorator`). Nothing is destroyed by that — the underlying
  // markdown round-trips losslessly regardless (`OxDirectiveNode` holds the
  // real mdast node) — it just isn't rendered as a real grid while typing.
  // A stray `::col` used outside a `:::grid{...}` falls through to the
  // ordinary "unknown directive" rendering below, same as any other
  // directive misuse.
  if (node.type === "containerDirective" && node.name === "grid") {
    const cells = splitGridCells(node.children);
    const columns = clampGridColumns(directiveAttrs(node).columns, cells.length);
    return (
      <div
        key={key}
        className="ox-grid-directive"
        style={{ "--ox-grid-columns": columns } as CSSProperties}
      >
        {cells.map((cellNodes, i) => (
          <div key={i} className="ox-grid-cell">
            {renderBlockNodes(cellNodes, ctx)}
          </div>
        ))}
      </div>
    );
  }

  // `:::gallery{max-columns="N"}` — a basic photo grid, same built-in
  // category as `:::grid` above (not a caller-registered directive — see
  // that case's own comment for why). Deliberately built on ORDINARY
  // markdown images (`![alt](url)`) as the container's children, not a
  // new per-photo leaf directive — this is what lets a gallery degrade to
  // a plain sequence of individually-viewable images on any renderer that
  // doesn't understand the `gallery` directive at all. STATIC/
  // Interacting-mode ONLY, same deliberate limitation as `:::grid` (see
  // that case's comment) — Editing mode shows the generic "Unknown block"
  // placeholder instead; nothing is lost, the real mdast node round-trips
  // losslessly through export either way.
  if (node.type === "containerDirective" && node.name === "gallery") {
    const media = collectGalleryMedia(node.children);
    // No photos/videos found at all (e.g. a caller left it empty, or
    // every child is some other kind of content — a plain link to a
    // non-media file, ordinary prose) — degrade to plain content instead
    // of an empty box, same as any other unregistered container
    // directive. A gallery only ever holds photos/videos; anything else
    // belongs outside it as normal text, so it's rendered here rather
    // than silently dropped.
    if (media.length === 0) {
      return <Fragment key={key}>{renderBlockNodes(node.children, ctx)}</Fragment>;
    }
    return renderGalleryGrid(media, directiveAttrs(node)["max-columns"], key, null, ctx.annotations);
  }

  // `::gallery{folder="..."}` — the LEAF-directive sibling of the
  // container form just above: same visual result (a titled photo grid),
  // but the photos are resolved from a named vault FOLDER instead of
  // being written out as inline `![alt](url)` images — see
  // `oxmarkdown-core/galleryDirective.ts`'s header for why both exist
  // under the same name. Built-in, same category as `::file`/`::card`
  // above (not a caller-registered directive), and STATIC/Interacting-mode
  // ONLY like the container form — Editing mode shows the generic
  // "Unknown block" placeholder instead, same deliberate limitation.
  // Renders nothing (not an empty box, not an error marker) when
  // `resolveGalleryFolder` is omitted, the folder name doesn't resolve, or
  // it resolves to zero images — the folder may just not exist yet, or
  // this render context (e.g. the styles/demo page) may have no vault
  // behind it at all.
  if (node.type === "leafDirective" && node.name === "gallery") {
    const attrs = directiveAttrs(node);
    const images = ctx.resolveGalleryFolder?.(attrs.folder ?? "");
    if (!images || images.length === 0) return null;
    return renderGalleryGrid(
      images.map((img) => ({ url: img.url, alt: img.name, title: null, kind: img.kind ?? "image" })),
      undefined,
      key,
      attrs.title ?? null,
    );
  }

  // `::video{url="..."}` / `::video{fileId="..."}` — same built-in category
  // as `::file`/`::gallery` above: STATIC/Interacting-mode rendering only,
  // with no Editing-mode insertion UI at all (see the "Video embed
  // directive" garden seed) — a video is always hand-written into the
  // markdown after it already exists (a self-hosted file uploaded via the
  // `nopal` CLI, or an existing YouTube link), the same way
  // `::gallery{folder="..."}` references an existing vault folder nobody
  // "inserted" through the UI either. See `VideoDirectiveStatic`'s own
  // comment for the `url`-vs-`fileId`/"render nothing" rules.
  if (node.type === "leafDirective" && node.name === "video") {
    return <VideoDirectiveStatic key={key} node={node} directives={ctx.directives} videoViewUrl={ctx.videoViewUrl} />;
  }

  const attrs = directiveAttrs(node);
  const renderer = ctx.directives?.[node.name];

  if (node.type === "containerDirective") {
    const rendered = <Fragment key="inner">{renderBlockNodes(node.children, ctx)}</Fragment>;
    // Unregistered container name: still show the content, just without
    // whatever wrapper the registry would have added — matches how an
    // unrecognized HTML element degrades to its children in the browser.
    // Not interactive yet — nested-interactable selection inside a container
    // is TODO 5 in the oxmarkdown skill, deferred until Editing mode exists.
    if (!renderer) return <Fragment key={key}>{rendered}</Fragment>;
    const registered = renderer({ attrs, label: null, children: rendered, resolveSwatchRole: boundResolveSwatchRole(ctx) });
    // Attach `key` directly onto the registry's OWN returned element via
    // `cloneElement`, rather than wrapping it in another `<Fragment
    // key={key}>` (as this used to, unconditionally) — a `<Fragment>` can't
    // carry a `className`/`style`/any other DOM prop, so wrapping one
    // around whatever a registered container directive returns silently
    // drops any prop THIS renderer might ever need to reach that real host
    // element directly (previously: the old blank-line-driven margin
    // mechanism's `ox-no-gap-before` class, now removed entirely — see
    // `renderBlockNodes`'s own comment; kept this `cloneElement` regardless,
    // since some future need to reach a container directive's real DOM
    // node directly is entirely plausible again). Falls back to the old
    // Fragment-wrapping only if a registry entry doesn't return a single
    // real element (an array, a string, ...), which `cloneElement` can't
    // attach a key to directly.
    return isValidElement(registered) ? cloneElement(registered, { key }) : <Fragment key={key}>{registered}</Fragment>;
  }

  const content = renderer ? (
    renderer({ attrs, label: null, resolveSwatchRole: boundResolveSwatchRole(ctx) })
  ) : node.type === "leafDirective" ? (
    <div className="ox-directive-unknown ox-directive-unknown--block">
      Unknown block: ::{node.name}
    </div>
  ) : (
    <span className="ox-directive-unknown">:{node.name}</span>
  );

  if (ctx.interactive) {
    return (
      <InteractiveDirective key={key} node={node} attrs={attrs} interactive={ctx.interactive}>
        {content}
      </InteractiveDirective>
    );
  }
  return <Fragment key={key}>{content}</Fragment>;
}

// ── File directive (`::file{...}`) ────────────────────────────────────
// A fixed-size placeholder thumbnail plus a caption alongside it, always
// its own full block row (`display: flex`, never `inline-block` — unlike
// every OTHER directive, which shrink-to-fit via `InteractiveDirective`).
// Bypasses `InteractiveDirective`'s generic attrs-popover entirely: a
// raw-text-field editor for `caption` would be redundant with (and
// confusing next to) the real rendering right there, and `name` is just
// the file's own original filename — not something to hand-edit at all.
// See `oxmarkdown/fileDirective.ts` for why this is a built-in
// interactable, not a caller-registered directive.

/** Just the X mark from the provided artwork — CircleButton itself
 * supplies the circular hover background/border (`variant="red"`, see
 * `packages/stamps/src/circleButton.css.ts`), so only the two crossing
 * strokes are needed here, not the circle that came with them in the
 * original combined default/hover reference image. `stroke="currentColor"`
 * (swapped from the original hardcoded `#A63B31`, which is `--red`'s own
 * hex value) so it inherits whatever color the `red` variant sets, same
 * adaptation as the "add file" paperclip icon. Paths otherwise UNCHANGED
 * from what was given;
 * `viewBox` cropped to "0 0 36 36" (the default X's own coordinates
 * already sit centered within that — confirmed against the reference
 * artwork's hover-state circle, `rx=17.5`/35px, positioned identically
 * relative to ITS OWN X once the +44px horizontal offset between the
 * two is subtracted) — matching CircleButton's 36px default size. */
function RemoveFileIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M9.99805 25.0003L24.1276 11" stroke="currentColor" strokeWidth="2" />
      <path d="M26.0022 24.8008L11.457 11.2005" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

/** Shared presentational shell — both the STATIC path here and the LIVE
 * Editing-mode path (`oxmarkdown/editingNodes.tsx`) render this same
 * layout, differing only in what `caption` node they pass in (plain
 * rendered markdown here; a real nested `<OxEditor>` there) and whether
 * `onRemove` is supplied at all (only Editing mode can remove content —
 * the static/Interacting-mode path passes nothing, so no button renders).
 *
 * `contentEditable={false}` on the root: without it, a click inside the
 * thumbnail (plain presentational `<div>`, no real text/Lexical node
 * behind it) could still place a native caret there — `OxDirectiveNode`'s
 * own wrapper element doesn't set this itself (unlike `OxOpaqueNode`,
 * which does), so this directive's OWN rendered content has to. The
 * caption's nested `<OxEditor>` (Editing mode) is unaffected — a nested
 * `contenteditable="true"` region works normally inside a
 * `contenteditable="false"` ancestor, confirmed directly (same reasoning
 * that makes nesting one live Lexical editor inside another safe at all;
 * see the oxmarkdown skill). */
/** The short label on a non-picture file's tile: the filename's extension
 * ("PDF", "XLSX"), or a word from the content type when the name has no
 * usable one, or "FILE". Pure, so a test can hold it to the cases. */
export function fileKindLabel(name: string, contentType?: string): string {
  const ext = /\.([A-Za-z0-9]{1,5})$/.exec(name)?.[1];
  if (ext) return ext.toUpperCase();
  const subtype = contentType?.split("/")[1]?.split(/[.+;]/)[0];
  if (subtype && /^[a-z0-9-]{1,6}$/i.test(subtype) && subtype !== "octet-stream") return subtype.toUpperCase();
  return "FILE";
}

/** Repeatedly tries to preload `src` as a real `<img>` decode (never
 * assumed from a redirect's 200/302 alone), backing off between
 * attempts — the only way to know a video's poster or an image's thumb
 * rendition has actually finished (`/api/vault/rendition/:id`'s own doc
 * comment: "the gap between an upload and its rendition is seconds",
 * and a video has NO fallback at all until its poster exists, a plain
 * 404). Returns the src once it has ACTUALLY LOADED — never the raw
 * `src` itself — so a caller can swap to it with zero flash/half-loaded
 * frame. A cache-busting `_try=N` param defeats a browser caching the
 * EARLY 404 response for a video's not-yet-made poster. Gives up
 * silently after the last delay; the caller's existing fallback (a local
 * preview, or the plain kind-label tile) takes over. */
function usePreloadableRemoteSrc(src: string | undefined): string | undefined {
  const RETRY_DELAYS_MS = [0, 2000, 5000, 10000];
  const [readySrc, setReadySrc] = useState<string | undefined>(undefined);
  useEffect(() => {
    setReadySrc(undefined);
    if (!src) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const attempt = (i: number) => {
      const img = new Image();
      const tried = `${src}${src.includes("?") ? "&" : "?"}_try=${i}`;
      img.onload = () => {
        if (!cancelled) setReadySrc(tried);
      };
      img.onerror = () => {
        if (cancelled || i + 1 >= RETRY_DELAYS_MS.length) return;
        timer = setTimeout(() => attempt(i + 1), RETRY_DELAYS_MS[i + 1]);
      };
      img.src = tried;
    };
    attempt(0);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [src]);
  return readySrc;
}

/** Exported for the Stamps guide's "Loading" section (`maker_.stamps.tsx`)
 * — a static, hand-composed illustration of a video's READY tile reuses
 * this exact glyph rather than a duplicated copy, so it can never drift. */
export function PlayGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M8 5v14l11-7z" />
    </svg>
  );
}

/** A determinate progress bar along the bottom of an in-flight upload's
 * thumbnail — replaces the old plain spinner (2026-11-01). `fraction` is
 * best-effort real byte progress for a chunked (≥100 MB) upload
 * (`vaultUpload.ts`), but a plain `fetch()`-based small upload has no
 * browser API for incremental progress at all, so it only ever reports
 * once, at 1, right before resolving — undefined (rendered as an empty
 * track) covers both "hasn't reported yet" and "never wired up". */
function UploadProgressBar({ fraction }: { fraction?: number }) {
  const pct = Math.round(Math.max(0, Math.min(1, fraction ?? 0)) * 100);
  return (
    <div className="ox-file-progress-track" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Uploading">
      <div className="ox-file-progress-fill" style={{ width: `${pct}%` }} />
    </div>
  );
}

export function FileDirectiveLayout({
  name,
  fileId,
  contentType,
  uploadError,
  uploadErrorMessage,
  localPreviewSrc,
  onLocalPreviewConsumed,
  uploadProgress,
  onRetry,
  caption,
  onRemove,
}: {
  name: string;
  /** The uploaded vault file's id, once known — undefined while an
   * upload is still in flight (or if this content came from a caller
   * that never wired up real uploads at all, e.g. the visual mockup). */
  fileId?: string;
  contentType?: string;
  /** Set once `onUploadFile` rejects — see `oxmarkdown/fileDirective.ts`.
   * Shown as a plain placeholder with a title explaining what happened,
   * rather than looking identical to "still uploading" forever. */
  uploadError?: boolean;
  /** The real `Error#message` (or a generic fallback) a failed upload
   * left behind — a PERSISTED directive attribute (unlike the local
   * preview/progress below), since it's meaningful to see later, by
   * anyone, not just in this tab during this session. */
  uploadErrorMessage?: string;
  /** An instant, client-only preview of the picked file (its own object
   * URL for a photo, a captured first frame for a video) — see
   * `oxmarkdown/localFilePreview.ts`. Only ever present in the SAME
   * browser tab that picked the file; undefined for a static/other-
   * viewer render, or once no longer needed. */
  localPreviewSrc?: string;
  /** Called once the REAL rendition has been preloaded and swapped in —
   * the caller's cue to release `localPreviewSrc`'s object/data URL. */
  onLocalPreviewConsumed?: () => void;
  /** 0 to 1 — see `UploadProgressBar`/`oxmarkdown/localFilePreview.ts`'s
   * progress store. Undefined renders an empty (0%) track, same as
   * omitting it entirely. */
  uploadProgress?: number;
  /** Re-attempts a failed upload with the same file — omitted (no Retry
   * shown) for a static/read-only render, same as `onRemove`. */
  onRetry?: () => void;
  caption: ReactNode;
  onRemove?: () => void;
}) {
  const { original, remoteSrc, isImage, isVideo, scoped, vaultLinks } = useFilePreview(fileId, contentType);
  // The modal owns its own "is it open" state right here rather than in
  // either caller (`FileDirectiveStatic`/`OxDirectiveDecorator`) — both
  // paths get the zoom behavior for free this way, with zero per-caller
  // wiring. While open, the caption moves INTO the modal (see below) —
  // it's the exact same `caption` node either place, so it must never be
  // rendered in both slots at once (two mounted copies of the same live
  // `<OxEditor>` caption would drift out of sync the moment either one is
  // typed in, since each mounts its own independent Lexical state from
  // the same initial `markdown` prop). Moving it costs a remount (a
  // typing cursor mid-caption resets), an acceptable trade-off for reusing
  // the one real editor instance instead of running two.
  const [zoomed, setZoomed] = useState(false);
  const preloadedRemoteSrc = usePreloadableRemoteSrc(remoteSrc);
  useEffect(() => {
    if (preloadedRemoteSrc) onLocalPreviewConsumed?.();
  }, [preloadedRemoteSrc, onLocalPreviewConsumed]);
  // The real rendition once it has actually loaded; the local preview as
  // a bridge before then (while uploading, AND while uploaded but still
  // waiting on the worker's own rendition — a video in particular has no
  // other fallback at all until its poster exists). A picture that will
  // not load at all is drawn as a file, like one that is not a picture
  // (`useLoadFailed`).
  const displaySrc = preloadedRemoteSrc ?? localPreviewSrc;
  const preview = useLoadFailed(displaySrc);
  const isMediaKind = isImage || isVideo;
  const showRealImage = isImage && !!fileId && !!preloadedRemoteSrc && !preview.failed;
  const showVideoTile = isVideo && !!original && (!!scoped || (!!displaySrc && !preview.failed));
  // Confirmed broken (e.g. HEIC this browser can't decode at all, neither
  // the local pick nor the server's own original-as-fallback) — the only
  // case a photo/video still falls through to the generic file row below.
  // NOT the same as "nothing to show YET" (`!displaySrc`), which gets the
  // fixed-size placeholder instead (see `showMediaPlaceholder`) —
  // `useLoadFailed` only ever reports failure for a `src` it actually
  // tried, so this stays false while `displaySrc` is still undefined.
  const mediaPreviewBroken = isMediaKind && !!displaySrc && preview.failed;
  // The local preview bridges BOTH while uploading (no `fileId` yet) AND
  // after (`fileId` landed but the worker's own rendition hasn't
  // preloaded yet) — gating this on `!fileId` (as it once did) made the
  // card disappear the instant upload finished, each time flashing over
  // to the generic file row for a moment before the real thumb preloaded
  // and swapped back in. Never gated on `fileId` at all now.
  const showBridgingPreview = isMediaKind && !showRealImage && !showVideoTile && !!displaySrc && !preview.failed;
  // Genuinely nothing to show yet (a different tab/session with no local
  // preview, before the real rendition has preloaded) — a fixed-size,
  // solid-background box in the exact same spot the real picture will
  // take, rather than the generic file row's different shape (which is
  // what caused the visible layout shift/flicker this was built to fix).
  const showMediaPlaceholder = isMediaKind && !mediaPreviewBroken && !showRealImage && !showVideoTile && !showBridgingPreview;
  // Whether there's an actual (or soon-to-be) picture to show at all —
  // decides which of the two shapes this directive takes (see
  // `.ox-file-directive`'s own CSS comment). Only a confirmed-broken
  // photo/video, or an actual non-picture file, gets the compact
  // icon+name row instead of the fixed 74px box.
  const showMediaCard = showRealImage || showVideoTile || showBridgingPreview || showMediaPlaceholder;
  const KindIcon = fileKindIcon(name, contentType);
  const fileRowContent = (
    <>
      {/* Same 74px-wide column a photo/video's own thumb occupies, the
          icon right-aligned within it — the icon's right edge lines up
          with a thumb's, and the name after it starts at the same X a
          caption does (`.ox-file-icon-slot`, `oxmarkdown.css`). */}
      <span className="ox-file-icon-slot">
        <KindIcon width={24} height={24} aria-hidden="true" />
      </span>
      <span className="ox-file-name-label" title={name}>
        {name}
      </span>
    </>
  );
  return (
    <div className={`ox-file-directive ${showMediaCard ? "ox-file-media" : "ox-file-plain"}`} contentEditable={false}>
      {showRealImage ? (
        <img
          ref={preview.ref}
          onError={preview.onError}
          className="ox-file-thumb"
          src={displaySrc}
          alt={name}
          title={name}
          draggable={false}
          role="button"
          tabIndex={0}
          onClick={() => setZoomed(true)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              setZoomed(true);
            }
          }}
        />
      ) : showVideoTile ? (
        // A video, uploaded — its poster once the worker has made one,
        // bridging on the local first-frame capture until then. Opens the
        // original; purely a nicer, type-identifiable thumbnail, not an
        // inline player (see the `graphlog`/`oxmarkdown` skills' own
        // gallery video embed for where that already exists).
        <a
          className="ox-file-thumb ox-file-tile ox-file-tile--media"
          href={original}
          target="_blank"
          rel="noopener noreferrer"
          title={`Open ${name}`}
          draggable={false}
        >
          {scoped ? (
            <video className="ox-file-tile-media" src={original} muted playsInline preload="metadata" aria-label={name}
              onLoadedData={onLocalPreviewConsumed} />
          ) : <img ref={preview.ref} onError={preview.onError} className="ox-file-tile-media" src={displaySrc} alt={name} draggable={false} />}
          <span className="ox-file-tile-play" aria-hidden="true">
            <PlayGlyph />
          </span>
        </a>
      ) : showBridgingPreview ? (
        // Still uploading, OR just uploaded but the worker's own rendition
        // hasn't preloaded yet (gated on neither `fileId` alone, so this
        // keeps showing right through that handoff instead of flashing to
        // the generic file row for a moment — the fix for the
        // disappear/reappear flicker) — THIS tab picked the file itself,
        // so show its own bytes (a photo's real pixels, a video's first
        // frame) instead of a blank box, with a progress bar along the
        // bottom, or the same "failed" treatment as the placeholder below,
        // overlaid on top of it.
        <div
          className="ox-file-thumb ox-file-thumb--preview"
          title={uploadError ? `${name}: upload failed` : name}
          data-upload-error={uploadError ? "true" : undefined}
        >
          <img ref={preview.ref} onError={preview.onError} className="ox-file-tile-media" src={displaySrc} alt={name} draggable={false} />
          {uploadError ? (
            <span className="ox-file-tile-kind ox-file-tile-kind--overlay">failed</span>
          ) : (
            <UploadProgressBar fraction={uploadProgress} />
          )}
        </div>
      ) : showMediaPlaceholder ? (
        // A photo/video with genuinely nothing to show yet — no local
        // preview (a different tab/session watching this upload happen),
        // and the real rendition hasn't preloaded. The exact same
        // fixed-size box (`.ox-file-thumb`'s own solid background color
        // doubles as the placeholder, no extra CSS needed) real content
        // will land in, so nothing shifts when it does.
        <div
          className="ox-file-thumb"
          title={uploadError ? `${name}: upload failed` : name}
          data-upload-error={uploadError ? "true" : undefined}
        >
          {uploadError ? <span className="ox-file-tile-kind">failed</span> : !fileId ? <UploadProgressBar fraction={uploadProgress} /> : null}
        </div>
      ) : fileId && vaultLinks ? (
        // Uploaded, but not a picture (a PDF, a spreadsheet), or a
        // photo/video this browser couldn't draw at all (e.g. HEIC on
        // Chrome) — the compact row, opening the original.
        <a className="ox-file-inline" href={`/api/vault/view/${fileId}`} target="_blank" rel="noopener noreferrer" title={`Open ${name}`} draggable={false}>
          {fileRowContent}
        </a>
      ) : (
        // No id yet (a non-picture file uploading, or failed) — the same
        // compact row, not yet a link. Before 2026-10-13 this kind of file
        // was the same blank square as an upload still in flight, so a
        // finished PDF and a stuck upload were indistinguishable; before
        // 2026-11-01 it was a big empty 74px box either way, the same
        // footprint a photo/video thumb gets, for a kind of attachment
        // that never had a picture to show in the first place.
        <div className="ox-file-inline" title={uploadError ? `${name}: upload failed` : name} data-upload-error={uploadError ? "true" : undefined}>
          {fileRowContent}
        </div>
      )}
      {!showMediaCard && !fileId && !uploadError && (
        <div className="ox-file-inline-progress-wrap">
          <UploadProgressBar fraction={uploadProgress} />
        </div>
      )}
      <div className="ox-file-caption">
        {/* A photo/video names itself here ONLY on a failure — not useful
            otherwise, right beside a picture that already speaks for
            itself. Order: name, then the real reason, then the caption
            editor below both. A non-picture file already named itself
            beside its icon above, so it isn't repeated here. */}
        {showMediaCard && uploadError && (
          <div className="ox-file-name-label" title={name}>
            {name}
          </div>
        )}
        {uploadError && (
          <div className="ox-file-error-message">
            {uploadErrorMessage || "Upload failed."}
            {onRetry && (
              <button type="button" className="ox-file-retry-link" onClick={onRetry}>
                Retry
              </button>
            )}
          </div>
        )}
        {zoomed ? null : caption}
      </div>
      {onRemove && (
        // A dedicated `--ox-grid`-wide (41px) slot, centering the 36px
        // button within it — CircleButton sets its own width/height via
        // an inline style (from its `size` prop), which a CSS class can
        // never override, so the centering has to live on this WRAPPER
        // instead of trying to resize the button itself.
        <div className="ox-file-remove-slot">
          <CircleButton
            variant="red"
            onClick={onRemove}
            aria-label={`Remove ${name}`}
          >
            <RemoveFileIcon />
          </CircleButton>
        </div>
      )}
      {zoomed && showRealImage && original && (
        <FileImageModal
          name={name}
          src={original}
          caption={caption}
          onClose={() => setZoomed(false)}
        />
      )}
    </div>
  );
}

/** The enlarged view opened by clicking a `::file{...}` image thumbnail —
 * see the oxmarkdown skill's file-directive section. Two independent
 * concerns:
 *
 *   1. A modal overlay (a Surface panel on a dimmed backdrop, closes on
 *      Escape or a backdrop click — same conventions as `Modal.tsx`,
 *      though this needs its own shell rather than reusing that
 *      component: `Modal.tsx`'s panel caps out at a fixed 400px width,
 *      wrong for a photo that should get as much of the screen as it can).
 *   2. Two-step zoom: opens "fit" (as large as it can get without ever
 *      upscaling past the image's real size — plain `max-width`/
 *      `max-height: 100%` on the `<img>`), then a click enlarges to true
 *      100% (1 image pixel = 1 screen pixel), which can then need
 *      scrolling. If the image was never scaled down to fit in the first
 *      place (it's simply smaller than the space available), "fit" and
 *      "100%" are the same picture — `canZoomFurther` stays false and no
 *      second click/zoom-cursor is offered at all, per the product
 *      requirement: a small image should just always show at its real
 *      size, never artificially upscaled.
 */
function FileImageModal({
  name,
  src,
  caption,
  onClose,
}: {
  name: string;
  src: string;
  caption: ReactNode;
  onClose: () => void;
}) {
  const [zoomedIn, setZoomedIn] = useState(false);
  const [canZoomFurther, setCanZoomFurther] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  // Re-checked on load (natural size just became known) and on resize
  // (whether "fit" needs to downscale at all can change with the
  // viewport) — never while `zoomedIn` (the image renders at its natural
  // size then, so it'd always read as "can't zoom further" and could
  // otherwise flip `canZoomFurther` off mid-zoom on a resize, stranding
  // the user unable to zoom back out). Memoized on `zoomedIn` specifically
  // so the resize listener below always sees the CURRENT value rather than
  // whatever it was when the listener was first attached.
  const checkZoomable = useCallback(() => {
    const img = imgRef.current;
    if (!img || zoomedIn) return;
    setCanZoomFurther(img.naturalWidth > img.clientWidth || img.naturalHeight > img.clientHeight);
  }, [zoomedIn]);

  useEffect(() => {
    checkZoomable();
    window.addEventListener("resize", checkZoomable);
    return () => window.removeEventListener("resize", checkZoomable);
  }, [checkZoomable]);

  return (
    <div className="ox-file-modal-backdrop" onClick={onClose}>
      <div
        className={`ox-file-modal ${surfaceBase}`}
        role="dialog"
        aria-modal="true"
        aria-label={name}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="ox-file-modal-close-slot">
          <CircleButton onClick={onClose} aria-label="Close">
            <RemoveFileIcon />
          </CircleButton>
        </div>
        <div className="ox-file-modal-image-area">
          <img
            ref={imgRef}
            src={src}
            alt={name}
            className={`ox-file-modal-image${zoomedIn ? " ox-file-modal-image--full" : ""}`}
            onLoad={checkZoomable}
            onClick={() => canZoomFurther && setZoomedIn((z) => !z)}
            style={{ cursor: canZoomFurther ? (zoomedIn ? "zoom-out" : "zoom-in") : "default" }}
          />
        </div>
        <div className="ox-file-modal-caption">{caption}</div>
      </div>
    </div>
  );
}

/** The read-only path: a plain `OxRenderer` with no `interactive`, or
 * Interacting mode (which never allows free-form typing — see the
 * oxmarkdown skill's Interacting-vs-Editing model) — so the caption is
 * just rendered markdown, the same static way anything else here is,
 * never a live editor. */
/** Which id a `::file` loads by: the project's copy where the caller
 * knows one (`servedFileIds`), otherwise its own. Own-key lookup: the id
 * is text a writer can type. */
function servedFileId(fileId: string | undefined, servedFileIds?: Record<string, string>): string | undefined {
  if (!servedFileIds || !fileId) return fileId;
  return Object.hasOwn(servedFileIds, fileId) ? servedFileIds[fileId] : undefined;
}

/** Photos from `::file` lines in a grid the width of the text: three
 * across, two on a phone, every one the same square, as on the Photos tab
 * (2026-10-02). A click opens the same zoom a single file row does. */
function FilePhotoGrid({
  nodes,
  servedFileIds,
  directives,
}: {
  nodes: DirectiveNode[];
  servedFileIds?: Record<string, string>;
  directives?: DirectiveRegistry;
}) {
  return (
    <div className="ox-gallery-directive ox-file-photos">
      {nodes.map((node, i) => {
        const attrs = directiveAttrs(node);
        const captionDoc = attrs.caption ? parseOxDocument(attrs.caption) : null;
        return (
          <FilePhotoTile
            key={i}
            name={attrs.name ?? "photo"}
            fileId={servedFileId(attrs.fileId, servedFileIds)}
            caption={captionDoc ? <OxStaticNodes nodes={captionDoc.children} directives={directives} /> : null}
          />
        );
      })}
    </div>
  );
}

function FilePhotoTile({ name, fileId, caption }: { name: string; fileId?: string; caption: ReactNode }) {
  const [zoomed, setZoomed] = useState(false);
  const { original, remoteSrc, isImage } = useFilePreview(fileId, "image/jpeg");
  const src = isImage ? remoteSrc : undefined;
  const load = useLoadFailed(src);
  return (
    <figure className="ox-gallery-item" contentEditable={false}>
      {!src || load.failed ? (
        <div className="ox-photo-missing" role="img" aria-label={name} title={name} />
      ) : (
        <img
          ref={load.ref}
          onError={load.onError}
          src={src}
          alt={name}
          title={name}
          loading="lazy"
          draggable={false}
          role="button"
          tabIndex={0}
          onClick={() => setZoomed(true)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              setZoomed(true);
            }
          }}
        />
      )}
      {caption && !zoomed && <figcaption>{caption}</figcaption>}
      {zoomed && original && <FileImageModal name={name} src={original} caption={caption} onClose={() => setZoomed(false)} />}
    </figure>
  );
}

function FileDirectiveStatic({
  node,
  directives,
  servedFileIds,
}: {
  node: DirectiveNode;
  directives?: DirectiveRegistry;
  servedFileIds?: Record<string, string>;
}) {
  const attrs = directiveAttrs(node);
  const fileId = servedFileId(attrs.fileId, servedFileIds);
  const captionDoc = attrs.caption ? parseOxDocument(attrs.caption) : null;
  return (
    <FileDirectiveLayout
      name={attrs.name ?? "file"}
      fileId={fileId}
      contentType={attrs.contentType}
      uploadError={attrs.uploadError === "1"}
      uploadErrorMessage={attrs.uploadErrorMessage}
      caption={
        captionDoc ? <OxStaticNodes nodes={captionDoc.children} directives={directives} /> : null
      }
    />
  );
}

// ── Card directive (`::card{file="..."}`) ──────────────────────────────
// A Card's own vault file is mounted here as a whole nested document, not
// a small caption like `::file{...}` — see `oxmarkdown/cardDirective.ts`
// for why its content is resolved from OUTSIDE (`resolveCard`) rather than
// stored in an attribute. Shares one layout shell (header + content slot)
// across both the static path here and the live Editing-mode path
// (`oxmarkdown/editingNodes.tsx`).

/** `contentEditable={false}` on the root for the SAME reason
 * `FileDirectiveLayout` needs it: the header (project name/link) is
 * presentational, not real editable text, so without this a click there
 * could still place a native caret. The nested content area is
 * unaffected — a real editable region works normally inside a
 * `contenteditable="false"` ancestor (confirmed already for `::file`'s
 * caption; see the oxmarkdown skill). */
export function CardDirectiveLayout({
  projectName,
  projectHref,
  content,
  onRemove,
  pending,
}: {
  projectName: string;
  projectHref: string;
  content: ReactNode;
  onRemove?: () => void;
  /** True while this Card is still an optimistic placeholder — see
   * `ResolvedCard.pending` (`oxmarkdown/cardDirective.ts`). Dims the whole
   * card and disables interaction with its content area (the header's
   * "open project" link stays live — its href is already the real,
   * known folder id, nothing about it is actually pending). */
  pending?: boolean;
}) {
  return (
    <div
      className={`ox-card-directive ${surfaceBase}${pending ? " ox-card-directive--pending" : ""}`}
      contentEditable={false}
    >
      <div className="ox-card-header">
        <div className="ox-card-header-info">
          <span className="font-bold purple-light-text truncate">{projectName}</span>
          <a href={projectHref} className="text-xs ox-card-open-link">
            open project →
          </a>
        </div>
        {onRemove && (
          <CircleButton
            variant="red"
            onClick={onRemove}
            aria-label={`Remove ${projectName} card`}
          >
            <RemoveFileIcon />
          </CircleButton>
        )}
      </div>
      <div className="ox-card-content">{content}</div>
    </div>
  );
}

/**
 * The read-only path — used both by a fully passive `OxRenderer` (no
 * `interactive` at all, e.g. a public unauthenticated view) AND by
 * Interacting mode (`interactive` present). The two render the card's
 * OWN content differently:
 *
 * - No `interactive` at all: plain static markdown via `OxStaticNodes`,
 *   matching how the REST of a non-interactive render behaves — no live
 *   interaction of any kind, anywhere.
 * - `interactive` present: the caller wants SOME live interaction
 *   elsewhere in this document (task checkboxes, directive popovers), so
 *   the card's own content gets a REAL nested `<OxEditor mode="interacting">`
 *   instead of a second, bespoke static-render path — its own checkboxes/
 *   file thumbnails all keep working, and edits (a checkbox toggle) flow
 *   into `resolved.onChange`, never the OUTER document's `onChange`.
 *   Reusing THE component (via `OxEditorContext`, avoiding a circular
 *   import — see that file) rather than reimplementing Interacting mode's
 *   own selection/commit logic a second time here.
 */
function CardDirectiveStatic({
  node,
  directives,
  interactive,
  resolveCard,
}: {
  node: DirectiveNode;
  directives?: DirectiveRegistry;
  interactive?: OxInteractive;
  resolveCard?: CardResolver;
}) {
  const attrs = directiveAttrs(node);
  const resolved = resolveCard?.(attrs.file);
  const OxEditorComponent = useContext(OxEditorContext);

  if (!resolved) {
    // Still loading, or this render context has no card data at all (e.g.
    // no `resolveCard` was ever supplied) — show the shell so the row's
    // presence is still visible rather than silently vanishing.
    return (
      <CardDirectiveLayout
        projectName="Card"
        projectHref="#"
        content={<span className="subtle-text">Loading card…</span>}
      />
    );
  }

  // An OPTIMISTIC placeholder (see `ResolvedCard.pending`'s own header) —
  // `projectName`/`projectHref` are already the REAL values (known
  // client-side without the server), so the header shows correctly right
  // away; only the content area defers to the real thing landing, rather
  // than mounting a live editor against a card that doesn't exist yet.
  if (resolved.pending) {
    return (
      <CardDirectiveLayout
        projectName={resolved.projectName}
        projectHref={resolved.projectHref}
        pending
        content={<span className="subtle-text">Creating card…</span>}
      />
    );
  }

  if (interactive && OxEditorComponent) {
    return (
      <CardDirectiveLayout
        projectName={resolved.projectName}
        projectHref={resolved.projectHref}
        content={
          <OxEditorComponent
            mode="interacting"
            markdown={resolved.markdown}
            onChange={resolved.onChange}
            directives={directives}
          />
        }
      />
    );
  }

  const cardDoc = parseOxDocument(resolved.markdown);
  return (
    <CardDirectiveLayout
      projectName={resolved.projectName}
      projectHref={resolved.projectHref}
      content={<OxStaticNodes nodes={cardDoc.children} directives={directives} />}
    />
  );
}

// ── Ref directive (`:ref{...}`) ─────────────────────────────────────────
// A read-only attribution mark — see `oxmarkdown-core/src/refDirective.ts`
// for the attribute shape and the `graphlog` skill for who writes these
// (GraphLog's `sync-graph` stage, into `Graph/graph-log-YYYY-MM-DD.md`).
// Two renderings, both decided purely by the `verbose` attribute (never by
// rendering context) per the skill's own resolved decision:
//   - verbose="true" (graph-log entries only): fully spelled-out plain
//     inline text, no popover — there's nothing hidden to reveal.
//   - omitted/false (everywhere else): a single `*` glyph; click/tap opens
//     a small read-only popover with Name/Datetime/Location. This directive
//     is never editable by a human (GraphLog is the only writer), so unlike
//     every OTHER directive it does NOT go through `InteractiveDirective`'s
//     generic attrs-editing popover further below — the popover here has no
//     input fields, just plain text/links, and open/close is purely local
//     component state rather than `ctx.interactive`'s selection model.

/** Formats an ISO datetime for display — e.g. "Aug 17, 2026, 2:30 PM".
 * Falls back to the raw string if it doesn't parse, rather than showing
 * "Invalid Date" for a malformed/foreign `:ref{...}`.
 *
 * Pinned to an explicit locale AND `timeZone: "UTC"` (never the viewer's
 * own, and never `undefined`) — `toLocaleString(undefined, ...)` resolves
 * to whatever locale/timezone the RUNTIME is in, which is the server's
 * during SSR and the browser's during hydration; those two disagree
 * (confirmed directly — this shipped as a real hydration-mismatch bug on
 * `/styles/oxmarkdown` once already), so React throws a hydration
 * error the moment the client's re-render produces different text than
 * what the server sent down. Same fix `profile.tsx`'s
 * `formatSignedAt` already applies for the same reason — see its own
 * comment. */
function formatRefDatetime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  // DATE ONLY, NO TIME. GraphLog synthesizes every node's datetime at noon
  // (`${date}T12:00:00Z` in `syncGraph.server.ts`) because a synced day
  // carries a date and not a clock time. Rendering that produced a page
  // where every citation read "12:00 PM" -- eleven identical timestamps on
  // one README. That is fake precision, and it is the kind of detail that
  // makes a reader start wondering what else on the page is invented,
  // which costs more than the time was ever worth. The date is what is
  // actually known, so the date is what is shown.
  //
  // The raw ISO string is untouched in the directive either way, so a real
  // time can be displayed again the day nodes start carrying one.
  return d.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** The name to display for a citation: first name alone, unless another
 * cited person in this same document shares it. See
 * `collectAmbiguousRefFirstNames` for why the whole document is needed to
 * answer that. */
function refDisplayName(name: string, ambiguous?: Set<string>): string {
  const first = refFirstName(name);
  return ambiguous?.has(first) ? name : first;
}

/** Best-effort link target for a cited human's name — same `/humanId:path`
 * shape the oxmarkdown skill documents for `@`-mentions (see `mention.ts`),
 * scoped to that human's own vault root rather than a specific file. Shares
 * mentions' own known, not-yet-wired-up gap: this is a literal href, not
 * yet resolved to real in-app navigation to an actual profile page (no such
 * page exists yet) — whoever finishes that TODO for mentions should cover
 * this the same way. */
function humanProfileHref(humanId: string): string {
  return `/${humanId}:root`;
}

function RefDirectiveStatic({
  node,
  ambiguousFirstNames,
  annotations,
}: {
  node: DirectiveNode;
  ambiguousFirstNames?: Set<string>;
  /** The pen's context, for "Read the full log" from the popover. */
  annotations?: AnnotationCtx;
}) {
  const parsed = parseRefAttrs(node);
  if (!parsed) {
    return <span className="ox-directive-unknown">:ref</span>;
  }
  const { name, humanId, datetime, location, verbose, origin } = parsed;
  const shown = refDisplayName(name, ambiguousFirstNames);
  const nameNode = humanId ? (
    <a href={humanProfileHref(humanId)}>{shown}</a>
  ) : (
    <span>{shown}</span>
  );
  // Seeded history says so wherever it is cited (Austin, 2026-09-29:
  // "marked as seed everywhere it shows"): a word after the date, and a
  // row in the popover. The attribute is written by sync-graph from the
  // Seed folder (`seed.server.ts`); a live entry has none.
  const originWord = origin === "seed" ? "seeded" : origin === "seed-noted" ? "noted at seeding" : null;

  if (verbose) {
    return (
      <span className="ox-ref ox-ref--verbose">
        {nameNode} · {formatRefDatetime(datetime)} ·{" "}
        {originWord ? <>{originWord} · </> : null}
        <a href={location}>source</a>
      </span>
    );
  }

  return (
    <RefDirectiveMarker
      // The popover shows the FULL name deliberately, even when the inline
      // marker is shortened: the popover is where a reader goes to resolve
      // exactly this kind of question.
      name={name}
      shortName={shown}
      humanId={humanId}
      datetime={formatRefDatetime(datetime)}
      location={location}
      originWord={originWord}
      loadLog={annotations?.refLog(refFileId(location))}
      renderCard={annotations?.renderCard}
      readsLogs={!!annotations}
    />
  );
}

function RefDirectiveMarker({
  name,
  shortName,
  humanId,
  datetime,
  location,
  originWord,
  loadLog,
  renderCard,
  readsLogs,
}: {
  name: string;
  /** What the accessible label says. The visible glyph is always `*`; this
   * is what a screen reader announces, so it matches what a sighted reader
   * would see if the mark spelled a name out. */
  shortName?: string;
  humanId?: string;
  datetime: string;
  location: string;
  /** "seeded" or "noted at seeding" for a citation into seeded history. */
  originWord?: string | null;
  /** Opens the daily log this cites, where there is one (the Efforts
   * page, for a reader with the Logbook). */
  loadLog?: () => ReturnType<NonNullable<AnnotationCtx["loadRefLog"]>>;
  renderCard?: AnnotationCtx["renderCard"];
  /** The page has the pen (the Efforts page). There the Source row is the
   * reader or nothing: the Vault is going away, and a Client, who has no
   * Logbook, can't open the Vault either. */
  readsLogs?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [reading, setReading] = useState(false);
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const toggle = () => setOpen((o) => !o);
  return (
    <span
      ref={setAnchorEl as React.Ref<never>}
      className="ox-ref ox-ref-marker"
      role="button"
      tabIndex={0}
      aria-label={`Reference: ${shortName ?? name}`}
      onClick={toggle}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggle();
        }
      }}
    >
      *
      <OxPopover
        anchorEl={anchorEl}
        open={open}
        onDismiss={() => {
          setOpen(false);
          setReading(false);
        }}
      >
        {/* The popover sits inside the `*` in React's tree, so a press in
            it would reach the toggle above and close it. */}
        <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        {reading && loadLog ? (
          <div className="ox-ref-popover-log">
            <LogReader load={loadLog} renderCard={renderCard} onBack={() => setReading(false)} />
          </div>
        ) : (
        <>
        <div className="ox-popover-title">Reference</div>
        <div className="ox-ref-popover-row">
          <span>Name</span>
          {humanId ? <a href={humanProfileHref(humanId)}>{name}</a> : <span>{name}</span>}
        </div>
        <div className="ox-ref-popover-row">
          <span>When</span>
          <span>{datetime}</span>
        </div>
        {originWord && (
          <div className="ox-ref-popover-row">
            <span>From</span>
            <span>{originWord === "seeded" ? "seeded history, before the project logged here" : "noted at seeding, nobody's words"}</span>
          </div>
        )}
        {loadLog ? (
          <div className="ox-ref-popover-row">
            <span>Source</span>
            <button type="button" className={`${link} ox-ref-popover-read`} onClick={() => setReading(true)}>
              Read the full log
            </button>
          </div>
        ) : (
          !readsLogs && (
            <div className="ox-ref-popover-row">
              <span>Source</span>
              <a href={location}>{location}</a>
            </div>
          )
        )}
        </>
        )}
        </div>
      </OxPopover>
    </span>
  );
}

// ── Interactive: directive (text/leaf) ──────────────────────────────
// Click/focus selects; while selected, a popover lists its attributes as
// editable fields — the generic "adjust attributes without hand-editing the
// directive text" affordance from the oxmarkdown skill. Works for any
// directive name/kind since it only depends on the attrs being a flat
// key/value map, not on what a specific directive means.

/** Exported so `oxmarkdown/editingNodes.tsx` can reuse the exact same
 * select/popover UI for Editing-mode directive decorators, instead of a
 * second implementation — both modes render identically because they share
 * this one component; only the `interactive` adapter behind it differs
 * (React state here in `OxEditor`'s Interacting mode, a Lexical node update
 * there). */
export function InteractiveDirective({
  node,
  attrs,
  interactive,
  children,
}: {
  node: DirectiveNode;
  attrs: Record<string, string>;
  interactive: OxInteractive;
  children: ReactNode;
}) {
  const selected = interactive.isSelected(node);
  const isBlock = node.type === "leafDirective";
  const Tag = isBlock ? "div" : "span";
  const attrEntries = Object.entries(attrs);
  const hasPopover = selected && attrEntries.length > 0;

  // Held in state, not a plain ref — `OxPopover` takes this as an external
  // floating-ui "reference" element (see its own header), which needs a
  // value it can react to as soon as the wrapper actually mounts.
  const [wrapperEl, setWrapperEl] = useState<HTMLElement | null>(null);

  return (
    <Tag
      ref={setWrapperEl as React.Ref<never>}
      className={selected ? "ox-selected" : undefined}
      // Always shrink-to-fit, even for a leaf directive's `<div>` —
      // otherwise a block-level wrapper defaults to full row width, and the
      // `.ox-selected` highlight ends up covering the whole row instead of
      // just the directive's own content. A future full-width leaf
      // directive (a real table/gallery) can still stretch itself via its
      // OWN rendered content; this wrapper just shouldn't do it by default.
      style={{ display: "inline-block" }}
      tabIndex={0}
      onFocus={() => interactive.select(node)}
      onClick={() => interactive.select(node)}
    >
      {children}
      <OxPopover anchorEl={wrapperEl} open={hasPopover} onDismiss={() => interactive.select(null)}>
        <div className="ox-popover-title">::{node.name}</div>
        {attrEntries.map(([attrKey, attrValue]) => (
          <label key={attrKey} className="ox-popover-field">
            <span>{attrKey}</span>
            <input
              defaultValue={attrValue}
              onBlur={(e) => interactive.editDirectiveAttr(node, attrKey, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              }}
            />
          </label>
        ))}
      </OxPopover>
    </Tag>
  );
}

// Re-exported so callers can check a node's type without importing from
// `oxmarkdown/document.ts` directly, if they only otherwise touch this file.
export { isDirectiveNode };
