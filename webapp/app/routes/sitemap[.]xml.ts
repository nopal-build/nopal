// app/routes/sitemap[.]xml.ts — serves https://nopal.build/sitemap.xml, the
// URL `public/robots.txt`'s own `Sitemap:` line points crawlers at.
//
// Machine-readable twin of the human `/sitemap` page. Search engines (and the
// AI answer engines that sit on top of them: ChatGPT uses Bing's index, Gemini
// uses Google's) discover pages through this file rather than only by
// following links.
//
// Reuses the same sources `_website.sitemap.tsx` does, so it can't drift.
import {
  getPrimaryWebsiteFolder,
  listWebsiteSitemapEntries,
} from "robustness-core/data/website.server";
import { TOOLS } from "./_website.tools._index";

// Always the production origin, even on staging -- a sitemap lists the
// canonical URLs, and staging's own host should never be the one indexed.
const ORIGIN = "https://nopal.build";

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export async function loader() {
  const siteFolder = await getPrimaryWebsiteFolder();
  const entries = siteFolder ? await listWebsiteSitemapEntries(siteFolder) : [];

  // `/tools` and `/sitemap` are real app routes, not Vault pages
  // `listWebsiteSitemapEntries` could discover. `DOCS` (also from
  // `_website.tools._index.tsx`) is deliberately left out, unlike on the
  // human `/sitemap` page: its only entry, `/docs/wc-waiver`, sets
  // `noindex, nofollow`, and a sitemap must not list a page that asks not
  // to be indexed.
  const paths = new Set<string>(["/", "/sitemap", "/tools"]);
  for (const e of entries) paths.add(e.path);
  for (const t of TOOLS) paths.add(t.href);

  // `new URL` percent-encodes whatever a Vault folder/file name contains
  // (a space, a non-ASCII character) that a bare string concat would not.
  const urls = [...paths]
    .sort()
    .map((p) => `  <url><loc>${escapeXml(new URL(p, ORIGIN).href)}</loc></url>`)
    .join("\n");

  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;

  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
