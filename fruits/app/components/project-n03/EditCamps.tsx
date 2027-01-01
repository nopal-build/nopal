import { useEffect, useRef, useState } from "react";
import { useBlocker } from "react-router";
import { deleteRefusal, type ProjectN03, type RouteCamp } from "robustness-core/data/projectN03";
import { Input } from "stamps/Input";
import { Select } from "stamps/Select";
import { sprinkles } from "stamps/sprinkles.css";
import { button } from "stamps/button.css";
import { textSize } from "stamps/typography.css";
import { RouteRail } from "./ProjectMap";
import { blankCamp, parseSketch, phaseImpact, routeDraft, sketchAfter } from "./routeDraft";
import { usePlaceWrite } from "./usePlaceWrite";
import "./editCamps.css";

const primary = button({ variant: "secondary", size: "compact" });
const outline = button({ variant: "outline", size: "compact" });
const quiet = [button({ variant: "quiet" }), textSize.sm].join(" ");
const heading = [textSize.xl, sprinkles({ fontWeight: "bold", m: 0 })].join(" ");
const example = `# Interiors
+ Rough-in
Run wiring and plumbing before closing the walls.
> Lighting study

+ Finishes
Choose the paint and fit the kitchen cabinets.

# Outside
+ Garden
Plant the courtyard and finish the entry path.`;

type Props = {
  project: ProjectN03;
  name: string;
  initialId?: string;
  summaries: Record<string, string>;
  revision: string;
  /** Which of each camp's checks are clear, for the rail's marks. */
  clear?: Record<string, boolean[]>;
  onClose: () => void;
};
type Sketch = { prefix: string; afterId: string; text: string };

