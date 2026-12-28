import { LitElement, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles, pageTitleStyles } from "@waitron/ui";
import {
  countryNameFor,
  getCountryPack,
  joinRegisteredAddress,
  resolveInstalledStarterLanguages,
} from "@waitron/country-packs";
import { SETUP_MODULES } from "@waitron/dashboard-modules/setup";
import type { SetupContribution } from "@waitron/module/src/setup-contract.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-text-preview.js";
import { modePill } from "../mode-pill.js";
import { dispatchProvisionRequested, dispatchSetupGoto, dispatchSetupPatch } from "../events.js";
import type { DeepPartial, Screen } from "../setup-app.js";
import { currentLocale, format, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { LocaleChangeController } from "../i18n/locale-controller.js";
import { RECEIPT_LANGUAGES } from "../receipt-languages.js";
import { formatAbsoluteTime } from "@waitron/shared";
import type { FiscalReadinessResult, ProvisionBody } from "../api/client.js";

const aeatReasons: Record<string, StringKey> = {
  "4109": "review.aeat_id_format",
  "4116": "review.aeat_id_format",
  "4115": "review.aeat_incorrect_id",
};
const nameReasons = ["4104", "4107", "1109"];

/** Never renders a secret: no PIN, password, certificate passphrase or PFX bytes — the certificate
 * appears only as attached or not. */
@customElement("setup-review-screen")
export class SetupReviewScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    css`
      :host {
        display: block;
      }
      .report-group ~ wt-form-actions {
        position: static;
      }
      .mode {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
        margin: var(--wt-space-4) 0;
      }
      .mode p {
        margin: 0;
        color: var(--wt-color-text-muted);
      }
      .groups {
        display: grid;
        gap: var(--wt-space-4);
        margin: var(--wt-space-4) 0;
      }
      .group {
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        padding: var(--wt-space-3) var(--wt-space-4);
        background: var(--wt-color-surface);
        min-width: 0;
      }
      .group-header {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
      }
      h2 {
        margin: 0;
        font-size: var(--wt-font-size-lg);
      }
      .group-help {
        margin: var(--wt-space-1) 0 0;
        color: var(--wt-color-text-muted);
      }
      .example-label {
        margin-block-start: var(--wt-space-3);
      }
      .report-choice {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        min-block-size: var(--wt-tap-min);
      }
      .report-choice input {
        accent-color: var(--wt-color-primary);
      }
      .aeat-reply {
        --wt-text-preview-max: min(12rem, 30vh);
      }
      wt-text-preview {
        margin: var(--wt-space-1) 0 0;
      }
      .group-header wt-button {
        margin-inline-start: auto;
      }
      dl {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr);
        gap: var(--wt-space-2) var(--wt-space-4);
        margin: var(--wt-space-3) 0 0;
      }
      dt {
        color: var(--wt-color-text-muted);
        display: flex;
        align-items: center;
      }
      dd {
        margin: 0;
        color: var(--wt-color-text);
        overflow-wrap: anywhere;
        align-self: center;
      }
      .corrections {
        font-size: var(--wt-font-size-md);
        font-weight: normal;
        line-height: normal;
        margin-block: var(--wt-space-3);
      }
      .corrections dd {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        margin: 0;
      }
      .corrections wt-button {
        flex: none;
      }
      .certificate {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
      }
      .row-edit {
        margin-block: calc(var(--wt-tap-min) / -2);
        margin-inline-start: var(--wt-space-2);
      }
      @media (max-width: 540px) {
        dl {
          grid-template-columns: minmax(0, 1fr);
          gap: 0;
        }
        .corrections dt:not(:first-child) {
          margin-top: var(--wt-space-3);
        }
        dd {
          margin-block-end: var(--wt-space-2);
        }
      }
    `,
  ];

  @property({ attribute: false }) draft: DeepPartial<ProvisionBody> = {};

  @property() backScreen: "venue" | "email" = "venue";
  @property({ attribute: false }) fiscalResult?: FiscalReadinessResult;
  @property({ attribute: false }) contributions: readonly SetupContribution[] = SETUP_MODULES;
  @property({ type: Boolean }) certificateTaxId = false;
  @property() errorMessage?: string;
  @property() errorReportExample?: string;

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  #showingRefusal = false;

  override updated(): void {
    const actions = this.renderRoot.querySelector("wt-form-actions")!;
    const refused = !!actions.error && !!this.renderRoot.querySelector(".report-group");
    if (refused && !this.#showingRefusal) {
      void actions.updateComplete.then(() => actions.scrollIntoView({ block: "end" }));
    }
    this.#showingRefusal = refused;
  }

  #row(label: StringKey, value: unknown, testId: string): TemplateResult {
    return html`<dt>${t(label)}</dt>
      <dd data-test=${testId}>${value ?? "—"}</dd>`;
  }

  #group(id: string, title: StringKey, edit: Screen, rows: TemplateResult): TemplateResult {
    return html`<section class="group" data-group=${id} aria-labelledby=${`group-${id}`}>
      <div class="group-header">
        <h2 id=${`group-${id}`}>${t(title)}</h2>
        <wt-button
          variant="ghost"
          data-test="edit"
          aria-label=${`${t("review.edit")} ${t(title)}`}
          @click=${() => dispatchSetupGoto(this, edit)}
          >${t("review.edit")}</wt-button
        >
      </div>
      <dl>${rows}</dl>
    </section>`;
  }

  #correction(withName: boolean, taxId: string, edit: "cert" | "venue"): TemplateResult {
    const legalName = this.draft.venue?.legalName ?? "";
    const row = (field: "taxId" | "legalName", value: string) => {
      const target = field === "taxId" ? edit : "venue";
      const label = field === "taxId" ? "review.tax_id" : "review.legal_name";
      return this.#row(
        label,
        html`<span>${value}</span
          ><wt-button
            variant="ghost"
            aria-label=${t("review.edit") + " " + t(target === "cert" ? "review.cert" : label)}
            @click=${() => dispatchSetupGoto(this, target, target === "venue" ? field : undefined)}
            >${t("review.edit")}</wt-button
          >`,
        "correct-" + field,
      );
    };
    return html`<dl slot="corrections" class="corrections">
      ${row("taxId", taxId)}${withName ? row("legalName", legalName) : nothing}
    </dl>`;
  }

  #refusal(): { message: string | TemplateResult; rows?: TemplateResult } {
    const result = this.fiscalResult;
    if (result?.status === "uncertain")
      return { message: t(result.reply ? "review.aeat_unreadable" : "review.aeat_unreachable") };
    if (result?.status !== "rejected") return { message: this.errorMessage ?? "" };
    const reasons = result.rejections ?? [];
    const certificate = "fiscal.certificate_not_accepted";
    const taxId = this.draft.venue?.taxId;
    const code = reasons[0]?.code ?? null;
    const explanation = code && Object.hasOwn(aeatReasons, code) ? aeatReasons[code] : undefined;
    const edit = code === "4112" || this.certificateTaxId ? "cert" : "venue";
    const withName = code !== null && nameReasons.includes(code);
    const refusedCert = reasons.some(({ code }) => code === certificate);
    const rows =
      !refusedCert && (explanation || withName || code === "4112") && taxId
        ? this.#correction(withName, taxId, edit)
        : undefined;
    const reason =
      !refusedCert && explanation && taxId
        ? format(explanation, { taxId })
        : (this.contributions
            .find((module) => module.testRefusal)
            ?.testRefusal?.({
              locale: currentLocale(),
              code: refusedCert ? certificate : code,
              taxId: taxId ?? "",
              legalName: this.draft.venue?.legalName ?? "",
            }) ?? t("shell.provision.failed"));
    const details = reasons.filter(
      ({ code, message }) => code !== certificate && (code || message),
    );
    return {
      rows,
      message: html`${reason}${rows ? html`<slot name="corrections"></slot>` : nothing}${details.map(({ code, message }, index) => html`${rows && !index ? nothing : html`<br />`}<small>${code}${code && message ? ": " : ""}${message}</small>`)}`,
    };
  }

  override render(): TemplateResult {
    const reply = this.fiscalResult?.status === "uncertain" ? this.fiscalResult.reply : undefined;
    const venue = this.draft.venue;
    const { staffLanguage } = resolveInstalledStarterLanguages({
      country: venue?.country,
      area: venue?.province,
      receiptLocale: venue?.invoiceLocales?.[0],
      staffLanguage: venue?.staffLanguage,
    });
    const certAttached = Boolean(this.draft.aeatCert?.pfxBase64);
    const accountName = [venue?.admin?.firstNames, venue?.admin?.lastNames]
      .filter(Boolean)
      .join(" ");
    const displayName = venue?.admin?.displayName;
    const mode = this.draft.mode;
    const refusal = this.#refusal();
    return html`
      <h1>${t("review.heading")}</h1>
      <div class="mode">
        ${modePill(mode, "mode-badge")}
        ${mode === "demo" ? html`<p data-test="demo-defaults">${t("review.demo_defaults")}</p>` : nothing}
      </div>
      <div class="groups">
        ${this.#group(
          "business",
          "review.group.business",
          "venue",
          html`
            ${this.#row("review.legal_name", venue?.legalName, "summary-legalName")}
            ${mode === "demo" ? nothing : this.#row("review.taxpayer_domicile", venue?.taxpayerDomicile, "summary-taxpayerDomicile")}
            ${this.#row("review.tax_id", venue?.taxId, "summary-taxId")}
            ${this.#row("review.country", venue?.country === undefined ? "—" : countryNameFor(venue.country, currentLocale()), "summary-country")}
            ${
              mode === "demo" || mode === "prepare"
                ? nothing
                : html`<dt>${t("review.cert")}</dt>
                    <dd class="certificate">
                      <span data-test="summary-cert"
                        >${certAttached ? t("review.cert_attached") : t("review.cert_not_attached")}</span
                      ><wt-button
                        class="row-edit"
                        variant="ghost"
                        data-test="edit-cert"
                        aria-label=${`${t("review.edit")} ${t("review.cert")}`}
                        @click=${() => dispatchSetupGoto(this, "cert")}
                        >${t("review.edit")}</wt-button
                      >
                    </dd>`
            }
          `,
        )}
        ${this.#group(
          "venue",
          "review.group.venue",
          "venue",
          html`
            ${this.#row("review.venue_name", venue?.name, "summary-name")}
            ${this.#row("review.staff_language", t(`venue.staff_language.${staffLanguage}`), "summary-staffLanguage")}
            ${this.#row("review.address", joinRegisteredAddress({ street: venue?.addressLine1 ?? "", line2: venue?.addressLine2 ?? "", postalCode: venue?.postalCode ?? "", city: venue?.city ?? "", province: venue?.province ?? "" }, getCountryPack(venue?.country ?? "")) || "—", "summary-address")}
            ${this.#row("review.invoice_locales", venue?.invoiceLocales?.map((locale) => (Object.hasOwn(RECEIPT_LANGUAGES, locale) ? t(RECEIPT_LANGUAGES[locale]!.selectionLabel) : locale)).join(", "), "summary-invoiceLocales")}
            ${this.#row("review.day_cutover", venue?.dayCutover, "summary-dayCutover")}
          `,
        )}
        ${this.#group(
          "account",
          "review.group.account",
          "admin",
          html`
            ${this.#row("review.operator", accountName || "—", "summary-admin-name")}
            ${displayName && displayName !== accountName ? this.#row("review.operator_display_name", displayName, "summary-admin") : nothing}
            ${this.#row("review.operator_email", venue?.admin?.email, "summary-admin-email")}
          `,
        )}
      </div>
      ${
        mode === "prepare" || mode === "live"
          ? html` <div class="group report-group">
              <label class="report-choice" for="error-reports">
                <input
                  id="error-reports"
                  type="checkbox"
                  name="error-reports"
                  aria-describedby="error-reports-detail"
                  .checked=${this.draft.errorReportsEnabled !== false}
                  @change=${(event: Event) =>
                    dispatchSetupPatch(this, {
                      errorReportsEnabled: (event.currentTarget as HTMLInputElement).checked,
                    })}
                />
                ${t("review.error_reports")}
              </label>
              <p class="group-help" id="error-reports-detail">
                ${t("review.error_reports_detail")}
              </p>
              ${
                this.errorReportExample === undefined
                  ? html`<p class="group-help">${t("review.error_reports_no_example")}</p>`
                  : html`<p class="group-help example-label">
                        ${t("review.error_reports_example")}
                      </p>
                      <wt-text-preview
                        .label=${t("review.error_reports_example")}
                        .text=${JSON.stringify(JSON.parse(this.errorReportExample), null, 2)}
                      ></wt-text-preview>`
              }
            </div>`
          : nothing
      }
      ${
        reply
          ? html`<p class="group-help example-label">${t("review.aeat_reply")}</p>
              <wt-text-preview
                class="aeat-reply"
                .label=${t("review.aeat_reply")}
                .text=${`HTTP ${reply.status} · ${formatAbsoluteTime(reply.receivedAt, currentLocale(), { timeZone: venue?.timeZone, seconds: true })}\n${reply.body}`}
              ></wt-text-preview>`
          : nothing
      }
      <wt-form-actions .error=${refusal.message}>
        ${refusal.rows}
        <wt-button
          slot="cancel"
          variant="ghost"
          data-test="back"
          @click=${() => dispatchSetupGoto(this, this.backScreen)}
          >${t("review.back")}</wt-button
        >
        <wt-button
          variant="primary"
          data-test="provision"
          @click=${() => dispatchProvisionRequested(this)}
          >${t("review.provision")}</wt-button
        >
      </wt-form-actions>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "setup-review-screen": SetupReviewScreen;
  }
}
