import type { PrintJobRow } from "../api/printing-api.js";
import { t } from "../i18n/t.js";

export function printJobLabel(job: PrintJobRow): string {
  const { printout } = job;
  if (printout === undefined) return t("printers.job_printout");
  const name = t(`printers.job_${printout.kind}`);
  return printout.detail ? `${name} · ${printout.detail}` : name;
}
