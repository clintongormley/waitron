import "@waitron/ui-core/components/wt-selecting-header";
import type { SelectingAction } from "@waitron/ui-core/components/wt-selecting-header";
import { applyTokens } from "@waitron/ui-core/tokens";

const actions: SelectingAction[] = [{ id: "delete", label: "Delete", destructive: true }];
applyTokens(document.body);
const bar = document.createElement("wt-selecting-header");
bar.layout = "dashboard";
bar.label = "2 selected";
bar.cancelLabel = "Cancel";
bar.selectAllLabel = "Select all";
bar.selectedCount = 2;
bar.selectableCount = 3;
bar.actions = actions;
bar.open = true;
const heard: string[] = [];
for (const type of ["wt-selecting-all", "wt-selecting-action", "wt-selecting-cancel"])
  bar.addEventListener(type, (event) => {
    heard.push(`${type} ${JSON.stringify((event as CustomEvent).detail)}`);
    document.body.dataset.heard = heard.join("; ");
  });
document.body.append(bar);
await bar.updateComplete;
document.body.dataset.ready = "true";
