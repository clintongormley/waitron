import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { baseStyles, cardFrameStyles, leaveCoordinatorFor, navigationGuardFor } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import type { DashboardApi } from "../api/client.js";
import type { RecoveryPackStatus } from "../api/backup-api.js";
import { DashboardQueries } from "../api/query-controller.js";
import { fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import type { RecoveryPackDialog, RecoveryPackMade } from "../widgets/recovery-pack-dialog.js";
import "../widgets/recovery-pack-dialog.js";
import type { BackupKeyDialog } from "../widgets/backup-key-dialog.js";
import "../widgets/backup-key-dialog.js";
import { packFullDate, packDate, packDownloadName } from "../widgets/recovery-pack-words.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";

import "../widgets/status-dot.js";
import { packRow } from "./backup-faults.js";
import { copyRowStyles, faultLine } from "./backup-copy-rows.js";

type Status = RecoveryPackStatus;
type MadePack = {
  fileName: string;
  reportUse: () => void;
  url: string;
  number: number;
  madeAt: string;
};

/** Fills `key`, with the master key's name in an element that does not wrap: staff match it against the printed pack. */
function withKeyName(
  key: StringKey,
  name: string,
  values: Readonly<Record<string, string>> = {},
): TemplateResult {
  const [before, after = ""] = fill(key, values).split("{name}");
  return html`${before}<span part="key-name">${name}</span>${after}`;
}
/**
 * The Backups screen's Recovery pack card: what the box knows of the last pack, and the button that
 * makes a new one.
 */
@customElement("dashboard-recovery-pack-card")
export class RecoveryPackCard extends LitElement {
  static override styles = [
    baseStyles,
    dashboardReadNoticeStyles,
    copyRowStyles,
    css`
      :host {
        display: block;
        container-type: inline-size;
      }
      h2 {
        font-size: var(--wt-font-size-lg);
        margin-block: 0 var(--wt-space-3);
      }
      p {
        margin-block: 0 var(--wt-space-3);
      }
      .line {
        margin-block: 0 var(--wt-space-4);
        padding: var(--wt-space-3) var(--wt-space-4);
        border-inline-start: 3px solid var(--wt-color-primary);
        border-radius: var(--wt-radius-sm);
        background: var(--wt-color-surface-raised);
        color: var(--wt-color-text);
      }
      [data-test="pack-load-failed"] {
        margin-block-end: var(--wt-space-4);
      }
      .line.warn {
        border-inline-start-color: var(--wt-color-warning);
      }
      .line p {
        margin: 0;
      }
      [part="key-name"] {
        white-space: nowrap;
      }
      .line p + p {
        margin-block-start: var(--wt-space-2);
      }
      dl {
        display: grid;
        grid-template-columns: max-content 1fr;
        gap: var(--wt-space-2) var(--wt-space-5);
        margin: 0 0 var(--wt-space-4);
      }
      dl > div {
        display: contents;
      }
      dt {
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text-muted);
      }
      dd {
        margin: 0;
        color: var(--wt-color-text);
        overflow-wrap: break-word;
        min-width: 0;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-4);
        align-items: center;
        justify-content: flex-end;
      }
      .box {
        ${cardFrameStyles}
      }
      .box + .box {
        margin-block-start: var(--wt-space-5);
      }
      .box > .rows,
      [data-test="pack-status"] > .rows:first-child {
        margin-block: calc(-1 * var(--wt-space-3)) 0;
      }
      .pack-actions > wt-button::part(button) {
        block-size: 100%;
      }
      @container (max-width: 480px) {
        dl {
          grid-template-columns: 1fr;
          row-gap: var(--wt-space-1);
        }
        dd {
          margin-block-end: var(--wt-space-2);
        }
        .key-actions {
          display: grid;
          justify-content: stretch;
          grid-template-columns: minmax(0, 1fr);
          gap: var(--wt-space-2);
        }
      }
      .rows > .entry:first-child::before {
        display: none;
      }
      wt-menu-row {
        --wt-menu-row-padding-end: var(--wt-space-4);
      }
      wt-menu-row::part(trailing) {
        white-space: normal;
        overflow-wrap: anywhere;
        min-inline-size: 0;
      }
      [data-test="pack-status"]:has(.rows) + *,
      .rows + .actions,
      .made {
        margin-block-start: var(--wt-space-3);
      }
      .made .actions {
        gap: var(--wt-space-3);
      }
      a {
        text-decoration: none;
        font-weight: var(--wt-font-weight-bold);
        color: var(--wt-color-text);
        padding: var(--wt-space-2) var(--wt-space-4);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        display: inline-flex;
        align-items: center;
        min-height: var(--wt-tap-min);
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property({ type: Boolean }) canManage = false;
  /** The part of the card one page of Backups shows; the page's title names it. Unset, the whole. */
  @property({ attribute: false }) section?: "pack" | "keys";

  @property({ type: Boolean }) openRequested = false;
  @state() private status: Status | null = null;
  @state() private readError: { error: unknown } | null = null;
  @state() private made: MadePack | null = null;
  @query("dashboard-recovery-pack-dialog") private dialog!: RecoveryPackDialog | null;
  @query("dashboard-backup-key-dialog") private keyDialog!: BackupKeyDialog | null;

  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.readError = { error };
    },
  );
  /** How many statuses the dialog has handed over; a read started before the latest is dropped. */
  #taken = 0;
  /** Held here once the link's query is gone: Backups then binds `openRequested` false from the address. */
  #openOnStatus = false;

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated && this.canManage) void this.#watch();
  }

  override willUpdate(changes: PropertyValues): void {
    if (changes.has("canManage") || changes.has("api")) {
      this.#forget();
      if (this.canManage && this.api && this.isConnected) void this.#watch();
    }
    const status = this.status;
    const latest = status?.latest;
    if (
      this.made &&
      latest &&
      (latest.number > this.made.number ||
        (latest.number === this.made.number &&
          (status.masterKey === null || packRow(status).badge)))
    )
      this.#dropMade();
    if (this.openRequested && this.canManage && this.api) {
      this.openRequested = false;
      this.#openOnStatus = true;
      const guard = navigationGuardFor(window);
      const url = new URL(guard?.href ?? location.href);
      if (url.searchParams.get("recovery-pack") === "make") {
        url.searchParams.delete("recovery-pack");
        if (guard) guard.rewrite(url);
        else history.replaceState(history.state, "", url);
      }
    }
    if (this.#openOnStatus && (this.status !== null || this.readError !== null)) {
      this.#openOnStatus = false;
      if (
        !navigationGuardFor(window)?.hasPendingNavigation &&
        leaveCoordinatorFor(this)?.isAsking() !== true
      )
        this.#make();
    }
  }

  override disconnectedCallback(): void {
    this.#forget();
    super.disconnectedCallback();
  }

  #forget(): void {
    this.#release();
    this.#dropMade();
    this.status = null;
    this.readError = null;
  }

  #dropMade(): void {
    if (this.made) URL.revokeObjectURL(this.made.url);
    this.made = null;
  }

  /** Reads the status again, after any read in flight. */
  reload(): void {
    this.api.liveData.invalidate([{ type: "settings.recovery_pack" }]);
  }

  /** Reads the status again after a failed read; with none, does nothing. */
  #retryRead(): Promise<void> {
    return this.readError === null ? Promise.resolve() : this.#watch();
  }

  #watch(): Promise<void> {
    if (!this.canManage) return Promise.resolve();
    return this.#queries
      .watchSent(
        "getRecoveryPackStatus",
        [],
        async (read) => {
          const taken = this.#taken;
          try {
            return { taken, status: await read() };
          } catch (error) {
            if (taken === this.#taken) throw error;
            return { taken, status: null };
          }
        },
        ({ taken, status }) => {
          if (taken !== this.#taken || status === null) return;
          this.status = status;
          this.readError = null;
        },
        { passive: true },
      )
      .catch(() => {});
  }

  #release(): void {
    this.#queries.release("getRecoveryPackStatus");
  }

  #take(status: Status): void {
    this.#taken++;
    this.status = status;
    this.readError = null;
  }

  #madeOne(made: RecoveryPackMade): void {
    if (!this.isConnected || !this.canManage) return;
    if (this.made === null || made.number >= this.made.number) {
      this.#dropMade();
      this.made = {
        reportUse: made.reportUse,
        fileName: packDownloadName(made),
        url: URL.createObjectURL(made.pdf),
        number: made.number,
        madeAt: made.madeAt,
      };
    }
    if (!this.dialog?.isOpen) this.reload();
  }

  #make(): void {
    if (this.#noMasterKey) {
      this.#makeMasterKey();
      return;
    }
    this.dialog?.show(this.readError === null ? this.status : null, "pack");
  }

  /** Known only once a status has loaded: with no master key there is nothing to print a copy with. */
  get #noMasterKey(): boolean {
    return this.status !== null && this.readError === null && this.status.masterKey === null;
  }

  #makeMasterKey(): void {
    if (this.status === null || this.readError !== null) return;
    this.dialog?.show(this.status, "master-key");
  }

  #changeBackupKey(): void {
    if (this.status === null || this.readError !== null) return;
    this.keyDialog?.show(this.status);
  }

  #date(iso: string): string {
    return packDate(iso, this.status?.timeZone);
  }

  override render(): TemplateResult | typeof nothing {
    if (!this.canManage) return nothing;
    const pack = this.section !== "keys" || this.made !== null;
    const keys = this.section !== "pack";
    return html`<section
      aria-labelledby=${this.section === undefined ? "recovery-pack-title" : nothing}
    >
      ${this.section === undefined ? html`<h2 id="recovery-pack-title">${t("recovery_pack.title")}</h2>` : nothing}
      ${
        this.readError
          ? html`<div data-test="pack-load-failed">
              ${dashboardReadNotice(this.readError.error, () => this.#retryRead(), t("recovery_pack.load_failed"))}
            </div>`
          : nothing
      }
      ${
        pack
          ? html`<div class="box">
              ${this.section === "keys" ? html`<h2>${t("recovery_pack.title")}</h2>` : nothing}
              ${this.#pack()}
              ${
                this.made
                  ? this.#made(this.made)
                  : html`<div class="actions pack-actions">
                      ${
                        this.#noMasterKey
                          ? this.#masterAction()
                          : html`<wt-button
                              data-test="make-recovery-pack"
                              variant="primary"
                              @click=${() => this.#make()}
                              >${t("backup.front.print")}</wt-button
                            >`
                      }
                    </div>`
              }
            </div>`
          : nothing
      }
      ${keys && this.status && !this.readError ? this.#keys(this.status) : nothing}
      <dashboard-recovery-pack-dialog
        .api=${this.api}
        @recovery-pack-made=${(event: CustomEvent<RecoveryPackMade>) => this.#madeOne(event.detail)}
        @recovery-pack-status=${(event: CustomEvent<Status>) => this.#take(event.detail)}
        @recovery-pack-closed=${() => this.reload()}
        @backup-checked=${() => this.reload()}
        @backup-check-report=${() =>
          this.dispatchEvent(
            new CustomEvent("backup-problem-report", {
              bubbles: true,
              composed: true,
              detail: this.renderRoot.querySelector("[data-test=check-backup]"),
            }),
          )}
      ></dashboard-recovery-pack-dialog>
      <dashboard-backup-key-dialog
        .api=${this.api}
        @backup-key-changed=${() => this.reload()}
      ></dashboard-backup-key-dialog>
    </section>`;
  }

  #pack(): TemplateResult | typeof nothing {
    const status = this.readError ? null : this.status;
    // The PDF can arrive before the status read that names its maker.
    const pending = this.made && this.made.number !== status?.latest?.number ? this.made : null;
    if (!status && !pending) return nothing;
    const latest = pending ? { ...pending, madeByName: null } : (status?.latest ?? null);
    const { badge, reason, keepBefore } =
      status && !pending ? packRow(status) : { badge: null, reason: null, keepBefore: null };
    const fault = faultLine(
      badge && html`<wt-lozenge tone="warning">${t("backup.front.pack_out_of_date")}</wt-lozenge>`,
      reason,
    );
    return html`<div data-test="pack-status">
        ${!pending && this.#noMasterKey ? html`<strong><dashboard-status-dot tone="warning"></dashboard-status-dot>${t("backup.fault.no_master_key.first")}</strong>` : nothing}
        ${
          latest === null
            ? html`<p>${t("backup.front.pack_not_made")}</p>`
            : html` <div class="rows">
                <div class="entry">
                  <wt-menu-row
                    data-test="row-made"
                    .label=${t("recovery_pack.row.made")}
                    .value=${this.#date(latest.madeAt)}
                    >${fault === nothing ? nothing : html`<div slot="below" class="under">${fault}</div>`}</wt-menu-row
                  >
                </div>
                ${latest.madeByName === null ? nothing : html`<div class="entry"><wt-menu-row data-test="row-maker" .label=${t("recovery_pack.row.maker")} .value=${latest.madeByName}></wt-menu-row></div>`}
                <div class="entry">
                  <wt-menu-row
                    data-test="row-number"
                    .label=${t("recovery_pack.row.number")}
                    .value=${String(latest.number)}
                  ></wt-menu-row>
                </div>
              </div>`
        }
      </div>
      ${keepBefore ? html`<p data-test="pack-keep">${fill("backup.front.pack_keep", { date: this.#date(keepBefore).replace(/[.]$/, "") })}</p>` : nothing}`;
  }

  #masterAction(): TemplateResult {
    return html`<wt-button
      data-test="make-master-key"
      variant=${this.#noMasterKey ? "primary" : "secondary"}
      @click=${() => this.#makeMasterKey()}
      >${t("recovery_pack.make_master_key")}</wt-button
    >`;
  }

  #keys(status: Status): TemplateResult {
    const checked = status.lastBackupCheck;
    const oldMaster = status.masterKey !== null && status.backupKey?.fromCurrentMasterKey === false;
    return html` ${
        checked || status.canCheckBackup
          ? html`<div class="box">
              ${
                checked
                  ? html`<div class="rows">
                      <wt-menu-row
                        data-test="row-last-check"
                        .label=${t("backup_check.last")}
                        .value=${this.#date(checked.at)}
                      ></wt-menu-row>
                    </div>`
                  : nothing
              }
              ${
                status.canCheckBackup
                  ? html`<div class="actions pack-actions">
                      <wt-button
                        data-test="check-backup"
                        variant="secondary"
                        @click=${() => this.dialog?.show(status, "check")}
                        >${t("backup_check.heading")}</wt-button
                      >
                    </div>`
                  : nothing
              }
            </div>`
          : nothing
      }
      <div class="box">
        <h2>${t("backup_check.keys")}</h2>
        <dl>
          <div data-test="row-master-key">
            <dt>${t("recovery_pack.row.master_key")}</dt>
            <dd>${this.#masterKey(status)}</dd>
          </div>
          <div data-test="row-backup-key">
            <dt>${t("recovery_pack.row.backup_key")}</dt>
            <dd>${this.#backupKey(status)}</dd>
          </div>
        </dl>
        ${
          status.backupsUseOlderKey || oldMaster
            ? html`<div class="line warn" data-test="key-status">
                ${status.backupsUseOlderKey ? html`<p>${t("recovery_pack.older_key")}</p>` : nothing}
                ${oldMaster ? html`<p>${t("recovery_pack.backup_key_old_master_key")}</p>` : nothing}
              </div>`
            : nothing
        }
        <div class="actions pack-actions key-actions">
          ${!this.#noMasterKey || this.section === "keys" ? this.#masterAction() : nothing}
          ${
            this.#noMasterKey
              ? nothing
              : html`<wt-button
                  data-test="change-backup-key"
                  variant="secondary"
                  @click=${() => this.#changeBackupKey()}
                  >${t("recovery_pack.change_backup_key")}</wt-button
                >`
          }
        </div>
      </div>`;
  }

  #masterKey(status: Status): string | TemplateResult {
    const key = status.masterKey;
    if (key === null) return t("recovery_pack.master_key_none");
    if (key.pack === null) return key.name;
    return withKeyName("recovery_pack.master_key_in", key.name, { number: String(key.pack) });
  }

  #backupKey(status: Status): string {
    const key = status.backupKey;
    if (key === null) return t("recovery_pack.backup_key_none");
    const words = { number: String(key.number), fingerprint: key.fingerprint };
    return key.changedAt === null
      ? fill("recovery_pack.backup_key_unchanged", words)
      : fill("recovery_pack.backup_key_changed", {
          ...words,
          date: packFullDate(key.changedAt, status.timeZone),
        });
  }

  #made(made: MadePack): TemplateResult {
    return html`<div class="made">
      <p data-test="pack-ready">${t("recovery_pack.ready")}</p>
      <div class="actions">
        <a
          data-test="download-pack"
          @click=${made.reportUse}
          href=${made.url}
          download=${made.fileName}
          >${t("recovery_pack.download")}</a
        >
        <a
          data-test="print-pack"
          @click=${made.reportUse}
          href=${made.url}
          target="_blank"
          rel="noopener noreferrer"
          >${t("recovery_pack.print")}</a
        >
      </div>
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-recovery-pack-card": RecoveryPackCard;
  }
}
