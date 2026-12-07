/** Repeated as a literal in dashboard-app.ts's CSS and in widgets/alerts-bell.ts, since a media query
 * cannot read a custom property, and in FOLDED_BY_DEFAULT below. */
export const DRAWER_BREAKPOINT = "(max-width: 48rem)";

/** A tablet-width window, whose sidebar opens folded while no choice is stored. */
export const FOLDED_BY_DEFAULT = "(48rem < width <= 64rem)";
const SIDEBAR_FOLDED_KEY = "waitron-dashboard-sidebar-folded";

export function readStoredFold(): boolean | undefined {
  try {
    const stored = window.localStorage.getItem(SIDEBAR_FOLDED_KEY);
    return stored === "true" ? true : stored === "false" ? false : undefined;
  } catch {
    return undefined;
  }
}

export function storeFold(folded: boolean): void {
  try {
    window.localStorage.setItem(SIDEBAR_FOLDED_KEY, String(folded));
  } catch {
    // Remembering the choice is a convenience; the sidebar works without it.
  }
}
