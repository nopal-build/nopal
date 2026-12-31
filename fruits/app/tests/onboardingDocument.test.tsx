import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { onboardingDocument } from "../data/onboardingDocument";
import { OxTreeRenderer } from "../components/OxRenderer";
import { NOPAL_DIRECTIVES } from "../oxmarkdown/nopalDirectives";

describe("Guide's onboarding brief", () => {
  it("keeps formatting and captions and names files from the verified upload list", () => {
    const doc = onboardingDocument('**Garden**\n\n::file{fileId="one" name="wrong.pdf" caption="Site plan"}', [
      { id: "one", name: "real.pdf" },
    ]);
    const html = renderToStaticMarkup(<OxTreeRenderer doc={doc} directives={NOPAL_DIRECTIVES} />);
    expect(html).toContain("<strong>Garden</strong>");
    expect(html).toContain("real.pdf — Site plan");
    expect(html).not.toContain("wrong.pdf");
    expect(html).not.toContain("/api/vault");
  });

  it("does not turn unverified attachments, images or embedded directives into live resources", () => {
    const doc = onboardingDocument('::file{fileId="other"}\n\n![preview](https://example.org/image)\n\n::video{fileId="other"}', []);
    const html = renderToStaticMarkup(<OxTreeRenderer doc={doc} directives={NOPAL_DIRECTIVES} />);
    expect(html).toContain("Attachment unavailable");
    expect(html).not.toMatch(/<img|<video|href=|src=/);
  });
});
