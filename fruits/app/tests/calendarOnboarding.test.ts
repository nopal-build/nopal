import { beforeEach, expect, it, vi } from "vitest";
import { loader } from "../routes/welcome.$token";

const { session, guides, invite } = vi.hoisted(() => ({ session: vi.fn(), guides: vi.fn(), invite: vi.fn() }));
vi.mock("../modules/auth/auth.server", () => ({ getUser: session }));
vi.mock("../modules/auth/session.server", () => ({ sessionStorage: {} }));
vi.mock("robustness-core/data/humans.server", () => ({ getHumanByInviteToken: invite, isInviteTokenValid: () => true }));
vi.mock("robustness-core/data/organizations.server", () => ({ getOrganizationIdsWhereGuide: guides }));
vi.mock("robustness-core/data/relationships.server", () => ({}));

const load = () => loader({
  request: new Request("https://app.example/welcome/example"),
  url: new URL("https://app.example/welcome/example"),
  pattern: "/welcome/:token",
  params: { token: "example" },
  context: {},
});

beforeEach(() => {
  vi.resetAllMocks();
  invite.mockResolvedValue({ _id: "invited", email: "guide@example.com", name: "Guide" });
});

it("offers availability setup only to signed-out invitees with a Guide membership", async () => {
  guides.mockResolvedValueOnce(["org"]).mockResolvedValueOnce([]);
  expect(await load()).toMatchObject({ data: { offerAvailability: true } });
  expect(guides).toHaveBeenCalledWith("invited");
  expect(await load()).toMatchObject({ data: { offerAvailability: false } });
});

it("keeps signed-in account choices and expired invites out of setup", async () => {
  session.mockResolvedValue({ _id: "other" });
  expect(await load()).toMatchObject({ data: { offerAvailability: false } });
  session.mockResolvedValue({ _id: "invited" });
  const same = await load();
  expect(same instanceof Response && same.headers.get("Location")).toBe("/profile");
  invite.mockResolvedValue(null);
  await expect(load()).rejects.toMatchObject({ status: 302 });
  expect(guides).not.toHaveBeenCalled();
});
