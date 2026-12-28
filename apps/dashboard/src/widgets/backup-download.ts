import { divertToPhone } from "@waitron/ui/src/phone-action.js";
import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, formMessage, formMessageStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-delete-dialog.js";
import "@waitron/ui/src/components/wt-icon.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import type { BackupDownloadDto } from "../api/backup-api.js";
import type { DashboardApi } from "../api/client.js";
import { DashboardQueries } from "../api/query-controller.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import {
  clockTime,
  downloadLabel,
  saveBackupFile,
  startBrowserDownload,
  type StartDownload,
} from "../tax-office-download.js";
import {
  forgetPress,
  pressedHere,
  REFUSAL_SHOWN,
  refusedWords,
  rememberPress,
} from "./backup-download-notice.js";

const MISSING = "backup.download_missing";
/** Reasons that are the box's own, shown to everybody. */
const KEY: readonly string[] = ["no_key", "older_key"];
/** Refusals another press cannot end, which leave no button. */
const FINAL: readonly string[] = ["over_limit", ...KEY];

/** Download, for an administrator on the main box, sharing its row with the button it holds. The
 * box keeps one file for everybody. */
@customElement("dashboard-backup-download")
export class BackupDownloadButton extends LitElement {
  static override styles = [
    baseStyles,
    formMessageStyles,
    css`
      :host {
        display: block;
        container-type: inline-size;
      }
      .form-message {
        margin: 0 0 var(--wt-space-3);
      }
      p:focus {
        outline: none;
      }
      .buttons {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-3);
      }
      .now {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
      }
      .now:has(wt-button) {
        min-block-size: var(--wt-tap-min);
        margin-block-start: var(--wt-space-2);
      }
      .now > p {
        margin: 0;
        text-wrap: balance;
      }
      .now > wt-button {
        flex: none;
      }
      @container (max-width: 480px) {
        /* Halves while both labels fit, else one per line. */
        .buttons > wt-button,
        ::slotted(*) {
          flex: 1 1 0;
          min-inline-size: max-content;
        }
        .now {
          justify-content: space-between;
        }
        .now > wt-button {
          margin-inline-end: calc(-1 * var(--wt-space-4));
        }
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) startDownload: StartDownload = startBrowserDownload;
  @state() private file?: BackupDownloadDto;
  @state() private pending: "start" | "save" | "cancel" | "delete" | null = null;
  /** Why this person's last press failed; the file's own refusal is in `file`. */
  @state() private refusal = "";
  @state() private deleteRefusal = "";
  /** The file whose deletion is being asked about. */
  @state() private deleting: string | null = null;
  /** The box refuses this page every read; a press still says why. */
  @state() private unreadable = false;
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.requestUpdate();
      // Every read from this page's connection is refused alike.
      if (codeOf(error) !== "node.operation_page_required") return;
      this.unreadable = true;
      this.#queries.release("getBackupDownload");
    },
  );

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#queries
      .watch("getBackupDownload", [], (file) => void (this.file = file), { passive: true })
      .catch(() => undefined);
  }

  /** Answers the refusal, or "". The page then follows a fresh read, never the request's own answer,
   * which a later read may already have overtaken. */
  async #send(
    pending: NonNullable<typeof this.pending>,
    request: () => Promise<unknown>,
  ): Promise<string> {
    if (this.pending !== null) return "";
    this.pending = pending;
    this.refusal = "";
    this.deleteRefusal = "";
    let code = "";
    try {
      await request();
    } catch (error) {
      code = codeOf(error);
    }
    this.api.liveData.invalidate([{ type: "backup_download" }]);
    await this.#queries.settled("getBackupDownload");
    this.pending = null;
    return code;
  }

  async #start(): Promise<void> {
    if (divertToPhone()) return;
    this.refusal = await this.#send("start", async () => {
      const file = await this.api.startBackupDownload();
      if ("id" in file && file.askedByYou) rememberPress(file.id);
    });
  }

  async #save(id: string): Promise<void> {
    if (divertToPhone()) return;
    forgetPress();
    this.refusal = await this.#send("save", () => saveBackupFile(this.api, id, this.startDownload));
  }

  async #cancel(id: string): Promise<void> {
    // Cancel is about to be switched off, then go.
    this.renderRoot.querySelector<HTMLElement>("[data-test=backup-download]")!.focus();
    const code = await this.#send("cancel", () => {
      // Forgotten first: a file that is ready by now must not download by itself.
      forgetPress();
      return this.api.cancelBackupDownload(id);
    });
    // The file became ready, or ended, just before the press.
    if (code === MISSING) return;
    if (code !== "" && this.isConnected) rememberPress(id);
    this.refusal = code;
  }

  async #delete(id: string): Promise<void> {
    const code = await this.#send("delete", () => this.api.deleteBackupDownload(id));
    if (code === "" || code === MISSING) this.deleting = null;
    else this.deleteRefusal = code;
  }

  /** Why this person's file was refused, or why the box can prepare none for anybody. */
  #refused() {
    const file = this.pending === "start" ? undefined : this.file;
    if (file === undefined || !("cause" in file)) return null;
    return KEY.includes(file.cause) || ("id" in file && file.askedByYou) ? file : null;
  }

  #error(): string {
    const refused = this.#refused();
    if (this.refusal !== "" && !KEY.includes(refused?.cause ?? ""))
      return codeMessage(this.refusal);
    return refused === null ? "" : refusedWords(refused);
  }

  /** One button for every step but one, so the keyboard stays on it. */
  #button(): TemplateResult | typeof nothing {
    const file = this.file;
    const making = file?.status === "making" || this.pending === "start";
    const ready = !making && file?.status === "ready" ? file : null;
    if (FINAL.includes(this.#refused()?.cause ?? "")) return nothing;
    const unknown = codeMessage(this.refusal) === codeMessage("server.internal");
    const retry = !making && !ready && (this.refusal === "" ? this.#refused() !== null : unknown);
    return html`<wt-button
      variant="secondary"
      data-test="backup-download"
      ?loading=${making || (ready !== null && this.pending === "save")}
      ?disabled=${!making && file === undefined && !this.unreadable && !this.#queries.failing("getBackupDownload")}
      @click=${({ detail }: MouseEvent) =>
        void (ready ? detail < 2 && this.#save(ready.id) : this.#start())}
      >${making || retry ? nothing : html`<wt-icon name="download"></wt-icon>`}${
        making
          ? t("backup.download.preparing")
          : ready
            ? downloadLabel(ready.bytes)
            : retry
              ? readStateCopy(currentLocale()).retry
              : t("action.download")
      }</wt-button
    >`;
  }

  /** Where the button goes away, the keyboard on it moves to the message. */
  override willUpdate(): void {
    const held = this.shadowRoot?.activeElement;
    if (!(held instanceof HTMLElement) || held.dataset["test"] !== "backup-download") return;
    void this.updateComplete.then(() => {
      const message = this.renderRoot.querySelector<HTMLElement>(".form-message");
      if (held.isConnected || message === null) return;
      message.tabIndex = -1;
      message.focus();
    });
  }

  /** Tells the shell the red line shows this refusal, so its notice need not. */
  override updated(): void {
    const refused = this.#refused();
    const id = refused !== null && "id" in refused ? refused.id : undefined;
    const shown = { detail: id, bubbles: true, composed: true };
    if (id !== undefined) this.dispatchEvent(new CustomEvent(REFUSAL_SHOWN, shown));
  }

  /** Its status line is always on the page: a screen reader can miss one added with its words. */
  #now(): TemplateResult {
    const file = this.file;
    const line = (words: string, end?: string, press?: () => void) =>
      html`<div class="now">
        <p role="status" data-test="backup-download-line">${words}</p>
        ${
          end === undefined
            ? nothing
            : html`<wt-button
                variant="ghost"
                data-test="backup-download-end"
                ?disabled=${this.pending !== null}
                @click=${press}
                >${end}</wt-button
              >`
        }
      </div>`;
    const mine = file?.status === "making" && file.askedByYou;
    if (mine && (this.pending === "cancel" || pressedHere(file.id)))
      return line(t("backup.download.leave"), t("action.cancel"), () => void this.#cancel(file.id));
    if (file?.status === "ready")
      return line(
        fill("backup.download.ready", { time: clockTime(file.until) }),
        t("backup.download.delete"),
        () => (this.deleting = file.id),
      );
    return line("");
  }

  /** Always drawn, so it closes as usual when the file goes while it asks. */
  #question(): TemplateResult {
    const id = this.deleting ?? "";
    const heading = t("backup.download.delete_question");
    return html`<wt-delete-dialog
      .open=${this.file?.status === "ready" && this.file.id === id}
      .submitting=${this.pending === "delete"}
      .actionError=${this.deleteRefusal && codeMessage(this.deleteRefusal)}
      .impact=${{ target: { id, name: heading }, ends: [], removes: [], refusals: [] }}
      .copy=${{ heading, summary: () => ({ sentence: "", ends: [], irreversible: t("action.delete_warning") }), ends: "", refusals: "", cancel: t("action.cancel"), confirm: t("action.delete"), retry: "", loading: "", refusal: () => "" }}
      @wt-close=${() => {
        this.deleting = null;
        this.deleteRefusal = "";
      }}
      @wt-delete-confirm=${() => void this.#delete(id)}
    ></wt-delete-dialog>`;
  }

  override render(): TemplateResult {
    return html`${formMessage(this.#error())}
      <div class="buttons"><slot></slot>${this.#button()}</div>
      <slot name="below"></slot>
      ${this.#now()} ${this.#question()}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-backup-download": BackupDownloadButton;
  }
}
