import { useRef, useState, type KeyboardEvent } from "react";
import { Link } from "react-router";
import { Badge } from "stamps/Badge";
import { Cluster } from "stamps/Cluster";
import { ExpandIcon } from "stamps/ExpandIcon";
import { Stack } from "stamps/Stack";
import { Surface } from "stamps/Surface";
import { button } from "stamps/button.css";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import { BACKPACK_BOX_COUNT, MOCK_BACKPACK, mockItem, moved, type BackpackItem, type BackpackKind } from "./backpackMock";
import "./backpack.css";

const KIND_WORDS: Record<BackpackKind, string> = { link: "Link", action: "Action" };

/**
 * The project's Kanban Garden, as the person looking has it: where it
 * opens, for someone who can open it; or, on a project with none, the way
 * to add it, for someone who may (a Guide).
 */
export type BackpackGarden = { href: string } | { onAdd: () => void; busy: boolean; error: string | null };
const quiet = `${button({ variant: "quiet" })} ${textSize.xs}`;

/**
 * The backpack: the quick links and tools needed along the way. It is
 * the project's, not a camp's, so it is the same whichever camp or
 * side-quest is being looked at. Its home is the bottom right corner of
 * the page, and it never leaves it: a rivet pins that corner down
 * (`Rivet`), and the box is one of two sizes around it.
 *
 * - Small (how it starts): the first few items, each a row.
 * - Opened: it grows up and to the left out of the same corner, to
 *   every item in detail. A Guide (`canConfigure`) sets up what is in it
 *   there; everyone else reads what each tool is and how it is used.
 *
 * Opened, it is a layer over the page, not a dialog in front of it:
 * nothing is dimmed, and the page behind scrolls and is used as before
 * (Gerald, 2026-12-09). So a press elsewhere doesn't close it; its
 * heading does, and so does Escape while the keyboard is in it.
 *
 * MOCK (`backpackMock.ts`): the items are stand-ins and nothing is
 * saved. What a Guide does while it is open changes the rows until the
 * page is loaded again, so both sizes can be looked at; a row opens it,
 * since there is nowhere for a row to go yet. On a narrow screen the
 * small box is only its heading.
 *
 * The one real thing in it is the project's Kanban Garden (`garden`):
 * its link comes first in both sizes, ahead of the stand-ins, and a Guide
 * setting up a project that has none adds it here. It is the page's to
 * say what this person gets, and to do the adding.
 *
 * The page's action bar keeps to its left and moves when it opens, so
 * the page is told when it does (`onOpenChange`). On a narrow screen
 * the bar has the corner instead and the backpack sits over it
 * (`overActionBar`).
 */
