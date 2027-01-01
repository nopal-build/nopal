import { useState } from "react";
import {
  CHECKS,
  focusCamp,
  nextCamp,
  type Camp,
  type CampState,
  type Place,
  type ProjectN03,
} from "robustness-core/data/projectN03";
import { Cluster } from "stamps/Cluster";

import { Modal } from "stamps/Modal";
import { Stack } from "stamps/Stack";
import { button } from "stamps/button.css";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import { usePlaceWrite } from "./usePlaceWrite";
import "./placeContent.css";


const act = button({ variant: "secondary", size: "compact" });

/** What a camp's state is called, for a screen reader and a tooltip. */
export const STATE_NAMES: Record<CampState, string> = { reached: "Reached", focus: "In focus", upcoming: "Upcoming" };

/** A stretch of a circle about the middle of the mark, between two
 * angles in degrees, measured clockwise from the top. */
function ringArc(radius: number, from: number, to: number): string {
  const at = (degrees: number) => {
    const angle = ((degrees - 90) * Math.PI) / 180;
    return `${(10 + radius * Math.cos(angle)).toFixed(2)} ${(10 + radius * Math.sin(angle)).toFixed(2)}`;
  };
  return `M ${at(from)} A ${radius} ${radius} 0 0 1 ${at(to)}`;
}

/** How much of a turn each check has on the ring, in degrees. */
const SECTION = 360 / CHECKS.length;
/** What is left open at each end of a cleared section, so five cleared
 * still read as five and not as one ring. */
const SECTION_GAP = 7;
/** How far a check not yet clear reaches each side of its section's middle. */
const SECTION_MARK = 12;

/**
 * The ring of a camp's five checks (`CHECKS`), each always in its own
 * place, clockwise from the top in their order: a check that is clear
 * fills its section, and one that isn't is a short mark in the middle of
 * it, the same whatever the others are.
 */
function CheckRing({ radius, clear }: { radius: number; clear: boolean[] }) {
  return (
    <>
      {CHECKS.map((check, index) => {
        const middle = index * SECTION + SECTION / 2;
        const cleared = clear[index] === true;
        const reach = cleared ? SECTION / 2 - SECTION_GAP : SECTION_MARK;
        return (
          <path
            key={check.key}
            className={`n03-state-icon__section${cleared ? " n03-state-icon__section--clear" : ""}`}
            d={ringArc(radius, middle - reach, middle + reach)}
            data-n03-check={check.key}
            data-clear={cleared || undefined}
          />
        );
      })}
    </>
  );
}

/** What a camp's dot shows of its checks, in words, after its state:
 * said once any is clear, and never of a camp reached, whose dot shows
 * none of it. */
export function clearCount(state: CampState, clear: boolean[]): string {
  const count = clear.filter(Boolean).length;
  return state === "reached" || count === 0 ? "" : `, ${count} of ${CHECKS.length} checks clear`;
}

/**
 * A camp's state as a mark, drawn as the map draws its node: a camp
 * reached is filled and ticked, whatever its checks say. The camp in
 * focus is a dot in the brand colour inside the ring of its five checks
 * (`CheckRing`), and a camp still ahead is that ring with nothing in it
 * (`clear`: which checks are clear, in their order; none when not said).
 * A side-quest (`quest`) is a small dot, and has no checks. With
 * `onClick` it is a button (the camp next in line, for a Guide: it moves
 * focus there, asking first).
 */
export function CampStateIcon({
  state,
  quest = false,
  clear = [],
  onClick,
  label,
}: {
  state: CampState;
  quest?: boolean;
  clear?: boolean[];
  onClick?: () => void;
  /** What it says to a screen reader; its state by default. */
  label?: string;
}) {
  const kind = quest ? "quest" : state;
  const mark = (
    <svg className={`n03-state-icon n03-state-icon--${kind}`} width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      {kind === "reached" && (
        <>
          <circle cx="10" cy="10" r="8" />
          <path d="M6.2 10.2 L8.8 12.8 L13.8 7.6" />
        </>
      )}
      {kind === "focus" && (
        <>
          <circle cx="10" cy="10" r="5" />
          <CheckRing radius={8.5} clear={clear} />
        </>
      )}
      {kind === "upcoming" && (
        <>
          {/* Nothing to see until it is a button being pointed at, when it tints (`placeContent.css`). */}
          <circle cx="10" cy="10" r="7" />
          <CheckRing radius={7} clear={clear} />
        </>
      )}
      {kind === "quest" && <circle cx="10" cy="10" r="4" />}
    </svg>
  );
  const spoken = label ?? (quest ? "Side-quest" : `${STATE_NAMES[state]}${clearCount(state, clear)}`);
  if (!onClick) {
    return (
      <span className="n03-state" role="img" aria-label={spoken} title={spoken}>
        {mark}
      </span>
    );
  }
  return (
    <button type="button" className="n03-state n03-state--button" onClick={onClick} aria-label={spoken} title={spoken} data-n03-focus-icon>
      {mark}
    </button>
  );
}


