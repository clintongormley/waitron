import { formatClockTime, formatMonthInSentence } from "@waitron/shared";
import { saveFileUrl } from "@waitron/ui";
import type { DashboardApi } from "./api/client.js";
import { currentLocale } from "./i18n/t.js";

export type StartDownload = (url: string) => void;

/** A link carrying `download` saves its target without leaving the page. */
export function startBrowserDownload(url: string): void {
  saveFileUrl(url, "");
}

/** `YYYY-MM` as the Invoices screen names it, such as "March 2026". */
export function monthName(month: string): string {
  return formatMonthInSentence(month, currentLocale());
}

/** Hours and minutes in the browser's own time zone. The shell reads no venue time zone, so this is
 * the venue's time only when the browser is set to the venue's zone. */
export function clockTime(iso: string): string {
  return formatClockTime(iso, undefined, currentLocale());
}

/** Starts the browser's download of the person's file for `month`, once the server still holds it
 * ready, and answers that file's id; otherwise throws `tax_office.download_missing`. */
export async function saveTaxOfficeFile(
  api: DashboardApi,
  month: string,
  start: StartDownload = startBrowserDownload,
): Promise<string> {
  const view = await api.getTaxOfficeMonthDownload();
  if (view.status !== "ready" || view.month !== month)
    throw { code: "tax_office.download_missing" };
  start(api.taxOfficeMonthFileUrl(view.id));
  return view.id;
}

/** Starts the browser's download of the box's backup file, once the server still holds it ready;
 * otherwise throws `backup.download_missing`. */
export async function saveBackupFile(api: DashboardApi, start: StartDownload): Promise<void> {
  const file = await api.getBackupDownload();
  if (file.status !== "ready") throw { code: "backup.download_missing" };
  start(api.backupDownloadFileUrl(file.id));
}
