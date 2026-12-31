import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OnboardingCard } from "../components/project-n03/PlaceContent";
import { onboardingDocument } from "../data/onboardingDocument";
import { OxTreeRenderer } from "../components/OxRenderer";
import { NOPAL_DIRECTIVES } from "../oxmarkdown/nopalDirectives";

describe("Guide's onboarding brief", () => {
  it("shows the brief and downloads on an always-visible, read-only project card", () => {
    const html = renderToStaticMarkup(
      <OnboardingCard
        description="## Project Location\nTucson"
        uploads={[{ id: "site plan", name: "plan.pdf" }]}
      />,
    );
    expect(html).toContain("n03-sheet");
    expect(html).toContain("Project onboarding");
    expect(html).not.toContain("Review meeting");
    expect(html).toContain("ox-dot-grid");
    expect(html).toContain("Project Location");
    expect(html).toContain("Tucson");
    expect(html).toContain('href="?onboardingFile=site%20plan"');
    expect(html).toContain("plan.pdf");
    expect(html).not.toMatch(/<details|<summary|<button/);
  });

  it("puts verified photos beside their captions and plays unattached videos after the text", () => {
    const html = renderToStaticMarkup(
      <OnboardingCard
        description={'Before\n\n::file{fileId="p" name="wrong" contentType="video/mp4" caption="View north"}\n\nAfter'}
        uploads={[
          { id: "p", name: "site.jpg", contentType: "image/jpeg" },
          { id: "v", name: "tour.webm", contentType: "video/webm" },
        ]}
      />,
    );
    expect(html).toMatch(/Before.*<img[^>]+alt="site.jpg".*View north.*After.*<video[^>]+controls/s);
    expect(html.match(/<img /g)).toHaveLength(1);
    expect(html).toContain('src="?onboardingFile=p&amp;preview=1"');
    expect(html).toContain('src="?onboardingFile=v&amp;preview=1"');
    expect(html).toContain('href="?onboardingFile=v"');
    expect(html).not.toMatch(/wrong|api\/vault/);
  });

  it("shows the card while the client has yet to write", () => {
    const html = renderToStaticMarkup(<OnboardingCard description="" uploads={[]} />);
    expect(html).toContain("No description yet.");
    expect(html).not.toContain("Review meeting");
    expect(html).not.toContain("onboardingFile");
  });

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
