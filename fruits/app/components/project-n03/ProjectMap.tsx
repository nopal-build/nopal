import type { ReactNode } from "react";
import { Link } from "react-router";
import type { Camp, CampState, ProjectN03 } from "robustness-core/data/projectN03";
import { navLink } from "stamps/navLink.css";
import { textSize } from "stamps/typography.css";
import { CampStateIcon, clearCount } from "./PlaceTools";
import "./projectMap.css";

type RailCamp = {
  id: string;
  title: string;
  phaseStart: string | null;
  sideQuests: { id: string; title: string; ledTo?: string | null }[];
};

type RouteRailProps = {
  camps: RailCamp[];
  stateOf: (id: string) => CampState;
  selectedId: string | null;
  /** Which of each camp's checks are clear, by the camp's id, for its
   * mark; a camp not in it has none clear. */
  clear?: Record<string, boolean[]>;
  onSelect: (campId: string, questId?: string) => void;
  previewIds?: Set<string>;
  children?: ReactNode;
};

export function ProjectMap({
  project,
  selectedId,
  clear,
  campTo,
  sideQuestTo,
}: {
  project: ProjectN03;
  selectedId: string | null;
  clear?: Record<string, boolean[]>;
  campTo: (camp: Camp) => string;
  sideQuestTo: (sideQuestId: string) => string;
}) {
  return (
    <Rail
      camps={project.camps}
      selectedId={selectedId}
      clear={clear}
      stateOf={(camp) => camp.state}
      numberOf={(camp) => camp.number}
      to={(camp, questId) => (questId === undefined ? campTo(camp) : sideQuestTo(questId))}
    />
  );
}

export function RouteRail({ stateOf, ...props }: RouteRailProps) {
  return <Rail {...props} stateOf={(camp) => stateOf(camp.id)} />;
}

type RailProps<C extends RailCamp> = Pick<RouteRailProps, "selectedId" | "clear" | "previewIds" | "children"> & {
  camps: C[];
  stateOf: (camp: C) => CampState;
  numberOf?: (camp: C) => number;
} & ({ to: (camp: C, questId?: string) => string } | Pick<RouteRailProps, "onSelect">);

function Rail<C extends RailCamp>(props: RailProps<C>) {
  const { camps, selectedId, previewIds, children } = props;
  const previewing = previewIds !== undefined;
  const titles = new Map(camps.map((camp) => [camp.id, camp.title]));

  function place(camp: C, label: string, content: ReactNode, questId?: string) {
    const id = questId ?? camp.id;
    const active = !previewing && selectedId === id;
    const attrs = {
      className: `n03-rail__place ${navLink({ context: "drawer", active })} ${questId ? textSize.sm : textSize.base}`,
      "aria-label": label,
      "aria-current": active ? ("true" as const) : undefined,
      "data-camp": questId === undefined ? camp.id : undefined,
      "data-side-quest": questId,
    };
    return "to" in props ? (
      <Link key={id} {...attrs} to={props.to(camp, questId)} preventScrollReset>
        {content}
      </Link>
    ) : (
      <button key={id} {...attrs} type="button" disabled={previewing} onClick={() => props.onSelect(camp.id, questId)}>
        {content}
      </button>
    );
  }

  return (
    <nav className="n03-rail" aria-label="Project route">
      {camps.map((camp, index) => {
        const number = props.numberOf?.(camp) ?? index;
        const draft = previewIds?.has(camp.id);
        const state = draft ? "upcoming" : props.stateOf(camp);
        const status = draft ? "new" : state === "focus" ? "in focus" : state;
        const cleared = (!draft && props.clear?.[camp.id]) || [];
        return (
          <div className="n03-rail__stop" key={camp.id} data-preview={draft || undefined} data-state={state}>
            {camp.phaseStart && <h2 className={textSize.sm} data-n03-phase={camp.phaseStart}>{camp.phaseStart}</h2>}
            {place(
              camp,
              `Camp ${number}: ${camp.title}, ${status}${clearCount(state, cleared)}`,
              <>
                <span aria-hidden="true" className="n03-rail__mark"><CampStateIcon state={state} clear={cleared} /></span>
                <span>{camp.title}</span>
                {(draft || state === "focus") && (
                                  <span className={`n03-rail__status ${textSize.xs}`}><strong>{draft ? "New" : "Here"}</strong></span>
                                )}
              </>,
            )}
            {camp.sideQuests.map((quest) => {
              const target = quest.ledTo && titles.get(quest.ledTo);
              return place(
                camp,
                `Side-quest of camp ${number}: ${quest.title}${target ? `, led to ${target}` : ""}`,
                <>
                  <span aria-hidden="true">↳</span>
                  <span>{quest.title}{target && <span className="n03-rail__fork"> → {target}</span>}</span>
                </>,
                quest.id,
              );
            })}
          </div>
        );
      })}
      {children}
    </nav>
  );
}
