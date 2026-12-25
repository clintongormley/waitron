import { html, nothing, type ReactiveControllerHost, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-toast.js";
import type { BackupDownloadDto } from "../api/backup-api.js";
import type { DashboardApi } from "../api/client.js";
import { DashboardQueries } from "../api/query-controller.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { fill, t } from "../i18n/t.js";
import { clockTime, saveBackupFile, type StartDownload } from "../tax-office-download.js";
import { goToLabel } from "./alert-format.js";

type Shell = ReactiveControllerHost &
  HTMLElement & { api: DashboardApi; startDownload: StartDownload; renderRoot: ParentNode };
type Notice =
  Extract<BackupDownloadDto, { status: "ready" | "refused" }> | { status: "unsaved"; code: string };

/** The shell's notice, on any page, of what became of the backup file this person asked for. */
export class BackupDownloadNotice {
  /** The last answer this sign-in. */
  #file?: BackupDownloadDto;
  #notice: Notice | null = null;
  #signIn = 0;
  readonly #queries: DashboardQueries;

  /** `closeToast` runs `close` and puts back focus the toast held; `spaceStep` is the button to
   * Backups, which runs what it is given as it leaves. */
  constructor(
    private readonly shell: Shell,
    private readonly closeToast: (toast: Element | null, close: () => void) => void,
    private readonly spaceStep: (close: () => void) => TemplateResult,
  ) {
    this.#queries = new DashboardQueries(
      shell,
      () => shell.api,
      () => undefined,
    );
    shell.addEventListener("backup-download-saved", () => this.#closeReady());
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
    this.#replace(null);
  }

  #apply(file: BackupDownloadDto): void {
    const last = this.#file;
    this.#file = file;
    // The sign-in's first read is not news: a reload must not repeat a notice.
    if (last === undefined) return;
    if (file.status === "making") this.#replace(null);
    if (file.status !== "ready") this.#closeReady();
    if (file.status !== "ready" && file.status !== "refused") return;
    if (!file.askedByYou || (last.status === file.status && last.id === file.id)) return;
    this.#replace(file);
  }

  #closeReady(): void {
    if (this.#notice?.status === "ready") this.#replace(null);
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
    if (notice.status === "ready")
      return fill("backup.download.notice_ready", { time: clockTime(notice.until) });
    return notice.cause === "unknown"
      ? t("backup.download.notice_failed")
      : t(`backup.download.refused.${notice.cause}`);
  }

  #action(): TemplateResult | typeof nothing {
    const notice = this.#notice;
    if (notice?.status === "ready")
      return html`<wt-button
        slot="action"
        variant="secondary"
        data-test="backup-download-save"
        @click=${(event: Event) => {
          event.stopPropagation();
          void this.#save();
        }}
        >${t("tax_office.save_file")}</wt-button
      >`;
    return notice?.status === "refused" && notice.cause === "no_room"
      ? this.spaceStep(() => this.#replace(null))
      : nothing;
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

/** Space is freed on Backups; a session that cannot open it is offered an administrator's sign-in. */
export function freeSpaceStep(step: {
  canOpen: boolean;
  open: () => void;
  signIn: () => void;
}): TemplateResult {
  return html`<wt-button
    slot="action"
    variant="secondary"
    data-test=${step.canOpen ? "tax-office-go-to-backups" : "tax-office-admin-sign-in"}
    @click=${(event: Event) => {
      event.stopPropagation();
      if (step.canOpen) step.open();
      else step.signIn();
    }}
    >${step.canOpen ? goToLabel("backup") : t("staff.sign_in_as_admin")}</wt-button
  >`;
}
