import { pageToast } from "./page-toast.js";
import { fill } from "../i18n/t.js";

/** Says which reader a delete removed; `name` is null while nothing was just deleted. */
export function readerDeletedNotice(name: string | null, dismiss: () => void) {
  return pageToast(
    name !== null,
    name === null ? "" : fill("payments.deleted", { name }),
    dismiss,
    "reader-deleted-notice",
  );
}
