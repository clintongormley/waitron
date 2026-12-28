import { html, nothing } from "lit";
import type { ZoneDraft, zoneRefusal } from "./department-zones.js";
import { t } from "./strings.js";

export function tablePayments(
  saved: ZoneDraft[],
  rows: ZoneDraft[],
  error: ReturnType<typeof zoneRefusal>,
  disabled: boolean,
  change: (rows: ZoneDraft[]) => void,
) {
  const hint = t("venue.table_pay_first_hint");
  return html`<section role="group" aria-label=${t("venue.table_pay_first")}>
    <h2>${t("venue.table_pay_first")}</h2>
    <p class="hint">${hint}</p>
    ${saved.map((zone, index) => {
      if (zone.orderStart !== "table") return nothing;
      const row = rows[index]!;
      const message =
        error?.field === "tablePayFirst" && error.index === index ? error.message : "";
      return html`<div>
        <wt-switch
          name="tablePayFirst"
          label=${zone.name}
          .checked=${row.orderStart === "table" && row.tablePayFirst === true}
          ?disabled=${disabled || row.orderStart !== "table"}
          .description=${message ? `${message} ${hint}` : hint}
          aria-invalid=${message ? "true" : nothing}
          @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
            event.stopPropagation();
            change(
              rows.map((item, i) =>
                i === index ? { ...row, tablePayFirst: event.detail.checked } : item,
              ),
            );
          }}
        ></wt-switch>
        ${message ? html`<p class="error" data-field-error="tablePayFirst">${message}</p>` : nothing}
      </div>`;
    })}
  </section>`;
}
