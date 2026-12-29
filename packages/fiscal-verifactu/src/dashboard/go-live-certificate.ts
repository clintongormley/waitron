import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import {
  codeOf,
  subscribeLocale,
  type GoLiveCertificatePart,
  type GoLiveCertificateState,
} from "@waitron/dashboard-kit";
import { remaining } from "./certificate-card.js";
import { refusalText } from "./certificate-dialog.js";
import {
  CertificateFields,
  type CertificateField,
  type CertificateRefusal,
} from "./certificate-fields.js";
import type { CertificateCardView } from "./client.js";
import { day } from "./dates.js";
import { exportGuidesStyles, exportGuidesView } from "./export-guides-view.js";
import { certificateFault } from "./go-live-cause.js";
import { t, type AeatCertificateKey } from "./strings.js";

type Card = Omit<CertificateCardView, "filing">;
type Installed = NonNullable<Card["installed"]>;
type Params = { field?: string; reason?: string; [detail: string]: unknown };
type Refusal = { field: CertificateField; params: Params };

/** Go live's own refusals carry no date. */
const WITHOUT_DATE: Partial<Record<string, AeatCertificateKey>> = {
  expired: "aeat_certificate.go_live.refused_expired",
  not_yet_valid: "aeat_certificate.go_live.refused_not_yet_valid",
};

/** The certificate Preparation holds and, where Go live cannot use it, the fields for another. The
 * page's own link stands between them, in the slot. */
@customElement("vf-go-live-certificate")
export class GoLiveCertificate extends LitElement implements GoLiveCertificatePart {
  static override styles = [
    baseStyles,
    exportGuidesStyles,
    css`
      :host {
        display: block;
      }
      dl {
        margin: var(--wt-space-3) 0 var(--wt-space-2);
      }
      dd {
        margin: 0;
        font-variant-numeric: tabular-nums;
      }
      .name,
      .bad {
        font-weight: var(--wt-font-weight-bold);
      }
      .bad {
        color: var(--wt-color-danger);
      }
      .another {
        margin-block-start: var(--wt-space-5);
      }
      h2 {
        margin: 0 0 var(--wt-space-2);
        font-size: var(--wt-font-size-lg);
      }
      .another > p {
        margin: 0 0 var(--wt-space-3);
      }
      .fields {
        display: grid;
        gap: var(--wt-space-4);
      }
    `,
  ];

  @property({ attribute: false }) view!: GoLiveCertificateState;
  @state() private refused?: Refusal;
  readonly #fields = new CertificateFields();
  #unsubscribeLocale?: () => void;

  override connectedCallback(): void {
    super.connectedCallback();
    this.#unsubscribeLocale = subscribeLocale(() => this.requestUpdate());
  }

  override disconnectedCallback(): void {
    this.#unsubscribeLocale?.();
    this.clear();
    super.disconnectedCallback();
  }

  get #card(): Card {
    return this.view.certificate as Card;
  }

  /** Why the box cannot use the one it holds, and the heading over the fields for another. */
  #unusable(c: Installed | null): { line: string; heading: AeatCertificateKey } | undefined {
    const zone = this.#card.timeZone;
    if (c?.stage === "expired")
      return { line: remaining(c, zone), heading: "aeat_certificate.go_live.new" };
    const heading = "aeat_certificate.go_live.another";
    if (c?.notAcceptedAt !== undefined) {
      const date = day(c.notAcceptedAt, zone);
      return { line: t("aeat_certificate.go_live.not_accepted", { date }), heading };
    }
    if (c?.taxIdMatches === false) {
      const ids = { nif: c.taxId!, taxId: this.view.taxId };
      return { line: t("aeat_certificate.go_live.other_taxpayer", ids), heading };
    }
    if (c?.notYetValid) {
      const date = day(c.validFrom, zone);
      return { line: t("aeat_certificate.go_live.valid_from", { date }), heading };
    }
    const { error, pressed } = this.view.failure ?? {};
    const { taxId = "", certificateRevision = this.#card.revision } = pressed ?? {};
    // Another certificate has not failed.
    if (!error || certificateRevision !== this.#card.revision) return;
    const fault = certificateFault(error);
    return fault && { line: t(`aeat_certificate.go_live.${fault}`, { taxId }), heading };
  }

  get #asks(): boolean {
    const { revision, installed } = this.#card;
    return revision === null || this.#unusable(installed) !== undefined;
  }

  get typed(): boolean {
    const { file, passphrase } = this.#fields.draft;
    return file !== null || passphrase !== "";
  }

  get failsOwnChecks(): boolean {
    return this.#asks && this.#fields.failsOwnChecks;
  }

  async value(): Promise<unknown> {
    return this.#asks ? this.#fields.value() : undefined;
  }

  refuse(error: unknown): boolean {
    if (!this.#asks || codeOf(error) !== "setup.certificate_refused") return false;
    const params = (error as { params?: Params }).params ?? {};
    if (params.field !== "passphrase" && params.field !== "pfxBase64") return false;
    this.refused = { field: params.field === "passphrase" ? "passphrase" : "file", params };
    return true;
  }

  get #refusal(): CertificateRefusal | undefined {
    if (!this.refused) return undefined;
    const { field, params } = this.refused;
    const { reason = "", certificateTaxId, taxId } = params;
    const undated = WITHOUT_DATE[reason];
    const ids = { nif: String(certificateTaxId), taxpayerNif: String(taxId) };
    return { field, message: undated ? t(undated) : refusalText(reason, ids) };
  }

  clear(): void {
    this.#fields.clear();
    this.refused = undefined;
    this.requestUpdate();
  }

  #held(c: Installed | null): TemplateResult {
    return html`<dl>
      <dt>${t("aeat_certificate.title")}</dt>
      <dd class="name">${c?.organisation ?? "—"}</dd>
      ${this.#until(c)}
    </dl>`;
  }

  #until(c: Installed | null): TemplateResult | typeof nothing {
    const unusable = this.#unusable(c);
    if (unusable) return html`<dd class="bad">${unusable.line}</dd>`;
    if (c === null) return nothing;
    const zone = this.#card.timeZone;
    const date = day(c.validUntil, zone);
    if (c.stage !== "urgent")
      return html`<dd>${t("aeat_certificate.go_live.valid_until", { date })}</dd>`;
    const ends =
      c.daysLeft < 2
        ? remaining(c, zone)
        : t("aeat_certificate.go_live.expires_on", { date, days: c.daysLeft });
    return html`<dd class="bad">${ends}</dd>
      <dd>${t("aeat_certificate.go_live.after_expiry")}</dd>`;
  }

  override render(): TemplateResult {
    const { revision, installed } = this.#card;
    const held = revision === null ? undefined : installed;
    const { busy, pressed, legalName, changed } = this.view;
    const heading =
      (held !== undefined && this.#unusable(held)?.heading) || "aeat_certificate.title";
    return html`${held === undefined ? nothing : this.#held(held)}<slot></slot>${
        this.#asks
          ? html`<section class="another">
              <h2>${t(heading)}</h2>
              ${held ? nothing : html`<p>${t("aeat_certificate.go_live.needed", { name: legalName })}</p>`}
              <div class="fields">
                ${this.#fields.render({
                  busy,
                  pressed,
                  refusal: this.#refusal,
                  changed: (field) => {
                    if (this.refused?.field === field) this.refused = undefined;
                    this.requestUpdate();
                    changed();
                  },
                })}
                ${exportGuidesView()}
              </div>
            </section>`
          : nothing
      }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "vf-go-live-certificate": GoLiveCertificate;
  }
}
