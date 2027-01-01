import type { BackupDownloadDto } from "../api/backup-api.js";
import type { DashboardApi } from "../api/client.js";
import { fill, t } from "../i18n/t.js";
import { fileSize, saveBackupFile } from "../tax-office-download.js";
import {
  DownloadNotice,
  pressMemory,
  type DownloadNews,
  type Ready,
  type Refused,
} from "./download-notice.js";

/** Sent by the Backups page's red line, with the id of the refused file. */
export const REFUSAL_SHOWN = "backup-refusal-shown";
const backupPress = pressMemory("waitron-backup-download");
/** Whether Download was pressed in this tab for the file `id`, also before a reload. */
export const { here: pressedHere, remember: rememberPress, forget: forgetPress } = backupPress;

export const KEY: readonly string[] = ["no_key", "older_key"];
export const FINAL: readonly string[] = ["over_limit", ...KEY];

export function refusedWords(
  file: Omit<Refused<BackupDownloadDto>, "status" | "id" | "askedByYou">,
  step: string,
): string {
  let reason = t(`backup.download.page.${file.cause}`);
  if (FINAL.includes(file.cause)) return reason;
  if (file.neededBytes !== undefined && file.availableBytes !== undefined) {
    const [needed, free] = [fileSize(file.neededBytes), fileSize(file.availableBytes)];
    if (needed !== free) reason = fill("backup.download.page.no_room_figures", { needed, free });
  }
  return step ? `${reason} ${step}` : reason;
}

/** The shell's part of the backup file's Download. */
export class BackupDownloadNotice extends DownloadNotice<BackupDownloadDto> {
  protected readonly topic = "backup_download";
  protected readonly query = "getBackupDownload";
  protected readonly press = backupPress;
  protected readonly toast = "backup-download-toast";
  protected readonly button = "backup-download-save";

  constructor(
    private readonly destination: () => string,
    ...parts: ConstructorParameters<typeof DownloadNotice<BackupDownloadDto>>
  ) {
    super(...parts);
    this.shell.addEventListener(REFUSAL_SHOWN, (event) => {
      this.shownRefusal = (event as CustomEvent<string>).detail;
      if (this.notice?.kind === "refused") this.replace(null);
    });
  }

  protected url(api: DashboardApi, id: string): string {
    return api.backupDownloadFileUrl(id);
  }

  protected save({ id }: Ready<BackupDownloadDto>): Promise<void> {
    return saveBackupFile(this.shell.api, id, this.shell.startDownload);
  }

  protected hasStep(): boolean {
    return true;
  }

  protected words(notice: DownloadNews<BackupDownloadDto>): string {
    if (notice.kind !== "refused") return t("backup.download.notice_ready");
    const button = this.destination();
    return refusedWords(notice.file, button ? fill("backup.download.page.go", { button }) : "");
  }
}
