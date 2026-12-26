import type { DeleteImpact } from "@waitron/ui-core";
import "@waitron/ui-core/components/wt-delete-dialog";
import type { DeleteDialogCopy } from "@waitron/ui-core/components/wt-delete-dialog";

const copy: DeleteDialogCopy = {
  heading: "Delete 2 backups?",
  refusals: "Why they can't be deleted",
  ends: "What will end",
  removes: "What will be removed",
  irreversible: "This can't be undone.",
  cancel: "Cancel",
  confirm: "Delete",
  retry: "Try again",
  loading: "Checking",
  item: (item) => item.targets.map((target) => target.name).join(", "),
  refusal: (refusal) => refusal.code,
};
const impact: DeleteImpact = {
  target: { id: "backups", name: "2 backups" },
  refusals: [],
  ends: [],
  removes: [{ key: "backup", count: 1, targets: [{ id: "a", name: "Monday" }] }],
};
const confirmWindow = document.createElement("wt-delete-dialog");
confirmWindow.copy = copy;
confirmWindow.impact = impact;
let closes = 0;
confirmWindow.addEventListener("wt-close", () => {
  document.body.dataset.closes = String(++closes);
});
confirmWindow.addEventListener("wt-delete-confirm", (event) => {
  document.body.dataset.confirmed = (event as CustomEvent<{ id: string }>).detail.id;
});
document.body.append(confirmWindow);
confirmWindow.open = true;
await confirmWindow.updateComplete;
document.body.dataset.ready = "true";
