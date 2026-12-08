import type { DeleteDialogCopy } from "@waitron/ui";
import { codeMessage } from "../i18n/codes.js";
import { fill, t } from "../i18n/t.js";
import { countOf } from "./count-text.js";

export function courseDeleteCopy(name: string): DeleteDialogCopy {
  return {
    heading: fill("kitchen.delete_course", { name }),
    nameInHeading: true,
    refusals: t("kitchen.delete_course_refusals"),
    ends: t("kitchen.delete_course_ends"),
    removes: t("kitchen.delete_course_removes"),
    irreversible: t("printers.delete_irreversible"),
    cancel: t("action.cancel"),
    confirm: t("action.delete"),
    retry: t("printers.delete_retry"),
    loading: t("printers.delete_loading"),
    item: (item) => {
      switch (item.key) {
        case "course_set_menu_lines":
          return countOf("kitchen.delete_course_set_menu_lines", item.count);
        default:
          return countOf("kitchen.delete_course_products", item.count);
      }
    },
    refusal: (item) => codeMessage(item.code),
  };
}
