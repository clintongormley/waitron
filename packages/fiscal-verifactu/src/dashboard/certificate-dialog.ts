import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  draftScopeFor,
  FormFeedback,
  saveActionState,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import {
  codeMessage,
  codeOf,
  subscribeLocale,
  type DashboardPermissionContinuation,
} from "@waitron/dashboard-kit";
import type { AeatCertificateClient, CertificateCardView, InstallAnswerView } from "./client.js";
import { t, type AeatCertificateKey } from "./strings.js";
import { calendarDay } from "./dates.js";
import { exportGuidesStyles, exportGuidesView } from "./export-guides-view.js";
import {
  CertificateFields,
  type CertificateDraft,
  type CertificateField,
  type CertificateRefusal,
} from "./certificate-fields.js";

import "./certificate-diagnosis.js";
import type { DiagnosisCandidate } from "./certificate-diagnosis-state.js";

/** The conflict, and the request primitive's codes for a POST whose reply was lost, which may have
 * committed. */
const VAULT_MAY_HAVE_CHANGED = new Set([
  "fiscal.certificate_changed",
  "connection.failed",
  "server.internal",
]);

const same = (a: CertificateDraft, b: CertificateDraft) =>
  a.file === b.file && a.passphrase === b.passphrase;

const REFUSAL_KEYS: Record<string, AeatCertificateKey> = {
  unavailable: "aeat_certificate.refused.unavailable",
  too_large: "aeat_certificate.refused.too_large",
  unreadable: "aeat_certificate.refused.unreadable",
  old_encryption: "aeat_certificate.refused.old_encryption",
  no_private_key: "aeat_certificate.refused.no_private_key",
  passphrase_wrong: "aeat_certificate.refused.passphrase_wrong",
  expired: "aeat_certificate.refused.expired",
  not_yet_valid: "aeat_certificate.refused.not_yet_valid",
  same: "aeat_certificate.refused.same",
  other_taxpayer: "aeat_certificate.refused.other_taxpayer",
  unreachable: "aeat_certificate.refused.unreachable",
  closed: "aeat_certificate.refused.closed",
  not_accepted: "aeat_certificate.refused.not_accepted",
  aeat_refused: "aeat_certificate.refused.aeat_refused",
  aeat_fault: "aeat_certificate.refused.aeat_fault",
  aeat_http: "aeat_certificate.refused.aeat_http",
  check_failed: "aeat_certificate.refused.check_failed",
};

export function refusalText(reason: string, details: Record<string, string | number>): string {
  const key = Object.hasOwn(REFUSAL_KEYS, reason)
    ? REFUSAL_KEYS[reason]!
    : "aeat_certificate.refused.check_failed";
  return t(key, details);
}

function refusalOf(answer: InstallAnswerView): CertificateRefusal {
  const details = { ...answer.details };
  if (typeof details.date === "string") details.date = calendarDay(details.date);
  if (typeof details.faultReason === "string")
    details.faultReason = details.faultReason.replace(/[.\s]+$/, "");
  return { field: answer.field, message: refusalText(answer.reason, details) };
}

/**
 * Installs or replaces the box's AEAT certificate. The server checks the file and asks AEAT before
 * anything changes; a refusal comes back as the answer, an error only for a failed request.
 */
@customElement("dashboard-aeat-certificate-dialog")
export class AeatCertificateDialog extends LitElement {
  static override styles = [
    baseStyles,
    exportGuidesStyles,
    css`
      .form {
        display: grid;
        gap: var(--wt-space-4);
      }
      p {
        margin: 0;
        color: var(--wt-color-text-muted);
      }
    `,
  ];

