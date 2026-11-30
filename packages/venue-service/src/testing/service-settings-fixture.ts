import { userEvent } from "vitest/browser";

type Choice = HTMLElementTagNameMap["wt-segmented-control"];

export async function clickServiceChoice(control: Choice, value: string) {
  await control.updateComplete;
  const index = control.options.findIndex((option) => option.value === value);
  await userEvent.click(control.shadowRoot!.querySelectorAll("button")[index]!);
}
