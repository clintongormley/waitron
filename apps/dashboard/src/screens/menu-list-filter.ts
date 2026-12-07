import type { MenuStatus } from "../api/client.js";
import { t } from "../i18n/t.js";

export function menuStatusOptions() {
  return [
    { value: "published", label: t("menus.filter_published") },
    { value: "attention", label: t("menus.filter_attention") },
  ];
}

export function menuStatusChoices(status: MenuStatus | "loading" | "failed"): string[] {
  if (typeof status === "string") return [];
  return [
    ...(status.state !== "unpublished" ? ["published"] : []),
    ...(status.state !== "current" || status.clashes > 0 ? ["attention"] : []),
  ];
}
