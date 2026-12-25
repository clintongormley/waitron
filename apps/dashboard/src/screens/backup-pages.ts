import { html } from "lit";
import type { StringKey } from "../i18n/strings.js";
import { t } from "../i18n/t.js";
import { parentLink } from "../widgets/parent-link.js";

const TITLES = {
  scheduled: "backup.page.scheduled",
  continuous: "stream.status.state",
  pack: "recovery_pack.title",
  keys: "backup.page.keys",
  export: "backup.configuration.title",
} as const satisfies Record<string, StringKey>;

export type BackupPage = keyof typeof TITLES;

/** The page `view`, the word after `/backup/view/`, names; null, the front, where it names none or
 * one this person or this box does not have. */
export function backupPage(
  view: string | null,
  has: { canManage: boolean; onboardingIntent?: "demo" | "prepare" | "live" },
): BackupPage | null {
  switch (view) {
    case "scheduled":
      return view;
    case "continuous":
      return has.onboardingIntent === "demo" ? null : view;
    case "export":
      return has.onboardingIntent === "prepare" || has.onboardingIntent === "live" ? view : null;
    case "pack":
    case "keys":
      return has.canManage ? view : null;
    default:
      return null;
  }
}

export function backupPageHeading(page: BackupPage, back: () => void) {
  return html`${parentLink({
      href: "/backup",
      label: `${t("backup.title")} ›`,
      landmark: t("backup.title"),
      back,
    })}
    <h1 class="title">${t(TITLES[page])}</h1>`;
}
