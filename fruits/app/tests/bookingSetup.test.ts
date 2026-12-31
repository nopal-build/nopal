import { beforeEach, describe, expect, it, vi } from "vitest";
import { authenticator, configureAuth, getAuthEmail } from "robustness-core/auth/auth.server";
import type { Human } from "robustness-core/data/humans.server";
import type { Booking } from "robustness-core/data/bookings.server";
import type { FoundScheduler } from "../data/schedulerBooking.server";
import { beginSetup, setupOffer } from "../data/bookingSetup.server";

const db = vi.hoisted(() => ({ booking: vi.fn(), human: vi.fn(), mayEmail: vi.fn() }));
vi.mock("../modules/auth/auth.server", () => import("robustness-core/auth/auth.server"));
vi.mock("robustness-core/data/bookings.server", () => ({ getBooking: db.booking }));
vi.mock("robustness-core/data/humans.server", async original => ({
  ...await original<typeof import("robustness-core/data/humans.server")>(),
  getHumanByEmail: db.human,
}));
vi.mock("robustness-core/data/organizations.server", async original => ({
  ...await original<typeof import("robustness-core/data/organizations.server")>(),
  organizationOf: async () => ({ organizationId: "org" }),
  mayEmail: db.mayEmail,
}));

const client = { _id: "client", email: "pat@example.org", unverifiedSince: "2026-01-01", emailVerifiedAt: "2026-01-01" } as Human;
const other = { ...client, _id: "other" };
const scheduler = { id: "intro", visibility: "public", projectOnboarding: "project-n03" };
const found = { scheduler, settings: scheduler, organization: { _id: "org", schedulers: [scheduler] } } as unknown as FoundScheduler;
const booking = {
  _id: "one", booked_by_id: client._id, organization_id: "org", scheduler_id: "intro",
  status: "scheduled", kind: "public", starts_at: "2099-01-01T00:00:00Z",
} as Booking;
const origin = "https://example.org";
const send = vi.fn();

function click(visitor: Human | null, mode = "login", source = origin) {
  const form = new FormData();
  form.set("meeting", "one");
  form.set("email", client.email);
  form.set("mode", mode);
  const request = new Request(origin + "/schedule/intro", { method: "POST", headers: { origin: source } });
  return beginSetup(request, found, visitor, form);
}

async function redirected(promise: Promise<unknown>) {
  const result = await promise.catch(error => error);
  expect(result).toBeInstanceOf(Response);
  return result as Response;
}

describe("setup from the booking confirmation", () => {
  beforeEach(() => {
    send.mockReset();
    configureAuth({ sendTotpEmail: send });
    db.booking.mockResolvedValue(booking);
    db.human.mockResolvedValue(client);
    db.mayEmail.mockReturnValue(true);
  });

  it("offers setup only for opted-in public bookings and sends nothing on render", () => {
    expect(setupOffer(found, booking, null)?.mode).toBe("login");
    expect(setupOffer(found, booking, client)?.mode).toBe("open");
    expect(setupOffer(found, booking, other)?.mode).toBe("switch");
    expect(setupOffer(found, { ...booking, kind: "private" }, null)).toBeNull();
    expect(setupOffer({ ...found, settings: { ...found.settings, projectOnboarding: null } }, booking, null)).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it("uses a matching session without sending a login code", async () => {
    const response = await redirected(click(client, "open"));
    expect(response.headers.get("Location")).toBe("/onboarding?meeting=one");
    expect(send).not.toHaveBeenCalled();
  });

  it("returns to the booking after the real verification strategy accepts the emailed code", async () => {
    const response = await redirected(click(null));
    expect(response.headers.get("Location")).toBe("/verify");
    expect(send).toHaveBeenCalledTimes(1);
    const { email, code } = send.mock.calls[0][0];
    expect(email).toBe(client.email);
    const cookie = response.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
    const verify = new Request(origin + "/verify", { method: "POST", headers: { cookie }, body: new URLSearchParams({ code }) });
    expect(getAuthEmail(verify)).toBe(client.email);
    const success = await redirected(authenticator.authenticate("TOTP", verify));
    expect(success.headers.get("Location")).toBe("/onboarding?meeting=one");
    expect(success.headers.getSetCookie().some(c => c.startsWith("_auth="))).toBe(true);
  });

  it("requires explicit switching and clears the old session only after a successful send", async () => {
    expect(await click(other)).toContain("account changed");
    expect(send).not.toHaveBeenCalled();
    send.mockRejectedValueOnce(new Error("mail unavailable"));
    expect(await click(other, "switch")).toContain("Couldn't send");
    const response = await redirected(click(other, "switch"));
    expect(response.headers.get("Location")).toBe("/verify");
    expect(response.headers.getSetCookie().some(c => c.startsWith("_auth=;"))).toBe(true);
  });

  it("rejects cross-origin, mismatched, cancelled, suspended and mail-restricted requests", async () => {
    expect(await click(null, "login", "https://elsewhere.example")).toContain("unavailable");
    db.human.mockResolvedValueOnce(other);
    expect(await click(null)).toContain("unavailable");
    db.booking.mockResolvedValueOnce({ ...booking, status: "cancelled" });
    expect(await click(client)).toContain("unavailable");
    db.human.mockResolvedValueOnce({ ...client, suspendedAt: "2026-01-01" });
    expect(await click(null)).toContain("unavailable");
    db.mayEmail.mockReturnValue(false);
    expect(await click(null)).toContain("unavailable");
    expect(send).not.toHaveBeenCalled();
  });
});
