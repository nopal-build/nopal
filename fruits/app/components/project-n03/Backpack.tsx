import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "react-router";
import { CenterContent } from "stamps/CenterContent";
import { Cluster } from "stamps/Cluster";
import { ExpandIcon } from "stamps/ExpandIcon";
import { Stack } from "stamps/Stack";
import { Surface } from "stamps/Surface";
import { button } from "stamps/button.css";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import "./backpack.css";

/**
 * One of the tools a project's backpack holds (Austin, 2026-12-30: "When
 * the backpack opens, it's a series of tools that can be selected"), as
 * the person looking has it. The backpack is given them in the order
 * they are shown (`BACKPACK_TOOLS` in `backpackTools.ts`) and knows
 * nothing about any one of them: what a tool is, who may add it and
 * where it opens are the page's to say.
 *
 *   - `to`: the project has it and this person can take it out there;
 *   - `add`: the project doesn't, and this person may add it (a Guide);
 *   - neither: nothing of it is drawn for them.
 *
 * `mark`: something on it wants a Guide's look (the Budget's warnings).
 * It is there or it isn't: no number and no words, as the pennant on the
 * older pages' pack (`Pack.tsx`). It shows on the backpack itself,
 * closed or open, and on the tool's place wherever that is drawn: closed
 * on a phone the backpack is its head alone, so there it is the one mark.
 */
export type BackpackTool = {
  key: string;
  name: string;
  to?: string;
  add?: { label: string; busyLabel: string; onAdd: () => void; busy: boolean; error: string | null };
  mark?: boolean;
};

/** A tool taken out of the backpack: it has the whole window under the
 * app's bar, as a letter on the desk has (`LetterDesk.tsx`; Austin,
 * 2026-12-31: "let the budget take the full screen everywhere"), with
 * its name and the way back to the place that was left. */
export type BackpackOut = { key: string; name: string; back: { to: string; title: string }; children: ReactNode };

export function Backpack({ tools = [], defaultOpen = false }: { tools?: BackpackTool[]; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const head = useRef<HTMLButtonElement>(null);
  const held = tools.filter((tool) => tool.to);
  const offered = tools.filter((tool) => !tool.to && tool.add);
  const marked = held.some((tool) => tool.mark);
  const compact = !open && held.length === 0;
  const closeOnEscape = (event: KeyboardEvent) => {
    if (!open || event.key !== "Escape") return;
    event.stopPropagation();
    setOpen(false);
    head.current?.focus();
  };

  return (
    <Surface
      className="n03-backpack"
      role="complementary"
      aria-label="Backpack"
      onKeyDown={closeOnEscape}
      data-n03-backpack={open ? "open" : compact ? "empty" : "small"}
      data-n03-backpack-mark={marked ? "up" : undefined}
    >
      <button
        ref={head}
        type="button"
        className="n03-backpack__head"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label={`${open ? "Close the backpack" : "Open the backpack"}${marked ? ". Something in it wants a look." : ""}`}
        title={compact ? "Open the backpack" : undefined}
      >
        <PackIcon marked={marked} />
        {!compact && (
          <>
            <strong className={textSize.sm}>Backpack</strong>
            <span className={textSize.xs}>{open ? "Close" : <ExpandIcon />}</span>
          </>
        )}
      </button>
      {open ? (
        <Stack gap={3} className="n03-backpack__sheet">
          {held.length === 0 && <p className={`${textSize.sm} ${sprinkles({ m: 0 })} n03-backpack__quiet`}>Nothing packed yet.</p>}
          {/* Taking a tool out closes the backpack: it is not left open over the place come back to. */}
          {held.map((tool) => (
            <BackpackToolEntry key={tool.key} tool={tool} onTake={() => setOpen(false)} />
          ))}
          {offered.map((tool) => (
            <BackpackToolEntry key={tool.key} tool={tool} />
          ))}
        </Stack>
      ) : (
        held.map((tool) => (
          <Link key={tool.key} to={tool.to!} className="n03-backpack__row" preventScrollReset data-n03-backpack-tool={tool.key} data-n03-backpack-way="link">
            <LinkIcon />
            <span className={textSize.sm}>{tool.name}</span>
            {tool.mark && <Pennant />}
          </Link>
        ))
      )}
      {!compact && <Rivet />}
    </Surface>
  );
}

/**
 * The tool that is out, in place of the project's page, which stays on
 * the page underneath and out of sight, so what was half written there
 * is there on the way back. A region of the page, not a dialog: the
 * app's bar above it still works and nothing is trapped. Its heading
 * takes the keyboard when it comes out, since the link that was pressed
 * is no longer drawn.
 *
 * `data-n03-tool-out` is load-bearing: the page's keys that act on cards
 * (`PlaceContent.tsx`) look for it and do nothing while a tool is out,
 * so a digit pressed here can't file a card nobody can see.
 */
export function BackpackToolOut({ out }: { out: BackpackOut }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), [out.key]);
  return (
    <CenterContent maxWidth="none" className="n03-tool-out" role="region" aria-label={out.name} data-n03-tool-out={out.key}>
      <Stack gap={4}>
        <header>
          <Stack gap={1}>
            <Cluster gap={2} align="center">
              <PackIcon marked={false} />
              <h1 ref={heading} tabIndex={-1} className={`${textSize.xl} ${sprinkles({ fontWeight: "bold", m: 0 })} n03-tool-out__name`}>
                {out.name}
              </h1>
            </Cluster>
            <Link to={out.back.to} className={`${textSize.sm} n03-tool-out__back`} preventScrollReset data-n03-tool-back>
              ← {out.back.title}
            </Link>
          </Stack>
        </header>
        {out.children}
      </Stack>
    </CenterContent>
  );
}

