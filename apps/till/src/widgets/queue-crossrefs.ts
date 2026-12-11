import { html, nothing } from "lit";
import type { TemplateResult } from "lit";
import type { QueueCrossRef } from "../api/kitchen-api.js";
import { fill, t } from "../i18n/t.js";
import { extraNutrition } from "./diet-badges.js";
import { kitchenExtraLabel } from "./dish-format.js";

export function queueCrossRefs(
  item: { id: string; crossRefs?: QueueCrossRef[] },
  surface: "line" | "item",
): TemplateResult | typeof nothing {
  if (!item.crossRefs?.length) return nothing;
  return html`<span class=${`${surface}-crossrefs`}
    >${item.crossRefs.map((ref, i) => {
      const name = kitchenExtraLabel(ref);
      const key =
        ref.kind === "with"
          ? "station.crossref_with"
          : ref.stationName === null
            ? "station.crossref_for_no_prep"
            : "station.crossref_for";
      const wording = fill(t(key), { name, station: ref.stationName ?? "" });
      return html`<span class="crossref" data-crossref
        >${wording}${
          ref.kind === "with"
            ? extraNutrition(
                ref,
                `${surface}-crossref-allergens-${item.id}-${i}`,
                `${surface}-crossref-diet-${item.id}-${i}`,
                { icons: true },
              )
            : nothing
        }</span
      >`;
    })}</span
  >`;
}
