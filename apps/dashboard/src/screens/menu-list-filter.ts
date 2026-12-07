import type { TableFilterTag } from "@waitron/ui";
import { t } from "../i18n/t.js";

// The menus needing a publish come first.
const STATUS_FILTERS = {
  all: "menus.filter_all",
  published: "menus.filter_published",
  attention: "menus.filter_attention",
} as const;

export type MenuStatusFilter = keyof typeof STATUS_FILTERS;

export function menuStatusOptions() {
  return Object.entries(STATUS_FILTERS).map(([value, label]) => ({ value, label: t(label) }));
}

export function menuStatusTags(status: MenuStatusFilter, remove: () => void): TableFilterTag[] {
  return status === "all"
    ? []
    : [{ key: "status", label: t("menus.status"), choice: t(STATUS_FILTERS[status]), remove }];
}
