import { svg, type SVGTemplateResult } from "lit";
import { DANGER_ICON_PATHS, type DangerIcon } from "./danger-icon-paths.js";

export type { DangerIcon } from "./danger-icon-paths.js";

/** Holds no text, so the words beside it are all of their element's text. */
export function dangerIcon(name: DangerIcon): SVGTemplateResult {
  return svg`<svg data-danger-icon viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${DANGER_ICON_PATHS[name]}></path></svg>`;
}
