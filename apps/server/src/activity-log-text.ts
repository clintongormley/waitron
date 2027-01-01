import type { ActivityEntry } from "@waitron/db";
import type { SupportedLocale } from "@waitron/shared";
import { activityWords } from "./i18n/activity-log.js";

export function activityText(entry: ActivityEntry, locale: SupportedLocale) {
  const words = activityWords[locale];
  switch (entry.kind) {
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
