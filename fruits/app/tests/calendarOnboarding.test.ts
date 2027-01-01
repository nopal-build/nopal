import { beforeEach, expect, it, vi } from "vitest";
import { loader } from "../routes/welcome.$token";

const { session, invite } = vi.hoisted(() => ({ session: vi.fn(), invite: vi.fn() }));
vi.mock("../modules/auth/auth.server", () => ({ getUser: session }));
vi.mock("../modules/auth/session.server", () => ({ sessionStorage: {} }));
vi.mock("robustness-core/data/humans.server", () => ({ getHumanByInviteToken: invite, isInviteTokenValid: () => true }));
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
  invite.mockResolvedValue({ _id: "invited", email: "client@example.com", name: "Client" });
});

it("keeps the normal invite sign-in payload free of calendar setup", async () => {
  expect(await load()).toMatchObject({ data: { invitedEmail: "client@example.com", existingUser: null } });
  expect(await load()).not.toHaveProperty("data.offerAvailability");
});

it("preserves account choices, same-account redirects and expired invite handling", async () => {
  session.mockResolvedValue({ _id: "other", name: "Other" });
  expect(await load()).toMatchObject({ data: { existingUser: { name: "Other" } } });
  session.mockResolvedValue({ _id: "invited" });
  const same = await load();
  expect(same instanceof Response && same.headers.get("Location")).toBe("/profile");
  invite.mockResolvedValue(null);
  await expect(load()).rejects.toMatchObject({ status: 302 });
});
