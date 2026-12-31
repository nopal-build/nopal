import { renderToStaticMarkup } from "react-dom/server";
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Onboarding from "../routes/onboarding";
import { loadMeetingPage } from "../data/meetingPage.server";

const db = vi.hoisted(() => ({ user: vi.fn(), meetings: vi.fn(), intake: vi.fn() }));
vi.mock("../modules/auth/auth.server", () => ({
  getUser: db.user, getImpersonationStatus: async () => ({ impersonating: false }),
}));
vi.mock("../data/meetings.server", () => ({ myMeetings: db.meetings }));
vi.mock("../data/projectOnboarding.server", () => ({ clientOnboarding: db.intake }));
vi.mock("robustness-core/data/organizations.server", () => ({
  organizationOf: async () => ({ organizationId: "org" }), getOrganization: async () => ({ name: "Example" }),
}));

const client = { _id: "pat", name: "Pat", email: "pat@example.org", unverifiedSince: "2026-01-01" };
const meeting = {
  id: "one", when: "Wednesday at 3 PM", guideName: "Sam", location: "Studio 1", minutes: 30,
  canStartOnboarding: true, canResumeOnboarding: false, canCancel: true, changeHref: "/schedule/intro?change=one",
};
const request = (path: string) => new Request("https://example.org" + path);

async function render(path = "/onboarding") {
  const page = await loadMeetingPage(request(path), "/onboarding");
  const handler = createStaticHandler([{ path: "/onboarding", loader: () => page, element: <Onboarding /> }]);
  const context = await handler.query(request(path));
  if (context instanceof Response) throw context;
  const router = createStaticRouter(handler.dataRoutes, context);
  return renderToStaticMarkup(<StaticRouterProvider router={router} context={context} hydrate={false} />);
}

describe("potential client home", () => {
  beforeEach(() => {
    db.user.mockResolvedValue(client);
    db.meetings.mockResolvedValue({ upcoming: [meeting], cancelled: [] });
    db.intake.mockReset();
  });

  it("shows setup and meeting controls together without a meetings navigation link", async () => {
    const html = await render();
    for (const label of ["Set up your project", "Project name", "Wednesday at 3 PM", "Sam", "Studio 1", "Change time", "Cancel meeting"]) {
      expect(html).toContain(label);
    }
    expect(html).toContain('href="/schedule/intro?change=one"');
    expect(html).not.toContain('href="/meetings"');
    expect(html).toContain('action="/meetings"');
    expect(db.intake).not.toHaveBeenCalled();
  });

  it("summarizes a named project's meeting and keeps its actions available", async () => {
    const location = "https://example.org/join/one";
    db.meetings.mockResolvedValue({ upcoming: [{ ...meeting, location, canStartOnboarding: false, canResumeOnboarding: true }], cancelled: [] });
    db.intake.mockResolvedValue({ project: { name: "Garden" }, intake: { description: "", uploads: [] } });
    const html = await render();
    expect(html).toContain(`href="${location}"`);
    for (const label of ["Join meeting", "Change time", "Cancel meeting", "Garden", "Describe your project"]) {
      expect(html).toContain(label);
    }
    expect(html).not.toContain("Start project");
    expect(html).not.toContain("Where:");
    expect(html).toContain("Writing prompts");
    expect(html).toContain("ox-editing-surface");
    expect(html).toContain("ox-add-file-link");
    expect(html).toContain("ox-add-file-row");
    expect(html).toContain("Up to 20 files, 10 MB each");
    expect(html).not.toContain("margin-bottom:64px");
    expect(html).not.toContain("<textarea");
    expect(html).not.toContain('type="file"');
  });

  it("shows a separate editor per booking and puts the linked booking first", async () => {
    const existing = { ...meeting, canStartOnboarding: false, canResumeOnboarding: true };
    db.meetings.mockResolvedValue({ upcoming: [existing, { ...existing, id: "two" }], cancelled: [] });
    db.intake.mockImplementation(async (_, id) => ({
      project: { name: id }, intake: { description: "Brief " + id, uploads: [{ name: id + ".pdf", id: "private" }] },
    }));
    const html = await render("/onboarding?meeting=two&moved=1");
    expect(html).toContain("Your meeting has moved");
    expect(html.split("ox-editing-surface")).toHaveLength(3);
    expect(html.indexOf("two.pdf")).toBeLessThan(html.indexOf("one.pdf"));
    expect(html).toContain("one.pdf");
    expect(html).not.toContain("Start project");
  });

  it("shows rebooking without project access when a cancelled booking link is revisited", async () => {
    db.meetings.mockResolvedValue({ upcoming: [], cancelled: [{ ...meeting, byThem: true, rebookHref: "/schedule/intro" }] });
    const html = await render("/onboarding?meeting=one");
    expect(html).toContain("Pick another time");
    expect(html).not.toContain("Start project");
    expect(html).not.toContain("Cancel meeting");
    expect(db.intake).not.toHaveBeenCalled();
  });

  it("keeps meeting-only bookings usable", async () => {
    db.meetings.mockResolvedValue({ upcoming: [{ ...meeting, canStartOnboarding: false }], cancelled: [] });
    const html = await render();
    expect(html).toContain("Cancel meeting");
    expect(html).not.toContain("Project name");
  });

  it("routes old links to onboarding and keeps regular accounts on meetings", async () => {
    const old = await loadMeetingPage(request("/meetings?moved=1"), "/meetings").catch(e => e);
    expect(old.headers.get("Location")).toBe("/onboarding?moved=1");
    db.user.mockResolvedValue({ ...client, unverifiedSince: null });
    const regular = await loadMeetingPage(request("/onboarding"), "/onboarding").catch(e => e);
    expect(regular.headers.get("Location")).toBe("/meetings");
  });
});
