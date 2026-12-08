/**
 * Which addresses an Organization's mail may go to (`mailDomainsOf`,
 * `mayEmail`), and that `sendEmail` keeps to it with the mail provider
 * stood in for: mail out of the NopaliTwo test Organization reaches only
 * nopal.build, and Nopal's goes wherever it is sent.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const resend = vi.hoisted(() => {
  // `email.server.ts` reads these once, when it is first imported: not
  // "development" (the dev containers' own value), where it would hand the
  // mail to Mailpit instead of the provider stood in for below.
  process.env.NODE_ENV = "test";
  process.env.RESEND_API_KEY = "test-key";
  return { send: vi.fn() };
});
vi.mock("resend", () => ({
  Resend: class {
    emails = { send: resend.send };
  },
}));

import { mailDomainsOf, mayEmail } from "robustness-core/data/organizations.server";
import { sendEmail } from "../util/email.server";

describe("mayEmail", () => {
  it("lets Nopal, and an Organization nothing is said about, write to anyone", () => {
    expect(mailDomainsOf("nopal")).toBeNull();
    expect(mayEmail("nopal", "pat@example.com")).toBe(true);
    expect(mayEmail("some-other-org", "pat@example.com")).toBe(true);
  });

  it("holds NopaliTwo to nopal.build, tagged addresses and any capitals included", () => {
    expect(mailDomainsOf("nopalitwo")).toEqual(["nopal.build"]);
    for (const address of ["gerald@nopal.build", "gerald+nopalitwo@nopal.build", "austin+client.1@Nopal.Build"]) {
      expect(mayEmail("nopalitwo", address), address).toBe(true);
    }
  });

  it("refuses NopaliTwo anywhere else, a lookalike or half an address included", () => {
    for (const address of [
      "test@frank.com",
      "pat@nopal.build.example.com",
      "pat@mail.nopal.build",
      "pat@notnopal.build",
      "nopal.build",
      "@nopal.build",
      "pat@example.com, gerald@nopal.build",
      "Pat <pat@example.com> gerald@nopal.build",
      "",
    ]) {
      expect(mayEmail("nopalitwo", address), address).toBe(false);
    }
  });
});

describe("sendEmail", () => {
  const mail = (organizationId: string, to: string[]) => sendEmail({ organizationId, to, subject: "Hello", react: null });

  beforeEach(() => {
    resend.send.mockReset();
    resend.send.mockResolvedValue({ data: { id: "sent" }, error: null });
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  it("sends Nopal's mail wherever it is addressed", async () => {
    await mail("nopal", ["pat@example.com"]);
    expect(resend.send).toHaveBeenCalledTimes(1);
    expect(resend.send.mock.calls[0][0].to).toEqual(["pat@example.com"]);
  });

  it("sends NopaliTwo's mail to nopal.build", async () => {
    await mail("nopalitwo", ["gerald+client@nopal.build"]);
    expect(resend.send.mock.calls[0][0].to).toEqual(["gerald+client@nopal.build"]);
  });

  it("sends none of NopaliTwo's mail anywhere else, and doesn't throw", async () => {
    await expect(mail("nopalitwo", ["test@frank.com"])).resolves.toBeUndefined();
    expect(resend.send).not.toHaveBeenCalled();
  });

  it("leaves off the addresses NopaliTwo may not write to, and sends to the rest", async () => {
    await mail("nopalitwo", ["test@frank.com", "austin+nopalitwo@nopal.build"]);
    expect(resend.send).toHaveBeenCalledTimes(1);
    expect(resend.send.mock.calls[0][0].to).toEqual(["austin+nopalitwo@nopal.build"]);
  });
});
