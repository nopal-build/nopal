/**
 * The public site's half of `fruits/app/tests/oxVariants.test.tsx`: the
 * Nopal registry here registers exactly the names the shared list
 * (`oxmarkdown-core`'s `variants.ts`) says the Nopal variant has, so a
 * page reads the same directives as every surface in the app, and no page
 * builds a registry out of the parts.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NOPAL_REGISTRY_DIRECTIVE_NAMES } from "oxmarkdown-core";
import OxRenderer from "../components/OxRenderer";
import { buildNopalDirectiveRegistry } from "../oxmarkdown/nopalDirectives";

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const UNKNOWN = "ox-directive-unknown";

describe("the Nopal variant on the public site", () => {
  it("registers exactly the names the shared list says it does", () => {
    expect(Object.keys(buildNopalDirectiveRegistry()).sort()).toEqual([...NOPAL_REGISTRY_DIRECTIVE_NAMES].sort());
  });

  it("draws nothing, rather than an unknown marker, for a directive whose data is absent", () => {
    const registry = buildNopalDirectiveRegistry();
    for (const name of NOPAL_REGISTRY_DIRECTIVE_NAMES) {
      const html = renderToStaticMarkup(<OxRenderer markdown={`::${name}{fileId="x" file="x" date="2026-01-01" project="x"}`} directives={registry} />);
      expect(html, name).not.toContain(UNKNOWN);
    }
  });

  it("a file drawn through ::include-ox knows the whole vocabulary", () => {
    const registry = buildNopalDirectiveRegistry({ includes: { "./part.md": '::LoadCellGraph{fileId="x"}\n\n::badge{text="Included"}' } });
    const html = renderToStaticMarkup(<OxRenderer markdown={'::include-ox{file="./part.md"}'} directives={registry} />);
    expect(html).toContain("Included");
    expect(html).not.toContain(UNKNOWN);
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
  it("no page under webapp/app builds a registry from the parts", () => {
    const allowed = new Set(["oxmarkdown/nopalDirectives.tsx", "oxmarkdown/websiteDirectives.tsx"]);
    const offenders: string[] = [];
    for (const file of files(APP_DIR)) {
      const rel = path.relative(APP_DIR, file);
      if (allowed.has(rel)) continue;
      const code = readFileSync(file, "utf8")
        .split("\n")
        .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
        .join("\n");
      if (/\bbuildWebsiteDirectiveRegistry\(/.test(code)) offenders.push(rel);
    }
    expect(offenders).toEqual([]);
  });
});
