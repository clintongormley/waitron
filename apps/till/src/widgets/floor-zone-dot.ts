import { css, html, nothing } from "lit";
import { visuallyHiddenStyles } from "@waitron/ui";
import type { MapKind } from "../state/floor-look.js";

import {
  counterPreparationAlertText,
  type CounterPreparationAlert,
} from "../state/counter-ready.js";

export function counterZoneAlertDot(alert: CounterPreparationAlert | undefined) {
  return alert === undefined
    ? nothing
    : floorZoneDot(alert, false, counterPreparationAlertText(alert));
}

export function floorZoneDot(kind: MapKind, warning: boolean | undefined, words?: string) {
  return html`<span
    data-floor-alert-dot
    data-mark=${kind}
    ?data-mark-warning=${warning}
    aria-hidden=${words === undefined ? "true" : nothing}
    >${words === undefined ? nothing : html`<span class="floor-alert-text">${words}</span>`}</span
  >`;
}

export const floorZoneDotStyles = css`
  .floor-alert-text {
    ${visuallyHiddenStyles}
  }
  [data-floor-alert-dot] {
    display: inline-block;
    flex: none;
    inline-size: var(--wt-space-2);
    block-size: var(--wt-space-2);
    border-radius: var(--wt-radius-full);
    background: var(--floor-mark-color, var(--wt-color-warning));
    outline: var(--floor-mark-outline, none);
    vertical-align: middle;
  }
  [data-floor-alert-dot][data-mark="clearing"] {
    background: transparent;
  }
`;
