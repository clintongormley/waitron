import { signInInPlace, type DashboardPermissionContinuation } from "@waitron/dashboard-kit";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { html, nothing } from "lit";
import { customElement } from "lit/decorators.js";
import type { VenueDetailsModel } from "../api/venue-api.js";
import { t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import * as fields from "./taxpayer-field-dialog.js";

@customElement("dashboard-tax-id-dialog")
export class TaxIdDialog extends fields.TaxpayerFieldDialog {
  protected readonly settings: fields.TaxpayerFieldSettings = {
    field: "taxId",
    dataTest: "tax-id",
    heading: "venue_details.change_tax_id",
    changedElsewhere: "venue_details.tax_id_changed",
    notSaved: "venue_details.tax_id_not_saved",
    refusals: {
      unchanged: "venue_details.tax_id_unchanged",
      invalid: "venue_details.tax_id_invalid",
    },
    send: (api, taxId, expected) =>
      api.changeTaxId({ taxId, expected }, this.currentOpening(), this.wait),
  };
  #locked = false;
  #continuation?: DashboardPermissionContinuation;
  #reason?: StringKey;
  start(
    model: VenueDetailsModel,
    { activeReader, connected }: { activeReader: boolean; connected: boolean },
    continuation?: DashboardPermissionContinuation,
  ) {
    const allowed = continuation?.snapshot().permissions.includes("hardware.manage");
    this.#continuation = continuation;
    this.#locked = activeReader || (!!continuation && !allowed);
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
  protected override renderFields(view: fields.TaxpayerFieldsView<string>) {
    const reason = this.bottom ? this.#reason : undefined;
    const auth = this.#continuation;
    const rights = auth?.snapshot().permissions;
    const login = rights && !rights.includes("hardware.manage");
    const spare = reason === "venue_details.tax_id_spare";
    const reader = this.#locked || reason === "venue_details.tax_id_reader";
    const statusLink =
      reason === "venue_details.tax_id_clock" || reason === "venue_details.tax_id_busy";
    const note = t(login ? "venue_details.tax_id_sign_in" : "venue_details.tax_id_reader");
    const admin = spare && rights && !rights.includes("node.manage");
    const href = reader ? "/payments" : spare ? "/servers" : "/box-status";
    const label = t(reader ? "nav.payments" : spare ? "nav.servers" : "nav.box_status");
    const signIn = auth && (login || admin);
    const action = login ? "disk_stop.sign_in_as_manager" : "staff.sign_in_as_admin";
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
      ${this.#locked ? html`<p class="note">${note}</p>` : nothing}
      ${
        reader || spare || statusLink
          ? html`<wt-button
              class="note"
              variant="secondary"
              href=${signIn ? nothing : href}
              aria-label=${!signIn && this.#locked ? label + ". " + note : nothing}
              aria-description=${login ? note : this.bottom || nothing}
              @click=${async () => {
                if (!auth || !signIn) return;
                if (login)
                  return signInInPlace(auth, "hardware.manage", { key: "taxId", value: true });
                const result = await signInInPlace(auth, "node.manage");
                if (result === "signed-in" && auth.snapshot().permissions.includes("node.manage"))
                  location.assign("/servers");
              }}
              >${signIn ? t(action) : label}</wt-button
            >`
          : nothing
      }`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-tax-id-dialog": TaxIdDialog;
  }
}
