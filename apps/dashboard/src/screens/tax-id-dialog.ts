import { signInInPlace, type DashboardPermissionContinuation } from "@waitron/dashboard-kit";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { html, nothing } from "lit";
import { customElement } from "lit/decorators.js";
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
  #continuation?: DashboardPermissionContinuation;
  #reason?: StringKey;
  start(taxId: string, continuation?: DashboardPermissionContinuation) {
    this.#continuation = continuation;
    this.show(taxId);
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
      code === "sif.identity_change_waiting"
        ? /^(clock_|second_clock_missing)/.test(String(reason))
          ? "venue_details.tax_id_clock"
          : reasons[String(reason)]
        : undefined;
    return this.#reason ? t(this.#reason) : super.refusalMessage(code, reason);
  }
  protected override renderFields(view: fields.TaxpayerFieldsView<string>) {
    const reason = this.bottom ? this.#reason : undefined;
    const auth = this.#continuation;
    const spare = reason === "venue_details.tax_id_spare";
    const statusLink =
      reason === "venue_details.tax_id_clock" || reason === "venue_details.tax_id_busy";
    const permission = spare ? "node.manage" : "system.manage";
    const signIn = auth && !auth.snapshot().permissions.includes(permission);
    const href = spare ? "/servers" : "/box-status";
    const label = t(spare ? "nav.servers" : "nav.box_status");
    return html`<wt-input
        name="taxId"
        required
        label=${t("venue_details.tax_id")}
        .value=${view.draft}
        .error=${view.errors.taxId ?? ""}
        ?disabled=${view.busy}
        @keydown=${view.submitOnEnter}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          view.change(event.detail.value);
        }}
      ></wt-input>
      ${
        spare || statusLink
          ? html`<wt-button
              class="note"
              variant="secondary"
              href=${signIn ? nothing : href}
              aria-description=${this.bottom || nothing}
              @click=${async () => {
                if (!auth || !signIn) return;
                const result = await signInInPlace(
                  auth,
                  permission,
                  "permission_sign_in.open_page",
                );
                if (result === "signed-in" && auth.snapshot().permissions.includes(permission))
                  location.assign(href);
              }}
              >${signIn ? t(spare ? "staff.sign_in_as_admin" : "disk_stop.sign_in_as_manager") : label}</wt-button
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
