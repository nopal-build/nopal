// The Websites section of the Org page (2026-12-16): the Organization's
// `website` projects drawn the way the Letters section above it draws its
// letters, each a small sheet of paper (here a browser window, not an
// envelope) laid out in a row with a slight lean, opening the site's
// folder in the Vault to edit, focused on it (only its pages in the tree). A Super starts a new one from the heading's
// `InputButtonFlow`; the new site opens in the Vault straight away, the
// way a new letter opens its desk. Who may is the server's to say
// (`api.org.websites.tsx`); `canCreate` only hides.
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { Cluster } from "stamps/Cluster";
import { InputButtonFlow } from "stamps/InputButtonFlow";
import { Stack } from "stamps/Stack";
import { CardStack } from "./stamps-candidates/CardStack";
import { sprinkles } from "stamps/sprinkles.css";
import { semanticColors } from "stamps/tokens";
import { textSize } from "stamps/typography.css";

// Words a person reads (Nopal's voice).
export const ORG_WEBSITES_EMPTY = "No websites yet.";

const LEANS = [0.6, -0.7, 0.4, -0.5, 0.8, -0.4];

export type OrgWebsite = { id: string; name: string };

/** A website in the Vault, focused on it: the tree shows the site's own
 * pages and nothing else (`vault.tsx`'s `?focus=`). */
export function vaultPathForWebsite(id: string): string {
  const folder = encodeURIComponent(id);
  return `/vault?folder=${folder}&focus=${folder}`;
}

export function OrgWebsites({ websites, canCreate }: { websites: OrgWebsite[]; canCreate: boolean }) {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  const create = async (name: string): Promise<boolean> => {
    setError(null);
    try {
      const form = new FormData();
      form.append("name", name);
      const res = await fetch("/api/org/websites", { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as { error?: string; folderId?: string };
      if (!res.ok || !data.folderId) {
        setError(data.error ?? "That didn't save. Try again.");
        return false;
      }
      navigate(vaultPathForWebsite(data.folderId));
      return true;
    } catch {
      setError("That didn't save. Check your connection and try again.");
      return false;
    }
  };

  return (
    <Stack gap={3}>
      <Cluster gap={3} align="center" style={{ justifyContent: "space-between" }}>
        <h2 className={`${textSize.lg} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>Websites</h2>
        {/* Room for half the check (its 6px gap and half its 28px circle),
            which sits just outside the field; the rest hangs into the page's
            padding. */}
        {canCreate && (
          <div style={{ marginRight: 20 }}>
            <InputButtonFlow label="New website" variant="secondary" fieldLabel="Name" placeholder="..." confirmLabel="Create website" onSubmit={create} />
          </div>
        )}
      </Cluster>
      {error && (
        <p className={`${textSize.xs} ${sprinkles({ m: 0 })}`} style={{ color: semanticColors.textDanger }} role="alert" data-org-websites-error>
          {error}
        </p>
      )}
      {websites.length === 0 ? (
        <p className={`${textSize.sm} ${sprinkles({ m: 0 })}`} style={{ color: semanticColors.textSubtle }} data-org-websites-empty>
          {ORG_WEBSITES_EMPTY}
        </p>
      ) : (
        <CardStack aria-label="Websites" data-org-websites>
          {websites.map((site, i) => (
            <SiteWindow key={site.id} name={site.name} href={vaultPathForWebsite(site.id)} tilt={LEANS[i % LEANS.length]} data-website={site.id} />
          ))}
        </CardStack>
      )}
    </Stack>
  );
}

/** A website as a small browser window: three dots and an empty address
 * bar across the top, the site's name on the page, and where it opens
 * underneath. Same paper as `Envelope` (border, fill, shadow, lean) so the
 * two sections read as one desk. */
function SiteWindow({ name, href, tilt = 0, ...rest }: { name: string; href: string; tilt?: number } & React.ComponentPropsWithoutRef<"div">) {
  return (
    <div role="listitem" {...rest} style={{ minWidth: 0, display: "flex", flexDirection: "column" }}>
      <Link
        to={href}
        style={{
          textDecoration: "none",
          color: "inherit",
          minHeight: 148,
          display: "flex",
          flexDirection: "column",
          borderRadius: 6,
          overflow: "hidden",
          border: `1.5px solid ${semanticColors.surfaceBorder}`,
          background: semanticColors.fieldBg,
          boxShadow: "0 1px 2px rgba(0, 0, 0, 0.06), 0 4px 10px rgba(0, 0, 0, 0.05)",
          transform: tilt ? `rotate(${tilt}deg)` : undefined,
        }}
      >
        <div
          aria-hidden="true"
          style={{ display: "flex", alignItems: "center", gap: 5, padding: "7px 10px", borderBottom: `1.5px solid ${semanticColors.surfaceBorder}`, background: semanticColors.surfaceInset }}
        >
          {[0, 1, 2].map((d) => (
            <span key={d} style={{ width: 7, height: 7, borderRadius: 9999, border: `1.5px solid ${semanticColors.textBrand}`, opacity: 0.6 }} />
          ))}
          <span style={{ flex: 1, height: 9, marginLeft: 6, borderRadius: 9999, background: semanticColors.surfaceBorder }} />
        </div>
        <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 10, padding: "12px 14px" }}>
          <span className={`${textSize.base} ${sprinkles({ fontWeight: "semibold" })}`} style={{ color: semanticColors.textPrimary, overflowWrap: "anywhere" }} data-website-name>
            {name}
          </span>
          <span className={textSize.xs} style={{ color: semanticColors.textBrand }}>
            Edit in the Vault →
          </span>
        </div>
      </Link>
    </div>
  );
}
