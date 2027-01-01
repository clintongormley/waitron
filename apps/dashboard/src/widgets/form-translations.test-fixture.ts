import { page, userEvent } from "vitest/browser";
import { t } from "../i18n/t.js";
import { closeReportsDelivered } from "./test-helpers.js";

export async function editSecondName(form: HTMLElement, value: string) {
  await page.getByRole("button", { name: t("content_languages.edit_translations") }).click();
  const fields = form
    .shadowRoot!.querySelector("dashboard-form-translations")!
    .shadowRoot!.querySelector("dashboard-content-translation-window")!.shadowRoot!;
  await userEvent.fill(
    fields.querySelectorAll("wt-input")[1]!.shadowRoot!.querySelector("input")!,
    value,
  );
  await page.getByRole("button", { name: t("action.done"), exact: true }).click();
  await closeReportsDelivered();
}
