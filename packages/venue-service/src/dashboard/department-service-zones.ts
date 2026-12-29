import "@waitron/ui/src/components/wt-disclosure.js";
import { repeat } from "lit/directives/repeat.js";
import type { ServiceSettingsValue } from "./service-settings-fields.js";
import { html, nothing } from "lit";
import { counterSummary, type ZoneDraft, type zoneRefusal } from "./department-zones.js";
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
      const conflict = message && error?.zoneConflict;
      return html`<div>
        <wt-switch
          name="tablePayFirst"
          label=${zone.name}
          .checked=${row.orderStart === "table" && row.tablePayFirst === true}
          ?disabled=${disabled || row.orderStart !== "table"}
          .description=${message ? `${message} ${hint}` : hint}
          ?data-zone-conflict=${conflict}
          aria-invalid=${message && !conflict ? "true" : nothing}
          @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
            event.stopPropagation();
            change(
              rows.map((item, i) =>
                i === index ? { ...row, tablePayFirst: event.detail.checked } : item,
              ),
            );
          }}
        ></wt-switch>
        ${conflict ? html`<p class="hint">${message}</p>` : message ? html`<p class="error" data-field-error="tablePayFirst">${message}</p>` : nothing}
      </div>`;
    })}
  </section>`;
}

export function counterZones(
  baseline: ZoneDraft[],
  draft: ServiceSettingsValue & { zones: ZoneDraft[] },
  refusal: ReturnType<typeof zoneRefusal>,
  disabled: boolean,
  change: (rows: ZoneDraft[]) => void,
) {
  const counters = baseline.filter((row) => row.orderStart === "counter");
  if (counters.length < 2) return nothing;
  return html`<section aria-label=${t("venue.by_zone")}>
    <h2>${t("venue.by_zone")}</h2>
    ${repeat(
      counters,
      (saved) => saved.id,
      (saved) => {
        const index = baseline.indexOf(saved);
        const row = draft.zones[index]!;
        const error = refusal?.index === index ? refusal : undefined;
        const fields = counterSummary(row, draft);
        return html`<wt-disclosure
          card
          heading=${saved.name}
          .summary=${fields.length ? "" : t("venue.same_as_department")}
          .summaryFields=${fields}
          ?has-error=${!!error}
        >
          <dashboard-service-settings-fields
            .only=${"counter"}
            .value=${row}
            .follows=${draft}
            .errors=${error ? { [error.field]: error.message } : {}}
            ?disabled=${disabled || row.orderStart !== "counter"}
            @service-settings-change=${(event: CustomEvent<{ value: ServiceSettingsValue }>) => {
              event.stopPropagation();
              const { paidWhen, collectionNumber } = event.detail.value;
              change(
                draft.zones.map((item) =>
                  item === row ? { ...row, paidWhen, collectionNumber } : item,
                ),
              );
            }}
          ></dashboard-service-settings-fields>
        </wt-disclosure>`;
      },
    )}
  </section>`;
}
