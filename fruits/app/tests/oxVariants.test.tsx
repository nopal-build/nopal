/**
 * OxMarkdown has two directive vocabularies and no more: base (the bare
 * renderer) and nopal (base plus the one registry every Nopal surface
 * passes). See `oxmarkdown-core`'s `variants.ts` and
 * `oxmarkdown/nopalDirectives.tsx`.
 *
 * This pins the four things that have to say the same names: the name
 * lists, what the renderer draws with no registry, what the Nopal registry
 * registers, and the writing reference `nopal skills show oxmarkdown`
 * prints. It also pins that no surface builds a registry out of the parts.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { BASE_DIRECTIVE_NAMES, NOPAL_DIRECTIVE_NAMES, NOPAL_REGISTRY_DIRECTIVE_NAMES } from "oxmarkdown-core";
import OxRenderer from "../components/OxRenderer";
import { NOPAL_DIRECTIVES, buildNopalDirectiveRegistry } from "../oxmarkdown/nopalDirectives";
import { dailyLogEntryKey } from "../oxmarkdown/websiteDirectives";

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REFERENCE = path.resolve(APP_DIR, "../../.agents/skills/oxmarkdown/NOPAL_SYNTAX.md");

const UNKNOWN = "ox-directive-unknown";

describe("the base variant", () => {
  // One real use of every base name, so a name added to the list without a
  // renderer behind it (or the reverse) shows up here.
  const BASE_SAMPLE = `::swatch{role="border" name="green" light="#00ff00" dark="#008800"}
::palette{name="calm" border="green"}

::file{name="plan.pdf"}

::card{file="card.md"}

Said so :ref{name="Ana" datetime="2026-01-01T00:00:00Z" location="/vault/x"}.

:::toggle
Title

Body
:::

:::grid
Left
::col
Right
:::

:::gallery
![One](/one.jpg)
:::

::gallery{folder="photos"}

::video{url="https://youtu.be/abcdefghijk"}`;

  it("is drawn by the renderer alone, with no registry", () => {
    const html = renderToStaticMarkup(<OxRenderer markdown={BASE_SAMPLE} />);
    expect(html).not.toContain(UNKNOWN);
  });

  it("the sample above uses every base name", () => {
    for (const name of BASE_DIRECTIVE_NAMES) {
      expect(BASE_SAMPLE, name).toMatch(new RegExp(`:{1,3}${name}\\b`));
    }
  });

  it("knows none of Nopal's own directives", () => {
    for (const name of NOPAL_REGISTRY_DIRECTIVE_NAMES) {
      const html = renderToStaticMarkup(<OxRenderer markdown={`::${name}{text="x" id="x"}`} />);
      expect(html, name).toContain(UNKNOWN);
    }
  });
});

describe("the Nopal variant", () => {
  it("registers exactly the names the shared list says it does", () => {
    expect(Object.keys(NOPAL_DIRECTIVES).sort()).toEqual([...NOPAL_REGISTRY_DIRECTIVE_NAMES].sort());
    expect(Object.keys(buildNopalDirectiveRegistry({ loadCellGraphs: {}, includes: {}, dailyLogEntries: {} })).sort()).toEqual(
      [...NOPAL_REGISTRY_DIRECTIVE_NAMES].sort(),
    );
  });

  it("draws nothing, rather than an unknown marker, for a directive whose data is absent", () => {
    for (const name of NOPAL_REGISTRY_DIRECTIVE_NAMES) {
      const html = renderToStaticMarkup(<OxRenderer markdown={`::${name}{fileId="x" file="x" date="2026-01-01" project="x"}`} directives={NOPAL_DIRECTIVES} />);
      expect(html, name).not.toContain(UNKNOWN);
    }
  });

  it("a file drawn through ::include-ox knows the whole vocabulary, not only the part it began in", () => {
    const registry = buildNopalDirectiveRegistry({ includes: { "./part.md": '::LoadCellGraph{fileId="x"}\n\n::badge{text="Included"}' } });
    const html = renderToStaticMarkup(<OxRenderer markdown={'::include-ox{file="./part.md"}'} directives={registry} />);
    expect(html).toContain("Included");
    expect(html).not.toContain(UNKNOWN);
  });

  it("a Card drawn through ::daily-log knows it too, and one that embeds its own day stops", () => {
    const registry = buildNopalDirectiveRegistry({
      dailyLogEntries: {
        [dailyLogEntryKey("2026-08-26", "Casita")]: {
          projectName: "Casita",
          date: "2026-08-26",
          content: '::badge{text="On site"}\n\n::daily-log{date="2026-08-26" project="Casita"}',
        },
      },
    });
    const html = renderToStaticMarkup(<OxRenderer markdown={'::daily-log{date="2026-08-26" project="Casita"}'} directives={registry} />);
    expect(html.match(/website-daily-log-embed-header/g)?.length).toBe(1);
    expect(html).toContain("On site");
    expect(html).not.toContain(UNKNOWN);
  });
});

describe("the writing reference (`nopal skills show oxmarkdown`)", () => {
  const reference = readFileSync(REFERENCE, "utf8");

  it("has the description line the CLI lists it by", () => {
    expect(reference.startsWith("---\ndescription: ")).toBe(true);
  });

  it("names every directive of the Nopal variant", () => {
    const missing = NOPAL_DIRECTIVE_NAMES.filter((name) => !new RegExp(`\`:{1,3}${name}[\`{]`).test(reference));
    expect(missing).toEqual([]);
  });
});

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === "tests" ? [] : files(full);
    return /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

describe("no third vocabulary", () => {
  // The two parts of the Nopal registry, and the one file allowed to put
  // them together.
  const PARTS = [/\bbuildWebsiteDirectiveRegistry\(/, /\bbuildLoadCellGraphDirectiveRegistry\(/];
  const ALLOWED = new Set(["oxmarkdown/nopalDirectives.tsx", "oxmarkdown/websiteDirectives.tsx", "oxmarkdown/loadCellGraphDirective.tsx"]);

  it("no surface under fruits/app builds a registry from the parts", () => {
    const offenders: string[] = [];
    for (const file of files(APP_DIR)) {
      const rel = path.relative(APP_DIR, file);
      if (ALLOWED.has(rel)) continue;
      const src = readFileSync(file, "utf8");
      // Calls only: a comment may name them.
      const code = src
        .split("\n")
        .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
        .join("\n");
      for (const re of PARTS) if (re.test(code)) offenders.push(`${rel}: ${re}`);
    }
    expect(offenders).toEqual([]);
  });
});
