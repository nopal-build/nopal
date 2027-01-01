import type { ReactNode } from "react";
import { Link } from "react-router";
import type { Camp, CampState, ProjectN03 } from "robustness-core/data/projectN03";
import { LetterIcon } from "stamps/LetterIcon";
import { navLink } from "stamps/navLink.css";
import { colors, semanticColors } from "stamps/tokens";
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
  waiting,
  letters,
  lettersTo,
  campTo,
  sideQuestTo,
}: {
  project: ProjectN03;
  selectedId: string | null;
  clear?: Record<string, boolean[]>;
  /** The places where a need is waiting, by folder id: each one's row
   * shows it. Plan route's rail (`RouteRail`) is given none. */
  waiting?: readonly string[];
  /** The camps with a letter this person is shown, by folder id, and
   * where a camp's letters are. Plan route's rail is given none. */
  letters?: readonly string[];
  lettersTo?: (campId: string) => string;
  campTo: (camp: Camp) => string;
  sideQuestTo: (sideQuestId: string) => string;
}) {
  return (
    <Rail
      camps={project.camps}
      selectedId={selectedId}
      clear={clear}
      waiting={waiting}
      letters={letters}
      lettersTo={lettersTo}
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
  waiting?: readonly string[];
  letters?: readonly string[];
  lettersTo?: (campId: string) => string;
  stateOf: (camp: C) => CampState;
  numberOf?: (camp: C) => number;
} & ({ to: (camp: C, questId?: string) => string } | Pick<RouteRailProps, "onSelect">);

/** The two columns a row of the project's page ends in, in px. */
const LETTER_COLUMN = 30;
const NEED_COLUMN = 24;

function Rail<C extends RailCamp>(props: RailProps<C>) {
  const { camps, selectedId, previewIds, children } = props;
  const previewing = previewIds !== undefined;
  const titles = new Map(camps.map((camp) => [camp.id, camp.title]));
  // The project's page ends every row in two columns, one for letters and
  // one for needs, kept where there is neither, so the marks line up down
  // the rail (Austin, 2027-01-01: "letters don't line up with other
  // letters on the rail"). "Here" follows the camp's name, out of their
  // way. Plan route's rail has neither mark and no columns.
  //
  // A need waiting in a place: one small mark, on a camp's row, the focus
  // row and a side-quest's row alike. It is not on the dot: it changes no
  // check. One for any number waiting. Yellow is what a waiting need is
  // drawn in everywhere.
  const columns = "to" in props;
  const needs = (id: string) => !!props.waiting?.includes(id);
  const marks = (id: string) =>
    columns && (
      <span aria-hidden="true" style={{ marginLeft: "auto", flex: "none", width: LETTER_COLUMN + NEED_COLUMN, display: "flex", justifyContent: "flex-end" }}>
        <span style={{ width: NEED_COLUMN, display: "flex", justifyContent: "center" }}>
          {needs(id) && <span data-n03-need-waiting style={{ width: 9, height: 9, transform: "rotate(45deg)", borderRadius: 1, background: colors.yellow, outline: "1.5px solid currentColor" }} />}
        </span>
      </span>
    );
  // A camp's letters: one icon for any number, over its column. Its own
  // link beside the row's, since it goes somewhere else.
  const letters = (camp: C) =>
    props.lettersTo &&
    props.letters?.includes(camp.id) && (
      <Link
        to={props.lettersTo(camp.id)}
        preventScrollReset
        aria-label={`Letters from ${camp.title}`}
        data-n03-letters={camp.id}
        style={{ position: "absolute", top: 0, bottom: 0, right: NEED_COLUMN + 8, width: LETTER_COLUMN, display: "flex", alignItems: "center", justifyContent: "center", color: semanticColors.textBrand }}
      >
        <LetterIcon />
      </Link>
    );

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
            <div style={{ position: "relative" }}>
            {place(
              camp,
              `Camp ${number}: ${camp.title}, ${status}${clearCount(state, cleared)}${needs(camp.id) ? ", a need waiting" : ""}`,
              <>
                <span aria-hidden="true" className="n03-rail__mark"><CampStateIcon state={state} clear={cleared} /></span>
                <span>{camp.title}</span>
                {(draft || state === "focus") && (
                  <span className={`n03-rail__status ${textSize.xs}`} style={columns ? { marginLeft: 0 } : undefined}><strong>{draft ? "New" : "Here"}</strong></span>
                )}
                {marks(camp.id)}
              </>,
            )}
            {letters(camp)}
            </div>
            {camp.sideQuests.map((quest) => {
              const target = quest.ledTo && titles.get(quest.ledTo);
              return place(
                camp,
                `Side-quest of camp ${number}: ${quest.title}${target ? `, led to ${target}` : ""}${needs(quest.id) ? ", a need waiting" : ""}`,
                <>
                  <span aria-hidden="true">↳</span>
                  <span>{quest.title}{target && <span className="n03-rail__fork"> → {target}</span>}</span>
                  {marks(quest.id)}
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
