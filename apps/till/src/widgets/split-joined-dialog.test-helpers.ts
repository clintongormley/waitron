import type { TillSplitJoinedDialog } from "./split-joined-dialog.js";

export const splitChoices = (dialog: TillSplitJoinedDialog) => [
  ...dialog.renderRoot.querySelectorAll<HTMLInputElement>("input[name=split-off]"),
];

export const splitChoiceError = (dialog: TillSplitJoinedDialog) =>
  dialog.renderRoot.querySelector("#split-parts-error")?.textContent?.trim() ?? "";

export async function chooseSplitParts(dialog: TillSplitJoinedDialog, values: readonly string[]) {
  const choices = splitChoices(dialog);
  for (const choice of choices.filter((input) => input.checked && !values.includes(input.value))) {
    choice.click();
    await dialog.updateComplete;
  }
  for (const choice of choices.filter((input) => !input.checked && values.includes(input.value))) {
    choice.click();
    await dialog.updateComplete;
  }
}
