import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Backpack } from "../components/project-n03/Backpack";

const add = { onAdd: () => {}, busy: false, error: null };

describe("an empty project backpack", () => {
  for (const canConfigure of [true, false]) {
    it(`starts as a single icon button for ${canConfigure ? "a Guide" : "a reader"}`, () => {
      const html = renderToStaticMarkup(<Backpack canConfigure={canConfigure} garden={canConfigure ? add : null} />);
      expect(html).toContain('data-n03-backpack="empty"');
      expect(html).toContain('aria-label="Open the backpack"');
      expect(html).toContain('aria-expanded="false"');
      expect(html.match(/<button/g)).toHaveLength(1);
      expect(html).not.toContain(">Backpack<");
      expect(html).not.toContain("Nothing packed yet.");
      expect(html).not.toContain("<a ");
    });

    it(`explains the empty state to ${canConfigure ? "a Guide" : "a reader"} without placeholder tools`, () => {
      const html = renderToStaticMarkup(<Backpack canConfigure={canConfigure} garden={canConfigure ? add : null} defaultOpen />);
      expect(html).toContain('data-n03-backpack="open"');
      expect(html).toContain('aria-label="Close the backpack"');
      expect(html).toContain('aria-expanded="true"');
      expect(html).toContain("Nothing packed yet.");
      expect(html.match(/<button/g)).toHaveLength(canConfigure ? 2 : 1);
      expect(html).not.toMatch(/mock|Placeholder|Add a link|Add an action|See it as a client/i);
    });
  }

  it("opens as a non-modal panel pinned to its corner", () => {
    const html = renderToStaticMarkup(<Backpack canConfigure defaultOpen />);
    expect(html).toContain('role="complementary"');
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain("aria-modal");
    expect(html).toContain("data-n03-backpack-rivet");
  });
});

describe("the Guide's onboarding backpack", () => {
  const client = { name: "Pat Green", email: "pat@example.org" };
  const review = { id: "one", minutes: 30, clientName: client.name, location: "https://example.org/join", canCancel: true, startsAt: "2099-01-02T17:00:00.000Z", when: "Friday, January 2 at 10:00 AM MST" };

  it("lists both items while keeping contact details inside", () => {
    const html = renderToStaticMarkup(<Backpack canConfigure client={client} review={review} />);
    expect(html).toContain('data-n03-backpack="small"');
    expect(html).toContain(review.when);
    expect(html).toContain(client.name);
    expect(html).not.toMatch(/Review meeting|Potential client/);
    expect(html).not.toContain(client.email);
  });

  it("shows the time and contact alongside the existing garden", () => {
    const router = createMemoryRouter([{
      path: "/",
      element: <Backpack canConfigure defaultOpen client={client} review={review} garden={{ href: "/garden" }} />,
    }]);
    const html = renderToStaticMarkup(<RouterProvider router={router} />);
    expect(html).toContain("30 min with Pat Green");
    expect(html).toContain("Join meeting");
    expect(html).toContain("Cancel meeting");
    expect(html).not.toMatch(/Review meeting|Potential client|Change time/);
    expect(html).toContain('dateTime="2099-01-02T17:00:00.000Z"');
    expect(html).toContain(review.when);
    expect(html).toContain('href="https://example.org/join"');
    expect(html).toContain(client.name);
    expect(html).toContain('href="mailto:pat@example.org"');
    expect(html).toContain('href="/garden"');
    expect(html).not.toContain("Nothing packed yet.");
  });

  it("keeps the client when there is no upcoming review", () => {
    const html = renderToStaticMarkup(<Backpack canConfigure defaultOpen client={client} garden={add} />);
    expect(html).toContain(client.email);
    expect(html).not.toContain("Review meeting");
    expect(html).toContain("Add a Kanban Garden");
  });
});
