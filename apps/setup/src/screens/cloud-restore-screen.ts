import { LitElement, type PropertyValues, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import {
  FormFeedback,
  type MasterKeyChangeDetail,
  baseStyles,
  pageTitleStyles,
  bottomMessage,
  tickListRows,
  tickListStyles,
  focusFirstInvalid,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-master-key-input.js";
import { MAX_PACK_PDF } from "@waitron/recovery-pack/src/pack-file.js";
import { loadRecoveryPackReader } from "@waitron/recovery-pack/src/load-pack-reader.js";
import { masterKeyFieldWords, refusedKeyName } from "../i18n/master-key-words.js";
import type { ApiError } from "../api/client.js";
import { SetupApi } from "../api/client.js";
import type { RecoveryEntryField } from "./recovery-allocation.js";
import { SetupRecoveryCopy } from "./recovery-copy.js";
import type { CloudRecoveryView } from "../api/client.js";
import { dispatchSetupGoto, type CloudRestoreActionDetail } from "../events.js";
import { errorStyles, fieldStyles } from "../form-styles.js";
import { invalidFieldsMessage, localTime, t } from "../i18n/t.js";
import { LocaleChangeController } from "../i18n/locale-controller.js";
import {
  OldBoxLine,
  oldBoxQuestion,
  oldBoxSentence,
  oldBoxStyles,
  revealOldBoxTick,
} from "./old-box-question.js";

export type CloudField = "oldBoxGone" | "masterKey" | RecoveryEntryField;

export interface CloudRestoreConfirmation {
  approvalBinding: string | undefined;
  acknowledged: boolean;
  oldBoxGone: boolean;
  masterKey?: string;
}

@customElement("setup-cloud-restore-screen")
export class SetupCloudRestoreScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    fieldStyles,
    errorStyles,
    tickListStyles,
    oldBoxStyles,
    css`
      :host {
        display: block;
      }
      .code {
        font-size: var(--wt-font-size-xl);
        letter-spacing: var(--wt-space-1);
        font-weight: var(--wt-font-weight-bold);
      }
      .warning {
        border-inline-start: var(--wt-space-1) solid var(--wt-color-border);
        padding: var(--wt-space-2) var(--wt-space-4);
      }
      fieldset {
        display: grid;
        gap: var(--wt-space-2);
        margin-block: var(--wt-space-4);
        border: 1px solid var(--wt-color-border);
      }
    `,
  ];
  @property({ attribute: false }) api: SetupApi = new SetupApi();
  @property({ attribute: false }) boxAddress?: string;
  @property({ attribute: false }) view?: CloudRecoveryView;
  @property({ attribute: false }) retryConfirmation?: CloudRestoreConfirmation;
  @property() errorMessage?: string;
  /** A new value means a new refusal: it shows `errorMessage` again after the person pressed it away. A language change rewords `errorMessage` without changing this. */
  @property({ attribute: false }) refusal?: unknown;
  /** The field `errorMessage` is about. */
  @property() invalidField?: CloudField;
  @property({ type: Boolean }) busy = false;
  /** Set by the shell from `restore.stream_source_live`: when the old server last wrote to its bucket. */
  @property() liveSince?: string;
  /** Whether the old server is still writing could not be checked (`restore.stream_source_unchecked`, or `restore.stream_source_live` without a time). */
  @property({ type: Boolean }) liveUnknown = false;
  @state() private acknowledged = false;
  @state() private masterKey = "";
  @state() private previewKeyRefusal?: ApiError;
  #syncKeyField = false;
  @state() private oldBoxGone = false;
  /** As `setup-recovery-copy` last announced. */
  @state() private reviewNeeded = false;
  @state() private recoveryInvalid = false;
  @state() private recoveryInvalidCount = 0;
  @state() private reviewing = false;
  @state() private reviewed = false;
  private readonly feedback = new FormFeedback(this);
  readonly #oldBoxLine = new OldBoxLine();
  #approvalBinding?: string;
  #returnChoiceFocus = false;

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  #currentApprovalBinding(): string | undefined {
    return this.view?.state === "approved" && this.view.point
      ? JSON.stringify([this.view.requestId, this.view.point])
      : undefined;
  }

  readConfirmation(): CloudRestoreConfirmation {
    return {
      approvalBinding: this.#approvalBinding,
      acknowledged: this.acknowledged,
      oldBoxGone: this.oldBoxGone,
      masterKey: this.masterKey,
    };
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("refusal")) this.feedback.newRefusal("refusal");
    if (changed.has("invalidField")) this.feedback.newRefusal("field");
    const binding = this.#currentApprovalBinding();
    if (binding !== this.#approvalBinding) {
      const confirmation =
        changed.has("retryConfirmation") &&
        binding !== undefined &&
        this.retryConfirmation?.approvalBinding === binding
          ? this.retryConfirmation
          : undefined;
      this.masterKey = confirmation?.masterKey ?? "";
      this.previewKeyRefusal = undefined;
      this.#syncKeyField = true;
      this.acknowledged = confirmation?.acknowledged ?? false;
      this.oldBoxGone = confirmation?.oldBoxGone ?? false;
      this.reviewing = false;
      this.reviewed = false;
      this.feedback.reset();
      this.#approvalBinding = binding;
    }
    this.#oldBoxLine.sync(
      this.#asksOldBoxNow,
      (changed.has("refusal") || changed.has("errorMessage")) && this.errorMessage !== undefined,
    );
  }

  override updated(changed: PropertyValues<this>): void {
    this.#oldBoxLine.focus(this.shadowRoot!);
    if (this.#syncKeyField) {
      this.#syncKeyField = false;
      this.shadowRoot!.querySelector("wt-master-key-input")?.fill(this.masterKey);
    }
    if (changed.has("busy") && !this.busy && this.#returnChoiceFocus) {
      this.#returnChoiceFocus = false;
      const root = this.shadowRoot!;
      // Chromium 160 leaves focus on a just-disabled control for a frame or two before <body>.
      if (document.activeElement === document.body || root.activeElement?.matches(":disabled")) {
        (
          root.querySelector<HTMLElement>("[name=backup-copy]:enabled:checked") ??
          root.querySelector<HTMLElement>("[name=backup-copy]:enabled") ??
          root.querySelector<HTMLElement>("[data-test=open-cloud]")
        )?.focus();
      }
    }
    if (changed.has("invalidField") && this.#refusalUnder(this.#shownRefusal) !== undefined) {
      void focusFirstInvalid(this.shadowRoot!);
    }
  }

  /** The server's refusal, unless the owner has dismissed it. */
  get #shownRefusal(): string | undefined {
    return this.feedback.shows("refusal") && this.feedback.shows("field")
      ? this.errorMessage
      : undefined;
  }

  /** The field showing `refusal`, if any. */
  #refusalUnder(refusal: string | undefined): CloudField | undefined {
    return refusal === undefined || !this.#shows(this.invalidField) ? undefined : this.invalidField;
  }

  /** Whether `field` is on the screen. */
  #shows(field: CloudField | undefined): boolean {
    return (
      field !== undefined &&
      this.view?.state === "approved" &&
      Boolean(this.view.point) &&
      (field !== "oldBoxGone" || this.#askingOldBox)
    );
  }

  get #askingOldBox(): boolean {
    return this.liveSince !== undefined || this.liveUnknown;
  }

  /** The question is on the screen: it is drawn only beside an approved snapshot. */
  get #asksOldBoxNow(): boolean {
    return this.view?.state === "approved" && Boolean(this.view.point) && this.#askingOldBox;
  }

  get #oldBoxUnanswered(): boolean {
    return this.#askingOldBox && !this.oldBoxGone;
  }

  get #oldBoxMarked(): boolean {
    return this.feedback.attempted && this.#oldBoxLine.pressed && this.#oldBoxUnanswered;
  }

  #incomplete(oldBoxCounts = true): boolean {
    return (
      !this.acknowledged ||
      this.masterKey === "" ||
      this.recoveryInvalid ||
      (oldBoxCounts && this.#oldBoxUnanswered)
    );
  }

  #action(action: "start" | "status" | "start-again" | "restore"): void {
    if (this.busy || this.reviewing) return;
    if (action === "restore") {
      if (
        this.view?.state !== "approved" ||
        !this.view.point ||
        this.#currentApprovalBinding() !== this.#approvalBinding
      )
        return;
      this.feedback.press();
      this.#oldBoxLine.press();
      if (this.#incomplete()) {
        this.feedback.dismiss("refusal");
        void this.feedback.focus(this.shadowRoot!).then(() => revealOldBoxTick(this.shadowRoot!));
        return;
      }
    }
    const detail: CloudRestoreActionDetail | undefined =
      action === "restore" ? this.#restoreDetail() : { action };
    if (!detail) return;
    this.#dispatchAction(detail);
  }

  #dispatchAction(detail: CloudRestoreActionDetail): void {
    this.feedback.dismiss("refusal");
    this.dispatchEvent(
      new CustomEvent("cloud-restore-action", { detail, bubbles: true, composed: true }),
    );
  }

  #restoreDetail(): CloudRestoreActionDetail | undefined {
    const credentials = this.shadowRoot!.querySelector<SetupRecoveryCopy>(
      "setup-recovery-copy",
    )?.readCredentials({
      cloudPointId: this.view?.point?.id,
      masterKey: this.masterKey,
      selectionId: this.#currentApprovalBinding(),
    });
    return credentials
      ? {
          action: "restore",
          ...credentials,
          pointId: this.view!.point!.id,
          masterKey: this.masterKey,
          oldBoxGone: this.#askingOldBox && this.oldBoxGone,
        }
      : undefined;
  }

  override render() {
    const approved = this.view?.state === "approved" && this.view.point;
    const choices = this.view?.state === "approved" ? this.view.points : undefined;
    const notice = this.view?.selectionNotice;
    const selectionLocked = this.busy || this.reviewing || this.reviewed || notice === "fixed";
    const acknowledgeInvalid = this.feedback.attempted && !this.acknowledged;
    const fieldsInvalid =
      Boolean(approved) && this.feedback.attempted && this.#incomplete(this.#oldBoxLine.pressed);
    const shownRefusal = this.#shownRefusal;
    const refused = this.#refusalUnder(shownRefusal);
    const previewKeyName = refusedKeyName(this.previewKeyRefusal);
    const keyError =
      refused === "masterKey"
        ? shownRefusal
        : this.previewKeyRefusal !== undefined
          ? previewKeyName === undefined
            ? t("restore.check.master_key")
            : masterKeyFieldWords().wrongKey(previewKeyName)
          : this.feedback.attempted && this.masterKey === ""
            ? t("restore.master_key_missing")
            : undefined;
    const bottom = this.#oldBoxLine.line(
      oldBoxSentence({ liveSince: this.liveSince, liveUnknown: this.liveUnknown }),
      bottomMessage(
        this.#shows(this.invalidField)
          ? null
          : (shownRefusal ?? (notice ? t(`cloud_restore.selection.${notice}`) : null)),
        approved
          ? invalidFieldsMessage(
              [
                keyError,
                acknowledgeInvalid,
                refused === "oldBoxGone" || this.#oldBoxMarked,
                refused !== undefined && refused !== "masterKey" && refused !== "oldBoxGone",
              ].filter(Boolean).length + this.recoveryInvalidCount,
            )
          : "",
        approved && this.reviewNeeded ? t("restore.review_first") : null,
      ),
    );
    return html`
      <h1>${t("cloud_restore.heading")}</h1>
      <p>${t("cloud_restore.intro")}</p>
      <p>${t("restore.replace_warning")}</p>
      ${
        !this.view
          ? html`
              <wt-button
                variant="primary"
                data-test="start"
                ?disabled=${this.busy}
                @click=${() => this.#action("start")}
                >${t("cloud_restore.start")}</wt-button
              >
            `
          : this.view.state === "expired"
            ? html`
                <p>${t("cloud_restore.expired")}</p>
                <wt-button
                  variant="primary"
                  data-test="start-again"
                  ?disabled=${this.busy}
                  @click=${() => this.#action("start-again")}
                  >${t("cloud_restore.start_again")}</wt-button
                >
              `
            : html`
                <p>${t("cloud_restore.enter_code")}</p>
                <p class="code" data-test="code">${this.view.code}</p>
                <p>
                  ${t("cloud_restore.expires")}
                  <time datetime=${this.view.expiresAt}
                    >${localTime(this.view.expiresAt) ?? this.view.expiresAt}</time
                  >
                </p>
                <p>
                  <a
                    data-test="open-cloud"
                    href=${this.view.openCloudUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    >${t("cloud_restore.open_cloud")}</a
                  >
                </p>
                <wt-button
                  data-test="check"
                  ?disabled=${this.busy || this.reviewing}
                  @click=${() => this.#action("status")}
                  >${t("cloud_restore.check")}</wt-button
                >
                ${
                  choices?.length
                    ? html`<fieldset ?disabled=${selectionLocked} aria-describedby="review-choice">
                          <legend>${t("cloud_restore.choose_copy")}</legend>
                          ${choices.map(
                            (point) =>
                              html`<label>
                                <input
                                  type="radio"
                                  name="backup-copy"
                                  .value=${point.id}
                                  .checked=${live(!!approved && point.id === approved.id)}
                                  @change=${(event: Event) => {
                                    if (selectionLocked) return;
                                    this.#returnChoiceFocus =
                                      this.shadowRoot!.activeElement === event.currentTarget;
                                    this.#dispatchAction({ action: "select", pointId: point.id });
                                  }}
                                />
                                <time datetime=${point.capturedAt}
                                  >${localTime(point.capturedAt) ?? point.capturedAt}</time
                                >
                              </label>`,
                          )}
                        </fieldset>
                        <p id="review-choice">${t("cloud_restore.review_fixes_choice")}</p>`
                    : choices
                      ? html`<p>${t("cloud_restore.no_checked_copies")}</p>`
                      : nothing
                }
                ${
                  approved
                    ? html`
                        ${
                          choices?.some(({ id }) => id === approved.id)
                            ? nothing
                            : html`<p>
                                <time datetime=${approved.capturedAt}
                                  >${localTime(approved.capturedAt) ?? approved.capturedAt}</time
                                >
                              </p>`
                        }
                        <wt-master-key-input
                          class="field"
                          data-test="master-key"
                          required
                          .draftParent=${this}
                          .copy=${masterKeyFieldWords()}
                          .readPack=${loadRecoveryPackReader}
                          .maxPdfBytes=${MAX_PACK_PDF}
                          .attempted=${this.feedback.attempted}
                          .error=${keyError ?? ""}
                          @wt-change=${(event: CustomEvent<MasterKeyChangeDetail>) => {
                            event.stopPropagation();
                            this.masterKey = event.detail.masterKey ?? "";
                            this.previewKeyRefusal = undefined;
                            if (this.invalidField === "masterKey") this.feedback.dismiss("field");
                          }}
                        ></wt-master-key-input>
                        <setup-recovery-copy
                          .errorMessage=${shownRefusal}
                          .refusedField=${this.invalidField}
                          @recovery-field-edited=${(
                            event: CustomEvent<{ field: RecoveryEntryField }>,
                          ) => {
                            event.stopPropagation();
                            if (event.detail.field === this.invalidField)
                              this.feedback.dismiss("field");
                          }}
                          @recovery-invalid=${(
                            event: CustomEvent<{ invalid: boolean; invalidCount?: number }>,
                          ) => {
                            event.stopPropagation();
                            this.recoveryInvalid = event.detail.invalid;
                            this.recoveryInvalidCount = event.detail.invalidCount ?? 0;
                          }}
                          @recovery-review-needed=${(event: CustomEvent<{ needed: boolean }>) => {
                            event.stopPropagation();
                            this.reviewNeeded = event.detail.needed;
                          }}
                          @recovery-preview=${(
                            event: CustomEvent<{ preview?: unknown; reviewing: boolean }>,
                          ) => {
                            this.reviewing = event.detail.reviewing;
                            if (event.detail.preview !== undefined) this.reviewed = true;
                          }}
                          .api=${this.api}
                          .boxAddress=${this.boxAddress}
                          .cloudPointId=${approved.id}
                          .masterKey=${this.masterKey}
                          @preview-refusal=${(
                            event: CustomEvent<{ field?: string; cause?: ApiError }>,
                          ) => {
                            event.stopPropagation();
                            this.previewKeyRefusal =
                              event.detail.field === "masterKey" ? event.detail.cause : undefined;
                          }}
                          .selectionId=${this.#currentApprovalBinding()}
                          .reviewDisabled=${this.busy}
                        ></setup-recovery-copy>
                        <p class="warning">${t("cloud_restore.later_changes")}</p>
                        <fieldset class="tick-list tick-list-full-size">
                          <legend>${t("cloud_restore.acknowledge")}</legend>
                          ${tickListRows({
                            name: "no-running-server",
                            inputIdPrefix: "",
                            rows: [
                              {
                                id: "acknowledge",
                                label: t("cloud_restore.acknowledge"),
                                required: true,
                                error: acknowledgeInvalid
                                  ? t("cloud_restore.acknowledge_missing")
                                  : undefined,
                              },
                            ],
                            getSelected: () => new Set(this.acknowledged ? ["acknowledge"] : []),
                            change: (selected) => {
                              this.acknowledged = selected.has("acknowledge");
                            },
                          })}
                        </fieldset>
                        ${oldBoxQuestion({
                          liveSince: this.liveSince,
                          liveUnknown: this.liveUnknown,
                          checked: this.oldBoxGone,
                          invalid: this.#oldBoxMarked,
                          refusal: refused === "oldBoxGone" ? this.errorMessage : undefined,
                          onChange: (checked) => {
                            this.oldBoxGone = checked;
                            if (this.invalidField === "oldBoxGone") this.feedback.dismiss("field");
                          },
                        })}
                      `
                    : nothing
                }
              `
      }
      <wt-form-actions .error=${bottom}
        ><wt-button slot="cancel" variant="ghost" @click=${() => dispatchSetupGoto(this, "restore")}
          >${t("cloud_restore.back")}</wt-button
        >${
          approved
            ? html`<wt-button
                variant="primary"
                data-test="restore"
                ?disabled=${this.busy || this.reviewing || fieldsInvalid || this.reviewNeeded}
                @click=${() => this.#action("restore")}
                >${t("cloud_restore.restore")}</wt-button
              >`
            : nothing
        }</wt-form-actions
      >
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "setup-cloud-restore-screen": SetupCloudRestoreScreen;
  }
}
