// Where everything on a `project-n03` project's map goes (`ProjectMap.tsx`):
// the path through its camps, left to right, with each camp's side-quests
// hanging below it and a join from a side-quest to the camp it led to.
// The geometry is O.No-OS's map (`src/map.rs`), in CSS pixels. Plain
// functions over the read model (`projectN03.ts`), so the drawing can be
// checked without drawing it.
import type { Camp, ProjectN03, SideQuest } from "robustness-core/data/projectN03";

/** Distance from one camp to the next. */
export const COLUMN = 168;
/** Where the first camp's node is, in from the left edge. */
const FIRST_CAMP_X = 20;
/** The bottom of a camp's label, which sits above its node. */
export const LABELS_BOTTOM = 58;
/** The line the path runs along. */
export const PATH_Y = 80;
/** Width a camp's label can take before wrapping. */
export const LABEL_WIDTH = COLUMN - 20;

export const NODE_RADIUS = 7;
export const FOCUS_NODE_RADIUS = 9;
/** The ring around the node being looked at: how far out from the node. */
export const SELECTION_GAP = 5;

/** From the path down to a camp's first side-quest, and from each
 * side-quest to the next. */
const SIDE_QUEST_FIRST = 36;
const SIDE_QUEST_ROW = 52;
/** How far right of its camp a side-quest's node sits. */
const SIDE_QUEST_DX = 28;
export const SIDE_QUEST_RADIUS = 4.5;
/** Radius of the bends in a side-quest's branch. */
const BRANCH_CORNER = 10;
/** A side-quest's label sits under its branch, clear of the lines. */
export const SIDE_QUEST_LABEL_GAP = 9;
export const SIDE_QUEST_LABEL_WIDTH = COLUMN - SIDE_QUEST_DX - 8;
/** Room under a side-quest's branch for two lines of its label. */
const SIDE_QUEST_LABEL_HEIGHT = 32;
const BOTTOM_MARGIN = 4;

export type PlacedSideQuest = {
  sideQuest: SideQuest;
  x: number;
  y: number;
  /** The line down from its camp and round the corner to its node. */
  branch: string;
  /** The line on from its node and up into the camp it led to, if it led
   * to one further along the path. */
  join: string | null;
};

export type PlacedCamp = {
  camp: Camp;
  x: number;
  radius: number;
  sideQuests: PlacedSideQuest[];
};

/** The stretch of path from one camp to the next. */
export type Segment = {
  x1: number;
  x2: number;
  /** Whether the path has been walked this far: it has into any camp
   * that isn't still ahead. */
  travelled: boolean;
};

export type MapLayout = {
  width: number;
  height: number;
  camps: PlacedCamp[];
  segments: Segment[];
  /** Where the button that adds a camp sits, after the last camp, when
   * the map has one (`addCamp`). */
  addCampX: number | null;
};

function campX(index: number): number {
  return FIRST_CAMP_X + index * COLUMN;
}

/** `addCamp` leaves room after the last camp for the button that adds
 * one, with the path running on to it. */
export function layoutMap(project: ProjectN03, { addCamp = false }: { addCamp?: boolean } = {}): MapLayout {
  const indexOf = new Map(project.camps.map((camp, index) => [camp.id, index]));

  const camps: PlacedCamp[] = project.camps.map((camp, index) => {
    const x = campX(index);
    const nodeX = x + SIDE_QUEST_DX;
    return {
      camp,
      x,
      radius: camp.state === "focus" ? FOCUS_NODE_RADIUS : NODE_RADIUS,
      sideQuests: camp.sideQuests.map((sideQuest, row) => {
        const y = PATH_Y + SIDE_QUEST_FIRST + row * SIDE_QUEST_ROW;
        const branch = `M${x},${PATH_Y} L${x},${y - BRANCH_CORNER} Q${x},${y} ${x + BRANCH_CORNER},${y} L${nodeX},${y}`;
        const target = sideQuest.ledTo === null ? undefined : indexOf.get(sideQuest.ledTo);
        const targetX = target === undefined ? null : campX(target);
        const join =
          targetX !== null && targetX - BRANCH_CORNER > nodeX
            ? `M${nodeX},${y} L${targetX - BRANCH_CORNER},${y} Q${targetX},${y} ${targetX},${y - BRANCH_CORNER} L${targetX},${PATH_Y}`
            : null;
        return { sideQuest, x: nodeX, y, branch, join };
      }),
    };
  });

  const segments: Segment[] = camps.slice(1).map((next, index) => ({
    x1: camps[index].x,
    x2: next.x,
    travelled: next.camp.state !== "upcoming",
  }));
  const addCampX = addCamp ? campX(camps.length) : null;
  // On to the button that adds a camp.
  if (addCampX !== null && camps.length) segments.push({ x1: camps[camps.length - 1].x, x2: addCampX, travelled: false });

  const mostSideQuests = Math.max(0, ...project.camps.map((camp) => camp.sideQuests.length));
  const below =
    mostSideQuests === 0
      ? FOCUS_NODE_RADIUS + SELECTION_GAP + 2
      : SIDE_QUEST_FIRST + (mostSideQuests - 1) * SIDE_QUEST_ROW + SIDE_QUEST_LABEL_GAP + SIDE_QUEST_LABEL_HEIGHT;
  return {
    // Room after the last thing on the path for its label, or its
    // side-quests' labels.
    width: (addCampX ?? campX(Math.max(0, project.camps.length - 1))) + COLUMN,
    height: PATH_Y + below + BOTTOM_MARGIN,
    camps,
    segments,
    addCampX,
  };
}
