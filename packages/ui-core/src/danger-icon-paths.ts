export type DangerIcon = "no-wifi" | "warning";

export const DANGER_ICON_PATHS: Record<DangerIcon, string> = {
  "no-wifi":
    "M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0M12 19h.01M3 3l18 18",
  warning: "M12 3 2 21h20L12 3ZM12 9v5m0 3h.01",
};

/** The sign as markup, for a page drawn as a string; `dangerIcon` draws the same as a template. */
export function dangerIconMarkup(name: DangerIcon): string {
  return `<svg data-danger-icon viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${DANGER_ICON_PATHS[name]}"/></svg>`;
}
