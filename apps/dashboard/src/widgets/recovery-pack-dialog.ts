import { reportEntry } from "../problem-report.js";
import { divertToPhone } from "@waitron/ui/src/phone-action.js";
import { NewRecoveryPack, packRefusalText } from "./new-recovery-pack.js";
import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { formatAbsoluteTime } from "@waitron/shared";
import { keyed } from "lit/directives/keyed.js";
import {
  baseStyles,
  draftScopeFor,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  type MasterKeyChangeDetail,
  type MasterKeyUsedDetail,
  type WtDialog,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { packWarningStyles } from "@waitron/ui/src/components/wt-master-key-box.js";
import "@waitron/ui/src/components/wt-master-key-input.js";
import { masterKeyFieldWords } from "@waitron/recovery-pack/src/i18n/master-key-field.js";
import { packCoverLocaleFor } from "@waitron/recovery-pack/src/i18n/pack-words.js";
import { MAX_PACK_PDF } from "@waitron/recovery-pack/src/pack-file.js";
import { loadRecoveryPackReader } from "@waitron/recovery-pack/src/load-pack-reader.js";
import type { DashboardApi } from "../api/client.js";
import type { MadeRecoveryPack, RecoveryPackStatus } from "../api/backup-api.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { codeMessage, codeOf } from "../i18n/codes.js";

export type RecoveryPackDialogKind = "pack" | "master-key" | "check";

/** The detail of `recovery-pack-made`: the pack's PDF. */
export interface RecoveryPackMade {
  fileName?: string;
  pdf: Blob;
  number: number;
  madeAt: string;
  reportUse: () => void;
}

/** "not-kept": the box answered that it kept the current key; "not-known": it could not tell. */
type Step =
  "taken" | "form" | "lost" | "shown" | "not-kept" | "not-known" | "checked" | "check-secrets";
/**
 * A typed master key, and a shown master key whose pack was not yet downloaded or printed, which is
 * lost when the dialog closes.
 */
type Draft = { key: string; unkept: boolean };

@customElement("dashboard-recovery-pack-dialog")
export class RecoveryPackDialog extends LitElement {
  static override styles = [
    baseStyles,
    packWarningStyles,
    css`
      :host {
        display: contents;
      }
      wt-dialog[data-taken]::part(dialog) {
        width: var(--wt-modal-compact-width);
        box-sizing: border-box;
      }
      p {
        margin: 0 0 var(--wt-space-3);
      }
    `,
  ];

  @property({ attribute: false }) api!: Pick<
    DashboardApi,
    | "reportSetupPackUse"
    | "makeRecoveryPack"
    | "markRecoveryPackReceived"
    | "getRecoveryPackStatus"
    | "checkBackup"
  >;

  @state() private opened = false;
  @state() private status: RecoveryPackStatus | null = null;
  #overview = false;
  downloadPendingPack(): void {
    if (this.opened) return;
    this.show(null, "master-key");
    if (!this.opened) return;
    this.#overview = true;
    void this.#make();
  }

  @state() private kind: RecoveryPackDialogKind = "pack";
  @state() private busy = false;
  @state() private step: Step = "form";
  /** A refusal's sentence that names no field, kept until the next press. */
  @state() private refusal = "";
  @state() private lostMasterKey = false;
  /** The master key typed for a copy, as printed; empty while the field holds no whole key. */
  @state() private key = "";
  /** The box's wrong-key refusal, shown on the field until the key changes; null names no key. */
  @state() private keyRefusal: { keyName: string | null } | null = null;
  /** Counts each message that settles a step, so a repeated one is drawn anew and announced again. */
  @state() private settled = 0;

  #checkRequest: AbortController | null = null;
  @state() private checkedDate = "";

  #generation = 0;
  #sent = false;
  readonly #pack = new NewRecoveryPack(this, {
    changed: () => this.#scope?.changed(),
    status: (detail) =>
      this.dispatchEvent(
        new CustomEvent<RecoveryPackStatus>("recovery-pack-status", {
          detail,
          bubbles: true,
          composed: true,
        }),
      ),
    // The card gets the PDF only once the box has taken the key.
    confirmed: (api, made) => this.#handOver(api, made),
  });
  #scope?: DraftScope<Draft>;
  #leave?: LeaveCoordinator;

  readonly #offerReport = reportEntry(this);

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  /**
   * Opens the dialog; `status` is the card's latest answer, which names the pack holding the key.
   */
  show(status: RecoveryPackStatus, kind?: RecoveryPackDialogKind): void;
  show(status: RecoveryPackStatus | null, kind?: "pack" | "master-key"): void;
  show(status: RecoveryPackStatus | null, kind: RecoveryPackDialogKind = "pack"): void {
    if (this.opened) return;
    if (kind !== "check" && divertToPhone("/backup/view/pack")) return;
    this.#generation++;
    this.opened = true;
    this.#sent = false;
    this.status = status;
    this.kind = kind;
    this.busy = false;
    this.step = "form";
    this.refusal = "";
    this.key = "";
    this.keyRefusal = null;
    const { coordinator, scope } = draftScopeFor<Draft>(this, {
      id: this,
      current: () => this.#draft(),
      snapshot: (value) => ({ ...value }),
      equal: (a, b) => a.key === b.key && a.unkept === b.unkept,
      restore: () => {
        this.refusal = "";
        this.key = "";
        this.keyRefusal = null;
      },
    });
    this.#leave = coordinator;
    this.#scope = scope;
    scope.commit({ key: "", unkept: false });
  }

  /** Closes without asking, forgetting everything typed. */
  dismiss(): void {
    if (this.opened) this.#close();
  }

  get isOpen(): boolean {
    return this.opened;
  }

  /** Handed another api, it closes without a word: a make still out belongs to the old one. */
  override willUpdate(changes: PropertyValues<this>): void {
    if (changes.has("api") && changes.get("api") !== undefined && this.opened) this.#close(false);
  }

  override disconnectedCallback(): void {
    this.#close();
    super.disconnectedCallback();
  }

  /** A new master key that is being made or confirmed may yet become the box's key. */
  get #making(): boolean {
    return this.busy && this.kind === "master-key";
  }

  #draft(): Draft {
    return { key: this.key, unkept: this.#pack.unkept };
  }

  #close(announce = true): void {
    const wasOpen = this.opened;
    this.#generation++;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    this.opened = false;
    this.#overview = false;
    this.busy = false;
    this.step = "form";
    this.refusal = "";
    this.key = "";
    this.keyRefusal = null;
    this.checkedDate = "";
    this.#checkRequest?.abort();
    this.#checkRequest = null;
    const { reported } = this.#pack;
    this.#pack.forget();
    if (announce && wasOpen && this.#sent && this.isConnected)
      this.dispatchEvent(
        new CustomEvent("recovery-pack-closed", {
          detail: reported,
          bubbles: true,
          composed: true,
        }),
      );
  }

  #dialog(): WtDialog | null {
    return this.renderRoot.querySelector<WtDialog>("wt-dialog");
  }

  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.#leave ||
    !this.#scope ||
    (await this.#leave.request({ scopes: [this.#scope.id], reason, proceed() {} })) === "proceeded";

  async #make(): Promise<void> {
    const newMasterKey = this.kind === "master-key";
    if (!this.opened || this.busy || (!newMasterKey && this.key === "")) return;
    if (this.kind === "check") return this.#checkBackup();
    const api = this.api;
    const locale = packCoverLocaleFor(currentLocale());
    this.refusal = "";
    this.keyRefusal = null;
    this.busy = true;
    this.#sent = true;
    const made = await this.#pack.make(
      newMasterKey
        ? {
            locale,
            newMasterKey: true,
            ...(this.#overview ? { pendingOnly: true as const } : {}),
          }
        : { locale, masterKey: this.key },
    );
    if (typeof made === "object" && "made" in made) {
      const generation = this.#generation;
      if (!this.#handOver(api, made.made) || generation !== this.#generation) return;
      this.#dialog()?.closeAfter("security");
      this.#close();
      return;
    }
    await this.#settle(made);
  }

  /** Draws what became of a pack; undefined is a pack the dialog has closed on. */
  async #settle(
    outcome: Exclude<Awaited<ReturnType<NewRecoveryPack["make"]>>, { made: unknown }>,
  ): Promise<void> {
    if (outcome === undefined) return;
    if (outcome === "cancelled") {
      this.#close();
      return;
    }
    this.busy = false;
    if (outcome === "taken") this.step = "taken";
    else if (typeof outcome === "object") {
      const { refused } = outcome;
      if (codeOf(refused, "server.internal") === "promotion.break_glass_invalid") {
        const keyName = (refused as { params?: { keyName?: unknown } }).params?.keyName;
        this.keyRefusal = { keyName: typeof keyName === "string" ? keyName : null };
      } else this.refusal = packRefusalText(refused);
    } else if (outcome === "lost") {
      if (this.#overview) this.refusal = t("recovery_pack_dialog.lost_new_key");
      else {
        this.lostMasterKey = this.kind === "master-key";
        this.step = "lost";
        void this.#focusMessage();
      }
    } else {
      if (outcome === "not-kept") this.lostMasterKey = true;
      if (outcome === "not-kept" && this.#overview) {
        this.step = "form";
        this.refusal = t("recovery_pack_dialog.not_kept");
      } else this.step = outcome;
      if (outcome !== "shown") void this.#focusMessage();
      else if (this.#overview) {
        const generation = this.#generation;
        const api = this.api;
        await this.updateComplete;
        if (generation === this.#generation && api === this.api)
          this.renderRoot.querySelector("wt-master-key-box")?.download();
      }
    }
  }

  async #checkBackup(): Promise<void> {
    const request = new AbortController();
    const api = this.api;
    this.#checkRequest = request;
    this.busy = true;
    this.refusal = "";
    this.keyRefusal = null;
    try {
      const { archiveAt } = await api.checkBackup(this.key, request.signal);
      if (request !== this.#checkRequest || api !== this.api) return;
      this.checkedDate = archiveAt;
      this.step = "checked";
      this.#clearCheckKey();
      this.dispatchEvent(new CustomEvent("backup-checked", { bubbles: true, composed: true }));
      void this.#focusMessage();
    } catch (error) {
      if (request !== this.#checkRequest || api !== this.api) return;
      const code = codeOf(error, "connection.failed");
      const { masterKeyReference } =
        (error as { params?: { masterKeyReference?: string } }).params ?? {};
      if (code === "promotion.break_glass_invalid") this.keyRefusal = { keyName: null };
      else if (code === "backup.check_no_archive") this.refusal = t("backup_check.no_archive");
      else if (code === "backup.check_older_key" && typeof masterKeyReference === "string")
        this.refusal = fill("backup_check.older_key", { keyName: masterKeyReference });
      else if (code === "backup.check_secrets_unopenable") {
        this.refusal = t("backup_check.secrets");
        this.step = "check-secrets";
        this.#clearCheckKey();
      } else
        this.refusal =
          code === "recovery.rate_limited" ? t("recovery_pack_dialog.limited") : codeMessage(code);
    } finally {
      if (request === this.#checkRequest) {
        this.#checkRequest = null;
        this.busy = false;
      }
    }
  }

  #clearCheckKey(): void {
    this.renderRoot.querySelector("wt-master-key-input")?.clear();
    this.#scope?.commit({ key: "", unkept: false });
  }

  /** A change of API invalidates the result, even if Lit has yet to close the dialog. */
  #handOver(api: object, made: MadeRecoveryPack): boolean {
    if (api !== this.api) return false;
    const key = made.masterKey?.key ?? this.key;
    this.dispatchEvent(
      new CustomEvent<RecoveryPackMade>("recovery-pack-made", {
        detail: {
          pdf: made.pdf,
          ...(made.fileName && { fileName: made.fileName }),
          number: made.number,
          madeAt: made.madeAt,
          reportUse: () => void this.#pack.reportUse(key),
        },
        bubbles: true,
        composed: true,
      }),
    );
    return true;
  }

  /** The press that led here was on a control now gone, so focus goes to the message. */
  async #focusMessage(): Promise<void> {
    const generation = this.#generation;
    this.settled++;
    await this.updateComplete;
    if (generation !== this.#generation) return;
    this.renderRoot
      .querySelector<HTMLElement>(this.step === "checked" ? "[role=status]" : "[role=alert]")
      ?.focus();
  }

  #remake(): void {
    this.step = "form";
    this.refusal = "";
  }

  #keyUsed(detail: MasterKeyUsedDetail): void {
    this.#pack.reportShown();
    if (this.#overview || detail.action !== "copy") this.#pack.keep();
  }

  #retry(): void {
    this.step = "form";
    void this.#make();
  }

  async #confirmAgain(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    await this.#settle(await this.#pack.confirmAgain());
  }

  override render(): TemplateResult {
    const open = this.opened;
    return html`<wt-dialog
      data-test="recovery-pack-dialog"
      ?data-taken=${this.step === "taken"}
      heading=${t(
        this.#overview || this.step === "shown" || this.step === "not-known"
          ? "master_key_shown.heading"
          : this.kind === "master-key"
            ? "master_key_dialog.heading"
            : this.kind === "check"
              ? "backup_check.heading"
              : "recovery_pack_dialog.heading",
      )}
      .open=${open}
      .dismissible=${!this.#making}
      .beforeClose=${this.#beforeClose}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) this.#close();
      }}
    >
      ${open ? this.#body() : nothing} ${open ? this.#footer() : nothing}
    </wt-dialog>`;
  }

  #body(): TemplateResult {
    return html`<div ?hidden=${this.step !== "form"}>
        ${
          this.kind === "master-key"
            ? html`<p data-test="intro">
                ${t(this.#overview ? "todo.pack" : "master_key_dialog.text")}
              </p>`
            : html`${
                this.kind === "check"
                  ? html`<p data-test="intro">${t("backup_check.intro")}</p>`
                  : nothing
              }
              ${this.#keyField()}`
        }
      </div>
      ${this.kind === "check" && this.busy ? html`<p role="status">${t("backup_check.working")}</p>` : nothing}
      ${
        this.step === "checked"
          ? html`<p role="status" tabindex="-1">
              ${fill("backup_check.success", {
                date: formatAbsoluteTime(this.checkedDate, currentLocale(), {
                  timeZone: this.status?.timeZone,
                }),
              })}
            </p>`
          : nothing
      }
      ${this.step === "lost" ? keyed(this.settled, this.#lost()) : nothing}
      ${
        this.step === "not-kept"
          ? html`<div data-test="not-kept" role="alert" tabindex="-1">
              <p>${t("recovery_pack_dialog.not_kept")}</p>
            </div>`
          : nothing
      }
      ${
        this.step === "not-known"
          ? this.#pack.renderNotKnown(this.settled, (detail) => this.#keyUsed(detail))
          : nothing
      }
      ${
        this.step === "shown"
          ? this.#pack.renderShown(this.#overview, (detail) => this.#keyUsed(detail))
          : nothing
      }`;
  }

  /** Kept on the page while a lost answer is shown, so Try again sends the same key. */
  #keyField(): TemplateResult {
    const words = masterKeyFieldWords(currentLocale());
    const refusal = this.keyRefusal;
    return html`<wt-master-key-input
      required
      .draftParent=${this}
      .copy=${words}
      .readPack=${loadRecoveryPackReader}
      .maxPdfBytes=${MAX_PACK_PDF}
      .keyName=${this.kind === "check" ? undefined : this.status?.masterKey?.name}
      .disabled=${this.busy}
      .error=${
        refusal === null
          ? ""
          : this.kind === "check"
            ? t("backup_check.wrong_key")
            : refusal.keyName === null
              ? t("master_key_refusal.no_master_key")
              : words.wrongKey(refusal.keyName)
      }
      @wt-change=${(event: CustomEvent<MasterKeyChangeDetail>) => {
        // The field empties itself as it leaves, on closing.
        if (!this.opened) return;
        this.key = event.detail.masterKey ?? "";
        this.keyRefusal = null;
        this.#scope?.changed();
      }}
    ></wt-master-key-input>`;
  }

  #lost(): TemplateResult {
    if (!this.lostMasterKey)
      return html`<div data-test="lost" role="alert" tabindex="-1">
        <p>${t("recovery_pack_dialog.lost")}</p>
      </div>`;
    return html`<div data-test="lost" role="alert" tabindex="-1">
      <p>${t("recovery_pack_dialog.lost_new_key")}</p>
    </div>`;
  }

  #footer(): TemplateResult {
    const leave = () =>
      void this.#dialog()?.requestClose(this.step === "form" ? "cancel" : "navigation");
    const master = this.kind === "master-key";
    if (this.step === "shown")
      return this.#pack.used
        ? html`<wt-form-actions slot="footer">
            <wt-button
              data-test="key-continue"
              slot=${this.#overview ? "cancel" : nothing}
              variant=${this.#overview ? "secondary" : "primary"}
              @click=${() => {
                this.#dialog()?.closeAfter("saved");
                this.#close();
              }}
              >${t(this.#overview ? "action.close" : "master_key_shown.continue")}</wt-button
            >
          </wt-form-actions>`
        : html``;
    if (this.step === "not-known")
      return html`<wt-form-actions slot="footer">
        <wt-button
          slot="cancel"
          data-test="stop-pack"
          variant="secondary"
          ?disabled=${this.busy}
          @click=${leave}
          >${t(this.#overview ? "action.close" : "master_key_dialog.stop")}</wt-button
        >
        <wt-button
          data-test="retry-pack"
          variant="primary"
          ?disabled=${this.busy}
          @click=${() => void this.#confirmAgain()}
          >${t("recovery_pack_dialog.try_again")}</wt-button
        >
      </wt-form-actions>`;
    if (this.step === "lost" || this.step === "not-kept")
      return html`<wt-form-actions slot="footer">
        <wt-button slot="cancel" data-test="stop-pack" variant="secondary" @click=${leave}
          >${t(this.lostMasterKey ? "master_key_dialog.stop" : "recovery_pack_dialog.stop")}</wt-button
        >
        ${
          this.lostMasterKey
            ? html`<wt-button
                data-test="remake-pack"
                variant=${this.#overview ? "primary" : "danger"}
                @click=${() => this.#remake()}
                >${t("master_key_dialog.make")}</wt-button
              >`
            : html`<wt-button data-test="retry-pack" variant="primary" @click=${() => this.#retry()}
                >${t("recovery_pack_dialog.try_again")}</wt-button
              >`
        }
      </wt-form-actions>`;
    return html`<wt-form-actions
      slot="footer"
      .error=${this.step === "taken" ? t("master_key_dialog.taken") : this.refusal}
    >
      <wt-button
        slot="cancel"
        data-test="cancel-pack"
        variant="secondary"
        ?disabled=${this.#making}
        @click=${leave}
        >${t(this.#overview ? "action.close" : master ? "master_key_dialog.stop" : this.step === "checked" ? "action.close" : "action.cancel")}</wt-button
      >
      ${
        this.step === "check-secrets"
          ? html`
              <wt-button
                variant="primary"
                @click=${() => {
                  if (divertToPhone("/backup/view/pack")) return;
                  this.kind = "master-key";
                  this.#remake();
                }}
                >${t("recovery_pack.make_master_key")}</wt-button
              >
              ${
                this.#offerReport(true)
                  ? html`<wt-button
                      variant="secondary"
                      @click=${() => {
                        this.#dialog()?.closeAfter("security");
                        this.#close();
                        this.dispatchEvent(
                          new CustomEvent("backup-check-report", { bubbles: true, composed: true }),
                        );
                      }}
                      >${t("problem_report.title")}</wt-button
                    >`
                  : nothing
              }
            `
          : this.step === "checked" || this.step === "taken"
            ? nothing
            : html`<wt-button
                data-test="make-pack"
                variant=${this.#overview ? "primary" : master ? "danger" : this.busy || this.key !== "" ? "primary" : "secondary"}
                ?disabled=${this.busy || (!master && this.key === "")}
                @click=${() => void this.#make()}
                >${t(this.#overview ? "todo.pack_action" : master ? "master_key_dialog.make" : this.kind === "check" ? "backup_check.submit" : "recovery_pack_dialog.make")}</wt-button
              >`
      }
    </wt-form-actions>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-recovery-pack-dialog": RecoveryPackDialog;
  }
}
