import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { baseStyles, leaveCoordinatorFor, navigationGuardFor } from "@waitron/ui";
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
import { isUnreachableReadError } from "@waitron/dashboard-kit";
import { BackupReadReport } from "./backup-read-group.js";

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
      @container (width > 480px) {
        .pack-actions:has(> wt-button:nth-child(3)):not(:has(> wt-button:nth-child(4))) {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, max-content));
          gap: var(--wt-space-2);
          align-items: stretch;
        }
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
        .pack-actions {
          display: grid;
          grid-template-columns: minmax(0, 1fr);
          gap: var(--wt-space-2);
        }
      }
      .made {
        margin-block-start: var(--wt-space-4);
      }
      a {
        color: var(--wt-color-primary-text);
        display: inline-flex;
        align-items: center;
        min-height: var(--wt-tap-min);
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property({ type: Boolean }) canManage = false;
  /** Set while another failed-load panel on the Backups screen stands for this card's failed read. */
  @property({ type: Boolean }) hideReadFailure = false;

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
  readonly #readReport = new BackupReadReport(this);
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

  protected override updated(): void {
    this.#readReport.send(isUnreachableReadError(this.readError?.error));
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

  /** Reads the status again, after any read in flight; the Backups screen calls it after its writes. */
  reload(): void {
    this.api.liveData.invalidate([{ type: "settings.recovery_pack" }]);
  }

  /** Reads the status again after a failed read; with none, does nothing. */
  retryRead(): Promise<void> {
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
    this.dispatchEvent(new CustomEvent("recovery-pack-make", { bubbles: true, composed: true }));
    this.dialog?.show(this.readError === null ? this.status : null, "pack");
  }

  /** Known only once a status has loaded: with no master key there is nothing to print a copy with. */
  get #noMasterKey(): boolean {
    return this.status !== null && this.readError === null && this.status.masterKey === null;
  }

  #makeMasterKey(): void {
    if (this.status === null || this.readError !== null) return;
    this.dispatchEvent(new CustomEvent("recovery-pack-make", { bubbles: true, composed: true }));
    this.dialog?.show(this.status, "master-key");
  }

  #changeBackupKey(): void {
    if (this.status === null || this.readError !== null) return;
    this.dispatchEvent(new CustomEvent("recovery-pack-make", { bubbles: true, composed: true }));
    this.keyDialog?.show(this.status);
  }

  #date(iso: string): string {
    return packDate(iso, this.status?.timeZone);
  }

  override render(): TemplateResult | typeof nothing {
    if (!this.canManage) return nothing;
    const pack = this.section !== "keys";
    const keys = this.section !== "pack";
    return html`<section
      aria-labelledby=${this.section === undefined ? "recovery-pack-title" : nothing}
    >
      ${this.section === undefined ? html`<h2 id="recovery-pack-title">${t("recovery_pack.title")}</h2>` : nothing}
      ${pack ? html`<p>${t("recovery_pack.intro")}</p>` : nothing}
      ${
        this.readError && !this.hideReadFailure
          ? html`<div data-test="pack-load-failed">
              ${dashboardReadNotice(this.readError.error, () => this.retryRead(), t("recovery_pack.load_failed"))}
            </div>`
          : nothing
      }
      ${this.status && !this.readError ? this.#line(this.status) : nothing}
      ${this.status && !this.readError ? this.#rows(this.status) : nothing}
      <div class="actions pack-actions">
        ${
          keys && this.status?.canCheckBackup && !this.readError
            ? html`<wt-button
                data-test="check-backup"
                variant="secondary"
                @click=${() => {
                  this.dispatchEvent(
                    new CustomEvent("recovery-pack-make", { bubbles: true, composed: true }),
                  );
                  this.dialog?.show(this.status!, "check");
                }}
                >${t("backup_check.heading")}</wt-button
              >`
            : nothing
        }
        ${
          this.#noMasterKey
            ? html`<wt-button
                data-test="make-master-key"
                variant="primary"
                @click=${() => this.#makeMasterKey()}
                >${t("recovery_pack.make_master_key")}</wt-button
              >`
            : nothing
        }
        ${
          keys && this.status !== null && this.readError === null && !this.#noMasterKey
            ? html`<wt-button
                  data-test="change-backup-key"
                  variant="secondary"
                  @click=${() => this.#changeBackupKey()}
                  >${t("recovery_pack.change_backup_key")}</wt-button
                ><wt-button
                  data-test="make-master-key"
                  variant="secondary"
                  @click=${() => this.#makeMasterKey()}
                  >${t("recovery_pack.make_master_key")}</wt-button
                >`
            : nothing
        }
        ${
          this.#noMasterKey || !pack
            ? nothing
            : html`<wt-button
                data-test="make-recovery-pack"
                variant="primary"
                @click=${() => this.#make()}
                >${t("recovery_pack.make")}</wt-button
              >`
        }
      </div>
      ${this.#made()}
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

  #line(status: Status): TemplateResult {
    const latest = status.latest;
    const lines: (string | TemplateResult)[] = [];
    const keys = this.section !== "pack";
    let warn = true;
    if (this.section === "keys") {
      // The pack's own state is on its page.
    } else if (latest === null) {
      lines.push(t("recovery_pack.none"));
    } else {
      const pack = { number: String(latest.number), date: this.#date(latest.madeAt) };
      if (status.cloudMissing || status.copiesChanged) {
        const outOfDate = !status.copiesChanged
          ? "recovery_pack.out_of_date_cloud"
          : status.cloudMissing
            ? "recovery_pack.out_of_date_cloud_copies"
            : "recovery_pack.out_of_date_copies";
        const next =
          status.masterKey === null
            ? "recovery_pack.make_new_master_key"
            : "recovery_pack.make_new";
        lines.push(html`<strong>${fill(outOfDate, pack)}</strong> ${t(next)}`);
      } else if (status.copiesChanged === null) {
        lines.push(fill("recovery_pack.copies_unreadable", pack));
      } else {
        warn = false;
        lines.push(
          latest.madeByName === null
            ? fill("recovery_pack.up_to_date_unnamed", pack)
            : fill("recovery_pack.up_to_date", { ...pack, name: latest.madeByName }),
        );
      }
    }
    if (keys && status.backupsUseOlderKey) lines.push(t("recovery_pack.older_key"));
    if (keys && status.masterKey !== null && status.backupKey?.fromCurrentMasterKey === false) {
      warn = true;
      lines.push(t("recovery_pack.backup_key_old_master_key"));
    }
    const keep = this.section === "keys" ? null : status.keep;
    return html`
      ${
        lines.length === 0
          ? nothing
          : html`<div class="line ${warn ? "warn" : ""}" data-test="pack-status">
              ${lines.map((words) => html`<p>${words}</p>`)}
            </div>`
      }
      ${
        keep === null
          ? nothing
          : html`<div class="line warn" data-test="pack-keep">
              <p>${withKeyName("recovery_pack.keep", keep.keyName)}</p>
            </div>`
      }
    `;
  }

  #rows(status: Status): TemplateResult {
    const latest = status.latest;
    const row = (name: string, label: StringKey, value: string | TemplateResult) =>
      html`<div data-test="row-${name}">
        <dt>${t(label)}</dt>
        <dd>${value}</dd>
      </div>`;
    const last = row("last", "recovery_pack.row.last", this.#last(latest));
    if (this.section === "pack") return html`<dl>${last}</dl>`;
    return html`<dl>
      ${this.section === "keys" ? nothing : last}
      ${row("master-key", "recovery_pack.row.master_key", this.#masterKey(status))}
      ${row("backup-key", "recovery_pack.row.backup_key", this.#backupKey(status))}
      ${
        status.lastBackupCheck
          ? row(
              "last-check",
              "backup_check.last",
              html`
                ${packFullDate(status.lastBackupCheck.at, status.timeZone)} ·
                <span part="key-name">${status.lastBackupCheck.keyName}</span>
              `,
            )
          : nothing
      }
    </dl>`;
  }

  #last(latest: Status["latest"]): string {
    if (latest === null) return t("recovery_pack.last_none");
    const pack = { number: String(latest.number), date: this.#date(latest.madeAt) };
    return latest.madeByName === null
      ? fill("recovery_pack.last_value_unnamed", pack)
      : fill("recovery_pack.last_value", { ...pack, name: latest.madeByName });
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

  #made(): TemplateResult | typeof nothing {
    const made = this.made;
    if (made === null) return nothing;
    return html`<div class="made">
      <p data-test="pack-ready">
        ${fill("recovery_pack.ready", {
          number: String(made.number),
          date: this.#date(made.madeAt),
        })}
      </p>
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
