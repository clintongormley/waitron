import { formatAbsoluteTime, formatRecentMinute, staffCatalogueText } from "@waitron/shared";
import { WIZARD_LOCALE } from "../country-name.js";
import { catalogues, en, type StringKey } from "./strings.js";

// Module-level on purpose: the wizard shows one language at a time. setup-app sets it on connect,
// so this default governs only what renders before then.
let locale: string = WIZARD_LOCALE;

type LocaleListener = () => void;
const localeListeners = new Set<LocaleListener>();

/** Returns a disposer. */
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

export function t(key: StringKey, l: string = locale): string {
  return staffCatalogueText(l, (tag) => catalogues[tag]?.[key]) ?? en[key];
}

export function invalidFieldsMessage(count: number): string {
  if (count === 0) return "";
  return format(count === 1 ? "form.invalid_field" : "form.invalid_fields", { count });
}

export function passwordVisibility(l: string = locale) {
  return {
    show: t("admin.show_password", l),
    hide: t("admin.hide_password", l),
    shown: t("admin.password_shown", l),
    hidden: t("admin.password_hidden", l),
  };
}

/** `t(key)` with each `{name}` filled from `params`; a placeholder with no value is left as written. */
export function format(key: StringKey, params: Record<string, string | number>): string {
  return t(key).replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : placeholder,
  );
}

/** An ISO time as a date and time in the wizard's language, or null when it names no time. */
export function localTime(iso: string, style: "recent" | "absolute" = "recent"): string | null {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  const formatter = style === "absolute" ? formatAbsoluteTime : formatRecentMinute;
  return formatter(at, locale);
}
