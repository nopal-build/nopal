import { useState } from "react";
import {
  campMoves,
  canTakeFocus,
  deleteRefusal,
  focusCamp,
  forkChoices,
  forkOf,
  type Camp,
  type Place,
  type ProjectN03,
} from "robustness-core/data/projectN03";
import { Cluster } from "stamps/Cluster";
import { Input } from "stamps/Input";
import { Modal } from "stamps/Modal";
import { Select } from "stamps/Select";
import { Stack } from "stamps/Stack";
import { button } from "stamps/button.css";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import { usePlaceWrite } from "./usePlaceWrite";
import "./placeContent.css";

export const CAMP_DELETE_ASK = "Delete this camp? Its summary goes with it, for good.";
export const SIDE_QUEST_DELETE_ASK = "Delete this side-quest? Its summary goes with it, for good.";

const quiet = `${button({ variant: "quiet" })} ${textSize.sm}`;
const act = button({ variant: "secondary", size: "compact" });


/** What is open under the row of tools. */
type Open = "edit" | "add-side-quest" | "focus" | null;

/**
 * What someone who writes the project can do to the camp or side-quest
 * being looked at: rename it, say where it came from or belongs, move it
 * along the path, add a side-quest to it, delete it. What is offered is
 * what `projectN03.ts` says is allowed, the same rules the page's action
 * goes by. Moving focus on to a camp is offered to a Guide (`canFocus`),
 * and asks first.
 *
 * Give it the place's id as its `key`: a different place starts fresh.
 */