export function EditCamps({ project, name, initialId, summaries, revision, clear, onClose }: Props) {
  // A loader revalidation must not silently rebase an older draft onto newer files.
  const [base] = useState(() => ({ project, revision, route: routeDraft(project, summaries) }));
  const [route, setRoute] = useState(base.route);
  const [selected, setSelected] = useState(initialId ?? route[0]?.id);
  const [sketch, setSketch] = useState<Sketch | null>(null);
  const [sketching, setSketching] = useState(false);
  const serial = useRef(0);
  const nextId = () => `new:${serial.current++}`;
  const { post, busy, error } = usePlaceWrite(onClose);
  const dirty = route !== base.route || !!sketch?.text.trim();
  useBlocker(() => busy || (dirty && !window.confirm("Leave without saving the route?")));
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const original = new Map(base.project.camps.map((c) => [c.id, c]));
  const locked = base.project.camps.reduce((last, c, i) => (c.state === "upcoming" ? last : i), -1);
  const index = route.findIndex((c) => c.id === selected);
  const camp = route[index];
  const stateOf = (id: string) => original.get(id)?.state ?? "upcoming";
  const invalid = route.find((c) => !c.title.trim() || c.sideQuests.some((q) => !q.title.trim()));
  const update = (patch: Partial<RouteCamp>) => setRoute(route.map((c) => (c === camp ? { ...c, ...patch } : c)));
  function insert(pos: number, added: RouteCamp[]) {
    setRoute([...route.slice(0, pos), ...added, ...route.slice(pos)]);
    setSelected(added[0].id);
  }
  function move(pos: number) {
    if (index <= locked || pos <= locked || pos >= route.length) return;
    const copy = route.slice();
    copy.splice(index, 1);
    copy.splice(pos, 0, camp);
    setRoute(copy);
  }
  function remove() {
    if (!window.confirm(`Remove ${camp.title || "this camp"} and its summary when you save the route?`)) return;
    const rest = route.filter((c) => c !== camp);
    setRoute(rest);
    setSelected((rest[index] ?? rest.at(-1))?.id);
  }
  function openSketch() {
    if (!sketch?.text.trim() || !route.some((c) => c.id === sketch.afterId)) {
      const after = sketchAfter(route, index, locked);
      setSketch({ prefix: sketch?.prefix ?? nextId(), afterId: route[after]?.id ?? "", text: sketch?.text ?? "" });
    }
    setSketching(true);
  }
  const active = sketching ? sketch : null;
  const after = route.findIndex((c) => c.id === active?.afterId);
  const { draft, error: problem } = active ? parseSketch(active.text, active.prefix) : { draft: [], error: "" };
  const preview = route.slice();
  preview.splice(after + 1, 0, ...draft);
  const destinations = new Map(route.filter((c) => c.from).map((c) => [c.from, c.id]));
  const rail = preview.map((c) => ({
    ...c,
    title: c.title || "Untitled camp",
    sideQuests: c.sideQuests.map((q) => ({ ...q, title: q.title || "Untitled side-quest", ledTo: destinations.get(q.id) })),
  }));
  const source = original.get(selected);
  const refusal = source ? deleteRefusal({ camp: source, sideQuest: null }) : null;
  const choices = route
    .filter((c) => c !== camp)
    .flatMap((c) =>
      c.sideQuests
        .filter((q) => !destinations.has(q.id) || q.id === camp?.from)
        .map((q) => ({ id: q.id, label: `${c.title} / ${q.title}` })),
    );
  const phase = route
    .slice(0, index + 1)
    .reverse()
    .find((c) => c.phaseStart.trim())?.phaseStart;
  const save = () => {
    if (sketch?.text.trim() && !window.confirm("Save without adding the unfinished sketch?")) return;
    post({ intent: "save-route", revision: base.revision, route: JSON.stringify(route) });
  };
  return (
    <fieldset disabled={busy} className="n03-planner" data-n03-planner>
      <header className="n03-between">
        <h1 className={textSize["2xl"]}>
          {name} <span>/ Plan route</span>
        </h1>
        {active ? (
          <button className={outline} onClick={() => setSketching(false)}>
            ← Back to inspector
          </button>
        ) : (
          <div className="n03-row">
            <button className={quiet} onClick={onClose}>Discard</button>
            <button className={primary} onClick={save} disabled={!!invalid || route === base.route}>
              {busy ? "Saving…" : "Save route"}
            </button>
          </div>
        )}
      </header>
      {error && (
        <p role="alert" className="n03-sheet__error">
          {error}
        </p>
      )}
      {invalid && !active && (
        <p role="status">
          Give every camp and side-quest a name before saving. <button className={quiet} onClick={() => setSelected(invalid.id)}>Show missing name</button>
        </p>
      )}
      <div className="n03-journal">
        <RouteRail
          camps={rail}
          selectedId={selected}
          clear={clear}
          stateOf={stateOf}
          previewIds={active ? new Set(draft.map((c) => c.id)) : undefined}
          onSelect={(id, q) => {
            setSelected(id);
            if (q) requestAnimationFrame(() => document.getElementById(`quest-${q}`)?.querySelector("input")?.focus());
          }}
        >
          {!active && (
            <div className="n03-row n03-rail-actions">
              <button className={outline} onClick={() => insert(route.length, [blankCamp(nextId())])}>＋ Add camp</button>
              <button className={outline} onClick={openSketch}>
                Sketch
              </button>
            </div>
          )}
        </RouteRail>
        {active ? (
          <SketchEditor
            sketch={active}
            route={route}
            locked={locked}
            onChange={setSketch}
            draft={draft}
            after={after}
            problem={problem}
            onApply={() => {
              insert(after + 1, draft);
              setSketch(null);
              setSketching(false);
            }}
          />
        ) : camp ? (
          <section className={["n03-inspector", textSize.sm].join(" ")} key={camp.id}>
            <small className={textSize.xs}>
              {phase || "No phase"} / {stateOf(camp.id) === "focus" ? "In focus" : stateOf(camp.id)}
            </small>
            <h2 className={heading}>{camp.title || "New camp"}</h2>
            <Input label="Camp name" name="title" autoFocus={!camp.title} value={camp.title} onChange={(e) => update({ title: e.target.value })} />
            <Input
              type="textarea"
              name="summary"
              label="Description"
              placeholder="What happens at this camp?"
              value={camp.summary}
              onChange={(e) => update({ summary: e.target.value })}
            />
            <div className="n03-fields">
              <Select
                label="Position"
                name="position"
                disabled={index <= locked}
                value={String(index)}
                onChange={(e) => move(Number(e.target.value))}
                options={route.map((c, i) => ({
                  value: String(i),
                  label: i === index ? `Camp ${i}` : `${i < index ? "Before" : "After"} ${c.title}`,
                  disabled: i <= locked,
                }))}
              />
              <Input
                label="Start a phase here"
                name="phaseStart"
                placeholder="Continue previous phase"
                value={camp.phaseStart}
                onChange={(e) => update({ phaseStart: e.target.value })}
              />
            </div>
            <p>A phase runs until the next phase starts. Clear its name to remove the boundary.</p>
            {choices.length > 0 && (
              <Select
                label="Came out of"
                name="from"
                value={camp.from}
                onChange={(e) => update({ from: e.target.value })}
                options={[{ value: "", label: "No side-quest" }, ...choices.map((q) => ({ value: q.id, label: q.label }))]}
              />
            )}
            <div className="n03-between n03-divider">
              <strong>Side-quests</strong>
              <button className={quiet} onClick={() => update({ sideQuests: [...camp.sideQuests, { id: nextId(), title: "" }] })}>＋ Add side-quest</button>
            </div>
            {camp.sideQuests.map((q) => {
              const saved = base.project.camps.flatMap((c) => c.sideQuests).find((s) => s.id === q.id);
              const without = camp.sideQuests.filter((s) => s !== q);
              return (
                <div className="n03-row n03-quest-edit" key={q.id} id={`quest-${q.id}`}>
                  <Input
                    name="quest"
                    hideLabel
                    label="Side-quest name"
                    placeholder="Side-quest name"
                    autoFocus={!q.title}
                    value={q.title}
                    onChange={(e) => update({ sideQuests: camp.sideQuests.map((s) => (s === q ? { ...q, title: e.target.value } : s)) })}
                  />
                  <Select
                    name="branch"
                    hideLabel
                    label="Branches off"
                    options={route.map((c) => ({ value: c.id, label: c.title, disabled: c.from === q.id }))}
                    value={camp.id}
                    onChange={(e) => {
                      const to = e.target.value;
                      setRoute(
                        route.map((c) =>
                          c === camp ? { ...c, sideQuests: without } : c.id === to ? { ...c, sideQuests: [...c.sideQuests, q] } : c,
                        ),
                      );
                      setSelected(to);
                    }}
                  />
                  <button
                    className={quiet}
                    disabled={!!saved?.cards.length}
                    title={saved?.cards.length ? "Delete its cards first" : undefined}
                    onClick={() => {
                      if (saved && !window.confirm("Remove this side-quest and its summary when you save?")) return;
                      setRoute(route.map((c) => (c === camp ? { ...c, sideQuests: without } : c.from === q.id ? { ...c, from: "" } : c)));
                    }}
                  >
                    Remove
                  </button>
                </div>
              );
            })}
            <div className="n03-between n03-divider">
              <div className="n03-row">
                {index > locked + 1 && <button className={quiet} onClick={() => move(index - 1)}>↑ Earlier</button>}
                {index > locked && index < route.length - 1 && <button className={quiet} onClick={() => move(index + 1)}>↓ Later</button>}
                {!refusal && !camp.sideQuests.length && (
                  <button className={[quiet, "n03-sheet__error"].join(" ")} onClick={remove}>
                    Delete
                  </button>
                )}
              </div>
              {index >= locked && (
                <button className={outline} onClick={() => insert(index + 1, [blankCamp(nextId())])}>
                  ＋ Insert camp after
                </button>
              )}
            </div>
          </section>
        ) : (
          <p>Use Add camp or Sketch to start your route.</p>
        )}
      </div>
    </fieldset>
  );
}

