// A `kanban-garden` board's setup: its columns, for its Guide to add to,
// rename and put in order, which of them is the Done column (what is
// moved into it is complete), and, while the board has nothing on it, a
// preset to start it from. It is a page of its own
// (`routes/kanban.$boardId.setup.tsx`), apart from the board
// (`KanbanBoard.tsx`), so the board stays something to look at and
// everything that changes it is in one place (Gerald, 2026-12-10). One
// component for every board, as the board is: the Organization's and a
// project's are set up the same way.
//
// Each change goes to the one route that makes it
// (`routes/api.kanban.$boardId.columns.tsx`), which asks again whether
// this person may; it is saved as it is made, and the page then reads the
// board again.
import { useState } from "react";
import { useRevalidator } from "react-router";
import { Cluster } from "stamps/Cluster";
import { Input } from "stamps/Input";
import { Select } from "stamps/Select";
import { Stack } from "stamps/Stack";
import { button } from "stamps/button.css";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import { semanticColors } from "stamps/tokens";
import { KANBAN_PRESETS, columnsPresetRemoves, presetColumnsLine, type KanbanPreset } from "robustness-core/data/kanbanPresets";
import { ColumnTypeBadge, type KanbanColumnType } from "./KanbanBoard";
import "./kanban.css";

export type KanbanSetupColumn = {
  name: string;
  type: KanbanColumnType;
  /** The column's folder: what the route knows it by. */
  folderId: string;
};

/** What is asked of the columns' route. */
type ColumnChange =
  | { intent: "add"; name: string }
  | { intent: "rename"; column: string; name: string }
  | { intent: "move"; column: string; direction: "earlier" | "later" }
  | { intent: "done"; column: string | null }
  | { intent: "preset"; preset: string };

/** What the Done column's dropdown says for a board with none. */
const NO_DONE_COLUMN = "No Done column";

const subtle = { color: semanticColors.textSubtle } as const;
const quiet = `${button({ variant: "quiet" })} ${textSize.xs}`;

/** A column's name being written: a new column's, or one being renamed
 * (which can be called off). Enter saves it. */
function ColumnNameForm({
  label,
  initial = "",
  save,
  busy,
  autoFocus,
  onSave,
  onCancel,
}: {
  label: string;
  initial?: string;
  save: string;
  busy: boolean;
  autoFocus?: boolean;
  onSave: (name: string) => void;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(initial);
  return (
    <form
      className="kanban-setup__form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy && name.trim()) onSave(name);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") onCancel?.();
      }}
    >
      <div className="kanban-setup__field">
        <Input label={label} hideLabel name="column-name" placeholder={label} value={name} onChange={(e) => setName(e.target.value)} required autoFocus={autoFocus} size="small" />
      </div>
      <button type="submit" className={button({ variant: "secondary", size: "compact" })} disabled={busy}>
        {save}
      </button>
      {onCancel && (
        <button type="button" className={quiet} onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      )}
    </form>
  );
}

/**
 * The board's columns as a list, first to last: top to bottom here is
 * left to right on the board. Each can be renamed and moved one place up
 * or down; a new one is named under the list and goes last.
 *
 * Under them, which column is the Done column: one of them, or none. It
 * is the column the board marks `end`; picking another moves the mark.
 * What is shown as picked is what the board says, so a pick that didn't
 * save goes back to what it was.
 *
 * Last, the presets (`kanbanPresets.ts`): a set of columns the board can
 * be started from. Using one makes the board's columns the preset's, so
 * it is only offered while the columns hold nothing (`canUsePreset`): it
 * never has to say what becomes of a card. Columns the board has that
 * the preset doesn't are removed, and that is asked first.
 */
