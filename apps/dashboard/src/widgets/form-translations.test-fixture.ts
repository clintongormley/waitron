import { page, userEvent } from "vitest/browser";
import { t } from "../i18n/t.js";
import { closeReportsDelivered } from "./test-helpers.js";

export function editSecondName(form: HTMLElement, value: string, description?: string) {
  return editName(form, 1, value, description);
}

export async function editName(
  form: HTMLElement,
  index: number,
  value: string,
  description?: string,
) {
  await page
    .elementLocator(form.shadowRoot!.querySelector(".translation-action")!)
    .getByRole("button", { name: t("content_languages.edit_translations") })
    .click();
  const dialog = form.shadowRoot!.querySelector("dashboard-form-translations")!;
  const fields = dialog.shadowRoot!.querySelector(
    "dashboard-content-translation-window",
  )!.shadowRoot!;
  await userEvent.fill(
    fields.querySelectorAll("wt-input")[index]!.shadowRoot!.querySelector("input")!,
    value,
  );
  if (description !== undefined)
    await userEvent.fill(
      fields.querySelectorAll("wt-textarea")[index]!.shadowRoot!.querySelector("textarea")!,
      description,
    );
  await page
    .elementLocator(dialog)
    .getByRole("button", { name: t("action.done"), exact: true })
    .click();
  await closeReportsDelivered();
}
