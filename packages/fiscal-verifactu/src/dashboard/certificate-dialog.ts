import { LitElement, css, html, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  draftScopeFor,
  detailListStyles,
  detailRow,
  guideLinkStyles,
  FormFeedback,
  EMPTY_REQUIRED,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import {
  codeMessage,
  codeOf,
  refusedPermission,
  signInInPlace,
  subscribeLocale,
  type DashboardPermissionContinuation,
  type TaxDetails,
  type TaxWindow,
} from "@waitron/dashboard-kit";
import type {
  AeatCertificateClient,
  CertificateCardView,
  CertificateRead,
  CertificateCheck,
  InstallAnswerView,
} from "./client.js";
import { t, type AeatCertificateKey } from "./strings.js";
import { certificateDetails, detailFields } from "./certificate-details.js";
import { answerStyles, answerView, certificateAnswer } from "./certificate-answer.js";
import { calendarDay, day } from "./dates.js";
import { exportGuidesHeading, exportGuidesStyles, exportGuidesView } from "./export-guides-view.js";
import {
  CertificateFields,
  certificateFacts,
  type CertificateDraft,
  type CertificateField,
  type CertificateRefusal,
} from "./certificate-fields.js";

const VAULT_MAY_HAVE_CHANGED = new Set([
  "credentials.missing",
  "fiscal.certificate_changed",
  "connection.timed_out",
  "connection.failed",
  "server.internal",
]);

export const TAX_WINDOW = "tax-details";

export function certificateAccess(
  auth: DashboardPermissionContinuation | undefined,
  revision: string | null,
  draft?: object,
  edits?: Partial<TaxDetails>,
) {
  if (!auth || auth.snapshot().permissions.includes("system.manage")) return true;
  void signInInPlace(
    auth,
    "system.manage",
    revision === null
      ? "permission_sign_in.install_certificate"
      : "permission_sign_in.replace_certificate",
    { key: TAX_WINDOW, value: edits ? { step: "file", edits } : "file", draft },
  );
  return false;
}

type Draft = CertificateDraft & Partial<TaxDetails>;
const same = (a: Draft, b: Draft) =>
  a.taxId === b.taxId &&
  a.legalName === b.legalName &&
  a.file === b.file &&
  a.passphrase === b.passphrase;

const REFUSAL_KEYS: Record<string, AeatCertificateKey> = {
  too_large: "aeat_certificate.refused.too_large",
  unreadable: "aeat_certificate.refused.unreadable",
  old_encryption: "aeat_certificate.refused.old_encryption",
  no_private_key: "aeat_certificate.refused.no_private_key",
  passphrase_wrong: "aeat_certificate.refused.passphrase_wrong",
  expired: "aeat_certificate.refused.expired",
  not_yet_valid: "aeat_certificate.refused.not_yet_valid",
  other_taxpayer: "aeat_certificate.refused.other_taxpayer",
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
  return { field: answer.field, message: refusalText(answer.reason, details) };
}

@customElement("dashboard-aeat-certificate-dialog")
export class AeatCertificateDialog extends LitElement {
  static override styles = [
    baseStyles,
    answerStyles,
    guideLinkStyles,
    detailListStyles,
    exportGuidesStyles,
    css`
      .form {
        display: grid;
        gap: var(--wt-space-4);
      }
      button.guide-link {
        font-weight: normal;
      }
      .form > wt-button {
        justify-self: start;
      }
      p,
      dl.details {
        margin: 0;
      }
      .answer:not(:has(p)) {
        position: absolute;
      }
      .note {
        color: var(--wt-color-text-muted);
      }
    `,
  ];

  @property({ attribute: false }) client!: AeatCertificateClient;
  /** The card's revision when the dialog opened; the server refuses the install if it moved. */
  @property({ attribute: false }) revision: string | null = null;
  @property({ attribute: false }) savedCard?: CertificateCardView;
  @property({ attribute: false }) permissionContinuation?: DashboardPermissionContinuation;
  @property({ attribute: false }) taxWindow!: TaxWindow;
  @property({ attribute: false }) resumedEdits?: Partial<TaxDetails>;
  @property({ attribute: false }) startDetails = false;
  @state() private step: "file" | "details" | "result" = "file";
  #opened?: Extract<CertificateRead, { outcome: "read" }>;
  #wrongCompany?: Required<
    Pick<Extract<CertificateRead, { outcome: "read" }>, "holder" | "validUntil">
  >;
  #beforeAdoption?: Partial<TaxDetails>;
  #edits: Partial<TaxDetails> = {};
  #answer?: CertificateCheck;
  #detailError?: { field: keyof TaxDetails; message: string };
  #operation?: AbortController;
  #pressedSave = false;

  #draft(): Draft {
    return { ...this.#fields.draft, ...this.taxWindow?.saved, ...this.#edits };
  }

  #reset() {
    this.#operation?.abort();
    this.#detailError = undefined;
    this.#opened = undefined;
    this.#wrongCompany = this.#beforeAdoption = undefined;
    this.#edits = {};
    this.#answer = undefined;
    this.step = this.startDetails ? "details" : "file";
    this.help = false;
    this.busy = false;
    this.#fields.clear();
  }

  #unsubscribeAccount?: () => void;
  readonly #fields = new CertificateFields();
  private readonly feedback = new FormFeedback(this);
  @state() private help = false;
  @state() private busy = false;
  @state() private refusal?: CertificateRefusal;
  #scope?: DraftScope<Draft>;
  #leave?: LeaveCoordinator;
  #unsubscribeLocale?: () => void;

  override connectedCallback(): void {
    super.connectedCallback();
    this.#unsubscribeLocale = subscribeLocale(() => this.requestUpdate());
    this.#reset();
    const { scope, coordinator } = draftScopeFor(this, {
      id: this,
      current: () => this.#draft(),
      snapshot: (value) => ({ ...value }),
      equal: same,
      restore: (value) => {
        const { file, passphrase, ...edits } = value;
        this.#fields.draft = { file, passphrase };
        this.#edits = edits;
        this.requestUpdate();
      },
    });
    this.#scope = scope;
    this.#leave = coordinator;
    scope.commit(this.#draft());
    if (this.resumedEdits) {
      this.#edits = { ...this.resumedEdits };
      scope.changed();
    }
    let generation = this.permissionContinuation?.snapshot().accountGeneration;
    this.#unsubscribeAccount = this.permissionContinuation?.subscribe((snapshot) => {
      if (snapshot.accountGeneration === generation) return;
      generation = snapshot.accountGeneration;
      this.#reset();
      this.busy = false;
      this.refusal = undefined;
      this.feedback.reset();
      this.#scope?.commit(this.#draft());
      this.requestUpdate();
    });
  }

  override disconnectedCallback(): void {
    this.#unsubscribeLocale?.();
    this.#unsubscribeAccount?.();
    this.#reset();
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    super.disconnectedCallback();
  }

  #bottom(): string {
    return this.refusal?.field === undefined ? (this.refusal?.message ?? "") : "";
  }

  #changed(field: CertificateField): void {
    if (field === "file") {
      this.#opened = undefined;
      this.#answer = undefined;
      this.#edits = this.#beforeAdoption ?? this.#edits;
      this.#beforeAdoption = undefined;
    }
    if (this.refusal?.field === field) this.refusal = undefined;
    this.#scope?.changed();
    this.requestUpdate();
  }

  protected override updated(changes: Map<PropertyKey, unknown>) {
    if (changes.get("step") === undefined && changes.get("help") === undefined) return;
    const rejected = this.#answer?.reason === "tax_id_unknown" ? "taxId" : this.#detailError?.field;
    const target =
      (rejected && this.shadowRoot!.querySelector<HTMLElement>(`wt-input[name=${rejected}]`)) ||
      this.shadowRoot!.querySelector<HTMLElement>(
        "wt-input[name=legalName], wt-file-input, [slot=cancel]",
      );
    void this.updateComplete.then(() => target?.focus());
  }

  async #selectPassword() {
    const field = await this.feedback.focus(this.shadowRoot!);
    if (field instanceof HTMLInputElement) field.select();
  }

  #back() {
    this.#wrongCompany = undefined;
    this.#operation?.abort();
    this.busy = false;
    this.refusal = undefined;
    this.feedback.reset();
    this.step = this.step === "result" ? "details" : "file";
  }

  async #save(window: TaxWindow, details: TaxDetails, signal: AbortSignal): Promise<void> {
    const body = await this.#fields.saveBody(details, window.saved, this.revision, signal);
    if (!body || signal.aborted) return;
    const refresh = () =>
      this.dispatchEvent(
        new CustomEvent("venue-identity-changed", { bubbles: true, composed: true }),
      );
    signal.addEventListener("abort", refresh, { once: true });
    try {
      if (body.certificate) {
        const { pfxBase64, passphrase } = body.certificate;
        await window.save(body, signal, async () => {
          const read = await this.client.readFile({ pfxBase64, passphrase }, signal);
          return read.outcome === "read" && read.installed;
        });
      } else await window.save(body, signal);
    } finally {
      signal.removeEventListener("abort", refresh);
    }
    if (signal.aborted) return;
    this.#scope?.commit(this.#draft());
    this.dispatchEvent(
      new CustomEvent("venue-identity-changed", {
        detail: { replaced: !!body.certificate },
        bubbles: true,
        composed: true,
      }),
    );
    this.shadowRoot!.querySelector("wt-modal")!.closeAfter("saved");
  }

  async #check(window: TaxWindow, details: TaxDetails, signal: AbortSignal): Promise<void> {
    this.step = "result";
    this.#answer = undefined;
    this.requestUpdate();
    const answer = await this.#fields.check(this.client, details, signal);
    if (!answer || signal.aborted) return;
    this.#answer = answer;
    this.requestUpdate();
    if (answer.reason === "tax_id_unknown") {
      this.step = "details";
      // In the same drawing: the tax ID cannot take the focus while it is disabled.
      this.busy = false;
    } else if (!certificateAnswer(answer, window.mode === "preparation"))
      this.refusal = { message: t("aeat_certificate.refused.check_failed") };
  }

  async #advance(window: TaxWindow, details?: TaxDetails) {
    if (this.busy) return;
    this.refusal = undefined;
    this.#detailError = undefined;
    if (!details) {
      this.feedback.press();
      if (this.#fields.failsOwnChecks) {
        void this.feedback.focus(this.shadowRoot!);
        return;
      }
    }
    if (details && !details.legalName) {
      this.#detailError = { field: "legalName", message: EMPTY_REQUIRED };
      this.requestUpdate();
      void this.feedback.focus(this.shadowRoot!);
      return;
    }
    let saving = details && this.#fields.canSave(details, window.saved, this.revision);
    const auth = this.permissionContinuation;
    const ask = (permission: string) =>
      signInInPlace(
        auth!,
        permission,
        saving
          ? "permission_sign_in.save"
          : details
            ? "permission_sign_in.certificate"
            : "permission_sign_in.read_certificate",
        {
          key: TAX_WINDOW,
          value: Object.keys(this.#edits).length
            ? { step: details && !this.#opened ? "details" : "file", edits: { ...this.#edits } }
            : "file",
          draft: this.#scope?.id,
        },
      );
    if (auth) {
      const { permissions } = auth.snapshot();
      if (
        (!saving || (this.#opened && !this.#opened.installed)) &&
        !permissions.includes("system.manage")
      ) {
        await ask("system.manage");
        return;
      }
      if (saving && !permissions.includes("venue.configure")) {
        await ask("venue.configure");
        return;
      }
    }
    const operation = (this.#operation = new AbortController());
    const { signal } = operation;
    this.#pressedSave = !!saving;
    this.busy = true;
    try {
      if (!details) {
        const read = await this.#fields.read(this.client, signal);
        if (!read || signal.aborted) return;
        if (read.outcome === "refused") {
          if (read.reason === "other_taxpayer" && read.holder && read.validUntil) {
            this.#wrongCompany = { holder: read.holder, validUntil: read.validUntil };
            this.step = "details";
          } else {
            this.refusal = refusalOf(read);
            if (read.field === "passphrase") void this.#selectPassword();
          }
        } else {
          this.#answer = undefined;
          this.#opened = read;
          this.step = "details";
        }
      } else if (saving) {
        try {
          await this.#save(window, details, signal);
        } catch (error) {
          if (signal.aborted || codeOf(error) !== "fiscal.certificate_not_validated") throw error;
          this.#fields.invalidate();
          // Nothing here needs AEAT's answer, so a check would not change the box's.
          if (this.#fields.canSave(details, window.saved, this.revision)) throw error;
          saving = false;
          await this.#check(window, details, signal);
          saving = true;
          // Sends nothing unless that check answered Valid for these details.
          await this.#save(window, details, signal);
        }
      } else await this.#check(window, details, signal);
    } catch (error) {
      if (signal.aborted) return;
      if (window.wasSignInCancelled?.(error)) {
        if (this.step === "result" && !saving) this.step = "details";
        return;
      }
      const permission = refusedPermission(error);
      if (auth && (permission === "system.manage" || permission === "venue.configure")) {
        if (this.step === "result" && !saving) this.step = "details";
        await ask(permission);
        return;
      }
      const code = codeOf(error);
      if (details) {
        this.#detailError = window.taxRefusal?.(error);
        if (this.#detailError) {
          this.step = "details";
          return;
        }
      }
      if (VAULT_MAY_HAVE_CHANGED.has(code)) {
        this.dispatchEvent(
          new CustomEvent("aeat-certificate-changed", { bubbles: true, composed: true }),
        );
      }
      if (code === "fiscal.certificate_not_validated") {
        this.#fields.invalidate();
        this.#answer = undefined;
      }
      this.refusal = {
        ...(code === "fiscal.certificate_too_large" ? { field: "file" as const } : {}),
        get message() {
          return [
            "connection.failed",
            "connection.timed_out",
            "server.internal",
            "fiscal.certificate_not_validated",
          ].includes(code)
            ? t("aeat_certificate.refused.check_failed")
            : codeMessage(code);
        },
      };
    } finally {
      if (!signal.aborted) this.busy = false;
    }
  }

  #taxStep(window: TaxWindow) {
    if (this.#wrongCompany)
      return html` ${certificateFacts(this.#wrongCompany, this.savedCard!.timeZone)}
        <wt-form-actions slot="footer" .error=${t("aeat_certificate.validate.other_taxpayer")}>
          <wt-button slot="cancel" variant="secondary" @click=${this.#back}
            >${t("aeat_certificate.dialog.back")}</wt-button
          >
        </wt-form-actions>`;
    const read = this.#opened;
    const initial = this.startDetails && !read;
    const installed = this.savedCard?.installed;
    const facts =
      read ??
      (installed
        ? {
            holder: installed.holder ?? {
              kind:
                installed.organisation !== null || installed.taxId !== null
                  ? ("company" as const)
                  : ("person" as const),
              legalName: installed.organisation,
              taxId: installed.taxId,
            },
            validUntil: installed.validUntil,
            nameDiffers: false,
          }
        : undefined);
    const until = facts && day(facts.validUntil, this.savedCard!.timeZone);
    const expired = initial && installed?.stage === "expired";
    const draft = facts
      ? certificateDetails(window.saved, this.#edits, facts)
      : { ...window.saved, ...this.#edits };
    const details = { ...draft, legalName: draft.legalName.trim() };
    const unchanged =
      (initial || read?.installed) &&
      details.taxId === window.saved.taxId &&
      details.legalName === window.saved.legalName;
    const valid = this.#fields.canSave(details, window.saved, this.revision);
    const result = this.step === "result";
    const checking = result && this.busy && !valid;
    const checkOnly = checking && !this.#pressedSave;
    const answer = this.#answer && certificateAnswer(this.#answer, window.mode === "preparation");
    const otherCompany =
      read?.holder.kind === "company" && read.holder.taxId && read.holder.taxId !== details.taxId;
    const label =
      valid || checking
        ? "aeat_certificate.dialog.save"
        : result
          ? "aeat_certificate.validate.again"
          : "aeat_certificate.validate.title";
    return html`<div class="form">
        ${
          result
            ? html`<dl class="details">
                ${detailRow(window.labels.name, details.legalName)}
                ${detailRow(t("aeat_certificate.tax_id"), details.taxId)}
              </dl>`
            : html` ${
                initial && this.savedCard?.filing
                  ? html`<wt-button
                      data-test="choose-certificate"
                      variant="secondary"
                      ?disabled=${this.busy}
                      @click=${() => {
                        if (
                          certificateAccess(
                            this.permissionContinuation,
                            this.revision,
                            this.#scope?.id,
                            { ...this.#edits },
                          )
                        )
                          this.step = "file";
                      }}
                      >${t(this.revision === null ? "aeat_certificate.install" : "aeat_certificate.replace")}</wt-button
                    >`
                  : null
              }
              ${detailFields({
                ...window,
                details: draft,
                until,
                expired,
                unknownCard: !this.savedCard,
                read: facts,
                busy: this.busy,
                refusal: this.#detailError,
                unknownId: this.#answer?.reason === "tax_id_unknown",
                change: (edit) => {
                  if (this.#detailError && this.#detailError.field in edit)
                    this.#detailError = undefined;
                  if (edit.taxId !== undefined) this.#answer = undefined;
                  if (edit.taxId !== undefined && edit.legalName !== undefined)
                    this.#beforeAdoption ??= { ...this.#edits };
                  else if (this.#beforeAdoption) Object.assign(this.#beforeAdoption, edit);
                  Object.assign(this.#edits, edit);
                  this.#scope?.changed();
                  this.requestUpdate();
                },
              })}`
        }
        ${answerView(result ? (answer ?? null) : null, checking)}
      </div>
      <wt-form-actions
        slot="footer"
        .error=${unchanged && read ? t("aeat_certificate.refused.same") : this.#bottom()}
      >
        ${
          initial && !result
            ? html`<wt-button
                slot="cancel"
                variant="secondary"
                @click=${() => void this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel")}
                >${t("aeat_certificate.dialog.cancel")}</wt-button
              >`
            : html`<wt-button slot="cancel" variant="secondary" @click=${this.#back}
                >${t("aeat_certificate.dialog.back")}</wt-button
              >`
        }
        ${
          otherCompany || (unchanged && read)
            ? null
            : html`<wt-button
                data-test="certificate-save"
                ?loading=${this.busy && !checkOnly}
                ?disabled=${checkOnly || unchanged}
                variant=${unchanged || checkOnly || (result && answer?.tone === "danger") ? "secondary" : "primary"}
                @click=${() => void this.#advance(window, details)}
                >${t(label)}</wt-button
              >`
        }
      </wt-form-actions>`;
  }

  get #canCancel() {
    return this.step === "file" || (this.startDetails && !this.#opened && this.step === "details");
  }

  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> => {
    if (this.busy && this.#canCancel) {
      this.#operation?.abort();
      this.busy = false;
    }
    if (!this.#scope || !this.#leave) return true;
    const outcome = await this.#leave.request({ scopes: [this.#scope.id], reason, proceed() {} });
    return this.isConnected && outcome === "proceeded";
  };

  override render(): TemplateResult {
    return html`<wt-modal
      size="compact"
      open
      heading=${this.help ? exportGuidesHeading() : t("aeat_certificate.dialog.title")}
      .dismissible=${!this.busy || this.#canCancel}
      .beforeClose=${this.#beforeClose}
      @keydown=${(event: KeyboardEvent) => {
        if (!this.help)
          submitOnEnter(event, this.shadowRoot!.querySelector("[data-test=certificate-save]"));
      }}
    >
      ${
        this.step !== "file"
          ? this.#taxStep(this.taxWindow)
          : this.help
            ? html`${exportGuidesView()}
                <wt-form-actions slot="footer">
                  <wt-button
                    slot="cancel"
                    variant="secondary"
                    @click=${() => {
                      this.help = false;
                    }}
                    >${t("aeat_certificate.dialog.back")}</wt-button
                  >
                </wt-form-actions>`
            : html`<div class="form">
                  ${this.#fields.render({
                    timeZone: this.savedCard?.timeZone,
                    busy: this.busy,
                    pressed: this.feedback.attempted,
                    refusal: this.refusal,
                    changed: (field) => this.#changed(field),
                  })}
                  <button
                    type="button"
                    class="guide-link"
                    ?disabled=${this.busy}
                    @click=${() => {
                      this.help = true;
                    }}
                  >
                    <wt-icon name="help" aria-hidden="true"></wt-icon>${exportGuidesHeading()}
                  </button>
                </div>
                <wt-form-actions slot="footer" .error=${this.#bottom()}>
                  <wt-button
                    slot="cancel"
                    variant="secondary"
                    data-test="certificate-cancel"
                    @click=${() => {
                      if (!this.startDetails)
                        return void this.shadowRoot!.querySelector("wt-modal")!.requestClose(
                          "cancel",
                        );
                      this.#back();
                      this.#fields.clear();
                      this.#changed("file");
                      this.step = "details";
                    }}
                    >${t(this.startDetails ? "aeat_certificate.dialog.back" : "aeat_certificate.dialog.cancel")}</wt-button
                  >
                  <wt-button
                    data-test="certificate-save"
                    variant="primary"
                    ?loading=${this.busy}
                    ?disabled=${
                      this.busy || (this.feedback.attempted && this.#fields.failsOwnChecks)
                    }
                    @click=${() => void this.#advance(this.taxWindow)}
                    >${this.taxWindow.labels.continue}</wt-button
                  >
                </wt-form-actions>`
      }
    </wt-modal>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-aeat-certificate-dialog": AeatCertificateDialog;
  }
}