export function KanbanSetup({
  boardId,
  columns,
  canUsePreset = false,
}: {
  boardId: string;
  columns: KanbanSetupColumn[];
  /** Whether the board's columns hold nothing, so a preset can be used. */
  canUsePreset?: boolean;
}) {
  const revalidator = useRevalidator();
  /** The column being renamed, by its folder. */
  const [renaming, setRenaming] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Counted, so the field for a new column's name starts empty again
  // once one has been added.
  const [added, setAdded] = useState(0);

  async function change(asked: ColumnChange): Promise<boolean> {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/kanban/${boardId}/columns`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(asked),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setError(body?.error ?? `That didn't save (${res.status}).`);
        return false;
      }
      revalidator.revalidate();
      return true;
    } finally {
      setSaving(false);
    }
  }

  function applyPreset(preset: KanbanPreset) {
    const removed = columnsPresetRemoves(
      preset,
      columns.map((column) => column.name),
    );
    if (removed.length && !window.confirm(presetAsk(preset, removed))) return;
    setRenaming(null);
    void change({ intent: "preset", preset: preset.id });
  }

  return (
    <Stack gap={4} data-kanban-setup>
      <Stack gap={2}>
        <h2 className={`${textSize.base} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>Columns</h2>
        <p className={`${textSize.sm} ${sprinkles({ m: 0 })}`} style={subtle}>
          First to last: top to bottom here is left to right on the board. Each change is saved as it is made.
        </p>
      </Stack>

      {columns.length === 0 ? (
        <p className={`${textSize.sm} ${sprinkles({ m: 0 })}`} style={subtle} data-kanban-setup-empty>
          This board has no columns yet.
        </p>
      ) : (
        <ol className="kanban-setup__list">
          {columns.map((column, i) => (
            <li key={column.folderId} className="kanban-setup__column" data-kanban-setup-column={column.folderId}>
              {renaming === column.folderId ? (
                <ColumnNameForm
                  label="Column's name"
                  initial={column.name}
                  save="Save"
                  busy={saving}
                  autoFocus
                  onSave={async (name) => {
                    if (await change({ intent: "rename", column: column.folderId, name })) setRenaming(null);
                  }}
                  onCancel={() => setRenaming(null)}
                />
              ) : (
                <>
                  <Cluster gap={2} align="center">
                    <span className={`${textSize.sm} ${sprinkles({ fontWeight: "bold" })} kanban-setup__name`}>{column.name}</span>
                    <ColumnTypeBadge type={column.type} />
                  </Cluster>
                  <Cluster gap={3} align="center">
                    <button type="button" className={quiet} onClick={() => setRenaming(column.folderId)} disabled={saving}>
                      Rename
                    </button>
                    <button
                      type="button"
                      className={quiet}
                      onClick={() => change({ intent: "move", column: column.folderId, direction: "earlier" })}
                      disabled={saving || i === 0}
                      aria-label={`Move ${column.name} up`}
                    >
                      Move up
                    </button>
                    <button
                      type="button"
                      className={quiet}
                      onClick={() => change({ intent: "move", column: column.folderId, direction: "later" })}
                      disabled={saving || i === columns.length - 1}
                      aria-label={`Move ${column.name} down`}
                    >
                      Move down
                    </button>
                  </Cluster>
                </>
              )}
            </li>
          ))}
        </ol>
      )}

      <div data-kanban-setup-add>
        <ColumnNameForm
          key={added}
          label="New column's name"
          save="Add column"
          busy={saving}
          onSave={async (name) => {
            if (await change({ intent: "add", name })) setAdded(added + 1);
          }}
        />
      </div>

      {columns.length > 0 && (
        <Stack gap={2} data-kanban-setup-done>
          <h2 className={`${textSize.base} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>Done column</h2>
          <p className={`${textSize.sm} ${sprinkles({ m: 0 })}`} style={subtle}>
            Whatever is moved into this column is complete, and so is what is already in it.
          </p>
          <div className="kanban-setup__done">
            <Select
              label="Done column"
              hideLabel
              name="done-column"
              size="small"
              value={columns.find((column) => column.type === "end")?.folderId ?? ""}
              onChange={(e) => change({ intent: "done", column: e.target.value || null })}
              disabled={saving}
              options={[{ value: "", label: NO_DONE_COLUMN }, ...columns.map((column) => ({ value: column.folderId, label: column.name }))]}
            />
          </div>
        </Stack>
      )}

      <Stack gap={2} className="kanban-setup__presets" data-kanban-setup-presets>
        <h2 className={`${textSize.base} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>Presets</h2>
        <p className={`${textSize.sm} ${sprinkles({ m: 0 })}`} style={subtle}>
          {canUsePreset
            ? "A set of columns to start the board from. Using one makes the board's columns these."
            : "A set of columns to start a board from. This board's columns aren't empty, so a preset can't be used on it."}
        </p>
        <div>
          {KANBAN_PRESETS.map((preset) => (
            <div key={preset.id} className="kanban-setup__preset" data-kanban-setup-preset={preset.id}>
              <Stack gap={1}>
                <span className={`${textSize.sm} ${sprinkles({ fontWeight: "bold" })}`}>{preset.name}</span>
                <span className={textSize.xs} style={subtle}>
                  {presetColumnsLine(preset)}
                </span>
              </Stack>
              <button type="button" className={button({ variant: "secondary", size: "compact" })} onClick={() => applyPreset(preset)} disabled={saving || !canUsePreset}>
                Use preset
              </button>
            </div>
          ))}
        </div>
      </Stack>

      {error && (
        <p className={`${textSize.xs} ${sprinkles({ m: 0 })} kanban__error`} role="alert">
          {error}
        </p>
      )}
    </Stack>
  );
}

/** What is asked before a preset takes columns off the board. */
export function presetAsk(preset: KanbanPreset, removed: string[]): string {
  return `Use the ${preset.name} preset? ${removed.length === 1 ? "The empty column" : "The empty columns"} ${removed.join(", ")} ${removed.length === 1 ? "isn't" : "aren't"} in it and will be removed.`;
}
