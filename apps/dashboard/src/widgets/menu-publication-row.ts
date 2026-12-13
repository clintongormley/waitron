import { html } from "lit";
import { formatAbsoluteDate, formatRecentMinute } from "@waitron/shared";
import { wordsLocale } from "@waitron/dashboard-kit";
import type { LocalTime, MenuPublicationsAnswer } from "../api/client.js";
import { fill } from "../i18n/t.js";

type Edition = MenuPublicationsAnswer["editions"][number];

function screenLocale(): string {
  const locale = wordsLocale("menu_publications.time");
  if (locale === "en") return "en-GB";
  if (locale === "es") return "es-ES";
  return locale;
}

/** A venue-local `YYYY-MM-DD` in the screen language ("8 Oct 2026"). */
export function localDateWords(value: string): string {
  return formatAbsoluteDate(value, screenLocale());
}

/** A venue-local time in the screen language ("8 Oct 2026, 08:00"), its offset added only when the
 * venue clock shows that minute twice. */
export function localTimeWords(local: LocalTime): string {
  const date = localDateWords(local.date);
  const words = fill("menu_publications.time", { date, time: local.time });
  return withRepeatedOffset(local, words);
}

function withRepeatedOffset(local: LocalTime, words: string): string {
  return local.repeated
    ? fill("menu_publications.repeated_time", { time: words, offset: local.offset })
    : words;
}

export function versionWords(edition: Edition): string {
  return fill("menu_publications.version", { number: String(edition.number) });
}

export function scheduledVersion(edition: Edition) {
  return html`<span data-test=${`version-${edition.versionId}`}>${versionWords(edition)}</span>`;
}

export function scheduledTime({ versionId, local, activatesAt }: Edition, timeZone: string) {
  const time = formatRecentMinute(activatesAt, screenLocale(), { timeZone });
  return html`<span data-test=${`time-${versionId}`}>${withRepeatedOffset(local, time)}</span>`;
}
