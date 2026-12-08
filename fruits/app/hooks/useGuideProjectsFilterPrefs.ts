// app/hooks/useGuideProjectsFilterPrefs.ts
import { useCallback, useEffect, useState } from "react";
import { DEFAULT_ACTIVITY_FILTER, isActivityFilter, type ActivityFilter } from "../util/guideProjectsFilters";

const STORAGE_KEY_PREFIX = "nopal:guide-projects-filters:";

export type GuideProjectsFilterPrefs = {
  /** The org-project filter: `"all"`, `"mine"` or `"guide:<humanId>"`.
   * Stored as written; the board checks it against today's options,
   * since a remembered guide may no longer be one. */
  filter: string;
  activity: ActivityFilter;
};

const DEFAULTS: GuideProjectsFilterPrefs = { filter: "all", activity: DEFAULT_ACTIVITY_FILTER };

function read(key: string): GuideProjectsFilterPrefs {
  try {
    const saved = JSON.parse(window.localStorage.getItem(key) ?? "null") as Partial<GuideProjectsFilterPrefs> | null;
    return {
      filter: typeof saved?.filter === "string" ? saved.filter : DEFAULTS.filter,
      activity: isActivityFilter(saved?.activity) ? saved.activity : DEFAULTS.activity,
    };
  } catch {
    return DEFAULTS;
  }
}

/**
 * The Guide Projects board's two filters, remembered between visits -- a
 * client-side preference (`localStorage`), same "render the safe default
 * first, read the real preference in an effect, then re-render" shape as
 * `useTimezonePref` (nothing server-side can know a `localStorage` value,
 * so using it during the FIRST render would be a hydration mismatch).
 *
 * Unlike that hook, the key carries the viewer's id: these filters are
 * about whose projects you're looking at ("My Projects"), and one browser
 * can hold more than one account (the "switch account" modal,
 * impersonation), so each keeps its own.
 */
export function useGuideProjectsFilterPrefs(
  viewerId: string,
): [GuideProjectsFilterPrefs, (next: Partial<GuideProjectsFilterPrefs>) => void] {
  const key = `${STORAGE_KEY_PREFIX}${viewerId}`;
  const [prefs, setPrefs] = useState<GuideProjectsFilterPrefs>(DEFAULTS);

  useEffect(() => {
    setPrefs(read(key));
  }, [key]);

  const update = useCallback(
    (next: Partial<GuideProjectsFilterPrefs>) => {
      const merged = { ...prefs, ...next };
      setPrefs(merged);
      try {
        window.localStorage.setItem(key, JSON.stringify(merged));
      } catch {
        // Storage full or blocked: the choice still holds for this visit.
      }
    },
    [key, prefs],
  );

  return [prefs, update];
}
