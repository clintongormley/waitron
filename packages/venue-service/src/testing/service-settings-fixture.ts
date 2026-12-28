import { userEvent } from "vitest/browser";
import type { WtSegmentedControl } from "@waitron/ui/src/components/wt-segmented-control.js";

export async function clickServiceChoice(control: WtSegmentedControl, value: string) {
  await control.updateComplete;
  const index = control.options.findIndex((option) => option.value === value);
  await userEvent.click(control.shadowRoot!.querySelectorAll("button")[index]!);
}

export async function chooseTableService(el: HTMLElementTagNameMap["department-dialogs"]) {
  if (el.dialog?.kind === "add-zone")
    await clickServiceChoice(el.shadowRoot!.querySelector("wt-segmented-control")!, "table");
}