/**
 * The head of the camp or side-quest being looked at: the line over its
 * name (`overline`), then its state's mark and its name, with what can be
 * done to it on the same line. For a Guide (`canFocus`), focus can be moved
 * to the next camp only. Both "Move focus here" and the mark itself ask
 * for confirmation first. Renaming, ordering, phases and
 * deleting are in Plan route (`EditCamps.tsx`).
 *
 * Give it the place's id as its `key`: a different place starts fresh.
 */
export function PlaceHeader({
  project,
  place,
  overline,
  clear = [],
  canFocus,
}: {
  project: ProjectN03;
  place: Place;
  overline: string;
  /** Which of the camp's checks are clear, for its mark. */
  clear?: boolean[];
  canFocus: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { post, busy, error } = usePlaceWrite(() => setOpen(false));
  const { camp, sideQuest } = place;
  const nextInLine = !sideQuest && canFocus && nextCamp(project)?.id === camp.id;


  return (
    <Stack gap={2} data-n03-place-head>
      <p className={`${textSize.xs} ${sprinkles({ m: 0 })} n03-sheet__quiet`}>{overline}</p>
      <div className="n03-place-head">
        <div className="n03-place-head__name">
          <CampStateIcon
            state={camp.state}
            quest={!!sideQuest}
            clear={clear}
            onClick={nextInLine ? () => setOpen(true) : undefined}
            label={nextInLine ? `Upcoming${clearCount(camp.state, clear)}: move focus to ${camp.title}` : undefined}
          />
          <h2 className={`${textSize.xl} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>{sideQuest?.title ?? camp.title}</h2>
        </div>
        {nextInLine && (
          <button type="button" className={act} onClick={() => setOpen(true)} disabled={busy} data-n03-tools data-n03-focus>
            Move focus here
          </button>
        )}
      </div>

      {error && (
        <p className={`${textSize.xs} ${sprinkles({ m: 0 })} n03-sheet__error`} role="alert">
          {error}
        </p>
      )}

      <FocusModal
        open={open}
        camp={camp}
        leaving={focusCamp(project)}
        busy={busy}
        onClose={() => setOpen(false)}
        onConfirm={() => post({ intent: "move-focus", camp: camp.id })}
      />
    </Stack>
  );
}


/**
 * The question before focus moves on. Reaching the end of a camp is the
 * moment a project is for, so this says so, and says what is about to be
 * written: the camp being left ends today, the new one starts, and
 * neither can be undone from here.
 */
function FocusModal({
  open,
  camp,
  leaving,
  busy,
  onClose,
  onConfirm,
}: {
  open: boolean;
  camp: Camp;
  /** The camp in focus now, if there is one. */
  leaving: Camp | null;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal open={open} onClose={onClose} title={leaving ? `${leaving.title} is done` : `Start ${camp.title}`} maxWidth={460}>
      <Stack gap={4} data-n03-focus-ask>
        <p className={`${textSize.base} ${sprinkles({ m: 0 })}`}>
          {leaving
            ? `You made it through ${leaving.title}. Focus moves on to ${camp.title}, and ${leaving.title} is marked as reached today.`
            : `${camp.title} takes the focus from today.`}
        </p>
        <p className={`${textSize.sm} ${sprinkles({ m: 0 })} n03-sheet__quiet`}>
          Focus only moves forward: once a camp has had it, it doesn't come back.
        </p>
        <Cluster gap={3} align="center">
          <button type="button" className={button({ variant: "secondary", size: "compact" })} onClick={onConfirm} disabled={busy}>
            {busy ? "Moving…" : `Move focus to ${camp.title}`}
          </button>
          <button type="button" className={`${button({ variant: "quiet" })} ${textSize.sm}`} onClick={onClose} disabled={busy}>
            Not yet
          </button>
        </Cluster>
      </Stack>
    </Modal>
  );
}
