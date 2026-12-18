import { Fragment, useEffect, useRef } from "react";
import { Link } from "react-router";
import type { Camp, CampState, ProjectN03 } from "robustness-core/data/projectN03";
import {
  FOCUS_NODE_RADIUS,
  LABELS_BOTTOM,
  LABEL_WIDTH,
  NODE_RADIUS,
  PATH_Y,
  SELECTION_GAP,
  SIDE_QUEST_LABEL_GAP,
  SIDE_QUEST_LABEL_WIDTH,
  SIDE_QUEST_RADIUS,
  layoutMap,
} from "./mapLayout";
import "./projectMap.css";

/** What a camp's state is called beside its number. A camp that had
 * focus says nothing: it is simply behind. */
const STATE_WORDS: Record<CampState, string> = { reached: "", focus: " · in focus", upcoming: " · upcoming" };
/** The same, for a screen reader, which gets no colour or dashes. */
const STATE_SPOKEN: Record<CampState, string> = { reached: "reached", focus: "in focus", upcoming: "upcoming" };

/** How far a place's link reaches out around its node, so a tap near the
 * node lands on it. */
const REACH = 12;
/** Space kept between the place being looked at and the edge of the map
 * when the map scrolls to it. */
const SCROLL_MARGIN = 16;
/** How far each arm of the plus in the add-camp button reaches. */
const ADD_PLUS = 4;

/**
 * A `project-n03` project's map: the path through its camps, left to
 * right, each camp's side-quests hanging below it, and a side-quest that
 * led to a camp joined to it. Every camp and side-quest is a link to
 * itself (`campTo`, `sideQuestTo`), so the back button and a shared link
 * land on the same place; `selectedId` is the folder id of the one being
 * looked at. A long path scrolls sideways, and is scrolled just far
 * enough to keep the place being looked at in view.
 *
 * With `onAddCamp`, the path runs on past the last camp to a button that
 * adds one: for someone who writes the project.
 */
export function ProjectMap({
  project,
  selectedId,
  campTo,
  sideQuestTo,
  onAddCamp,
}: {
  project: ProjectN03;
  selectedId: string | null;
  campTo: (camp: Camp) => string;
  sideQuestTo: (sideQuestId: string) => string;
  onAddCamp?: () => void;
}) {
  const layout = layoutMap(project, { addCamp: !!onAddCamp });
  const scroller = useRef<HTMLElement>(null);
  useEffect(() => {
    const map = scroller.current;
    const place = map?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!map || !place) return;
    // Sideways only, and only as far as it takes: a place already in
    // view stays where the reader's pointer is.
    const left = place.offsetLeft - SCROLL_MARGIN;
    const right = place.offsetLeft + place.offsetWidth + SCROLL_MARGIN;
    if (left < map.scrollLeft) map.scrollLeft = left;
    else if (right > map.scrollLeft + map.clientWidth) map.scrollLeft = right - map.clientWidth;
  }, [selectedId]);
  return (
    <nav className="n03-map" aria-label="Project map" ref={scroller}>
      <div className="n03-map__canvas" style={{ width: layout.width, height: layout.height }}>
        <svg className="n03-map__lines" width={layout.width} height={layout.height} aria-hidden="true">
          {layout.segments.map((segment) => (
            <line
              key={segment.x1}
              className={segment.travelled ? "n03-map__path" : "n03-map__path n03-map__path--ahead"}
              x1={segment.x1}
              y1={PATH_Y}
              x2={segment.x2}
              y2={PATH_Y}
            />
          ))}
          {layout.camps.flatMap(({ sideQuests }) =>
            sideQuests.flatMap(({ sideQuest, branch, join }) => [
              <path key={`${sideQuest.id}-branch`} className="n03-map__path" d={branch} />,
              join && <path key={`${sideQuest.id}-join`} className="n03-map__path n03-map__path--join" d={join} data-join={sideQuest.id} />,
            ]),
          )}
          {layout.camps.map(({ camp, x, radius, sideQuests }) => (
            <g key={camp.id}>
              <circle className={`n03-map__node n03-map__node--${camp.state}`} cx={x} cy={PATH_Y} r={radius} />
              {camp.id === selectedId && <circle className="n03-map__ring" cx={x} cy={PATH_Y} r={radius + SELECTION_GAP} />}
              {sideQuests.map(({ sideQuest, x: questX, y }) => (
                <g key={sideQuest.id}>
                  <circle className="n03-map__node" cx={questX} cy={y} r={SIDE_QUEST_RADIUS} />
                  {sideQuest.id === selectedId && <circle className="n03-map__ring" cx={questX} cy={y} r={SIDE_QUEST_RADIUS + SELECTION_GAP} />}
                </g>
              ))}
            </g>
          ))}
          {layout.addCampX !== null && (
            <g className="n03-map__add-mark">
              <circle cx={layout.addCampX} cy={PATH_Y} r={FOCUS_NODE_RADIUS} />
              <line x1={layout.addCampX - ADD_PLUS} y1={PATH_Y} x2={layout.addCampX + ADD_PLUS} y2={PATH_Y} />
              <line x1={layout.addCampX} y1={PATH_Y - ADD_PLUS} x2={layout.addCampX} y2={PATH_Y + ADD_PLUS} />
            </g>
          )}
        </svg>

        {layout.camps.map(({ camp, x, sideQuests }) => (
          <Fragment key={camp.id}>
            <Link
              to={campTo(camp)}
              preventScrollReset
              className="n03-map__place n03-map__place--camp"
              style={{ left: x - REACH, top: 0, width: LABEL_WIDTH + REACH, height: LABELS_BOTTOM, paddingLeft: REACH - NODE_RADIUS }}
              aria-current={camp.id === selectedId ? "true" : undefined}
              aria-label={`Camp ${camp.number}: ${camp.title}, ${STATE_SPOKEN[camp.state]}`}
              data-camp={camp.id}
              data-state={camp.state}
            >
              <span className="n03-map__number">
                {camp.number}
                {STATE_WORDS[camp.state]}
              </span>
              <span className="n03-map__title">{camp.title}</span>
            </Link>
            {sideQuests.map(({ sideQuest, x: questX, y }) => (
              <Link
                key={sideQuest.id}
                to={sideQuestTo(sideQuest.id)}
                preventScrollReset
                className="n03-map__place n03-map__place--quest"
                style={{
                  left: questX - REACH,
                  top: y - REACH,
                  width: SIDE_QUEST_LABEL_WIDTH + REACH,
                  paddingLeft: REACH - SIDE_QUEST_RADIUS,
                  paddingTop: REACH + SIDE_QUEST_LABEL_GAP,
                }}
                aria-current={sideQuest.id === selectedId ? "true" : undefined}
                aria-label={`Side-quest of camp ${camp.number}: ${sideQuest.title}`}
                data-side-quest={sideQuest.id}
              >
                <span className="n03-map__title">{sideQuest.title}</span>
              </Link>
            ))}
          </Fragment>
        ))}
        {layout.addCampX !== null && (
          <button
            type="button"
            className="n03-map__place n03-map__place--camp n03-map__add"
            style={{ left: layout.addCampX - REACH, top: 0, width: LABEL_WIDTH + REACH, height: LABELS_BOTTOM, paddingLeft: REACH - NODE_RADIUS }}
            onClick={onAddCamp}
            data-n03-add-camp-button
          >
            <span className="n03-map__title">Add camp</span>
          </button>
        )}
      </div>
    </nav>
  );
}