  @property({ attribute: false }) client!: AeatCertificateClient;
  /** The card's revision when the dialog opened; the server refuses the install if it moved. */
  @property({ attribute: false }) revision: string | null = null;
  @property({ attribute: false }) savedCard?: CertificateCardView;
  @property({ attribute: false }) permissionContinuation?: DashboardPermissionContinuation;
  @state() private diagnosing = false;
  #diagnosisCandidate: DiagnosisCandidate | null = null;
  #sourceGeneration = 0;
  #unsubscribeAccount?: () => void;
  readonly #fields = new CertificateFields();
  private readonly feedback = new FormFeedback(this);
  @state() private busy = false;
  @state() private refusal?: CertificateRefusal;
  #scope?: DraftScope<CertificateDraft>;
  #leave?: LeaveCoordinator;
  #unsubscribeLocale?: () => void;

  override connectedCallback(): void {
    super.connectedCallback();
    this.#unsubscribeLocale = subscribeLocale(() => this.requestUpdate());
    this.#fields.clear();
    const { scope, coordinator } = draftScopeFor(this, {
      id: this,
      current: () => ({ ...this.#fields.draft }),
      snapshot: (value) => ({ ...value }),
      equal: same,
      restore: (value) => {
        this.#fields.draft = { ...value };
        this.requestUpdate();
      },
    });
    this.#scope = scope;
    this.#leave = coordinator;
    scope.commit({ ...this.#fields.draft });
    let generation = this.permissionContinuation?.snapshot().accountGeneration;
    this.#unsubscribeAccount = this.permissionContinuation?.subscribe((snapshot) => {
      if (snapshot.accountGeneration === generation) return;
      generation = snapshot.accountGeneration;
      this.#sourceGeneration++;
      this.#diagnosisCandidate = null;
      this.#fields.clear();
      this.refusal = undefined;
      this.feedback.reset();
      this.#scope?.commit({ ...this.#fields.draft });
      this.requestUpdate();
    });
  }

  override disconnectedCallback(): void {
    this.#sourceGeneration++;
    this.#unsubscribeLocale?.();
    this.#unsubscribeAccount?.();
    this.#diagnosisCandidate = null;
    this.#fields.clear();
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    super.disconnectedCallback();
  }

  #bottom(): string {
    return this.refusal?.field === undefined ? (this.refusal?.message ?? "") : "";
  }

  #changed(field: CertificateField): void {
    if (this.refusal?.field === field) this.refusal = undefined;
    this.#sourceGeneration++;
    if (this.diagnosing) this.#diagnosisCandidate = this.#candidate();
    this.#scope?.changed();
    this.requestUpdate();
  }

  #candidate(): DiagnosisCandidate | null {
    const { file, passphrase } = this.#fields.draft;
    return file ? { file, passphrase, sourceGeneration: this.#sourceGeneration } : null;
  }

