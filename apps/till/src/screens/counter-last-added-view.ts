import { html, nothing, type TemplateResult } from "lit";
import "../widgets/last-added.js";
import type { OrderLine } from "../state/working-order.js";
import type { TillCounterScreen } from "./till-counter-screen.js";

export function counterLastAddedView(
  screen: TillCounterScreen,
  editsDraft: boolean,
  onRemove: (line: OrderLine) => void,
): TemplateResult | typeof nothing {
  return screen.store.lastAdded === undefined
    ? nothing
    : html`<till-last-added
        .store=${screen.store}
        .disabled=${screen.busy || screen.orderInFlight}
        .readOnly=${!editsDraft || (screen.roundNumber !== undefined && screen.store.lastAdded.workingOrderLineId !== undefined)}
        @remove-last-added=${(event: CustomEvent<{ line: OrderLine }>) => onRemove(event.detail.line)}
        @open-line-details=${(event: CustomEvent<{ line: OrderLine }>) => screen.shadowRoot!.querySelector("till-basket")?.openLineDetails(event.detail.line)}
      ></till-last-added>`;
}
