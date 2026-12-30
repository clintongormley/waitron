import { html, nothing } from "lit";
import { EMPTY_REQUIRED, tickGroup } from "@waitron/ui";
import { t } from "../i18n/t.js";

/** Go live's second card: what is deleted, what stays, and the tick. */
export function goLiveDeleted(card: {
  stripe: boolean;
  understood: boolean;
  attempted: boolean;
  disabled: boolean;
  change: (understood: boolean) => void;
}) {
  return html`<section class="settings-card" aria-labelledby="deleted">
    <h2 id="deleted">${t("go_live.deleted_title")}</h2>
    <p>${t("go_live.deleted")}</p>
    <div class="kept">
      <div class="caption">${t("go_live.stays_title")}</div>
      <p>${t("go_live.stays")}</p>
    </div>
    ${card.stripe ? html`<p class="apart">${t("go_live.stripe")}</p>` : nothing}
    <div class="agree">
      ${tickGroup({
        name: "understand",
        rows: [
          {
            id: "understand",
            label: t("go_live.understand"),
            required: true,
            error: card.attempted && !card.understood ? EMPTY_REQUIRED : undefined,
          },
        ],
        disabled: card.disabled,
        getSelected: () => new Set(card.understood ? ["understand"] : []),
        change: (selected) => card.change(selected.has("understand")),
      })}
    </div>
  </section>`;
}