  async #save(): Promise<void> {
    if (this.busy || this.diagnosing || saveActionState(this.#scope).unchanged) return;
    this.feedback.press();
    this.refusal = undefined;
    if (this.#fields.failsOwnChecks) {
      void this.feedback.focus(this.shadowRoot!);
      return;
    }
    const generation = this.#sourceGeneration;
    const submitted = { ...this.#fields.draft };
    this.busy = true;
    let answer: InstallAnswerView;
    try {
      const certificate = await this.#fields.value();
      if (!this.isConnected || generation !== this.#sourceGeneration) {
        this.busy = false;
        return;
      }
      answer = await this.client.install({
        ...certificate!,
        expectedRevision: this.revision,
      });
    } catch (error) {
      if (!this.isConnected || generation !== this.#sourceGeneration) return;
      this.busy = false;
      const code = codeOf(error);
      if (VAULT_MAY_HAVE_CHANGED.has(code)) {
        this.dispatchEvent(
          new CustomEvent("aeat-certificate-changed", { bubbles: true, composed: true }),
        );
      }
      this.refusal = {
        ...(code === "fiscal.certificate_too_large" ? { field: "file" as const } : {}),
        message: codeMessage(code),
      };
      return;
    }
    if (!this.isConnected || generation !== this.#sourceGeneration) return;
    this.busy = false;
    if (answer.outcome === "refused") {
      this.refusal = refusalOf(answer);
      return;
    }
    this.#scope?.commit(submitted);
    this.dispatchEvent(
      new CustomEvent("aeat-certificate-installed", {
        detail: { checkedAt: answer.details?.checkedAt as string },
        bubbles: true,
        composed: true,
      }),
    );
    this.shadowRoot!.querySelector("wt-modal")!.closeAfter("saved");
  }

  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> => {
    if (!this.#scope || !this.#leave) return true;
    const outcome = await this.#leave.request({ scopes: [this.#scope.id], reason, proceed() {} });
    return this.isConnected && outcome === "proceeded";
  };

  override render(): TemplateResult {
    const action = saveActionState(this.#scope);
    const first = this.revision === null;
    return html`<wt-modal
      size="compact"
      open
      heading=${t(first ? "aeat_certificate.install" : "aeat_certificate.dialog.title")}
      .dismissible=${!this.busy}
      .beforeClose=${this.#beforeClose}
      @keydown=${(event: KeyboardEvent) => {
        if (this.diagnosing) return;
        submitOnEnter(event, this.shadowRoot!.querySelector("[data-test=certificate-save]"));
      }}
    >
      <div class="form">
        ${
          first || this.savedCard?.practice
            ? nothing
            : html`<p data-test="certificate-intro">${t("aeat_certificate.dialog.intro")}</p>`
        }
        ${this.#fields.render({
          busy: this.busy || this.diagnosing,
          pressed: this.feedback.attempted,
          refusal: this.refusal,
          changed: (field) => this.#changed(field),
        })}
        ${exportGuidesView()}
        ${
          this.refusal
            ? html`<wt-button
                data-test="editor-diagnose"
                variant="secondary"
                ?disabled=${this.busy || this.diagnosing}
                @click=${() => {
                  this.#diagnosisCandidate = this.#candidate();
                  this.diagnosing = true;
                }}
                >${t("aeat_certificate.diagnosis.title")}</wt-button
              >`
            : nothing
        }
      </div>
      <wt-form-actions slot="footer" .error=${this.#bottom()}>
        <wt-button
          slot="cancel"
          variant="secondary"
          data-test="certificate-cancel"
          ?disabled=${this.busy || this.diagnosing}
          @click=${() => void this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel")}
          >${t("aeat_certificate.dialog.cancel")}</wt-button
        >
        <wt-button
          data-test="certificate-save"
          variant=${action.variant}
          ?disabled=${
            action.unchanged ||
            this.busy ||
            this.diagnosing ||
            (this.feedback.attempted && this.#fields.failsOwnChecks)
          }
          @click=${() => void this.#save()}
          >${t(
            this.busy ? "aeat_certificate.dialog.busy" : "aeat_certificate.dialog.save",
          )}</wt-button
        >
      </wt-form-actions>
      ${
        this.diagnosing
          ? html`<dashboard-aeat-certificate-diagnosis
              .client=${this.client}
              .savedCard=${this.savedCard ?? { filing: true, revision: this.revision, timeZone: "UTC", installed: null }}
              .permissionContinuation=${this.permissionContinuation}
              .candidate=${this.#diagnosisCandidate}
              source="candidate"
              .fromEditor=${true}
              @diagnosis-edit=${(event: Event) => event.stopPropagation()}
              @wt-close=${(event: Event) => {
                event.stopPropagation();
                this.diagnosing = false;
                this.#diagnosisCandidate = null;
                void this.updateComplete.then(() =>
                  this.shadowRoot
                    ?.querySelector<HTMLElement>("[data-test=editor-diagnose]")
                    ?.focus(),
                );
              }}
            ></dashboard-aeat-certificate-diagnosis>`
          : nothing
      }
    </wt-modal>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-aeat-certificate-dialog": AeatCertificateDialog;
  }
}
