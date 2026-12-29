import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import {
  codeOf,
  signInInPlace,
  subscribeLocale,
  type DashboardPermissionContinuation,
} from "@waitron/dashboard-kit";
import {
  certificateAnswer,
  certificateAnswerStyles,
  certificateAnswerView,
} from "./certificate-answer.js";
import type {
  AeatCertificateClient,
  CertificateCardView,
  CertificateValidateView,
} from "./client.js";
import { day } from "./dates.js";
import { t, type AeatCertificateKey } from "./strings.js";

/** The hand-over key that reopens this window when a sign-in replaces the page under it. */
export const VALIDATE_WINDOW = "aeat-certificate-validate";

@customElement("dashboard-aeat-certificate-validate")
export class AeatCertificateValidate extends LitElement {
  static override styles = [
    baseStyles,
    certificateAnswerStyles,
    css`
      .cert,
      .cert dd,
      .authority p {
        margin: 0;
      }
      .cert dt {
        color: var(--wt-color-text-muted);
      }
      .cert dd {
        overflow-wrap: anywhere;
      }
      .fault {
        color: var(--wt-color-danger);
      }
      .answer .word,
      .again,
      .authority {
        margin-block-start: var(--wt-space-4);
      }
      .authority {
        display: grid;
        gap: var(--wt-space-3);
        justify-items: start;
      }
    `,
  ];

  @property({ attribute: false }) client!: AeatCertificateClient;
  @property({ attribute: false }) card!: CertificateCardView;
  @property({ attribute: false }) readOnly = false;
  @property({ attribute: false }) permissionContinuation?: DashboardPermissionContinuation;
  @state() private running?: AbortController;
  @state() private answer?: CertificateValidateView;
  @state() private error?: AeatCertificateKey;
  @state() private denied = false;
  /** Whether this certificate has been answered, so the next press is "again". */
  #answered = false;
  #account?: number;
  #unsubscribe: (() => void)[] = [];

  override connectedCallback(): void {
    super.connectedCallback();
    this.#account = this.permissionContinuation?.snapshot().accountGeneration;
    this.#unsubscribe = [subscribeLocale(() => this.requestUpdate())];
    const account = this.permissionContinuation?.subscribe(({ accountGeneration }) => {
      if (accountGeneration !== this.#account) {
        this.#account = accountGeneration;
        this.denied = false;
        this.error = undefined;
        this.#reset();
      }
      this.requestUpdate();
    });
    if (account) this.#unsubscribe.push(account);
  }

  override disconnectedCallback(): void {
    this.#reset();
    for (const unsubscribe of this.#unsubscribe) unsubscribe();
    super.disconnectedCallback();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.get("card")) return;
    this.#reset();
    // The new card is what the sentence announces, so it outlives the old one.
    if (this.error !== "aeat_certificate.validate.revision_changed") this.error = undefined;
  }

