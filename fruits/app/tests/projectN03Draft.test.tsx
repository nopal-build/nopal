import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { readProjectN03 } from "robustness-core/data/projectN03";
import { EditCamps } from "../components/project-n03/EditCamps";
import { parseSketch, routeDraft, phaseImpact, sketchAfter } from "../components/project-n03/routeDraft";

const sketch = (text: string) => parseSketch(text, "new:1");
const project = readProjectN03(
  "project",
  [
    { id: "a", name: "0-orient", parentId: "project" },
    { id: "q", name: "side-1-scout", parentId: "a" },
    { id: "b", name: "1-build", parentId: "project" },
  ],
  [{ id: "file", name: "camp.md", folderId: "b", content: "---\nfrom: 0/side-1\nphase-start: Construction\n---\nBuild it." }],
);

describe("Plan route", () => {
  it("keeps summaries and resolves numeric forks to stable quest ids", () => {
    expect(routeDraft(project, { b: "Build it." })[1]).toEqual({
      id: "b",
      title: "Build",
      summary: "Build it.",
      phaseStart: "Construction",
      from: "q",
      sideQuests: [],
    });
  });
  it("places Sketch alongside Add camp and only shows the selected description", () => {
    const element = (
      <EditCamps
        project={project}
        name="House"
        revision="one"
        initialId="b"
        summaries={{ a: "First summary", b: "Build it." }}
        onClose={() => {}}
      />
    );
    const html = renderToStaticMarkup(<RouterProvider router={createMemoryRouter([{ path: "/", element }])} />);
    expect(html).toMatch(/n03-rail-actions[^]*Add camp[^]*Sketch[^]*<\/nav>/);
    expect(html).toContain("Build it.");
    expect(html).not.toContain("First summary");
    expect(html).not.toContain('role="dialog"');
  });
  it("accepts optional multiline descriptions, multiple branches and sequential phases", () => {
    const { draft, error } = sketch("# Build\n+ Roof\nLine one\nLine two\n\nNext paragraph\n> Rain\n> Sun\n+ Paint\n# Finish\n+ Keys");
    expect(error).toBe("");
    expect(draft.map((c) => c.phaseStart)).toEqual(["Build", "", "Finish"]);
    expect(draft[0].summary).toBe("Line one\nLine two\n\nNext paragraph");
    expect(draft[1].summary).toBe("");
    expect(draft[0].sideQuests.map((q) => q.title)).toEqual(["Rain", "Sun"]);
    expect(parseSketch("+ Roof", "new:2").draft[0].id).not.toBe(draft[0].id);
  });
  it.each(["# No camp", "> No parent", "Description first", "+", "+ One\n# Phase\n# Next", "+ One\n>"])(
    "refuses incomplete sketches: %s",
    (text) => expect(sketch(text).error).not.toBe(""),
  );
  it("inserts after the selected phase without moving completed camps and warns about splitting a phase", () => {
    const { draft } = sketch("+ A\n# Build\n+ B\n+ C\n# Done\n+ D");
    expect(sketchAfter([], -1, -1)).toBe(-1);
    expect(sketchAfter(draft, 0, 1)).toBe(2);
    expect(phaseImpact(draft, 1, sketch("# New\n+ Camp").draft)).toBe("Also joining New: C.");
    expect(phaseImpact(draft, 2, sketch("# New\n+ Camp").draft)).toBe("");
  });
});
