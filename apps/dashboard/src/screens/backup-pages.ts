import type { StringKey } from "../i18n/strings.js";

export const BACKUP_PAGE_TITLES = {
  scheduled: "backup.page.scheduled",
  continuous: "stream.status.state",
  pack: "recovery_pack.title",
  keys: "backup.page.keys",
  export: "backup.configuration.title",
} as const satisfies Record<string, StringKey>;

export type BackupPage = keyof typeof BACKUP_PAGE_TITLES;

/** The page `view`, the word after `/backup/view/`, names; null, the front, where it names none or
 * one this person or this box does not have. */
export function backupPage(
  view: string | null,
  has: { canManage: boolean; onboardingIntent?: "demo" | "prepare" | "live" },
): BackupPage | null {
  const pages: Record<BackupPage, boolean> = {
    scheduled: true,
    continuous: has.onboardingIntent !== "demo",
    export: has.onboardingIntent === "prepare" || has.onboardingIntent === "live",
    pack: has.canManage,
    keys: has.canManage,
  };
  return (Object.keys(pages) as BackupPage[]).find((page) => page === view && pages[page]) ?? null;
}
