import { html, nothing, type ReactiveControllerHost, type TemplateResult } from "lit";
import { TickingClock } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-toast.js";
import type { BackupDownloadDto } from "../api/backup-api.js";
import type { DashboardApi } from "../api/client.js";
import { DashboardQueries } from "../api/query-controller.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { fill, t } from "../i18n/t.js";
import {
  downloadLabel,
  fileSize,
  saveBackupFile,
  type StartDownload,
} from "../tax-office-download.js";

type Shell = ReactiveControllerHost &
  HTMLElement & { api: DashboardApi; startDownload: StartDownload; renderRoot: ParentNode };
type Ready = Extract<BackupDownloadDto, { status: "ready" }>;
type Refused = Extract<BackupDownloadDto, { status: "refused" }>;
type Notice = Ready | Refused | { status: "unsaved"; code: string };

/** Sent by the Backups page's red line, with the id of the refused file. */
export const REFUSAL_SHOWN = "backup-refusal-shown";
const PRESSED = "waitron-backup-download";
/** Whether Download was pressed in this tab for the file `id`, also before a reload. */
export const pressedHere = (id: string) => sessionStorage.getItem(PRESSED) === id;
export const rememberPress = (id: string) => sessionStorage.setItem(PRESSED, id);
const forgetPress = () => sessionStorage.removeItem(PRESSED);

const untaken = (file: BackupDownloadDto | undefined): file is Ready =>
  file?.status === "ready" && file.askedByYou && !file.fileRequestedByYou;

/** Why the file was refused, with the room it needs and has where those read differently. */
export function refusedWords(file: Refused): string {
  if (file.cause === "unknown") return codeMessage("server.internal");
  if (file.neededBytes !== undefined && file.availableBytes !== undefined) {
    const [needed, free] = [fileSize(file.neededBytes), fileSize(file.availableBytes)];
    if (needed !== free) return fill("backup.download.refused.no_room_figures", { needed, free });
  }
  return t(`backup.download.refused.${file.cause}`);
}

/** Downloads the backup file by itself in the tab where Download was pressed, on any page, and
 * draws the shell's notice of a file nothing took or that was refused. */
export class BackupDownloadNotice {
  /** The last answer this sign-in. */
  #file?: BackupDownloadDto;
  #notice: Notice | null = null;
  #shownRefusal = "";
  #signIn = 0;
  readonly #queries: DashboardQueries;
  readonly #late: TickingClock;

  /** `closeToast` runs `close` and puts back focus the toast held; `spaceStep` is the button to
   * Backups, if not already there, which runs what it is given as it leaves. */
  constructor(
    private readonly shell: Shell,
    private readonly closeToast: (toast: Element | null, close: () => void) => void,
    private readonly spaceStep: (close: () => void) => TemplateResult | typeof nothing,
  ) {
    this.#queries = new DashboardQueries(
      shell,
      () => shell.api,
      () => undefined,
    );
    this.#late = new TickingClock(shell, 10_000, undefined, { startOnConnect: false });
    shell.addEventListener(REFUSAL_SHOWN, (event) => {
      this.#shownRefusal = (event as CustomEvent<string>).detail;
      if (this.#notice?.status === "refused") this.#replace(null);
    });
  }

  watch(allowed: boolean): void {
    if (!allowed) return this.clear();
    void this.#queries
      .watch("getBackupDownload", [], (file) => this.#apply(file), { passive: true })
      .catch(() => undefined);
  }

  clear(): void {
    this.#signIn += 1;
    this.#queries.release("getBackupDownload");
    this.#file = undefined;
    this.#late.stop();
    forgetPress();
    this.#replace(null);
  }

  #apply(file: BackupDownloadDto): void {
    const last = this.#file;
    this.#file = file;
    const waiting = untaken(file);
    const pressed = "id" in file && pressedHere(file.id);
    if (file.status === "making") this.#replace(null);
    if (!waiting) {
      this.#late.stop();
      if (this.#notice?.status === "ready") this.#replace(null);
    }
    if (waiting && pressed) void this.#take(file.id);
    if (JSON.stringify(last) === JSON.stringify(file)) return;
    if (!waiting && !(pressed && file.status === "making")) forgetPress();
    if (waiting && (last !== undefined || pressed)) this.#late.schedule(() => void this.#offer());
    else if (waiting) this.#replace(file);
    // The sign-in's first read of a refusal is not news: a reload must not repeat it.
    else if (file.status === "refused" && file.askedByYou && last !== undefined)
      if (file.id !== this.#shownRefusal) this.#replace(file);
  }

  /** The lock is kept for the life of the page: a copy of this tab has the same memory of the
   * press, and sees the file ready at the same moment. */
  async #take(id: string): Promise<void> {
    const api = this.shell.api.background ?? this.shell.api;
    await navigator.locks
      .request(`waitron-backup-download-${id}`, { ifAvailable: true }, async (lock) => {
        if (lock === null) return;
        const file = await api.getBackupDownload();
        if (!untaken(file) || file.id !== id || !pressedHere(id)) return;
        forgetPress();
        this.shell.startDownload(api.backupDownloadFileUrl(id));
        await new Promise(() => undefined);
      })
      .catch(() => undefined);
  }

  /** Offers the file, should the box still say that no request for it came. */
  async #offer(): Promise<void> {
    this.shell.api.liveData.invalidate([{ type: "backup_download" }]);
    await this.#queries.settled("getBackupDownload");
    if (untaken(this.#file)) this.#replace(this.#file);
  }

  #replace(next: Notice | null): void {
    this.closeToast(
      this.shell.renderRoot.querySelector("[data-test=backup-download-toast]"),
      () => {
        this.#notice = next;
        this.shell.requestUpdate();
      },
    );
  }

  async #save(): Promise<void> {
    const signIn = this.#signIn;
    let next: Notice | null = null;
    try {
      await saveBackupFile(this.shell.api, this.shell.startDownload);
    } catch (error) {
      next = { status: "unsaved", code: codeOf(error) };
    }
    if (signIn === this.#signIn) this.#replace(next);
  }

  #message(): string {
    const notice = this.#notice;
    if (notice === null) return "";
    if (notice.status === "unsaved") return codeMessage(notice.code);
    if (notice.status === "ready") return t("backup.download.notice_ready");
    return notice.cause === "unknown" ? t("backup.download.notice_failed") : refusedWords(notice);
  }

  #action(): TemplateResult | typeof nothing {
    const notice = this.#notice;
    if (notice?.status === "ready")
      return noticeButton(
        "backup-download-save",
        downloadLabel(notice.bytes),
        () => void this.#save(),
      );
    return notice?.status === "refused" ? this.spaceStep(() => this.#replace(null)) : nothing;
  }

  view(): TemplateResult {
    const notice = this.#notice;
    return html`<wt-toast
      data-test="backup-download-toast"
      .open=${notice !== null}
      .message=${this.#message()}
      .duration=${0}
      tone=${notice === null || notice.status === "ready" ? "info" : "error"}
      close-label=${t("action.close")}
      @wt-close=${(event: Event) => {
        if (event.target === event.currentTarget) this.#replace(null);
      }}
      >${this.#action()}</wt-toast
    >`;
  }
}

/** A download notice's one button; its press stays inside the notice. */
export function noticeButton(name: string, label: string, press: () => void): TemplateResult {
  return html`<wt-button
    slot="action"
    variant="secondary"
    data-test=${name}
    @click=${(event: Event) => {
      event.stopPropagation();
      press();
    }}
    >${label}</wt-button
  >`;
}
