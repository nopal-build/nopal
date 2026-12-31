import { useRef, useState, type KeyboardEvent } from "react";
import { Link } from "react-router";
import { Cluster } from "stamps/Cluster";
import { ExpandIcon } from "stamps/ExpandIcon";
import { Stack } from "stamps/Stack";
import { Surface } from "stamps/Surface";
import { link } from "stamps/link.css";
import { button } from "stamps/button.css";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import { MeetingCard, type ReviewMeeting } from "../MeetingsPage";
import "./backpack.css";

/**
 * The project's Kanban Garden, as the person looking has it: where it
 * opens, for someone who can open it; or, on a project with none, the way
 * to add it, for someone who may (a Guide).
 */
export type BackpackGarden = { href: string } | { onAdd: () => void; busy: boolean; error: string | null };

export function Backpack({
  canConfigure,
  defaultOpen = false,
  garden = null,
  review = null,
  client = null,
}: {
  canConfigure: boolean;
  defaultOpen?: boolean;
  garden?: BackpackGarden | null;
  review?: ReviewMeeting | null;
  client?: { name: string; email: string } | null;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const head = useRef<HTMLButtonElement>(null);
  const hasGarden = garden && "href" in garden;
  const packed = hasGarden || review || client;
  const compact = !open && !packed;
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
      data-has-review={review ? true : undefined}
      data-n03-backpack={open ? "open" : compact ? "empty" : "small"}
    >
      <button
        ref={head}
        type="button"
        className="n03-backpack__head"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label={open ? "Close the backpack" : "Open the backpack"}
        title={compact ? "Open the backpack" : undefined}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
          <path d="M9 5V4a3 3 0 0 1 6 0v1" />
          <rect x="4" y="5" width="16" height="17" rx="5" />
          <path d="M8 22v-6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v6M10 9h4M8 17h8" />
        </svg>
        {!compact && (
          <>
            <strong className={textSize.sm}>Backpack</strong>
            <span className={textSize.xs}>{open ? "Close" : <ExpandIcon />}</span>
          </>
        )}
      </button>
      {open ? (
        <Stack gap={3} className="n03-backpack__sheet">
          {!packed && <p className={`${textSize.sm} ${sprinkles({ m: 0 })} n03-backpack__quiet`}>Nothing packed yet.</p>}
          {review && <MeetingCard key={review.id} meeting={review} />}
          {client && (
            <Surface className={sprinkles({ px: 4, py: 3 })}>
              <Stack gap={1} className={`${textSize.sm} n03-backpack__client`}>
                <strong>{client.name}</strong>
                <a className={link} href={`mailto:${client.email}`}>{client.email}</a>
              </Stack>
            </Surface>
          )}
          {garden && (hasGarden || canConfigure) && <BackpackGardenEntry garden={garden} />}
        </Stack>
      ) : packed ? (
        <>
          {(review || client) && (
            <button
              type="button"
              className={`n03-backpack__row ${textSize.sm}`}
              onClick={() => {
                setOpen(true);
                head.current?.focus();
              }}
            >
              <span className={sprinkles({ display: "flex", flexDirection: "column", gap: 1 })}>
                {review && <time dateTime={review.startsAt}>{review.when}</time>}
                {client && <span className="n03-backpack__name">{client.name}</span>}
              </span>
            </button>
          )}
          {hasGarden && (
            <Link to={garden.href} className="n03-backpack__row" data-n03-backpack-garden="link">
              <LinkIcon />
              <span className={textSize.sm}>{GARDEN_NAME}</span>
            </Link>
          )}
        </>
      ) : null}
      {!compact && <Rivet />}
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
        <LinkIcon />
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

function LinkIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
      <path d="M4 10 10 4M5 4h5v5" />
    </svg>
  );
}
