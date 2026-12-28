import type { VenueServiceView } from "./client.js";
import { effectiveOrderStart, type OrderStart } from "../zone-order-start.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles, fieldFeedbackStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-segmented-control.js";
import "@waitron/ui/src/components/wt-switch.js";
import type { Dining, DiningPolicy } from "@waitron/shared";
import { t } from "./strings.js";

export const zoneServiceOptions = () => [
  { value: "table" as const, label: t("venue.table_service") },
  { value: "counter" as const, label: t("venue.counter_service") },
];

export interface ServiceSettingsValue {
  orderStart?: "table" | "counter" | null;
  paidWhen: "prepay" | "ticket_then_pay" | null;
  collectionNumber: "none" | "numbered" | null;
  /** A department's alone; drawn only while `takeawayVat` is set. */
  dining?: DiningPolicy;
  diningStartsAs?: Dining;
}
type Field = keyof ServiceSettingsValue;

export function offersDiningStart(
  model: VenueServiceView | undefined,
  departmentId: string,
  draftStart?: OrderStart,
) {
  return (
    !!model?.takeawayVat &&
    model.zones.some(
      (zone) =>
        zone.departmentId === departmentId &&
        zone.active !== false &&
        (draftStart === undefined
          ? zone.serviceMode !== "table_tab"
          : effectiveOrderStart(
              model.salePolicies.zones.find((policy) => policy.zoneId === zone.id)?.orderStart,
              draftStart,
            ) === "counter"),
    )
  );
}

@customElement("dashboard-service-settings-fields")
export class ServiceSettingsFields extends LitElement {
  static override styles = [
    baseStyles,
    fieldFeedbackStyles,
    css`
      :host {
        display: grid;
        gap: var(--wt-space-4);
      }
    `,
  ];
  @property({ attribute: false }) value: ServiceSettingsValue = {
    orderStart: "table",
    paidWhen: "prepay",
    collectionNumber: "none",
  };
  @property({ attribute: false }) follows?: ServiceSettingsValue;
  @property({ attribute: false }) errors: Partial<Record<Field, string>> = {};
  @property({ type: Boolean }) disabled = false;
  @property({ attribute: false }) takeawayVat = false;
  @property({ attribute: false }) showDiningStart = true;

  #change<K extends Field>(event: Event, field: K, value: ServiceSettingsValue[K]) {
    event.stopPropagation();
    if (this.disabled) return;
    this.value = { ...this.value, [field]: value };
    this.dispatchEvent(
      new CustomEvent("service-settings-change", {
        detail: { value: this.value },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #choice<K extends Field>(
    field: K,
    label: string,
    options: { value: NonNullable<ServiceSettingsValue[K]>; label: string }[],
    hint = "",
  ) {
    const following = field !== "orderStart" && this.follows !== undefined;
    return html`<wt-segmented-control
      name=${field}
      label=${label}
      .options=${following ? [{ value: "", label: t("inherit.choice"), inherited: true }, ...options] : options}
      .value=${this.value[field] ?? ""}
      .inheritedValue=${following ? (this.follows?.[field] ?? undefined) : undefined}
      inherited-suffix=${t("routing.inherited")}
      .hint=${hint}
      .error=${this.errors[field] ?? ""}
      ?disabled=${this.disabled}
      @wt-change=${(event: CustomEvent<{ value: string }>) =>
        this.#change(event, field, (event.detail.value || null) as ServiceSettingsValue[K])}
    ></wt-segmented-control>`;
  }

  #selling() {
    if (!this.takeawayVat || this.follows !== undefined) return nothing;
    return html`${this.#choice("dining", t("venue.dining"), [
      { value: "eat_in", label: t("venue.dining_eat_in") },
      { value: "takeaway", label: t("venue.dining_takeaway") },
      { value: "till_choice", label: t("venue.dining_till_choice") },
    ])}
    ${
      this.showDiningStart && this.value.dining === "till_choice"
        ? this.#choice("diningStartsAs", t("venue.dining_starts_as"), [
            { value: "eat_in", label: t("venue.dining_starts_eat_in") },
            { value: "takeaway", label: t("venue.dining_takeaway") },
          ])
        : nothing
    }`;
  }

  #counterChoices() {
    if (this.follows !== undefined && effectiveOrderStart(this.value.orderStart) === "table")
      return nothing;
    return html`
      ${this.#choice(
        "paidWhen",
        t("venue.counter_paid_when"),
        [
          { value: "prepay", label: t("venue.paid_before_preparation") },
          { value: "ticket_then_pay", label: t("venue.paid_at_collection") },
        ],
        this.follows === undefined && this.value.orderStart === "table"
          ? t("venue.counter_paid_when_hint")
          : "",
      )}
      ${
        this.follows === undefined
          ? html`<div>
              <wt-switch
                name="collectionNumber"
                label=${t("venue.print_collection_ticket")}
                .checked=${this.value.collectionNumber === "numbered"}
                .description=${this.errors.collectionNumber ?? ""}
                ?disabled=${this.disabled}
                @wt-change=${(event: CustomEvent<{ checked: boolean }>) =>
                  this.#change(
                    event,
                    "collectionNumber",
                    event.detail.checked ? "numbered" : "none",
                  )}
              ></wt-switch>
              ${
                this.errors.collectionNumber
                  ? html`<p class="error" data-field-error="collectionNumber">
                      ${this.errors.collectionNumber}
                    </p>`
                  : nothing
              }
            </div>`
          : this.#choice("collectionNumber", t("venue.print_collection_ticket"), [
              { value: "numbered", label: t("venue.print") },
              { value: "none", label: t("venue.dont_print") },
            ])
      }
    `;
  }

  override render() {
    return html`
      ${this.#choice("orderStart", t("venue.order_start"), zoneServiceOptions())}
      ${this.#counterChoices()} ${this.#selling()}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-service-settings-fields": ServiceSettingsFields;
  }
}
