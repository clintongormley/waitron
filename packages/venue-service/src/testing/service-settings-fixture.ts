import { userEvent } from "vitest/browser";

export async function clickServiceChoice(
  control: HTMLElementTagNameMap["wt-segmented-control"],
  value: string,
) {
  await control.updateComplete;
  const index = control.options.findIndex((option) => option.value === value);
  await userEvent.click(control.shadowRoot!.querySelectorAll("button")[index]!);
}
