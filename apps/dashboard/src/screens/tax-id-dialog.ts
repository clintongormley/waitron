import { signInInPlace, type DashboardPermissionContinuation } from "@waitron/dashboard-kit";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { html, nothing } from "lit";
import { customElement } from "lit/decorators.js";
import type { VenueDetailsModel } from "../api/venue-api.js";
import { t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import {
  TaxpayerFieldDialog,
  type TaxpayerFieldSettings,
  type TaxpayerFieldsView,
} from "./taxpayer-field-dialog.js";

@customElement("dashboard-tax-id-dialog")
export class TaxIdDialog extends TaxpayerFieldDialog {
  protected readonly settings: TaxpayerFieldSettings = {
    field: "taxId",
    dataTest: "tax-id",
    heading: "venue_details.change_tax_id",
    changedElsewhere: "venue_details.tax_id_changed",
    notSaved: "venue_details.tax_id_not_saved",
    refusals: {
      unchanged: "venue_details.tax_id_unchanged",
      invalid: "venue_details.tax_id_invalid",
    },
    send: (api, taxId, expected) => api.changeTaxId({ taxId, expected }, this.currentOpening()),
  };
  #locked = false;
  #login?: DashboardPermissionContinuation;
  #reason?: StringKey;

  start(
    model: VenueDetailsModel,
    { activeReader, connected }: { activeReader: boolean; connected: boolean },
    continuation?: DashboardPermissionContinuation,
  ) {
    const allowed = continuation?.snapshot().permissions.includes("hardware.manage");
    this.#login = activeReader || allowed ? undefined : continuation;
    this.#locked = activeReader || !!this.#login;
    const bank = model.bankAccount !== null;
    if (this.#locked) this.settings.note = undefined;
    else if (connected)
      this.settings.note = bank ? "venue_details.tax_id_both" : "venue_details.tax_id_provider";
    else this.settings.note = bank ? "venue_details.tax_id_bank" : undefined;
    this.show(model.issuer.taxId);
  }
  protected override fieldErrors(draft: string): Record<string, string> {
    return draft.trim() === "" ? { taxId: EMPTY_REQUIRED } : {};
  }
  protected override refusalMessage(code: string, reason: unknown) {
    const reasons: Record<string, StringKey> = {
      busy: "venue_details.tax_id_busy",
      spare: "venue_details.tax_id_spare",
      live: "venue_details.tax_id_live",
      head_moved: "venue_details.tax_id_changed",
    };
    this.#reason =
      code === "payment.provider_in_use"
        ? "venue_details.tax_id_reader"
        : code === "sif.identity_change_waiting"
          ? /^(clock_|second_clock_missing)/.test(String(reason))
            ? "venue_details.tax_id_clock"
            : reasons[String(reason)]
          : undefined;
    return this.#reason ? t(this.#reason) : super.refusalMessage(code, reason);
  }
  protected override renderFields(view: TaxpayerFieldsView<string>) {
    const reason = this.bottom ? this.#reason : undefined;
    const link = (href: string, label: StringKey) =>
      html`<wt-button class="note" variant="secondary" href=${href}>${t(label)}</wt-button>`;
    const login = this.#login;
    const reader = this.#locked || reason === "venue_details.tax_id_reader";
    const note = login ? "venue_details.tax_id_sign_in" : "venue_details.tax_id_reader";
    return html`<wt-input
        name="taxId"
        required
        label=${t("venue_details.tax_id")}
        .value=${view.draft}
        .error=${view.errors.taxId ?? ""}
        ?disabled=${view.busy || this.#locked}
        @keydown=${view.submitOnEnter}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          if (!this.#locked) view.change(event.detail.value);
        }}
      ></wt-input>
      ${this.#locked ? html`<p class="note">${t(note)}</p>` : nothing}
      ${
        login
          ? html`<wt-button
              class="note"
              variant="secondary"
              data-test="tax-id-sign-in"
              @click=${() => signInInPlace(login, "hardware.manage", { key: "taxId", value: true })}
              >${t("disk_stop.sign_in_as_manager")}</wt-button
            >`
          : reader
            ? link("/payments", "nav.payments")
            : reason === "venue_details.tax_id_spare"
              ? link("/servers", "nav.servers")
              : reason === "venue_details.tax_id_clock" || reason === "venue_details.tax_id_busy"
                ? link("/box-status", "nav.box_status")
                : nothing
      }`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-tax-id-dialog": TaxIdDialog;
  }
}
