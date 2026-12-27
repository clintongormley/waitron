import { formatAbsoluteDate } from "@waitron/shared/src/date-time.js";
import { fillTemplate } from "./fill-template.js";
import { BACKUP_STOPPED_EMAIL_WORDS } from "./i18n/backup.js";
import { mailWords, type RegionalMailLocale } from "./i18n/mail-words.js";

type Place = keyof (typeof BACKUP_STOPPED_EMAIL_WORDS)["en"]["places"];

/** Days are `YYYY-MM-DD` in the venue's zone. Waitron Cloud refuses any other shape: an entry
 * in `failing` has `lastGood` or `failingSince`; one in `others` has `lastGood`, or `upToDate` for
 * the continuous copy and the copy on the spare box. */
export interface BackupState {
  place: Place;
  lastGood?: string;
  failingSince?: string;
  refused?: true;
  upToDate?: true;
}
export type BackupEmailFacts = { backupsUrl?: string } & (
  | { code: "backup.overdue"; failing: BackupState[]; others: BackupState[] }
  | {
      code: "backup.resumed";
      working: { place: Place; day: string }[];
      failing: { place: Place }[];
    }
);

export function backupEmailWords(
  facts: BackupEmailFacts,
  language: "en" | "es" | RegionalMailLocale | "gl-ES",
  locale: string,
): { subject: string; text: string } {
  const words = mailWords(BACKUP_STOPPED_EMAIL_WORDS, language);
  const list = ([one, many]: readonly [string, string], places: string[], gap: string) =>
    places.length === 0
      ? []
      : [fillTemplate(places.length === 1 ? one : many, { places: places.join(gap) })];
  const link = facts.backupsUrl === undefined ? "" : `\n\n${words.link} ${facts.backupsUrl}`;
  const name = ({ place }: { place: Place }) => words.places[place];
  const state = ({ lastGood, failingSince }: Omit<BackupState, "place">) => {
    const day = lastGood ?? failingSince;
    if (day === undefined) return words.upToDate;
    const template = lastGood === undefined ? words.failingSince : words.lastGood;
    return fillTemplate(template, { date: formatAbsoluteDate(day, locale) });
  };
  if (facts.code === "backup.resumed") {
    const working = facts.working.map((at) => `${name(at)}, ${state({ lastGood: at.day })}`);
    const text = [
      ...list(words.working, working, "; "),
      ...list(words.failing, facts.failing.map(name), ", "),
    ];
    return { subject: words.resumedSubject, text: text.join(" ") + link };
  }
  const text = [
    words.heading[facts.failing.length === 1 ? 0 : 1],
    ...facts.failing.map(
      (at) => `${name(at)}: ${state(at)}.` + (at.refused ? ` ${words.refused}` : ""),
    ),
    ...list(
      [words.others, words.others],
      facts.others.map((at) => `${name(at)}, ${state(at)}`),
      "; ",
    ),
  ];
  return { subject: words.overdueSubject, text: text.join("\n\n") + link };
}
