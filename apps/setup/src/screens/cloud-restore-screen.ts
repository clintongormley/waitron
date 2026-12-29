import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import { insideCardStyles, loadingRead, readStyles, failedRead } from "../widgets/read-state.js";
import { LitElement, type PropertyValues, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import {
  TickingClock,
  visuallyHiddenStyles,
  EMPTY_REQUIRED,
  FormFeedback,
  type MasterKeyChangeDetail,
  baseStyles,
  pageTitleStyles,
  bottomMessage,
  focusFirstInvalid,
  formMessage,
  formMessageStyles,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-spinner.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-master-key-input.js";
import { MAX_PACK_PDF } from "@waitron/recovery-pack/src/pack-file.js";
import { loadRecoveryPackReader } from "@waitron/recovery-pack/src/load-pack-reader.js";
import { masterKeyFieldWords, refusedKeyName } from "../i18n/master-key-words.js";
import type { ApiError } from "../api/client.js";
import { SetupApi } from "../api/client.js";
import "./recovery-copy.js";
import type { RestoreCheckBackDetail, RestoreCheckConfirmedDetail } from "./restore-check.js";
import { RestoreReturn } from "./restore-return.js";
import type { CloudRecoveryView, RecoveryBackupPreview } from "../api/client.js";
import { dispatchSetupGoto, type CloudRestoreActionDetail } from "../events.js";
import { backupLimit, moreBackups } from "../widgets/drive-backups.js";
import { backupChoiceStyles, fieldStyles } from "../form-styles.js";
import { localTime, t } from "../i18n/t.js";
import { LocaleChangeController } from "../i18n/locale-controller.js";

export type CloudField = "oldBoxGone" | "masterKey" | "recoveryOperation";

/** What a send leaves with the shell, taken back only for the same approved request and copy. */
export interface CloudRestoreConfirmation {
  retryFor?: string;
  approvalBinding: string | undefined;
  masterKey: string;
  /** The backup the person confirmed on the check page. */
  sourceId: string | undefined;
}

export interface CloudRestoreRetry extends CloudRestoreConfirmation {
  /** The refusal is one the check page answers, so the copy is reviewed again by itself. */
  reviewAgain: boolean;
}

@customElement("setup-cloud-restore-screen")
export class SetupCloudRestoreScreen extends LitElement {
  static override styles = [
    readStyles,
    insideCardStyles,
    baseStyles,
    pageTitleStyles,
    fieldStyles,
    formMessageStyles,
    backupChoiceStyles,
    css`
      :host {
        display: block;
      }
      :host > wt-button + wt-form-actions {
        margin-block-start: var(--wt-space-4);
      }
      .code {
        font-size: var(--wt-font-size-xl);
        letter-spacing: var(--wt-space-1);
        font-weight: var(--wt-font-weight-bold);
      }
      fieldset {
        margin-block: var(--wt-space-4);
      }
      .backup-choices ul:last-child {
        margin-block-end: 0;
      }
      .month-announcement {
        ${visuallyHiddenStyles}
      }
      .where {
        grid-column: 2;
        color: var(--wt-color-text-muted);
      }
      .month-refusal {
        --wt-form-message-margin: 0;
        padding: 0 var(--wt-space-3) var(--wt-space-2);
        padding-inline-start: calc(var(--wt-space-3) * 0.75);
      }
      a {
        display: inline-flex;
        align-items: center;
        min-height: var(--wt-tap-min);
        color: var(--wt-color-primary-text);
      }
    `,
  ];
  @property({ attribute: false }) api: SetupApi = new SetupApi();
  @property({ attribute: false }) boxAddress?: string;
  @property({ attribute: false }) view?: CloudRecoveryView;
  @property({ attribute: false }) retryConfirmation?: CloudRestoreRetry;
  @property({ type: Boolean }) unreachable = false;
  get #loadingCopies() {
    return this.busy && !!this.retryRead && !this.view?.points?.length && !this.view?.point;
  }
  readonly #loading = loadingRead(this, () => this.#loadingCopies);
  @property({ attribute: false }) retryRead?: () => Promise<void>;
  @property() errorMessage?: string;
  /** A new value means a new refusal: it shows `errorMessage` again after the person pressed it away. A language change rewords `errorMessage` without changing this. */
  @property({ attribute: false }) refusal?: unknown;
  /** The field `errorMessage` is about. */
  @property() invalidField?: CloudField;
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) mainFor?: string | null;
  /** When the old box last wrote to its backup location, from the send's refusal. */
  @property() liveSince?: string;
  /** Whether the old box still writes could not be checked at the send. */
  @property({ type: Boolean }) liveUnknown = false;
  /** The send was refused because the replacement box was not confirmed off. */
  @property({ type: Boolean }) successorRefused = false;
  @property({ attribute: false }) refreshMonths?: (view: CloudRecoveryView) => Promise<void>;
  #passed = new Set<string>();
  #failed(point: { id: string; status?: string }) {
    return point.status === "failed" || point.status === "damaged";
  }
  #result(point: { id: string; status?: string }) {
    if (point.status === "checking") return t("handover.emergency.step_check");
    if (point.status === "failed") return t("handover.emergency.copy_unchecked");
    if (point.status === "damaged") return t("shell.cloud.unopenable");
    return this.#passed.has(point.id) ? t("cloud_restore.checked") : "";
  }
  readonly #monthPoll = new TickingClock(this, 5000, undefined, { startOnConnect: false });
  get #choices() {
    const view = this.view;
    if (view?.state !== "approved" || !view.monthsToCheck?.length) return view?.points;
    return [
      ...(view.points ?? []),
      ...view.monthsToCheck.map((month) => ({ ...month, kind: "monthly" as const })),
    ].sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt));
  }
  #limit = backupLimit(-1);
  @state() private masterKey = "";
  @state() private previewKeyRefusal?: ApiError;
  private readonly feedback = new FormFeedback(this);
  readonly #return = new RestoreReturn(this, {
    masterKey: () => this.masterKey,
    review: (copy) => void copy.review(),
    focusBack: () => {
      const choosing = this.#choosingAnother;
      this.#choosingAnother = false;
      return choosing ? this.#chosenCopy : null;
    },
  });
  #syncKeyField = false;
  #approvalBinding?: string;
  /** The backup the refused send named, for the approval on screen. */
  #refusedSourceId?: string;
  #returnChoiceFocus = false;
  #reviewChoice?: { requestId: string; id: string };
  /** Choose another backup is on its way back to the list; cleared once the focus has moved. */
  #choosingAnother = false;

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  /** The chosen copy in the list, unless the list is locked. */
  get #chosenCopy(): HTMLElement | null {
    return this.shadowRoot!.querySelector("[name=backup-copy]:enabled:checked");
  }

  #currentApprovalBinding(): string | undefined {
    return this.view?.state === "approved" && this.view.point
      ? JSON.stringify([this.view.requestId, { ...this.view.point, kind: undefined }])
      : undefined;
  }

  readConfirmation(): CloudRestoreConfirmation {
    return {
      approvalBinding: this.#approvalBinding,
      masterKey: this.masterKey,
      sourceId: this.#return.preview?.sourceId,
      retryFor: this.#return.preview?.successorNodeId ?? undefined,
    };
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("refusal")) this.feedback.newRefusal("refusal");
    if (changed.has("invalidField")) this.feedback.newRefusal("field");
    if (changed.has("view")) {
      const last = changed.get("view");
      if (last?.requestId !== this.view?.requestId) this.#passed.clear();
      else
        for (const m of last?.monthsToCheck ?? []) {
          if (m.status === "checking" && this.view?.points?.some((p) => p.id === m.id))
            this.#passed.add(m.id);
        }
      let selected = -1;
      this.#choices?.forEach((p, index) => {
        if (p.id === this.view?.point?.id || ("status" in p && p.status !== "unchecked"))
          selected = index;
      });
      this.#limit = backupLimit(
        selected,
        changed.get("view")?.requestId === this.view?.requestId ? this.#limit : undefined,
      );
    }
    const binding = this.#currentApprovalBinding();
    if (binding !== this.#approvalBinding) {
      const confirmation =
        changed.has("retryConfirmation") &&
        binding !== undefined &&
        this.retryConfirmation?.approvalBinding === binding
          ? this.retryConfirmation
          : undefined;
      const next = this.#reviewChoice;
      const switching =
        next !== undefined &&
        next.requestId === this.view?.requestId &&
        next.id === this.view.point?.id &&
        !this.view.selectionNotice;
      if (!switching) this.masterKey = confirmation?.masterKey ?? "";
      this.previewKeyRefusal = undefined;
      this.#syncKeyField = true;
      this.#refusedSourceId = confirmation?.sourceId;
      this.#return.arrive(switching || !!confirmation?.reviewAgain);
      this.feedback.reset();
      this.#approvalBinding = binding;
    }
    if (changed.has("view") || (changed.has("busy") && !this.busy)) this.#reviewChoice = undefined;
  }

  override updated(changed: PropertyValues<this>): void {
    const view = this.view;
    if (
      view?.state === "approved" &&
      view.selectionNotice !== "fixed" &&
      view.monthsToCheck?.some((m) => m.status === "checking") &&
      !this.busy &&
      !this.#return.reviewing &&
      !this.#return.preview
    ) {
      const refresh = async () => {
        await this.refreshMonths?.(view);
        if (this.view === view && this.isConnected) this.requestUpdate();
      };
      if (!changed.has("view") || changed.get("view"))
        this.#monthPoll.schedule(() => void refresh());
      else void refresh();
    } else this.#monthPoll.stop();
    if (this.#syncKeyField) {
      this.#syncKeyField = false;
      this.shadowRoot!.querySelector("wt-master-key-input")?.fill(this.masterKey);
    }
    if (changed.has("busy") && !this.busy && this.#returnChoiceFocus) {
      this.#returnChoiceFocus = false;
      const root = this.shadowRoot!;
      // Chromium 160 leaves focus on a just-disabled control for a frame or two before <body>.
      if (document.activeElement === document.body || root.activeElement?.matches(":disabled")) {
        if (this.#return.returned) {
          const review = root.querySelector<LitElement>("[data-test=review]");
          void review?.updateComplete.then(() => {
            if (document.activeElement === document.body) review.focus();
          });
        } else
          (
            this.#chosenCopy ??
            root.querySelector<HTMLElement>("[name=backup-copy]:enabled") ??
            root.querySelector<HTMLElement>("[data-test=open-cloud]")
          )?.focus();
      }
    }
    if (changed.has("invalidField") && this.#keyRefusal !== undefined) {
      void focusFirstInvalid(this.shadowRoot!);
    }
  }

  /** The server's refusal, unless the owner has dismissed it. */
  get #shownRefusal(): string | undefined {
    return this.feedback.shows("refusal") && this.feedback.shows("field")
      ? this.errorMessage
      : undefined;
  }

  get #approved(): boolean {
    return this.view?.state === "approved" && Boolean(this.view.point);
  }

  /** The server's refusal of the master key, the one field of this page it can name. */
  get #keyRefusal(): string | undefined {
    return this.#approved && this.invalidField === "masterKey" ? this.#shownRefusal : undefined;
  }

  #action(action: "start" | "status" | "start-again"): void {
    if (this.busy || this.#return.reviewing) return;
    this.#dispatchAction({ action });
  }

  #dispatchAction(detail: CloudRestoreActionDetail): void {
    this.feedback.dismiss("refusal");
    this.dispatchEvent(
      new CustomEvent("cloud-restore-action", { detail, bubbles: true, composed: true }),
    );
  }

  #review(): void {
    if (this.busy || this.#return.reviewing) return;
    this.feedback.press("refusal");
    if (this.masterKey === "") {
      void this.feedback.focus(this.shadowRoot!);
      return;
    }
    void this.#return.copy?.review();
  }

  #confirmed({ credentials, oldBoxGone, answeredAt }: RestoreCheckConfirmedDetail): void {
    const point = this.view?.point;
    if (
      this.busy ||
      point === undefined ||
      this.#currentApprovalBinding() !== this.#approvalBinding
    )
      return;
    this.#dispatchAction({
      action: "restore",
      answeredAt,
      ...credentials,
      pointId: point.id,
      masterKey: this.masterKey,
      oldBoxGone,
    });
  }

  override render(): TemplateResult {
    return html`${this.#return.preview === undefined ? this.#pageBefore() : nothing}
    ${this.#approved ? this.#copy() : nothing}`;
  }

  #copy(): TemplateResult {
    const view = this.view!;
    const point = view.point!;
    const first = view.points?.[0];
    const newer =
      view.selectionNotice !== "fixed" &&
      first?.kind === "continuous" &&
      Date.parse(first.capturedAt) > Date.parse(point.capturedAt)
        ? first
        : undefined;
    return html`<setup-recovery-copy
      .kept=${this.#return.returned && this.#refusedSourceId !== undefined}
      .errorMessage=${this.#return.returned ? this.errorMessage : undefined}
      .refusal=${this.refusal}
      .mainFor=${this.mainFor}
      .retryFor=${this.retryConfirmation?.retryFor}
      .liveSince=${this.liveSince}
      .liveUnknown=${this.liveUnknown}
      .successorRefused=${this.successorRefused}
      .refusedSourceId=${this.#refusedSourceId}
      .api=${this.api}
      .boxAddress=${this.boxAddress}
      .cloudPointId=${point.id}
      .newerCloudCopyAt=${newer?.capturedAt}
      @use-live-backup=${(event: Event) => {
        event.stopPropagation();
        if (!newer || this.busy) return;
        this.#returnChoiceFocus = true;
        this.#reviewChoice = { requestId: view.requestId, id: newer.id };
        this.#return.copy?.back();
        this.#dispatchAction({ action: "select", pointId: newer.id });
      }}
      .masterKey=${this.masterKey}
      .selectionId=${this.#currentApprovalBinding()}
      .reviewDisabled=${this.busy}
      @recovery-preview=${(
        event: CustomEvent<{ preview?: RecoveryBackupPreview; reviewing: boolean }>,
      ) => this.#return.announced(event)}
      @restore-check-back=${(event: CustomEvent<RestoreCheckBackDetail>) => {
        this.#choosingAnother = event.detail.chooseAnother;
      }}
      @restore-check-confirmed=${(event: CustomEvent<RestoreCheckConfirmedDetail>) => {
        event.stopPropagation();
        this.#confirmed(event.detail);
      }}
      @preview-refusal=${(event: CustomEvent<{ field?: string; cause?: ApiError }>) => {
        event.stopPropagation();
        this.previewKeyRefusal =
          event.detail.field === "masterKey" ? event.detail.cause : undefined;
        this.requestUpdate();
      }}
    ></setup-recovery-copy>`;
  }

  #pageBefore(): TemplateResult {
    const approved = this.view?.state === "approved" && this.view.point;
    const choices = this.view?.state === "approved" ? this.#choices : undefined;
    const visible = choices?.slice(0, this.#limit);
    const notice = this.view?.selectionNotice;
    const selectionLocked = this.busy || this.#return.reviewing || notice === "fixed";
    const keyRefusal = this.#keyRefusal;
    const keyMissing = Boolean(approved) && this.feedback.attempted && this.masterKey === "";
    const previewKeyName = refusedKeyName(this.previewKeyRefusal, Boolean(this.masterKey));
    const keyError =
      keyRefusal ??
      (this.previewKeyRefusal !== undefined
        ? previewKeyName === undefined
          ? t("restore.check.master_key")
          : masterKeyFieldWords().wrongKey(previewKeyName)
        : keyMissing
          ? EMPTY_REQUIRED
          : undefined);
    const refusal =
      keyRefusal === undefined
        ? (this.#shownRefusal ?? (notice ? t(`cloud_restore.selection.${notice}`) : null))
        : null;
    const bottom = bottomMessage(refusal, this.#return.reviewRefusal(refusal));
    return html`
      <span class="month-announcement" role="status"
        >${choices
          ?.filter((p) => !this.#failed(p))
          .map((p) => this.#result(p))
          .filter(Boolean)
          .join(" ")}</span
      >
      <h1>${t("cloud_restore.heading")}</h1>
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
                  ?disabled=${this.busy || this.#return.reviewing}
                  @click=${() => this.#action("status")}
                  >${t("cloud_restore.check")}</wt-button
                >
                ${
                  visible?.length
                    ? html`<fieldset class="backup-choices" ?disabled=${selectionLocked}>
                        <legend>${t("cloud_restore.choose_copy")}</legend>
                        <ul>
                          ${visible.map(
                            (point) =>
                              html`<li>
                                <label>
                                  <input
                                    type="radio"
                                    name="backup-copy"
                                    aria-describedby=${this.#failed(point) ? `month-${point.id}` : nothing}
                                    ?disabled=${"status" in point && (point.status === "checking" || point.status === "damaged")}
                                    .value=${point.id}
                                    .checked=${live(!!approved && point.id === approved.id)}
                                    @change=${(event: Event) => {
                                      if (selectionLocked) return;
                                      this.#returnChoiceFocus =
                                        this.shadowRoot!.activeElement === event.currentTarget;
                                      this.#dispatchAction({
                                        action: "select",
                                        pointId: point.id,
                                      });
                                    }}
                                  />
                                  <time datetime=${point.capturedAt}
                                    >${localTime(point.capturedAt) ?? point.capturedAt}</time
                                  >
                                  ${point.kind ? html`<span class="where"> ${point.kind === "continuous" ? t("restore.facts.live_backup") : t(`restore.facts.${point.kind}`)}</span>` : nothing}
                                  ${
                                    this.#result(point) && !this.#failed(point)
                                      ? html`<span class="where">
                                          ${"status" in point && point.status === "checking" ? html`<wt-spinner decorative size="sm"></wt-spinner>` : nothing}
                                          ${this.#result(point)}</span
                                        >`
                                      : nothing
                                  }
                                </label>
                                ${this.#failed(point) ? html`<div class="month-refusal" id="month-${point.id}">${formMessage(this.#result(point))}</div>` : nothing}
                              </li>`,
                          )}
                        </ul>
                        ${moreBackups(
                          this,
                          choices!.length,
                          visible.length,
                          selectionLocked,
                          (limit) => {
                            this.#limit = limit;
                          },
                        )}
                      </fieldset>`
                    : choices && !this.retryRead
                      ? emptyReadMessage(t("cloud_restore.no_checked_copies"))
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
                            if (this.#return.emptiedByCheckPage(event)) return;
                            this.masterKey = event.detail.masterKey ?? "";
                            this.#return.edited();
                            this.previewKeyRefusal = undefined;
                            if (this.invalidField === "masterKey") this.feedback.dismiss("field");
                          }}
                        ></wt-master-key-input>
                      `
                    : nothing
                }
              `
      }
      ${this.#loadingCopies ? this.#loading.render() : this.retryRead && this.#shownRefusal ? failedRead(this.#shownRefusal, this.retryRead, this.unreachable) : nothing}
      <wt-form-actions .error=${this.retryRead && this.#shownRefusal ? "" : bottom}
        ><wt-button
          slot="cancel"
          variant="ghost"
          data-test="back"
          @click=${() => dispatchSetupGoto(this, "restore")}
          >${t("cloud_restore.back")}</wt-button
        >${
          approved
            ? html`<wt-button
                variant="primary"
                data-test="review"
                ?disabled=${this.busy || keyMissing}
                ?loading=${this.#return.reviewing}
                @click=${() => this.#review()}
                >${t("restore.preview_action")}</wt-button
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
