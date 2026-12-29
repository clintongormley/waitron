import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import {
  codeOf,
  signInInPlace,
  subscribeLocale,
  type DashboardPermissionContinuation,
} from "@waitron/dashboard-kit";
import type { CertificateValidation } from "../certificate-validate-types.js";
import { answerStyles, answerView, certificateAnswer } from "./certificate-answer.js";
import type { AeatCertificateClient, CertificateCardView } from "./client.js";
import { day } from "./dates.js";
import { t, type AeatCertificateKey } from "./strings.js";

/** The hand-over key that reopens this window when a sign-in replaces the page under it. */
export const VALIDATE_WINDOW = "aeat-certificate-validate";
const CHANGED = "aeat_certificate.validate.revision_changed";

@customElement("dashboard-aeat-certificate-validate")
export class AeatCertificateValidate extends LitElement {
  static override styles = [
    baseStyles,
    answerStyles,
    css`
      dl,
      dd,
      p {
        margin: 0;
      }
      dt {
        color: var(--wt-color-text-muted);
      }
      dd {
        overflow-wrap: anywhere;
      }
      .fault {
        color: var(--wt-color-danger);
      }
      .answer .word,
      .more {
        margin-block-start: var(--wt-space-4);
      }
      .more:not([hidden]) {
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
  @state() private answer?: CertificateValidation;
  @state() private error?: AeatCertificateKey;
  @state() private denied = false;
  #answered = false;
  #unsubscribe: ((() => void) | undefined)[] = [];

  override connectedCallback(): void {
    super.connectedCallback();
    let account = this.permissionContinuation?.snapshot().accountGeneration;
    this.#unsubscribe = [
      subscribeLocale(() => this.requestUpdate()),
      this.permissionContinuation?.subscribe(({ accountGeneration }) => {
        if (accountGeneration !== account) this.#reset();
        account = accountGeneration;
        this.requestUpdate();
      }),
    ];
  }

  override disconnectedCallback(): void {
    this.#reset();
    for (const unsubscribe of this.#unsubscribe) unsubscribe?.();
    super.disconnectedCallback();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    // The new card is what CHANGED announces, so that sentence outlives the old one.
    if (changed.get("card")) this.#reset(this.error === CHANGED ? CHANGED : undefined);
  }

  readonly #stop = async (): Promise<boolean> => {
    this.running?.abort();
    this.running = undefined;
    return true;
  };

  #reset(error?: AeatCertificateKey): void {
    void this.#stop();
    this.answer = undefined;
    this.#answered = false;
    this.denied = false;
    this.error = error;
  }

  get #authorized(): boolean {
    const now = this.permissionContinuation?.snapshot();
    if (this.denied || !now) return !this.denied && !this.readOnly;
    return now.authenticated && now.permissions.includes("system.manage");
  }

  readonly #validate = async (): Promise<void> => {
    if (this.running || !this.#authorized) return;
    const running = new AbortController();
    this.running = running;
    this.answer = undefined;
    this.error = undefined;
    // The button under the answer goes with it, and would take focus out of the window.
    this.shadowRoot!.querySelector<HTMLElement>("[data-test=validate]")!.focus();
    try {
      const answer = await this.client.validate(this.card.revision, running.signal);
      if (this.running !== running) return;
      if (certificateAnswer(answer, false) === null) throw new Error("no answer to draw");
      this.answer = answer;
      this.#answered = true;
    } catch (error) {
      if (this.running !== running) return;
      const code = codeOf(error);
      this.denied = code === "authorization.not_permitted";
      if (code === "fiscal.certificate_changed") this.#tell("aeat-certificate-changed", CHANGED);
      else if (!this.denied) this.error = "aeat_certificate.refused.check_failed";
    }
    this.running = undefined;
  };

  #tell(name: string, error?: AeatCertificateKey): void {
    this.error = error;
    this.dispatchEvent(new CustomEvent(name));
  }

  readonly #signIn = async (): Promise<void> => {
    const continuation = this.permissionContinuation!;
    const handOver = { key: VALIDATE_WINDOW, value: true };
    await signInInPlace(continuation, "system.manage", "permission_sign_in.certificate", handOver);
    // Still open, so nothing is left to reopen it later.
    if (this.isConnected) continuation.takeHandOver(VALIDATE_WINDOW);
  };

  #certificate(): [who: string, dates: string, fault?: "fault"] {
    const { installed: c, timeZone } = this.card;
    const missing = t("aeat_certificate.not_recorded");
    const { reason, unrecorded } = this.answer ?? {};
    if (c === null || unrecorded) return [missing, missing];
    const who =
      c.holder?.kind === "person"
        ? [c.holder.legalName, c.holder.taxId].filter(Boolean).join(" · ") || missing
        : `${c.organisation ?? "—"} · ${c.taxId ?? t("aeat_certificate.no_tax_id")}`;
    const until = day(c.validUntil, timeZone);
    if (c.stage === "expired" || reason === "expired")
      return [who, t("aeat_certificate.expired_on", { date: until }), "fault"];
    if (reason === "not_yet_valid")
      return [who, `${t("aeat_certificate.valid_from")} ${day(c.validFrom, timeZone)}`, "fault"];
    return [who, `${t("aeat_certificate.valid_until")} ${until}`];
  }

  #button(test: string, label: AeatCertificateKey, press: () => unknown, slot?: "cancel") {
    return html`<wt-button
      slot=${slot ?? nothing}
      data-test=${test}
      variant="secondary"
      @click=${press}
      >${t(label)}</wt-button
    >`;
  }

  override render(): TemplateResult {
    const { answer: given, card, permissionContinuation } = this;
    const authorized = this.#authorized;
    const answer = given ? certificateAnswer(given, card.practice === true) : null;
    const replace = answer?.tone === "danger" && !this.readOnly;
    const settled = answer !== null && answer.tone !== "warning" && !replace;
    const retry = replace && /^(not_accepted|aeat_refused)$/.test(given!.reason);
    const [who, dates, fault] = this.#certificate();
    const label = this.#answered ? "again" : "run";
    const close = () => this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel");
    const title = t("aeat_certificate.validate.title");
    return html`<wt-modal open size="compact" heading=${title} .beforeClose=${this.#stop}>
      <div>
        <dl>
          <dt>${t("aeat_certificate.validate.installed")}</dt>
          <dd>${who}</dd>
          <dd class=${fault ?? nothing}>${dates}</dd>
        </dl>
        ${answerView(answer)}
        <div class="more" ?hidden=${authorized && !retry}>
          ${authorized ? nothing : html`<p>${t("aeat_certificate.validate.authority")}</p>`}
          ${!authorized && permissionContinuation ? this.#button("validate-sign-in", "aeat_certificate.validate.sign_in", this.#signIn) : nothing}
          ${retry ? this.#button("validate-again", "aeat_certificate.validate.again", this.#validate) : nothing}
        </div>
      </div>
      <wt-form-actions slot="footer" .error=${this.error ? t(this.error) : ""}>
        ${this.#button("validate-close", "fiscal_filing.close", close, "cancel")}
        <wt-button
          data-test="validate"
          variant=${settled || !authorized ? "secondary" : "primary"}
          ?loading=${this.running !== undefined}
          ?disabled=${!authorized}
          @click=${() => (replace ? this.#tell("aeat-certificate-replace") : this.#validate())}
          >${t(replace ? "aeat_certificate.replace" : `aeat_certificate.validate.${label}`)}</wt-button
        >
      </wt-form-actions>
    </wt-modal>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-aeat-certificate-validate": AeatCertificateValidate;
  }
}
