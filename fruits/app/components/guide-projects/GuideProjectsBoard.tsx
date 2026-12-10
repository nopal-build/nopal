// "All Projects" — the page around the Organization's Kanban board
// (garden/3-growing/guide-projects-phases.md). Split out from the route
// file (`app/routes/guide-projects.tsx`) because route files in this app
// don't import plain CSS directly — see that file's own note. Takes
// only what the loader returned, same convention `DashboardView`
// already uses.
//
// The board itself is `KanbanBoard` (`components/kanban/`), the one a
// `project-n03` project's Kanban Garden is drawn with too. What is this
// page's own is around it: the filters, and what a card says and leads
// to (its guide, its target, the real project).
import { useMemo } from "react";
import { AppLayout } from "../AppLayout";
import { CenterContent } from "stamps/CenterContent";
import { Stack } from "stamps/Stack";
import { Surface } from "stamps/Surface";
import { Select } from "stamps/Select";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import { semanticColors } from "stamps/tokens";
import type { GuideProjectsLoaderData } from "../../routes/guide-projects";
import { useGuideProjectsFilterPrefs } from "../../hooks/useGuideProjectsFilterPrefs";
import { ACTIVITY_FILTER_OPTIONS, isActivityFilter, matchesActivityFilter } from "../../util/guideProjectsFilters";
import { KanbanBoard, type KanbanColumn } from "../kanban/KanbanBoard";
import { KanbanTitle } from "../kanban/KanbanTitle";
import "./guideProjects.css";

type Phase = GuideProjectsLoaderData["phases"][number];
type Card = Phase["cards"][number];

const subtle = { color: semanticColors.textSubtle } as const;
const PROJECTS = ["project", "projects"] as const;

export function GuideProjectsBoard({ data }: { data: GuideProjectsLoaderData }) {
  const { viewerId, setUp, guides, phases, setupTo } = data;
  const [prefs, setPrefs] = useGuideProjectsFilterPrefs(viewerId);

  const filterOptions = useMemo(
    () => [
      { value: "all", label: "All Org Projects" },
      { value: "mine", label: "My Projects" },
      ...guides.map((g) => ({ value: `guide:${g.id}`, label: `${g.name}'s Projects` })),
    ],
    [guides],
  );
  // A remembered "<guide>'s Projects" whose guide has since left the list
  // shows everything rather than an empty board under a blank dropdown.
  const filter = filterOptions.some((o) => o.value === prefs.filter) ? prefs.filter : "all";

  function matchesFilter(card: Card): boolean {
    if (!matchesActivityFilter(card.lastActivityAt, prefs.activity)) return false;
    if (filter === "all") return true;
    if (filter === "mine") return card.guideId === viewerId;
    const guideId = filter.startsWith("guide:") ? filter.slice("guide:".length) : null;
    return guideId ? card.guideId === guideId : true;
  }

  // Every phase stays on the board, with the cards the filters let through.
  const columns: KanbanColumn[] = phases.map((phase) => ({
    name: phase.name,
    type: phase.type,
    folderId: phase.folderId,
    cards: phase.cards.filter(matchesFilter).map((card) => ({
      fileId: card.fileId,
      title: card.title,
      meta: `${card.guideName ?? "Unassigned"}${card.targetFinish ? ` · target ${card.targetFinish}` : ""}`,
      to: card.projectFolderId ? `/newspaper/${card.projectFolderId}` : null,
      archived: card.archived,
    })),
  }));

  return (
    <AppLayout>
      <CenterContent maxWidth={1100}>
        <Stack gap={6}>
          <header>
            <KanbanTitle setupTo={setupTo}>All Projects</KanbanTitle>
          </header>

          {!setUp ? (
            <Surface className={sprinkles({ p: 4 })}>
              <p className={textSize.sm} style={subtle}>
                No Projects board has been set up for this organization yet.
              </p>
            </Surface>
          ) : (
            <Surface className={sprinkles({ p: 4 })}>
              <Stack gap={4}>
                <div className="gp-toolbar">
                  <Select
                    label="Filter"
                    size="small"
                    name="filter"
                    value={filter}
                    onChange={(e) => setPrefs({ filter: e.target.value })}
                    options={filterOptions}
                  />
                  <Select
                    label="Last activity"
                    size="small"
                    name="activity"
                    value={prefs.activity}
                    onChange={(e) => isActivityFilter(e.target.value) && setPrefs({ activity: e.target.value })}
                    options={ACTIVITY_FILTER_OPTIONS}
                  />
                </div>
                {/* The page is a Guide's (or staff's), and so is moving a card. */}
                <KanbanBoard columns={columns} canMove noun={PROJECTS} />
              </Stack>
            </Surface>
          )}
        </Stack>
      </CenterContent>
    </AppLayout>
  );
}
