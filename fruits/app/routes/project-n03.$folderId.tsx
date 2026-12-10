// app/routes/project-n03.$folderId.tsx
// A `project-n03` project's page (`projectN03.ts`): its map of camps;
// under it what the place being looked at holds, its summary and then
// its cards; and the backpack, floating at the bottom right, the same
// wherever on the map one is (a mock for now: `Backpack.tsx`). Beside the
// backpack, for someone who writes the project, is the action bar
// (`ActionBar.tsx`): the things to do on the place looked at. Anyone
// with a group on the project opens it; anyone else gets the same 404 as
// a project that doesn't exist, and so does a project of another kind.
//
// Whoever writes the project's content (`edit`: a Guide or a Crafter)
// edits the summary and adds, edits and deletes cards here, and changes
// the map: adds, renames, moves and deletes camps and side-quests. Each
// is a post to this page's own action, which checks the role again and
// then only acts on what is in this project (`projectN03.server.ts`).
//
// Moving focus on to a camp is offered to a Guide alone (`canFocus`).
// That is what the page puts forward, not a lock: the action takes it
// from anyone who writes the project, as the Vault would take the same
// change to a `camp.md` (Gerald, 2026-12-08).
//
// The project's Kanban Garden (one board, `addKanbanGarden`) is reached
// from the backpack. Adding it IS a lock: a Guide's alone, here and in
// the Vault (Gerald, 2026-12-10). Its link, for everyone who opens this
// page, is to the board's own page (`project-n03.$folderId_.garden.tsx`).
//
// The place looked at is in the address (`?camp=` or `?quest=`, a folder
// id, which moving a camp doesn't change). With neither, or with one the
// project doesn't have, it is the camp the project opens on
// (`openingCamp`: the one in focus).
import { useEffect, useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { data, redirect, useLoaderData } from "react-router";
import { getUser } from "../modules/auth/auth.server";
import {
  addCamp,
  addCard,
  addKanbanGarden,
  addSideQuest,
  deleteCard,
  deletePlace,
  editCamp,
  editSideQuest,
  loadProjectN03,
  moveCamp,
  moveFocus,
  saveCard,
  saveSummary,
} from "robustness-core/data/projectN03.server";
import { documentBody, findPlace, openingCamp, type Place } from "robustness-core/data/projectN03";
import { navFor } from "../data/nav.server";
import { openProjectN03 } from "../data/projectN03Page.server";
import { AppLayout } from "../components/AppLayout";
import { ActionBar } from "../components/project-n03/ActionBar";
import { Backpack, type BackpackGarden } from "../components/project-n03/Backpack";
import { PlaceContent, type CardDocument } from "../components/project-n03/PlaceContent";
import { AddCampForm, PlaceTools } from "../components/project-n03/PlaceTools";
import { ProjectMap } from "../components/project-n03/ProjectMap";
import { usePlaceWrite, type PlaceWriteResult } from "../components/project-n03/usePlaceWrite";
import { projectN03GardenPath, projectN03Path } from "../components/projectPaths";
import { CenterContent } from "stamps/CenterContent";
import { Stack } from "stamps/Stack";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import { semanticColors } from "stamps/tokens";

export const meta: MetaFunction<typeof loader> = ({ data }) => [{ title: data ? `O.No · ${data.project.name}` : "O.No" }];


export async function loader({ request, params }: LoaderFunctionArgs) {
  const user = await getUser(request);
  if (!user) return redirect("/login");
  const { folder, role } = await openProjectN03(params.folderId, user._id);

  const { project: map, content, kanbanGarden } = await loadProjectN03(folder);
  const asked = new URL(request.url).searchParams;
  const wanted = asked.get("quest") ?? asked.get("camp");
  const opening = openingCamp(map);
  const place = (wanted ? findPlace(map, wanted) : null) ?? (opening ? { camp: opening, sideQuest: null } : null);

  // What the place being looked at says: its summary, and its cards.
  const at = place ? (place.sideQuest ?? place.camp) : null;
  const cards: CardDocument[] = (at?.cards ?? []).map((card) => ({
    id: card.id,
    number: card.number,
    body: documentBody(content.get(card.id) ?? null),
  }));

  return {
    user: { name: user.name ?? null, email: user.email, role: user.role },
    project: { id: folder._id, name: folder.name },
    map,
    selected: place ? { campId: place.camp.id, sideQuestId: place.sideQuest?.id ?? null } : null,
    summary: at?.about ? documentBody(content.get(at.about) ?? null) : "",
    cards,
    canEdit: role.isOwner,
    canFocus: role.isOwner && role.guiding,
    // A Guide sets up the backpack; everyone else reads it.
    canConfigureBackpack: role.guiding,
    kanbanGarden: kanbanGarden ? { href: projectN03GardenPath(folder._id) } : null,
    canAddKanbanGarden: role.guiding && !kanbanGarden,
    ...(await navFor(user._id)),
  };
}

export async function action({ request, params }: ActionFunctionArgs): Promise<PlaceWriteResult | Response> {
  const user = await getUser(request);
  if (!user) return redirect("/login");
  const { folder, role } = await openProjectN03(params.folderId, user._id);
  if (!role.isOwner) throw data("Forbidden", { status: 403 });

  const form = await request.formData();
  const field = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value : "";
  };
  const base = projectN03Path(folder._id);
  const refused = (written: { error: string }): PlaceWriteResult => ({ ok: false, error: written.error });

  switch (field("intent")) {
    // ── The place being looked at: its summary and its cards.
    case "add-card": {
      const written = await addCard(folder, field("place"), field("body"));
      return written.ok ? { ok: true, cardId: written.cardId } : refused(written);
    }
    case "save-card": {
      const written = await saveCard(folder, field("card"), field("body"));
      return written.ok ? { ok: true } : refused(written);
    }
    case "delete-card": {
      const written = await deleteCard(folder, field("card"));
      return written.ok ? { ok: true } : refused(written);
    }
    case "save-summary": {
      const written = await saveSummary(folder, field("place"), field("body"));
      return written.ok ? { ok: true } : refused(written);
    }

    // ── The map. A place just made is where the page goes next; after a
    // delete it goes to the side-quest's camp, or to where the project
    // opens. Those are redirects, not answers for the page to act on:
    // the part of the page that asked is gone by the time a deleted
    // place has been read out of the project.
    case "add-camp": {
      const written = await addCamp(folder, field("title"));
      return written.ok ? redirect(`${base}?camp=${written.placeId}`) : refused(written);
    }
    case "edit-camp": {
      const written = await editCamp(folder, field("camp"), field("title"), field("from") || null);
      return written.ok ? { ok: true } : refused(written);
    }
    case "move-camp": {
      const direction = field("direction");
      if (direction !== "earlier" && direction !== "later") throw data("Bad request", { status: 400 });
      const written = await moveCamp(folder, field("camp"), direction);
      return written.ok ? { ok: true } : refused(written);
    }
    case "move-focus": {
      const written = await moveFocus(folder, field("camp"));
      return written.ok ? { ok: true } : refused(written);
    }
    case "add-side-quest": {
      const written = await addSideQuest(folder, field("camp"), field("title"));
      return written.ok ? redirect(`${base}?quest=${written.placeId}`) : refused(written);
    }
    case "edit-side-quest": {
      const written = await editSideQuest(folder, field("quest"), field("title"), field("to"));
      return written.ok ? { ok: true } : refused(written);
    }
    case "delete-place": {
      const written = await deletePlace(folder, field("place"));
      return written.ok ? redirect(written.campId ? `${base}?camp=${written.campId}` : base) : refused(written);
    }

    // ── The Kanban Garden: a Guide's to add, whoever else writes here.
    case "add-kanban-garden": {
      if (!role.guiding) throw data("Forbidden", { status: 403 });
      const written = await addKanbanGarden(folder, user.role);
      return written.ok ? { ok: true } : refused(written);
    }
    default:
      throw data("Bad request", { status: 400 });
  }
}