export function Backpack({
  canConfigure,
  defaultOpen = false,
  onOpenChange,
  overActionBar = false,
  garden = null,
}: {
  canConfigure: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Whether the page has an action bar for it to sit over when narrow. */
  overActionBar?: boolean;
  /** Left out or null when this person gets neither the link nor the way
   * to add it. */
  garden?: BackpackGarden | null;
}) {
  const [items, setItems] = useState(MOCK_BACKPACK);
  const [open, setOpenState] = useState(defaultOpen);
  const setOpen = (next: boolean) => {
    setOpenState(next);
    onOpenChange?.(next);
  };
  // A Guide can look at it opened the way everyone else gets it.
  const [asReader, setAsReader] = useState(false);
  const [added, setAdded] = useState(0);
  const head = useRef<HTMLButtonElement>(null);
  const inBox = items.slice(0, BACKPACK_BOX_COUNT);
  const more = items.length - inBox.length;
  const configuring = canConfigure && !asReader;
  // Adding it is part of setting the backpack up; its link is everyone's.
  const gardenShown = garden && ("href" in garden || configuring) ? garden : null;
  const add = (kind: BackpackKind) => {
    setItems([...items, mockItem(kind, added + 1)]);
    setAdded(added + 1);
  };
  // Only from inside it: Escape pressed in the page behind, or in a
  // dialog over it, is theirs.
  const closeOnEscape = (event: KeyboardEvent) => {
    if (!open || event.key !== "Escape") return;
    event.stopPropagation();
    setOpen(false);
    head.current?.focus();
  };

  return (
    <Surface
      className={["n03-backpack", open && "n03-backpack--open", overActionBar && "n03-backpack--over-actions"].filter(Boolean).join(" ")}
      role="complementary"
      aria-label="Backpack"
      onKeyDown={closeOnEscape}
      data-n03-backpack={open ? "open" : "small"}
    >
      <button
        ref={head}
        type="button"
        className="n03-backpack__head"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label={open ? "Close the backpack" : "Open the backpack"}
      >
        <span className="n03-backpack__title">Backpack</span>
        <Badge>mock</Badge>
        {!open && <span className="n03-backpack__count">{items.length}</span>}
        <span className="n03-backpack__expand">{open ? "Close" : <ExpandIcon />}</span>
      </button>

      {open ? (
        <Stack gap={4} className="n03-backpack__sheet" data-n03-backpack-open={configuring ? "setup" : "reading"}>
          {gardenShown && <BackpackGardenEntry garden={gardenShown} />}
          <Cluster gap={3} align="baseline" style={{ justifyContent: "space-between" }}>
            <p className={`${textSize.sm} ${sprinkles({ m: 0 })} n03-backpack__quiet`}>
              {configuring ? "What everyone on the project finds in their backpack." : "What is in the backpack, and how each thing is used."}{" "}
              {gardenShown ? "Apart from the Kanban Garden, this is a mock: nothing else here is saved yet." : "This is a mock: nothing here is saved yet."}
            </p>
            {canConfigure && (
              <button type="button" className={quiet} onClick={() => setAsReader(!asReader)}>
                {asReader ? "Back to setting it up" : "See it as a client"}
              </button>
            )}
          </Cluster>

          {items.length === 0 && <p className={`${textSize.sm} ${sprinkles({ m: 0 })} n03-backpack__quiet`}>Nothing packed yet.</p>}
          {configuring ? (
            <BackpackSetup
              items={items}
              onMove={(index, by) => setItems(moved(items, index, by))}
              onRemove={(id) => setItems(items.filter((item) => item.id !== id))}
              onAdd={add}
            />
          ) : (
            <BackpackContents items={items} />
          )}
        </Stack>
      ) : (
        <div className="n03-backpack__rows">
          {garden && "href" in garden && (
            <Link to={garden.href} className="n03-backpack__row" data-n03-backpack-garden="link">
              <KindIcon kind="link" />
              <span className="n03-backpack__words">
                <span className="n03-backpack__name">{GARDEN_NAME}</span>
                <span className="n03-backpack__detail">{GARDEN_DETAIL}</span>
              </span>
            </Link>
          )}
          {inBox.length === 0 ? (
            <p className="n03-backpack__empty">Nothing packed yet.</p>
          ) : (
            inBox.map((item) => (
              <button key={item.id} type="button" className="n03-backpack__row" onClick={() => setOpen(true)} data-n03-backpack-row={item.id}>
                <KindIcon kind={item.kind} />
                <span className="n03-backpack__words">
                  <span className="n03-backpack__name">{item.title}</span>
                  <span className="n03-backpack__detail">{item.detail}</span>
                </span>
              </button>
            ))
          )}
          {more > 0 && (
            <button type="button" className="n03-backpack__more" onClick={() => setOpen(true)}>
              {more} more
            </button>
          )}
        </div>
      )}
      <Rivet />
    </Surface>
  );
}

/**
 * What holds the backpack to its corner: a rivet, with the stitching
 * that runs up to it along the two edges. It is drawn at the box's bottom
 * right in both of its sizes, so it is the one thing on the page that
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

const GARDEN_NAME = "Kanban Garden";
const GARDEN_DETAIL = "The project's board";

/** Opened, the Kanban Garden's place at the top: its link, or the way to
 * add it with why it couldn't be if it couldn't. */
