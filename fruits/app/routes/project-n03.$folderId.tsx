// app/routes/project-n03.$folderId.tsx
// A `project-n03` project's page (`projectN03.ts`): its map of camps;
// under it what the place being looked at holds, its summary and then
// its cards; and the backpack, floating at the bottom right, the same
// wherever on the map one is (`Backpack.tsx`). Beside the
// backpack, for someone who writes cards here (`canWrite`), is the action bar
// (`ActionBar.tsx`): the things to do on the place looked at. Anyone
// with a group on the project opens it; anyone else gets the same 404 as
// a project that doesn't exist, and so does a project of another kind.
//
// Whoever writes cards here (`campCards`: a Guide, a Crafter or a
// Client) adds a card, says it is an *I need*,
// rewords a card of their own and answers their own need. Whoever writes
// the project's content (`edit`: a Guide or a Crafter) does that and the
// rest: edits the summary, edits and deletes any card, answers anyone's
// need, files a card
// under the camp's checks (`PlaceContent.tsx`) and calls a check
// (`CheckLine` in `CampChecks.tsx`; the strip there, `CampChecks`, calls
// nothing), and adds a side-quest to the camp looked at. Changing the path itself (adding,
// renaming, ordering and deleting camps and side-quests, and where each
// phase starts) is a local draft in Plan route (`EditCamps.tsx`). Each save is a
// post to this page's own action, which checks the role again and then
// only acts on what is in this project (`projectN03.server.ts`).
//
// Moving focus on to a camp is offered to a Guide alone (`canFocus`).
// That is what the page puts forward, not a lock: the action takes it
// from anyone who writes the project, as the Vault would take the same
// change to a `camp.md` (Gerald, 2026-12-08).
//
// The backpack holds the project's tools, in one order (`backpackTools.ts`):
// each one the project has, for everyone who opens this page, and each
// one it hasn't, on offer to whoever may add it and to nobody else. That
// is a Guide for both today, by two rules: the Kanban Garden's is
// `guiding` (`people`), the Budget's is the Budget's own (`budget`).
//
// The project's Kanban Garden (one board, `addKanbanGarden`) is reached
// from the backpack. Adding it IS a lock: a Guide's alone, here and in
// the Vault (Gerald, 2026-12-10). Its link, for everyone who opens this
// page, is to the board's own page (`project-n03.$folderId_.garden.tsx`).
//
// The Budget is the one the older project pages have (`BudgetView.tsx`,
// `budgetPage.server.ts`), by its own rules: everyone here reads it
// (`budgetSheet`), a Guide writes it (`budget`), a line a Guide hid goes
// only to Guides. Adding it is the Budget's own start, a post to
// `/api/budget`, which is where every write to it goes; nothing of it is
// written through this page's action. Taken out (`?tool=budget`), it has
// the whole window under the app's bar (`BackpackToolOut`), and this
// page stays underneath, out of sight: the place looked at (and a
// pressed check) is still in the address, so the way back, or the
// browser's Back, is that place again, with a card half written still
// there and the page scrolled to where it was (`keptScroll`). The
// selected card is not kept. While it is out the keys that act on cards
// do nothing: `PlaceContent.tsx` looks for `data-n03-tool-out`. A Guide's warnings from it (`budgetSignals`)
// show as one mark on its place and on the backpack. Nothing of the
// Budget is on the route, the rail, a camp or a card.
//
// Letters (2027-01-01) are in every one of these projects' backpacks from
// the start, for all four groups, and come out the same way
// (`?tool=letters`; `LettersOut.tsx`). A letter is read and written on
// pages of its own, which carry the place left. Its mark is for whoever
// has a letter here they haven't opened. One thing of letters is on the
// rail: a camp with a letter this person is shown has an icon, which takes
// the desk out on that camp's letters (`&of=`). Nothing here posts a
// letter through this page's action.
//
// The place looked at is in the address (`?camp=` or `?quest=`, a folder
// id, which moving a camp doesn't change). With neither, or with one the
// project doesn't have, it is the camp the project opens on
// (`openingCamp`: the one in focus). On a camp, `?check=` is the one of
// its checks being looked at: then the cards shown are the ones filed
// under it, the camp's and its side-quests', and no others.
import { useLayoutEffect, useRef, useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { data, Link, redirect, useLoaderData, useNavigate, useRevalidator } from "react-router";
import { getUser } from "../modules/auth/auth.server";
import {
  addCamp,
  addCard,
  addKanbanGarden,
  addSideQuest,
  deleteCard,
  fileCard,
  answerCard,
  setCardKind,
  deletePlace,
  editCamp,
  editSideQuest,
  loadProjectN03,
  moveCamp,
  moveFocus,
  planRevision,
  saveRoutePlan,
  reorderCamps,
  saveCard,
  saveSummary,
  setCheck,
  setPhaseStart,
} from "robustness-core/data/projectN03.server";
import {
  campChecks,
  cardAuthor,
  cardAuthorId,
  cardFiling,
  cardSaying,
  isCardKind,
  waitingFirst,
  clearChecks,
  documentBody,
  findPlace,
  isCheckKey,
  isCheckPosition,
  openingCamp,
  type Place,
} from "robustness-core/data/projectN03";
import { loadProjectN03Letters } from "robustness-core/data/projectN03Letters.server";
import { navFor } from "../data/nav.server";
import { openProjectN03 } from "../data/projectN03Page.server";
import { AppLayout } from "../components/AppLayout";
import { ActionBar } from "../components/project-n03/ActionBar";
import { CampChecks, CheckLine, type CheckOnPage } from "../components/project-n03/CampChecks";
import { Backpack, BackpackToolOut, type BackpackOut, type BackpackTool } from "../components/project-n03/Backpack";
import { useLettersOut } from "../components/project-n03/LettersOut";
import { BACKPACK_TOOLS, placeQuery, toolOut, withQuery } from "../components/project-n03/backpackTools";
import { BudgetView } from "../components/BudgetView";
import { localDateString } from "../components/TodayLog";
import { budgetAsOf, loadBudgetPage, readBudget } from "../data/budgetPage.server";
import { PlaceContent, type CardDocument } from "../components/project-n03/PlaceContent";
import { useFilingQueue } from "../components/project-n03/useFilingQueue";
import { EditCamps } from "../components/project-n03/EditCamps";
import { PlaceHeader } from "../components/project-n03/PlaceTools";
import { ProjectMap } from "../components/project-n03/ProjectMap";
import { usePlaceWrite, type PlaceWriteResult } from "../components/project-n03/usePlaceWrite";
import { projectN03GardenPath, projectN03Path } from "../components/projectPaths";
import { CenterContent } from "stamps/CenterContent";
import { Stack } from "stamps/Stack";
import { button } from "stamps/button.css";
import { link } from "stamps/link.css";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";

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
  // The camp's checks, for everyone who opens the project: a side-quest
  // has none.
  const checks: CheckOnPage[] | null =
    place && !place.sideQuest
      ? campChecks(place.camp.about ? (content.get(place.camp.about) ?? null) : null).map(({ key, position }) => ({ key, position }))
      : null;
  // The check being looked at, on a camp: one of its five, or none.
  const askedCheck = asked.get("check") ?? "";
  const pressed = checks && isCheckKey(askedCheck) ? askedCheck : null;

  // The Budget: whether the project has one, what a Guide should hear
  // about, and its page when it is out of the backpack. A read that
  // failed is not "no budget": it is listed, says it didn't load when
  // taken out, and nobody is offered to add a second one.
  const budgetRead = await readBudget(folder._id, role.features);
  const budgetThere = !!budgetRead.sheet || budgetRead.down;
  const wantsOut = toolOut(asked.get("tool"));
  const out = wantsOut === "budget" && !budgetThere ? null : wantsOut;
  const budgetOut = out === "budget" ? await loadBudgetPage({ folder, features: role.features, read: budgetRead, asOf: budgetAsOf(asked.get("asOf")) }) : null;

  // This person's letters here: the flag, the camps with one, and the desk
  // when it is out. `of`: the camp whose icon took it out.
  const letters = await loadProjectN03Letters(folder, { humanId: user._id, role }, map.camps, out === "letters");
  const lettersOf = out === "letters" ? map.camps.find((c) => c.id === asked.get("of")) : undefined;

  const onPage = (card: { id: string; number: number }, where: string | null): CardDocument => ({
    id: card.id,
    number: card.number,
    body: documentBody(content.get(card.id) ?? null),
    author: cardAuthor(content.get(card.id) ?? null),
    filed: cardFiling(content.get(card.id) ?? null),
    ...cardSaying(content.get(card.id) ?? null),
    // The page is told only whether a card is the viewer's, not whose it is.
    mine: cardAuthorId(content.get(card.id) ?? null) === user._id,
    where,
  });
  const waits = (cards: { id: string }[]) => cards.some((card) => cardSaying(content.get(card.id) ?? null).need === "waiting");
  // The place's own cards, each once. With a check pressed: the ones
  // filed under it, the camp's and then each side-quest's.
  const cards: CardDocument[] =
    pressed && place
      ? [
          ...place.camp.cards.map((card) => onPage(card, null)),
          ...place.camp.sideQuests.flatMap((quest) => quest.cards.map((card) => onPage(card, quest.title))),
        ].filter((card) => card.filed?.includes(pressed))
      : // A place's own cards: the needs waiting first (Austin, 2026-12-29:
        // "We don't want them buried in the stack").
        waitingFirst((at?.cards ?? []).map((card) => onPage(card, null)));

  return {
    user: { name: user.name ?? null, email: user.email, role: user.role },
    project: { id: folder._id, name: folder.name },
    map,
    selected: place ? { campId: place.camp.id, sideQuestId: place.sideQuest?.id ?? null } : null,
    summary: at?.about ? documentBody(content.get(at.about) ?? null) : "",
    cards,
    checks,
    pressed,
    // Which of each camp's checks are clear: what its dot draws.
    clear: Object.fromEntries(map.camps.map((c) => [c.id, clearChecks(c.about ? (content.get(c.about) ?? null) : null)])),
    plan: role.isOwner
      ? {
          revision: planRevision(map, content),
          summaries: Object.fromEntries(map.camps.map((c) => [c.id, c.about ? documentBody(content.get(c.about) ?? null) : ""])),
        }
      : null,
    // The places where a need is waiting, by folder id: what a row of
    // the route shows. A side-quest's is its own, not its camp's.
    waiting: map.camps.flatMap((c) => [c, ...c.sideQuests]).filter((p) => waits(p.cards)).map((p) => p.id),
    canEdit: role.isOwner,
    canWrite: role.isOwner || role.features.includes("campCards"),
    canFocus: role.isOwner && role.guiding,
    // The backpack: a Guide adds a tool; everyone reads what is in it.
    kanbanGarden: !!kanbanGarden,
    canAddKanbanGarden: role.guiding && !kanbanGarden,
    budget: {
      there: budgetThere,
      canAdd: role.features.includes("budget") && !budgetThere,
      // Only whoever keeps the budget is sent its signals, so only they are marked.
      mark: budgetRead.signals.length > 0,
    },
    budgetOut,
    canBudget: role.features.includes("budget"),
    letters: { mark: letters.unread, campIds: letters.campIds, desk: letters.desk, of: lettersOf ? { id: lettersOf.id, title: lettersOf.title } : null },
    ...(await navFor(user._id)),
  };
}

