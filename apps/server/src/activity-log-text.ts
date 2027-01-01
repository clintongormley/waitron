import type { ActivityEntry } from "@waitron/db";
import { formatAbsoluteDate, type SupportedLocale } from "@waitron/shared";
import { activityWords } from "./i18n/activity-log.js";

export function activityText(entry: ActivityEntry, locale: SupportedLocale, timeZone: string) {
  const words = activityWords[locale];
  switch (entry.kind) {
    case "dashboard.signed_in":
      return { group: "logins", sentence: words.login, detail: words[entry.data.method] };
    case "dashboard.signed_out":
      return {
        group: "logins",
        sentence:
          entry.personId !== entry.subjectId && entry.subjectPersonName
            ? words.logoutOther(entry.subjectPersonName)
            : words.logout,
      };
    case "backup.master_key_checked":
      return {
        group: "box",
        sentence: words.checked(formatAbsoluteDate(entry.data.archiveAt, locale, timeZone)),
      };
    case "upgrade.allow_requested":
      return { group: "box", sentence: words.allow(entry.data.version) };
    case "upgrade.withdrawn":
      return { group: "box", sentence: words.withdraw(entry.data.version) };
    case "venue.live_started":
      return { group: "box", sentence: words.live };
    case "membership.node_removed":
      return { group: "box", sentence: words.removed };
    case "membership.node_cleared":
      return { group: "box", sentence: words.cleared };
    case "handover.return_abandoned":
      return { group: "box", sentence: words.abandoned };
    case "handover.reset_ordered":
      return { group: "box", sentence: words.reset };
    case "handover.reset_acknowledged":
      return { group: "box", sentence: words.confirmed };
    case "backup.downloaded":
      return { group: "downloads", sentence: words.download };
    case "settings.saved":
      if (entry.personId && entry.subjectId === "backup")
        return { group: "settings", sentence: words.backups };
      break;
    case "credentials.removed":
      if (entry.subjectId === "backup.archive")
        return { group: "settings", sentence: words.archiveRemoved };
  }
  return undefined;
}