export function BackpackGardenEntry({ garden }: { garden: BackpackGarden }) {
  if ("href" in garden) {
    return (
      <Cluster gap={2} align="baseline" data-n03-backpack-garden="link">
        <KindIcon kind="link" />
        <Link to={garden.href} className={`${textSize.base} ${sprinkles({ fontWeight: "semibold" })}`}>
          {GARDEN_NAME}
        </Link>
        <span className={`${textSize.xs} n03-backpack__quiet`}>{GARDEN_DETAIL}</span>
      </Cluster>
    );
  }
  return (
    <Cluster gap={3} align="center" data-n03-backpack-garden="add">
      <button type="button" className={button({ variant: "secondary", size: "compact" })} onClick={garden.onAdd} disabled={garden.busy}>
        {garden.busy ? "Adding…" : "Add a Kanban Garden"}
      </button>
      {garden.error && (
        <span className={`${textSize.xs} n03-backpack__error`} role="alert">
          {garden.error}
        </span>
      )}
    </Cluster>
  );
}

/** Opened, as everyone but a Guide gets it: each thing in the
 * backpack, with what it is and how it is used. */
export function BackpackContents({ items }: { items: BackpackItem[] }) {
  return (
    <ul className="n03-backpack__list">
      {items.map((item) => (
        <li key={item.id} className="n03-backpack__item" data-n03-backpack-item={item.id}>
          <KindIcon kind={item.kind} />
          <Stack gap={1}>
            <Cluster gap={2} align="baseline">
              <span className={`${textSize.base} ${sprinkles({ fontWeight: "semibold" })}`}>{item.title}</span>
              <span className={`${textSize.xs} n03-backpack__quiet`}>{KIND_WORDS[item.kind]}</span>
            </Cluster>
            <p className={`${textSize.sm} ${sprinkles({ m: 0 })}`}>{item.description}</p>
          </Stack>
        </li>
      ))}
    </ul>
  );
}

/** Opened, as a Guide gets it: the same things, in the order the box
 * shows them, each to be moved or taken out, and more to be added. */
export function BackpackSetup({
  items,
  onMove,
  onRemove,
  onAdd,
}: {
  items: BackpackItem[];
  onMove: (index: number, by: -1 | 1) => void;
  onRemove: (id: string) => void;
  onAdd: (kind: BackpackKind) => void;
}) {
  return (
    <Stack gap={4}>
      <ul className="n03-backpack__list">
        {items.map((item, index) => (
          <li key={item.id} className="n03-backpack__item" data-n03-backpack-item={item.id}>
            <KindIcon kind={item.kind} />
            <Stack gap={1} style={{ flex: "1 1 auto" }}>
              <Cluster gap={2} align="baseline">
                <span className={`${textSize.base} ${sprinkles({ fontWeight: "semibold" })}`}>{item.title}</span>
                <span className={`${textSize.xs} n03-backpack__quiet`}>
                  {KIND_WORDS[item.kind]} · {item.detail}
                </span>
                {index < BACKPACK_BOX_COUNT && <Badge>in the box</Badge>}
              </Cluster>
              <p className={`${textSize.sm} ${sprinkles({ m: 0 })} n03-backpack__quiet`}>{item.description}</p>
              <Cluster gap={3}>
                <button type="button" className={quiet} onClick={() => onMove(index, -1)} disabled={index === 0}>
                  Move up
                </button>
                <button type="button" className={quiet} onClick={() => onMove(index, 1)} disabled={index === items.length - 1}>
                  Move down
                </button>
                <button type="button" className={quiet} onClick={() => onRemove(item.id)}>
                  Take out
                </button>
              </Cluster>
            </Stack>
          </li>
        ))}
      </ul>
      <Cluster gap={2}>
        <button type="button" className={button({ variant: "secondary", size: "compact" })} onClick={() => onAdd("link")}>
          Add a link
        </button>
        <button type="button" className={button({ variant: "secondary", size: "compact" })} onClick={() => onAdd("action")}>
          Add an action
        </button>
      </Cluster>
    </Stack>
  );
}

/** The mark before an item that says what it is: an arrow out for a
 * link, a bolt for an action. */
function KindIcon({ kind }: { kind: BackpackKind }) {
  return (
    <svg className="n03-backpack__icon" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {kind === "link" ? <path d="M4 10 10 4M5 4h5v5" /> : <path d="M8 1.5 3 8h3.5L6 12.5 11 6H7.5L8 1.5Z" />}
    </svg>
  );
}
