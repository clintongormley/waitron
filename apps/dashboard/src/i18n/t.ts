import { en, es, regionalDashboardCatalogues, type StringKey } from "./strings.js";
import { numberFormat } from "@waitron/shared";
import { currentLocale, makeT, registerCatalogue } from "@waitron/dashboard-kit";

// Registers the dashboard's base catalogue at load, before any t() runs.
export { setLocale, currentLocale, subscribeLocale, pickLocale } from "@waitron/dashboard-kit";

registerCatalogue({ en, es, ...regionalDashboardCatalogues });

export const t = makeT<StringKey>();

export function passwordVisibility() {
  return {
    show: t("login.show_password"),
    hide: t("login.hide_password"),
    shown: t("login.password_shown"),
    hidden: t("login.password_hidden"),
  };
}

/** Fills `{name}` placeholders; each value is inserted once, never re-read as a placeholder. */
export function fill(key: StringKey, values: Readonly<Record<string, string>>): string {
  return t(key).replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole);
}

export function pageRangeLabel(from: number, to: number, total: number): string {
  const { format } = numberFormat(currentLocale(), {});
  return fill("table.page_range", { from: format(from), to: format(to), total: format(total) });
}
