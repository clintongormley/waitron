import type { DeleteDialogCopy } from "@waitron/ui";
import { t, tf } from "./strings.js";

export function staffRoleDeleteCopy(
  name: string,
  holderCount: number,
  profiles: readonly { name: string }[] = [],
): DeleteDialogCopy {
  return {
    heading: tf("staffing.role.delete_heading", { name }),
    nameInHeading: true,
    refusals: "",
    ends: "",
    removes: "",
    note:
      tf(
        holderCount === 1 ? "staffing.role.delete_question_one" : "staffing.role.delete_question",
        { count: String(holderCount) },
      ) +
      (profiles.length
        ? " " +
          tf("staffing.role.empty_devices", { profiles: profiles.map((p) => p.name).join(", ") })
        : ""),
    irreversible: t("staffing.role.delete_irreversible"),
    cancel: t("staffing.role.cancel"),
    confirm: t("staffing.role.delete"),
    retry: t("staffing.role.retry"),
    loading: t("staffing.role.loading"),
    item: () => "",
    refusal: () => "",
  };
}
