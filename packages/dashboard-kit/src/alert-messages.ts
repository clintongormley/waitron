import {
  formatAbsoluteDate,
  formatBytes,
  formatDuration,
  formatMoney,
  formatMonthTitle,
  numberFormat,
  formatPercent,
  formatRecentMinute,
} from "@waitron/shared";
import { formatVenueZone } from "./date-format.js";
import { currentLocale, pickLocale } from "./i18n.js";
import { GENERIC_ALERT } from "./strings.js";

export { formatBytes };

/** `{name}` is filled with the param as it is; `{name:count}` groups a number in the requested language;
 * `{name:percent}` formats a number in percentage points (12 gives 12% in English);
 * `{name:money}` writes a decimal-string param as
 * euros, the way the requested language writes them; `{name:month}` writes a `YYYY-MM` param as its
 * month and year, to start a sentence; `{name:date}` writes a `YYYY-MM-DD` param as
 * that calendar day, the way the requested language writes it; `{name:bytes}` writes a number of
 * bytes as gigabytes, megabytes or kilobytes, the way the requested language writes them;
 * `{name:minute}` writes an instant in the browser's zone and the requested language;
 * `{name:duration}` writes a number of
 * milliseconds, either sign, as its two largest non-zero whole units from days to seconds (tenths
 * of a second below one), in the requested language;
 * `{name:zone}` writes a time zone in words, in the requested language;
 * `{name:list}` writes the words a registered word list gives the param's value, with their own
 * slots filled from the same params, except a word list, which shows a dash so no list can name itself.
 * A variant is chosen by its param being `true`: a `replace` variant's words stand instead of the
 * message, and otherwise each `append` variant's words follow it. `one` words stand instead of the
 * message's own when the param they name is the number 1; variants apply over them as usual. */
export type AlertMessageTable = Readonly<Record<string, AlertMessageEntry>>;

type Words = { readonly en: string; readonly es: string };

export type AlertMessageEntry = Words & {
  readonly items?: Omit<AlertMessageEntry, "items"> & { readonly param: string };
  readonly one?: Words & { readonly param: string };
  readonly variants?: Readonly<Record<string, Words & { readonly mode: "replace" | "append" }>>;
};

/** Words for each value a param can take, and `otherwise` for any value the list does not name. */
export type AlertWordLists = Readonly<
  Record<string, { readonly words: Readonly<Record<string, Words>>; readonly otherwise: Words }>
>;

const messages: Record<string, AlertMessageEntry> = {};
const wordLists: Record<string, AlertWordLists[string]> = {};

export function registerAlertMessages(table: AlertMessageTable): void {
  Object.assign(messages, table);
}

export function registerAlertWords(lists: AlertWordLists): void {
  Object.assign(wordLists, lists);
}

export function hasAlertMessage(code: string): boolean {
  return Object.hasOwn(messages, code);
}

const DECIMAL = /^-?\d+(?:\.\d+)?$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH = /^\d{4}-(?:0[1-9]|1[0-2])$/;
const DATE_LOCALES = {
  en: "en-GB",
  es: "es-ES",
  "ca-ES": "ca-ES",
  "ca-ES-valencia": "ca-ES-valencia",
  "gl-ES": "gl-ES",
  "eu-ES": "eu-ES",
};

// `en` alone writes "Oct 25, 2026"; the alert's wording is written for "25 Oct 2026". The day is
// read and written at UTC so the reader's own zone cannot move it.
function formatDay(value: unknown, l: string): string {
  if (typeof value !== "string") return "—";
  const m = DAY.exec(value);
  if (!m) return "—";
  const at = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (at.toISOString().slice(0, 10) !== value) return "—";
  return formatAbsoluteDate(value, pickLocale(DATE_LOCALES, l));
}

function formatMinute(value: unknown, l: string): string {
  if (typeof value !== "string") return "—";
  const at = new Date(value);
  if (Number.isNaN(at.getTime()) || at.toISOString() !== value) return "—";
  // This text also goes straight into toast messages, where a date and time must wrap together.
  return formatRecentMinute(at, pickLocale(DATE_LOCALES, l)).replaceAll(" ", "\u00a0");
}

function formatParam(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean")
    return String(value);
  return JSON.stringify(value);
}

function chooseTemplate(
  entry: AlertMessageEntry,
  params: Readonly<Record<string, unknown>>,
  l: string,
): string {
  const chosen = Object.entries(entry.variants ?? {}).filter(([name]) => params[name] === true);
  const replacing = chosen.find(([, variant]) => variant.mode === "replace");
  if (replacing) return pickLocale(replacing[1], l);
  const base = entry.one && params[entry.one.param] === 1 ? entry.one : entry;
  return [base, ...chosen.map(([, variant]) => variant)].map((w) => pickLocale(w, l)).join(" ");
}

function fillSlots(
  template: string,
  params: Readonly<Record<string, unknown>>,
  l: string,
  withWordLists: boolean,
): string {
  return template.replace(
    /\{([A-Za-z0-9_]+)(?::([a-z_]+))?\}/g,
    (_match, name: string, kind: string | undefined) => {
      const value = Object.hasOwn(params, name) ? params[name] : undefined;
      if (kind === "count") {
        return typeof value === "number"
          ? numberFormat(l, { useGrouping: true }).format(value)
          : formatParam(value);
      }
      if (kind === "money") {
        return typeof value === "string" && DECIMAL.test(value)
          ? formatMoney(value, l)
          : formatParam(value);
      }
      if (kind === "date") return formatDay(value, l);
      if (kind === "month")
        return typeof value === "string" && MONTH.test(value)
          ? formatMonthTitle(value, pickLocale(DATE_LOCALES, l))
          : "—";
      if (kind === "bytes") return formatBytes(value, l);
      if (kind === "percent")
        return typeof value === "number" && Number.isFinite(value) ? formatPercent(value, l) : "—";
      if (kind === "minute") return formatMinute(value, l);
      if (kind === "duration") return formatDuration(value, l);
      if (kind === "zone")
        return typeof value === "string"
          ? formatVenueZone(value, pickLocale(DATE_LOCALES, l))
          : formatParam(null);
      if (kind === undefined) return formatParam(value);
      if (!withWordLists || !Object.hasOwn(wordLists, kind)) return formatParam(null);
      const list = wordLists[kind]!;
      const words = pickLocale(
        typeof value === "string" && Object.hasOwn(list.words, value)
          ? list.words[value]!
          : list.otherwise,
        l,
      );
      return fillSlots(words, params, l, false);
    },
  );
}

export function alertMessage(
  code: string,
  params: Readonly<Record<string, unknown>>,
  l: string = currentLocale(),
): string {
  return alertWords(hasAlertMessage(code) ? messages[code]! : GENERIC_ALERT, params, l);
}

/** Fills `entry` as `alertMessage` fills a registered alert's words. */
export function alertWords(
  entry: AlertMessageEntry,
  params: Readonly<Record<string, unknown>>,
  l: string = currentLocale(),
): string {
  const message = fillSlots(chooseTemplate(entry, params, l), params, l, true);
  const items = entry.items === undefined ? undefined : params[entry.items.param];
  if (entry.items === undefined || !Array.isArray(items)) return message;
  return [
    message,
    ...items
      .filter(
        (item): item is Record<string, unknown> =>
          item !== null && typeof item === "object" && !Array.isArray(item),
      )
      .map((item) => alertWords(entry.items!, item, l)),
  ].join(" ");
}
