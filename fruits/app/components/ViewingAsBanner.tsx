// app/components/ViewingAsBanner.tsx
// The way back out for an admin who is looking at the app as someone else
// ("Login as user"), on a page that stands outside the app's navigation.
// `AppLayout` has its own banner for every page inside it; a potential
// client's pages (`meetings.tsx`, `account.tsx`) have no `AppLayout`, and
// without this an admin viewing as one would have no way to stop.
import { useState } from "react";
import { button } from "stamps/button.css";
import { Cluster } from "stamps/Cluster";
import { Surface } from "stamps/Surface";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";

export function ViewingAsBanner({ admin, as }: { admin: string; as: string }) {
  const [returning, setReturning] = useState(false);
  // The same call and landing as `AppLayout`'s banner.
  const stop = async () => {
    setReturning(true);
    try {
      await fetch("/api/admin/stop-impersonating", { method: "POST" });
    } finally {
      window.location.href = "/profile";
    }
  };
  return (
    <Surface className={sprinkles({ p: 4 })} role="status">
      <Cluster gap={3} align="center" style={{ justifyContent: "space-between" }}>
        <span className={textSize.sm}>
          {admin}, you are seeing this as {as}.
        </span>
        <button type="button" className={button({ variant: "secondary", size: "compact" })} onClick={stop} disabled={returning}>
          {returning ? "Returning…" : "Return to your account"}
        </button>
      </Cluster>
    </Surface>
  );
}