function SketchEditor({
  sketch,
  route,
  locked,
  onChange,
  draft,
  after,
  problem,
  onApply,
}: {
  sketch: Sketch;
  route: RouteCamp[];
  locked: number;
  onChange: (s: Sketch) => void;
  draft: RouteCamp[];
  after: number;
  problem: string;
  onApply: () => void;
}) {
  const editor = useRef<HTMLDivElement>(null);
  function marker(mark: string) {
    const el = editor.current?.querySelector("textarea");
    if (!el) return;
    const start = el.selectionStart;
    const prefix = start && el.value[start - 1] !== "\n" ? "\n" : "";
    el.setRangeText(prefix + mark + " ", start, el.selectionEnd, "end");
    onChange({ ...sketch, text: el.value });
    el.focus();
  }
  return (
    <section className={["n03-inspector n03-sketch", textSize.sm].join(" ")}>
      <small className={textSize.xs}>Plan several camps</small>
      <h2 className={heading}>Sketch a section</h2>
      <p>Write a description under any camp, or just give it a name. New camps appear in green before you add them.</p>
      {route.length > 0 && (
        <Select
          name="after"
          label="Insert after"
          value={sketch.afterId}
          onChange={(e) => onChange({ ...sketch, afterId: e.target.value })}
          options={route.filter((_, i) => i >= locked).map((c) => ({ value: c.id, label: c.title || "Untitled camp" }))}
        />
      )}
      <div className="n03-between">
        <div className="n03-row">
          {["# Phase", "+ Camp", "> Side-quest"].map((text) => (
            <button className={outline} key={text} onClick={() => marker(text[0])}>
              {text}
            </button>
          ))}
        </div>
        {!sketch.text.trim() && <button className={quiet} onClick={() => onChange({ ...sketch, text: example })}>Try example</button>}
      </div>
      <div ref={editor}>
        <Input
          type="textarea"
          name="sketch"
          hideLabel
          label="Sketch a section"
          placeholder={example}
          value={sketch.text}
          onChange={(e) => onChange({ ...sketch, text: e.target.value })}
        />
      </div>
      <div className="n03-between">
        <p role="status" className={problem ? "n03-sheet__error" : ""}>
          {problem ||
            phaseImpact(route, after, draft) ||
            (draft.length
              ? `${draft.length} new ${draft.length === 1 ? "camp" : "camps"} · ${draft.filter((c) => c.phaseStart).length} phase starts`
              : "Use + to start a camp.")}
        </p>
        <button className={primary} disabled={!!problem || !draft.length} onClick={onApply}>
          Add to route
        </button>
      </div>
    </section>
  );
}
