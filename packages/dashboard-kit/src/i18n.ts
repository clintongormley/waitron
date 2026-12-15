import { FALLBACK_LOCALE, staffCatalogueText, type RegionalStaffText } from "@waitron/shared";
import { TABLE_CUSTOMISATION_STRINGS } from "./strings.js";

// The dashboard's shared i18n resolver: module-level locale state, a pub/sub for live switches, and a
// mutable catalogue registry a module fills at load — so a module UI can contribute its own strings
// without the kit importing the app's string table.

type Strings = Record<string, string>;
type Catalogue = Record<"en" | "es", Strings> & Partial<Record<keyof RegionalStaffText, Strings>>;

const catalogues: Record<string, Strings> = {
  en: { ...TABLE_CUSTOMISATION_STRINGS.en },
  es: { ...TABLE_CUSTOMISATION_STRINGS.es },
  "ca-ES": { ...TABLE_CUSTOMISATION_STRINGS["ca-ES"] },
  "gl-ES": { ...TABLE_CUSTOMISATION_STRINGS["gl-ES"] },
};

let locale: string = FALLBACK_LOCALE;

type LocaleListener = () => void;
const localeListeners = new Set<LocaleListener>();

/** Subscribe to locale changes; returns a disposer. A LocaleChangeController requestUpdate()s on a live
 * switch (setLocale is module-global, so a switch must repaint the tree). */
export function subscribeLocale(listener: LocaleListener): () => void {
  localeListeners.add(listener);
  return () => localeListeners.delete(listener);
}

export function setLocale(l: string): void {
  locale = l;
  for (const listener of localeListeners) listener();
}

export function currentLocale(): string {
  return locale;
}

/** Merge a module's strings into the registry. Called at module load, before any t(). */
export function registerCatalogue(cat: Catalogue): void {
  Object.assign(catalogues.en, cat.en);
  Object.assign(catalogues.es, cat.es);
  for (const tag of ["ca-ES", "ca-ES-valencia", "gl-ES"] as const) {
    const strings = cat[tag];
    if (strings) Object.assign((catalogues[tag] ??= {}), strings);
  }
}

function languageOf(l: string): string {
  const dash = l.indexOf("-");
  return dash === -1 ? l : l.slice(0, dash);
}

function catalogueReader(key: string): (tag: string) => string | undefined {
  return (tag) => {
    const strings = Object.hasOwn(catalogues, tag) ? catalogues[tag] : undefined;
    return strings && Object.hasOwn(strings, key) ? strings[key] : undefined;
  };
}

export function t(key: string, l: string = locale): string {
  const read = catalogueReader(key);
  return staffCatalogueText(l, read) ?? read(languageOf(l)) ?? read("en") ?? key;
}

/** The locale whose words `t(key, l)` shows: `l` itself, or `"en"` where `l` has none for `key`. */
export function wordsLocale(key: string, l: string = locale): string {
  const read = catalogueReader(key);
  return (staffCatalogueText(l, read) ?? read(languageOf(l))) === undefined ? "en" : l;
}

/** A typed t() bound to a caller's own key union — the app narrows this to its StringKey. */
export function makeT<K extends string>(): (key: K, l?: string) => string {
  return (key, l) => t(key, l);
}

type Name = { en: string; es: string } & RegionalStaffText;

export function pickLocale(entry: Name, l: string = locale): string {
  const read = (tag: string) =>
    Object.hasOwn(entry, tag) ? (entry as Record<string, string>)[tag] : undefined;
  return staffCatalogueText(l, read) ?? read(languageOf(l)) ?? entry.en;
}

export type NameTable = Record<string, Name>;

/** An unrecognised token can be the name of an inherited property, such as `constructor`. */
export function resolveNameTable(table: NameTable, value: string, l: string = locale): string {
  return Object.hasOwn(table, value) ? pickLocale(table[value]!, l) : value;
}