// The same words on the server and in any browser (`timeZone: "UTC"`, as
// `dayLabel.ts` says an instant must).
function longDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** The line over a place's name: what it is, and where it stands. */
function overline({ camp, sideQuest }: Place, ledTo: number | null): string {
  if (sideQuest) return `Side-quest of camp ${camp.number}${ledTo === null ? "" : ` · led to camp ${ledTo}`}`;
  const base = `Camp ${camp.number}`;
  if (camp.state === "focus") return `${base} · in focus${camp.start ? ` since ${longDate(camp.start)}` : ""}`;
  if (camp.state === "upcoming") return `${base} · upcoming`;
  // Reached: a camp put on the path already finished may have no start.
  const span = camp.start && camp.end ? `${longDate(camp.start)} to ${longDate(camp.end)}` : camp.end ? `until ${longDate(camp.end)}` : "";
  return span ? `${base} · ${span}` : base;
}

export default function ProjectN03() {
  const { project, map, selected, summary, cards, canEdit, canFocus, canConfigureBackpack, kanbanGarden, canAddKanbanGarden } =
    useLoaderData<typeof loader>();
  const [addingCamp, setAddingCamp] = useState(false);
  // The action bar's New: counted, so the place's content can tell each
  // time it is asked for from the times before.
  const [newCardAsk, setNewCardAsk] = useState(0);
  const [backpackOpen, setBackpackOpen] = useState(false);
  const base = projectN03Path(project.id);
  const camp = selected ? (map.camps.find((c) => c.id === selected.campId) ?? null) : null;
  const sideQuest = camp && selected?.sideQuestId ? (camp.sideQuests.find((q) => q.id === selected.sideQuestId) ?? null) : null;
  const place: Place | null = camp ? { camp, sideQuest } : null;
  const ledTo = sideQuest?.ledTo ? (map.camps.find((c) => c.id === sideQuest.ledTo)?.number ?? null) : null;
  const placeId = sideQuest?.id ?? camp?.id ?? null;
  // The action bar is for a place and someone who can write on it.
  const hasActions = canEdit && placeId !== null;
  // The add-camp form closes once the page has gone to the camp it made.
  useEffect(() => setAddingCamp(false), [placeId]);
  const subtle = { color: semanticColors.textSubtle };
  // The page reads the project again once it is added, and the way to
  // add it gives place to the link.
  const gardenWrite = usePlaceWrite();
  let garden: BackpackGarden | null = null;
  if (kanbanGarden) garden = kanbanGarden;
  else if (canAddKanbanGarden) garden = { onAdd: () => gardenWrite.post({ intent: "add-kanban-garden" }), busy: gardenWrite.busy, error: gardenWrite.error };

  return (
    <AppLayout>
      <CenterContent maxWidth={960}>
        <Stack gap={6} className={`${sprinkles({ mb: 8 })} n03-backpack-room${hasActions ? " n03-backpack-room--actions" : ""}`}>
          <h1 className={`${textSize["2xl"]} ${sprinkles({ fontWeight: "bold" })}`}>{project.name}</h1>

          {map.camps.length === 0 && (
            <p className={`${textSize.sm} ${sprinkles({ m: 0 })}`} style={subtle} data-n03-empty>
              This project has no camps yet.
            </p>
          )}
          {(map.camps.length > 0 || canEdit) && (
            <Stack gap={3}>
              <ProjectMap
                project={map}
                selectedId={selected ? (selected.sideQuestId ?? selected.campId) : null}
                campTo={(c) => `${base}?camp=${c.id}`}
                sideQuestTo={(id) => `${base}?quest=${id}`}
                onAddCamp={canEdit ? () => setAddingCamp((adding) => !adding) : undefined}
              />
              {canEdit && addingCamp && <AddCampForm onClose={() => setAddingCamp(false)} />}
            </Stack>
          )}

          {place && placeId && (
            <Stack gap={4} data-n03-place={placeId}>
              <Stack gap={2}>
                <p className={`${textSize.xs} ${sprinkles({ m: 0 })}`} style={subtle}>
                  {overline(place, ledTo)}
                </p>
                <h2 className={`${textSize.xl} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>{sideQuest?.title ?? place.camp.title}</h2>
              </Stack>
              {/* Each starts fresh on another place. They are siblings, so
                  their keys have to differ from each other's too. */}
              {canEdit && <PlaceTools key={`tools-${placeId}`} project={map} place={place} canFocus={canFocus} />}
              <PlaceContent key={`content-${placeId}`} placeId={placeId} summary={summary} cards={cards} canEdit={canEdit} newCardAsk={newCardAsk} />
            </Stack>
          )}
        </Stack>
      </CenterContent>
      {hasActions && <ActionBar onNew={() => setNewCardAsk((asked) => asked + 1)} besideOpenBackpack={backpackOpen} />}
      <Backpack canConfigure={canConfigureBackpack} onOpenChange={setBackpackOpen} overActionBar={hasActions} garden={garden} />
    </AppLayout>
  );
}