export async function action({ request, params }: ActionFunctionArgs): Promise<PlaceWriteResult | Response> {
  const user = await getUser(request);
  if (!user) return redirect("/login");
  const { folder, role } = await openProjectN03(params.folderId, user._id);

  const form = await request.formData();
  const field = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value : "";
  };
  // Who may ask for what. Everything is for whoever writes the project
  // (`edit`). Four things are also for whoever writes cards here
  // (`campCards`, which a Client has): a new card, and three things
  // then held to a card of their own below. Anyone else, an Observer among them, is refused everything.
  const CARD_WRITERS = ["add-card", "save-card", "set-kind", "answer-card"];
  if (!role.isOwner && !(role.features.includes("campCards") && CARD_WRITERS.includes(field("intent")))) throw data("Forbidden", { status: 403 });
  const base = projectN03Path(folder._id);
  const refused = (written: { error: string }): PlaceWriteResult => ({ ok: false, error: written.error });
  // For writes that stay on this page, the loader only
  // reads the project again. A place looked at that is gone falls back to
  // where the project opens, in the loader.
  const stay = field("stay") === "1";
  // Who is doing this, as a card or a check writes them down: by the
  // name they go by, or the front of their email if they have given none.
  const person = { id: user._id, name: user.name?.trim() || user.email.split("@")[0] };

  switch (field("intent")) {
    case "save-route": {
      const written = await saveRoutePlan(folder, field("revision"), field("route"));
      return written.ok ? { ok: true } : refused(written);
    }
    // ── The place being looked at: its summary and its cards.
    case "add-card": {
      const kind = field("kind");
      if (kind && !isCardKind(kind)) throw data("Bad request", { status: 400 });
      const written = await addCard(folder, field("place"), field("body"), person, isCardKind(kind) ? kind : null);
      return written.ok ? { ok: true, cardId: written.cardId } : refused(written);
    }
    // Any card for whoever writes the project; otherwise only your own.
    case "save-card": {
      const written = await saveCard(folder, field("card"), field("body"), role.isOwner ? undefined : user._id);
      return written.ok ? { ok: true } : refused(written);
    }
    // What a card is said to be: its writer's alone, a Guide's no more
    // than a Client's. `kind` empty says nothing.
    case "set-kind": {
      const kind = field("kind");
      if (kind && !isCardKind(kind)) throw data("Bad request", { status: 400 });
      const written = await setCardKind(folder, field("card"), isCardKind(kind) ? kind : null, user._id);
      return written.ok ? { ok: true } : refused(written);
    }
    // Any waiting need for whoever writes the project; otherwise only
    // your own (Austin, 2026-12-30: a writer can answer their own).
    case "answer-card": {
      const written = await answerCard(folder, field("card"), field("answer"), user._id, role.isOwner);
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

    // ── Working a camp: calling a check, and filing a card under one.
    // Both are for whoever writes the project, a Guide or a Crafter
    // alike (Austin, 2026-12-26: a Crafter clears what they know; the
    // first build took a call from a Guide alone). There is no refusal
    // of its own here: the one at the top of this action, for anyone
    // who doesn't write the project, is the whole of it. The store
    // refuses nobody further: the Vault takes the same change to a file
    // from anyone who writes the project.
    case "set-check": {
      const [check, position] = [field("check"), field("position")];
      if (!isCheckKey(check) || !isCheckPosition(position)) throw data("Bad request", { status: 400 });
      const written = await setCheck(folder, field("camp"), check, position, person);
      return written.ok ? { ok: true } : refused(written);
    }
    // `check` empty takes the card out from under all five, and so only
    // goes with `filed` 0.
    case "file-card": {
      const [check, filed] = [field("check"), field("filed")];
      if ((check ? !isCheckKey(check) : filed !== "0") || (filed !== "1" && filed !== "0")) throw data("Bad request", { status: 400 });
      const written = await fileCard(folder, field("card"), isCheckKey(check) ? check : null, filed === "1");
      return written.ok ? { ok: true } : refused(written);
    }

    // ── The map. A place just made is where the page goes next; after a
    // delete it goes to the side-quest's camp, or to where the project
    // opens. Those are redirects, not answers for the page to act on:
    // the part of the page that asked is gone by the time a deleted
    // place has been read out of the project.
    case "add-camp": {
      const written = await addCamp(folder, field("title"));
      if (!written.ok) return refused(written);
      return stay ? { ok: true } : redirect(`${base}?camp=${written.placeId}`);
    }
    case "edit-camp": {
      const written = await editCamp(folder, field("camp"), field("title"), field("from") || null);
      return written.ok ? { ok: true } : refused(written);
    }
    case "reorder-camps": {
      const written = await reorderCamps(folder, field("order").split(",").filter(Boolean));
      return written.ok ? { ok: true } : refused(written);
    }
    case "set-phase": {
      const written = await setPhaseStart(folder, field("camp"), field("name"));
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
      if (!written.ok) return refused(written);
      return stay ? { ok: true } : redirect(`${base}?quest=${written.placeId}`);
    }
    case "edit-side-quest": {
      const written = await editSideQuest(folder, field("quest"), field("title"), field("to"));
      return written.ok ? { ok: true } : refused(written);
    }
    case "delete-place": {
      const written = await deletePlace(folder, field("place"));
      if (!written.ok) return refused(written);
      if (stay) return { ok: true };
      return redirect(written.campId ? `${base}?camp=${written.campId}` : base);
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
  const { project, map, plan, selected, summary, cards, checks, pressed, clear, waiting, canEdit, canWrite, canFocus, kanbanGarden, canAddKanbanGarden, budget, budgetOut, canBudget, letters } =
    useLoaderData<typeof loader>();
  const [planningId, setPlanningId] = useState<string | null>(null);
  const planning = planningId === project.id && !!plan;
  const [writing, setWriting] = useState(false);
  const navigate = useNavigate();
  // The action bar's New: counted, so the place's content can tell each
  // time it is asked for from the times before.
  const [newCardAsk, setNewCardAsk] = useState(0);
  // The filings asked for, held here so the ones still waiting are sent
  // when another camp is looked at or Plan route is opened.
  const filing = useFilingQueue(project.id);

  const base = projectN03Path(project.id);
  const camp = selected ? (map.camps.find((c) => c.id === selected.campId) ?? null) : null;
  const sideQuest = camp && selected?.sideQuestId ? (camp.sideQuests.find((q) => q.id === selected.sideQuestId) ?? null) : null;
  const place: Place | null = camp ? { camp, sideQuest } : null;
  const ledTo = sideQuest?.ledTo ? (map.camps.find((c) => c.id === sideQuest.ledTo)?.number ?? null) : null;
  const placeId = sideQuest?.id ?? camp?.id ?? null;
  const next = camp && !sideQuest ? map.camps[map.camps.indexOf(camp) + 1] : null;
  // The action bar is for a place and someone who can write a card on it.
  const hasActions = !planning && canWrite && placeId !== null;
  // The backpack's tools, in their one order. Each link carries the
  // place being looked at, so the way back from a tool is that place.
  // The page reads the project again once a tool is added, and the way
  // to add it gives place to the link.
  const gardenWrite = usePlaceWrite();
  const revalidator = useRevalidator();
  const [budgetAdd, setBudgetAdd] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  // The Budget's own start (`api.budget.tsx`), dated the writer's day.
  const addBudget = async () => {
    setBudgetAdd({ busy: true, error: null });
    const res = await fetch("/api/budget", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ act: "start", projectFolderId: project.id, today: localDateString() }),
    }).catch(() => null);
    const error = !res ? "That didn't reach us. Check your connection and try again." : res.ok ? null : (((await res.json().catch(() => ({}))) as { error?: string }).error ?? "That didn't save.");
    // The button waits until the page has read the project again and
    // given its place to the link: a second press would only be refused.
    if (!error) await revalidator.revalidate();
    setBudgetAdd({ busy: false, error });
  };
  const here = placeQuery(selected, pressed);
  // One case per tool in the list: a tool added there with no case here
  // does not compile, so it can't be drawn as one of the others.
  const tools: BackpackTool[] = BACKPACK_TOOLS.map((tool): BackpackTool => {
    const { key, name } = tool;
    switch (tool.key) {
      case "garden":
        if (kanbanGarden) return { key, name, to: withQuery(projectN03GardenPath(project.id), here) };
        if (canAddKanbanGarden) return { key, name, add: { label: tool.addLabel, busyLabel: "Adding…", onAdd: () => gardenWrite.post({ intent: "add-kanban-garden" }), busy: gardenWrite.busy, error: gardenWrite.error } };
        return { key, name };
      case "budget":
        if (budget.there) return { key, name, to: withQuery(base, here, "tool=budget"), mark: budget.mark };
        if (budget.canAdd) return { key, name, add: { label: tool.addLabel, busyLabel: "Adding…", onAdd: addBudget, busy: budgetAdd.busy, error: budgetAdd.error } };
        return { key, name };
      case "letters":
        return { key, name, to: withQuery(base, here, "tool=letters"), mark: letters.mark };
      default: {
        const unplaced: never = tool;
        throw new Error(`The backpack has a tool this page has no place for: ${String(unplaced)}`);
      }
    }
  });
  const back = { to: withQuery(base, here), title: sideQuest?.title || camp?.title || project.name };
  const lettersOut = useLettersOut({ projectId: project.id, desk: letters.desk, here, campId: camp?.id ?? null, of: letters.of });
  const out: BackpackOut | null = lettersOut
    ? { key: "letters", name: "Letters", back, ...lettersOut }
    : budgetOut
    ? {
        key: "budget",
        name: "Budget",
        back,
        children: <BudgetView projectFolderId={project.id} budget={budgetOut.budget} down={budgetOut.down} canStart={canBudget} names={budgetOut.names} onChanged={() => revalidator.revalidate()} />,
      }
    : null;

  // The page scrolls inside the app's `<main>`, not the window, and with
  // a tool out it is the tool that scrolls there. So where the page was
  // is kept while it is in sight, the tool starts at its top, and the
  // page is put back where it was on the way back. In a layout effect:
  // the scroll event that hiding the page sets off must not be heard as
  // the person scrolling.
  const keptScroll = useRef(0);
  const isOut = !!out;
  useLayoutEffect(() => {
    const main = document.querySelector("main");
    if (!main) return;
    if (isOut) {
      main.scrollTop = 0;
      return;
    }
    main.scrollTop = keptScroll.current;
    const keep = () => (keptScroll.current = main.scrollTop);
    main.addEventListener("scroll", keep, { passive: true });
    return () => main.removeEventListener("scroll", keep);
  }, [isOut]);

  return (
    <AppLayout>
      {out && <BackpackToolOut out={out} />}
      {/* Under a tool that is out the page is kept, not drawn. */}
      <CenterContent maxWidth={1160} hidden={!!out}>
        {planning ? (
          <EditCamps project={map} name={project.name} initialId={camp?.id} {...plan} clear={clear} onClose={() => setPlanningId(null)} />
        ) : (
          <Stack gap={6} className={`${sprinkles({ mb: 8 })} n03-backpack-room${hasActions ? " n03-backpack-room--actions" : ""}`}>
            <div
              className={sprinkles({ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4, flexWrap: "wrap" })}
            >
              <h1 className={`${textSize["2xl"]} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>{project.name}</h1>
              {canEdit && (
                <button
                  type="button"
                  className={button({ variant: "secondary", size: "compact" })}
                  onClick={() => setPlanningId(project.id)}
                  disabled={writing}
                  title={writing ? "Save or cancel your open sheet first" : undefined}
                  data-n03-plan
                >
                  Plan route
                </button>
              )}
            </div>

            <div className="n03-journal">
              {map.camps.length === 0 ? (
                <p className="n03-sheet__quiet" data-n03-empty>
                  This project has no camps yet.
                </p>
              ) : (
                <ProjectMap
                  project={map}
                  selectedId={selected ? (selected.sideQuestId ?? selected.campId) : null}
                  clear={clear}
                  waiting={waiting}
                  letters={letters.campIds}
                  lettersTo={(id) => withQuery(base, here, "tool=letters", `of=${id}`)}
                  campTo={(c) => `${base}?camp=${c.id}`}
                  sideQuestTo={(id) => `${base}?quest=${id}`}
                />
              )}

              {place && placeId && (
                <Stack gap={4} data-n03-place={placeId}>
                  {/* Each starts fresh on another place. They are siblings, so
                  their keys have to differ from each other's too. */}
                  <PlaceHeader
                    key={`head-${placeId}`}
                    project={map}
                    place={place}
                    overline={overline(place, ledTo)}
                    clear={camp ? clear[camp.id] : undefined}
                    canFocus={canFocus}
                  />
                  <PlaceContent
                    key={`content-${placeId}`}
                    placeId={placeId}
                    summary={summary}
                    cards={cards}
                    canEdit={canEdit}
                    canWrite={canWrite}
                    newCardAsk={newCardAsk}
                    filing={filing}
                    onWriting={setWriting}
                    looking={pressed}
                    // A card written while one check is looked at is under
                    // none: back to all the cards, where it is.
                    onAdded={pressed && camp ? () => navigate(`${base}?camp=${camp.id}`, { replace: true, preventScrollReset: true }) : undefined}
                    strip={
                      checks && camp && !sideQuest ? (
                        <CampChecks
                          checks={checks}
                          pressed={pressed}
                          held={writing}
                          to={(key) => `${base}?camp=${camp.id}${key ? `&check=${key}` : ""}`}
                        />
                      ) : undefined
                    }
                  >
                    {checks && camp && !sideQuest && pressed && (
                      <CheckLine
                        key={`line-${camp.id}-${pressed}`}
                        campId={camp.id}
                        check={checks.find((check) => check.key === pressed)!}
                        canCall={canEdit}
                        held={writing}
                        all={`${base}?camp=${camp.id}`}
                      />
                    )}
                  </PlaceContent>
                  {next && (
                    <Link className={`${link} ${textSize.sm}`} style={{ alignSelf: "flex-start" }} to={`${base}?camp=${next.id}`}>
                      Next: {next.title} →
                    </Link>
                  )}
                </Stack>
              )}
            </div>
          </Stack>
        )}
      </CenterContent>
      {/* With a tool out there is nothing to do on the page, and the tool has the window. */}
      <div hidden={planning || !!out} className="n03-project-tools">
        {hasActions && !out && <ActionBar onNew={() => setNewCardAsk((asked) => asked + 1)} />}
        <Backpack tools={tools} />
      </div>
    </AppLayout>
  );
}
