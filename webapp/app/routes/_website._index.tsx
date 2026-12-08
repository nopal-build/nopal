// app/routes/_website._index.tsx — the site's homepage: the primary
// website project's own README.md (see `website.server.ts`'s
// `resolveWebsitePageByPath`, called here with zero path segments).
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { useLoaderData } from "react-router";
import { loadWebsitePage } from "../modules/website/loadWebsitePage.server";
import { WebsitePageView, buildWebsiteMeta } from "../components/WebsitePageView";
import { organizationJsonLd } from "../modules/website/organizationJsonLd";

export async function loader({ request }: LoaderFunctionArgs) {
  return loadWebsitePage(request, []);
}

// `script:ld+json` is React Router's own meta descriptor -- `<Meta />`
// renders it as an escaped `<script type="application/ld+json">` in
// `<head>`. It lives here rather than in `root.tsx`'s `meta` because a
// child route's `meta` REPLACES the root's, so it would never render there.
export const meta: MetaFunction<typeof loader> = ({ data }) =>
  data
    ? [
        ...buildWebsiteMeta(data.title, data.description),
        { "script:ld+json": organizationJsonLd },
      ]
    : [];

export default function WebsiteIndex() {
  const { body, isDraftPreview, dailyLogEntries, includes } = useLoaderData<typeof loader>();
  return (
    <WebsitePageView
      body={body}
      isDraftPreview={isDraftPreview}
      dailyLogEntries={dailyLogEntries}
      includes={includes}
    />
  );
}
