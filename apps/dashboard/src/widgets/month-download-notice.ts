import type { DashboardApi } from "../api/client.js";
import type { MonthDownloadDto } from "../api/reporting-api.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { currentLocale, fill } from "../i18n/t.js";
import { monthName, saveTaxOfficeFile } from "../tax-office-download.js";
import {
  DownloadNotice,
  pressMemory,
  type DownloadNews,
  type Ready,
  type Refused,
} from "./download-notice.js";

/** The file this tab's Download was pressed for on Invoices. */
export const monthPress = pressMemory("waitron-tax-office-download");

/** The shell's part of the Tax agency month's file, which Invoices shows as this last read it. */
export class MonthDownloadNotice extends DownloadNotice<MonthDownloadDto> {
  protected readonly topic = "tax_office_download";
  protected readonly query = "getTaxOfficeMonthDownload";
  protected readonly press = monthPress;
  protected readonly toast = "tax-office-toast";
  protected readonly button = "tax-office-save";
  protected override readonly requestEnds = true;
  /** The ready file Invoices offers too, also once the notice is closed. */
  #offered: string | null = null;

  #observer?: IntersectionObserver;

  readonly watchLine = (line?: Element): void => {
    this.#observer?.disconnect();
    this.#observer = undefined;
    this.lineVisible = !!line;
    if (line) {
      this.#observer = new IntersectionObserver(([entry], observer) => {
        if (observer !== this.#observer) return;
        this.lineVisible = entry!.isIntersecting;
        if (this.lineVisible && this.notice?.kind === "refused")
          this.replace(this.notice, { preventScroll: true });
        else this.shell.requestUpdate();
      });
      this.#observer.observe(line);
    }
    this.shell.requestUpdate();
  };

  dismissRefusal(): void {
    if (this.notice?.kind === "refused") this.replace(null);
  }

  get monthFile(): MonthDownloadDto {
    return this.file ?? { status: "none" };
  }

  /** The file that has no line on Invoices: prepared for a press in another tab, or ready and
   * taken or still downloading by itself. */
  get settled(): string | null {
    const file = this.file;
    if (file?.status === "building") return monthPress.here(file.id) ? null : file.id;
    return file?.status === "ready" && file.id !== this.#offered ? file.id : null;
  }

  /** The answer to a press on Invoices. */
  requested(view: MonthDownloadDto): void {
    if ("id" in view) monthPress.remember(view.id);
    // A read that already saw this file is newer; it only did not know of the press.
    if (this.file && "id" in this.file && "id" in view && this.file.id === view.id) this.reread();
    else this.apply(view);
  }

  settle(id: string): void {
    this.#withdraw(id);
    if (this.notice?.kind === "ready" && this.notice.file.id === id) this.replace(null);
    this.shell.requestUpdate();
  }

  #withdraw(id: string): void {
    if (this.#offered === id) this.#offered = null;
  }

  protected override apply(file: MonthDownloadDto): void {
    const last = this.file;
    super.apply(file);
    if (file.status !== "ready" || file.fileRequestedByYou) this.#offered = null;
    // Only the tab that pressed tells of a restart: to another, a file taken at once looks the same.
    if (file.status === "none" && last?.status === "building" && monthPress.here(last.id))
      this.replace({ kind: "restarted", month: last.month });
    this.shell.requestUpdate();
  }

  protected override offer(file: Ready<MonthDownloadDto>): void {
    this.#offered = file.id;
    super.offer(file);
  }

  protected url(api: DashboardApi, id: string): string {
    return api.taxOfficeMonthFileUrl(id);
  }

  protected async save({ id, month }: Ready<MonthDownloadDto>): Promise<void> {
    try {
      await saveTaxOfficeFile(this.shell.api, month, this.shell.startDownload);
      this.#withdraw(id);
    } catch (error) {
      if (codeOf(error) === "tax_office.download_missing") this.#withdraw(id);
      throw error;
    }
  }

  protected hasStep({ refusal }: Refused<MonthDownloadDto>): boolean {
    return refusal !== null;
  }

  protected words(notice: DownloadNews<MonthDownloadDto>): string {
    if (notice.kind === "restarted")
      return fill("tax_office.notice_restarted", { month: monthName(notice.month) });
    const month = monthName(notice.file.month);
    if (notice.kind === "ready") return fill("tax_office.notice_not_downloaded", { month });
    const { refusal } = notice.file;
    return refusal === null
      ? fill("tax_office.notice_failed", { month })
      : codeMessage(refusal.code, currentLocale(), refusal.params);
  }
}
