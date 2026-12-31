import { pageToast as notice } from "@waitron/ui/src/page-toast.js";
import { t } from "../i18n/t.js";
export { pageToastStyles, syncPageToast } from "@waitron/ui/src/page-toast.js";

export function pageToast(open: boolean, message: string, dismiss: () => void, testId?: string) {
  return notice(open, message, dismiss, t("action.close"), testId);
}