  #reset(): void {
    this.running?.abort();
    this.running = undefined;
    this.answer = undefined;
    this.#answered = false;
  }

  get #authorized(): boolean {
    const snapshot = this.permissionContinuation?.snapshot();
    if (this.denied) return false;
    return snapshot
      ? snapshot.authenticated && snapshot.permissions.includes("system.manage")
      : !this.readOnly;
  }

  async #validate(): Promise<void> {
    if (this.running || !this.#authorized) return;
    const running = new AbortController();
    this.running = running;
    this.answer = undefined;
    this.error = undefined;
    // "Validate again" under the answer goes with it, and would take focus out of the window.
    this.shadowRoot!.querySelector<HTMLElement>("[data-test=validate]")!.focus();
    try {
      const answer = await this.client.validate(this.card.revision, running.signal);
      if (this.running !== running) return;
      if (certificateAnswer(answer, false) === null) {
        this.error = "aeat_certificate.refused.check_failed";
      } else {
        this.answer = answer;
        this.#answered = true;
      }
    } catch (error) {
      if (this.running !== running) return;
      const code = codeOf(error);
      if (code === "authorization.not_permitted") this.denied = true;
      else if (code === "fiscal.certificate_changed") {
        this.error = "aeat_certificate.validate.revision_changed";
        this.#tell("aeat-certificate-changed");
      } else this.error = "aeat_certificate.refused.check_failed";
    }
    this.running = undefined;
  }

  #tell(name: string): void {
    this.dispatchEvent(new CustomEvent(name));
  }

  async #signIn(continuation: DashboardPermissionContinuation): Promise<void> {
    await signInInPlace(continuation, "system.manage", "permission_sign_in.certificate", {
      key: VALIDATE_WINDOW,
      value: true,
    });
    // Still open, so nothing is left to reopen it later.
    if (this.isConnected) continuation.takeHandOver(VALIDATE_WINDOW);
  }

  #certificate(): TemplateResult {
    const { installed: c, timeZone } = this.card;
    const none = t("aeat_certificate.not_recorded");
    const reason = this.answer?.reason;
    const expired = c?.stage === "expired" || reason === "expired";
    const early = reason === "not_yet_valid";
    const dates =
      c && expired
        ? t("aeat_certificate.expired_on", { date: day(c.validUntil, timeZone) })
        : c && early
          ? `${t("aeat_certificate.valid_from")} ${day(c.validFrom, timeZone)}`
          : `${t("aeat_certificate.valid_until")} ${c ? day(c.validUntil, timeZone) : none}`;
    return html`<dl class="cert">
      <dt>${t("aeat_certificate.validate.installed")}</dt>
      <dd>
        ${c ? `${c.organisation ?? "—"} · ${c.taxId ?? t("aeat_certificate.no_tax_id")}` : none}
      </dd>
      <dd class=${c && (expired || early) ? "fault" : nothing}>${dates}</dd>
    </dl>`;
  }

  #authority(): TemplateResult {
    const continuation = this.permissionContinuation;
    return html`<div class="authority">
      <p>${t("aeat_certificate.validate.authority")}</p>
      ${
        continuation
          ? html`<wt-button
              data-test="validate-sign-in"
              variant="secondary"
              @click=${() => void this.#signIn(continuation)}
              >${t("aeat_certificate.validate.sign_in")}</wt-button
            >`
          : nothing
      }
    </div>`;
  }

  override render(): TemplateResult {
    const answer = this.answer ? certificateAnswer(this.answer, this.card.practice === true) : null;
    const authorized = this.#authorized;
    const replace = answer?.tone === "danger" && !this.readOnly;
    const label = this.#answered
      ? "aeat_certificate.validate.again"
      : "aeat_certificate.validate.run";
    const retry =
      replace && (this.answer!.reason === "not_accepted" || this.answer!.reason === "aeat_refused");
    const quiet = !authorized || (!replace && answer !== null && answer.tone !== "warning");
    return html`<wt-dialog open form-width heading=${t("aeat_certificate.validate.title")}>
      <div>
        ${this.#certificate()} ${certificateAnswerView(answer)}
        ${
          retry
            ? html`<div class="again">
                <wt-button
                  data-test="validate-again"
                  variant="secondary"
                  @click=${() => void this.#validate()}
                  >${t("aeat_certificate.validate.again")}</wt-button
                >
              </div>`
            : nothing
        }
        ${authorized ? nothing : this.#authority()}
      </div>
      <wt-form-actions slot="footer" .error=${this.error ? t(this.error) : ""}>
        <wt-button
          slot="cancel"
          data-test="validate-close"
          variant="secondary"
          @click=${() => void this.shadowRoot!.querySelector("wt-dialog")!.requestClose("cancel")}
          >${t("fiscal_filing.close")}</wt-button
        >
        <wt-button
          data-test="validate"
          variant=${quiet ? "secondary" : "primary"}
          ?loading=${this.running !== undefined}
          ?disabled=${!authorized}
          @click=${() => (replace ? this.#tell("certificate-replace") : void this.#validate())}
          >${t(replace ? "aeat_certificate.replace" : label)}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-aeat-certificate-validate": AeatCertificateValidate;
  }
}