/** Opened, one tool's place: its link, by its name alone; or the way to
 * add it, with why it couldn't be if it couldn't. */
export function BackpackToolEntry({ tool, onTake }: { tool: BackpackTool; onTake?: () => void }) {
  if (tool.to) {
    return (
      <Cluster gap={2} align="center" data-n03-backpack-tool={tool.key} data-n03-backpack-way="link">
        <LinkIcon />
        <Link to={tool.to} preventScrollReset onClick={onTake} className={`${textSize.base} ${sprinkles({ fontWeight: "semibold" })}`}>
          {tool.name}
        </Link>
        {tool.mark && <Pennant />}
      </Cluster>
    );
  }
  if (!tool.add) return null;
  return (
    <Cluster gap={3} align="center" data-n03-backpack-tool={tool.key} data-n03-backpack-way="add">
      <button type="button" className={button({ variant: "secondary", size: "compact" })} onClick={tool.add.onAdd} disabled={tool.add.busy}>
        {tool.add.busy ? tool.add.busyLabel : tool.add.label}
      </button>
      {tool.add.error && (
        <span className={`${textSize.xs} n03-backpack__error`} role="alert">
          {tool.add.error}
        </span>
      )}
    </Cluster>
  );
}

/** The backpack's own drawing, with the pennant off its shoulder while
 * something in it wants a Guide's look. */
function PackIcon({ marked }: { marked: boolean }) {
  return (
    <span className="n03-backpack__icon">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
        <path d="M9 5V4a3 3 0 0 1 6 0v1" />
        <rect x="4" y="5" width="16" height="17" rx="5" />
        <path d="M8 22v-6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v6M10 9h4M8 17h8" />
      </svg>
      {marked && <Pennant className="n03-backpack__pennant--pack" />}
    </span>
  );
}

/** The mark: a short pole and its flag in the pen's red, the older
 * pages' pennant (`Pack.tsx`) drawn small. */
function Pennant({ className = "" }: { className?: string }) {
  return (
    <svg className={`n03-backpack__pennant ${className}`} width="11" height="14" viewBox="0 0 11 14" aria-hidden="true" data-n03-backpack-pennant>
      <path className="n03-backpack__pole" d="M1.5 13.5V1" />
      <path className="n03-backpack__flag" d="M1.5 1.2 10.5 4.2 1.5 7.4Z" />
    </svg>
  );
}

/**
 * What holds the backpack to its corner: a rivet, with the stitching
 * that runs up to it along the two edges. It is drawn at the box's bottom
 * right in every one of its sizes, so it is the one thing on the page that
 * doesn't move when the backpack opens. The rivet is a ring around a
 * centre dot, open between the two, so the stitching stops at its rim
 * instead of showing through it.
 */
function Rivet() {
  return (
    <svg className="n03-backpack__rivet" width="40" height="40" viewBox="0 0 40 40" aria-hidden="true" data-n03-backpack-rivet>
      <path className="n03-backpack__stitch" d="M4 31H24M31 24V4" />
      <circle className="n03-backpack__stud" cx="31" cy="31" r="4.5" />
      <circle className="n03-backpack__dimple" cx="31" cy="31" r="1.5" />
    </svg>
  );
}

function LinkIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
      <path d="M4 10 10 4M5 4h5v5" />
    </svg>
  );
}