export function PlaceTools({ project, place, canFocus }: { project: ProjectN03; place: Place; canFocus: boolean }) {
  const [open, setOpen] = useState<Open>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const { fetcher, post, busy, error } = usePlaceWrite(() => setOpen(null));
  const { camp, sideQuest } = place;
  const moves = campMoves(project, camp.id);
  const toggle = (which: Open) => {
    setRefused(null);
    setOpen(open === which ? null : which);
  };
  const remove = () => {
    const refusal = deleteRefusal(place);
    setRefused(refusal);
    if (refusal) return;
    if (window.confirm(sideQuest ? SIDE_QUEST_DELETE_ASK : CAMP_DELETE_ASK)) post({ intent: "delete-place", place: sideQuest?.id ?? camp.id });
  };

  return (
    <Stack gap={3} data-n03-tools>
      <Cluster gap={4} align="center">
        <button type="button" className={quiet} onClick={() => toggle("edit")} disabled={busy}>
          Edit
        </button>
        {!sideQuest && (
          <button type="button" className={quiet} onClick={() => toggle("add-side-quest")} disabled={busy}>
            Add side-quest
          </button>
        )}
        {!sideQuest && camp.state === "upcoming" && (
          <>
            <button type="button" className={quiet} onClick={() => post({ intent: "move-camp", camp: camp.id, direction: "earlier" })} disabled={busy || !moves.earlier}>
              Move earlier
            </button>
            <button type="button" className={quiet} onClick={() => post({ intent: "move-camp", camp: camp.id, direction: "later" })} disabled={busy || !moves.later}>
              Move later
            </button>
          </>
        )}
        {(sideQuest || camp.state === "upcoming") && (
          <button type="button" className={quiet} onClick={remove} disabled={busy}>
            Delete
          </button>
        )}
        {!sideQuest && canFocus && canTakeFocus(camp) && (
          <button type="button" className={act} onClick={() => toggle("focus")} disabled={busy} data-n03-focus>
            Move focus here
          </button>
        )}
      </Cluster>

      {open === "edit" && !sideQuest && (
        <fetcher.Form method="post" data-n03-edit>
          <input type="hidden" name="intent" value="edit-camp" />
          <input type="hidden" name="camp" value={camp.id} />
          <Cluster gap={2} align="center">
            <div style={{ flex: "1 1 220px" }}>
              <Input label="Camp's name" hideLabel name="title" placeholder="Camp's name" defaultValue={camp.title} required autoFocus size="small" />
            </div>
            {/* Each choice says what it is: the field has no label on show. */}
            <Select
              label="Came out of"
              hideLabel
              name="from"
              size="small"
              defaultValue={forkOf(project, camp.id)?.id ?? ""}
              options={[
                { value: "", label: "Came out of no side-quest" },
                ...forkChoices(project, camp.id).map(({ camp: of, sideQuest: quest }) => ({
                  value: quest.id,
                  label: `Came out of ${quest.title} (camp ${of.number})`,
                })),
              ]}
            />
            <FormButtons busy={busy} onCancel={() => setOpen(null)} />
          </Cluster>
        </fetcher.Form>
      )}

      {open === "edit" && sideQuest && (
        <fetcher.Form method="post" data-n03-edit>
          <input type="hidden" name="intent" value="edit-side-quest" />
          <input type="hidden" name="quest" value={sideQuest.id} />
          <Cluster gap={2} align="center">
            <div style={{ flex: "1 1 220px" }}>
              <Input label="Side-quest's name" hideLabel name="title" placeholder="Side-quest's name" defaultValue={sideQuest.title} required autoFocus size="small" />
            </div>
            <Select
              label="Branches off"
              hideLabel
              name="to"
              size="small"
              defaultValue={camp.id}
              options={project.camps.map((c) => ({ value: c.id, label: `Branches off camp ${c.number}: ${c.title}` }))}
            />
            <FormButtons busy={busy} onCancel={() => setOpen(null)} />
          </Cluster>
        </fetcher.Form>
      )}

      {open === "add-side-quest" && (
        <fetcher.Form method="post" data-n03-add-side-quest>
          <input type="hidden" name="intent" value="add-side-quest" />
          <input type="hidden" name="camp" value={camp.id} />
          <Cluster gap={2} align="center">
            <div style={{ flex: "1 1 220px" }}>
              <Input label="New side-quest's name" hideLabel name="title" placeholder="A new side-quest's name" required autoFocus size="small" />
            </div>
            <FormButtons busy={busy} save="Add side-quest" onCancel={() => setOpen(null)} />
          </Cluster>
        </fetcher.Form>
      )}

      {(refused ?? error) && (
        <p className={`${textSize.xs} ${sprinkles({ m: 0 })} n03-sheet__error`} role="alert">
          {refused ?? error}
        </p>
      )}

      <FocusModal
        open={open === "focus"}
        camp={camp}
        leaving={focusCamp(project)}
        busy={busy}
        onClose={() => setOpen(null)}
        onConfirm={() => post({ intent: "move-focus", camp: camp.id })}
      />
    </Stack>
  );
}

function FormButtons({ busy, save = "Save", onCancel }: { busy: boolean; save?: string; onCancel: () => void }) {
  return (
    <Cluster gap={3} align="center">
      <button type="submit" className={act} disabled={busy}>
        {busy ? "Saving…" : save}
      </button>
      <button type="button" className={`${button({ variant: "quiet" })} ${textSize.xs}`} onClick={onCancel} disabled={busy}>
        Cancel
      </button>
    </Cluster>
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

/**
 * The form the map's "Add camp" opens: a name, and the camp goes on the
 * end of the path, still ahead. The page then goes to it, and closes
 * this.
 */
export function AddCampForm({ onClose }: { onClose: () => void }) {
  const { fetcher, busy, error } = usePlaceWrite();
  return (
    <fetcher.Form method="post" data-n03-add-camp>
      <input type="hidden" name="intent" value="add-camp" />
      <Cluster gap={2} align="center">
        <div style={{ flex: "1 1 220px" }}>
          <Input label="New camp's name" hideLabel name="title" placeholder="A new camp's name" required autoFocus size="small" />
        </div>
        <FormButtons busy={busy} save="Add camp" onCancel={onClose} />
      </Cluster>
      {error && (
        <p className={`${textSize.xs} ${sprinkles({ m: 0, mt: 1 })} n03-sheet__error`} role="alert">
          {error}
        </p>
      )}
    </fetcher.Form>
  );
}
