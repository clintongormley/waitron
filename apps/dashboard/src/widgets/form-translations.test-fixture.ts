import { type Mock, vi } from "vitest";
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

export function nameTargets(
  items: { id: string; name: string; customerName?: Record<string, string> | null }[],
  active: boolean,
  suggestion?: { language: string; text: string },
): Mock {
  const languages = { defaultLanguage: "en", languages: ["en", "es"] };
  return vi.fn().mockImplementation(async ({ targets: [target] }) => {
    const item = items.find(({ id }) => id === target.id)!;
    const cells = languages.languages.map((language) => ({
      ...target,
      language,
      field: "name",
      eligible: active,
      unavailableReason: active ? null : "inactive",
      expected: "saved",
      text: item.customerName?.[language] ?? null,
      inheritedText: null,
    }));
    const cell = cells.find((candidate) => candidate.language === suggestion?.language);
    return {
      config: languages,
      rows: [{ ...target, name: item.name, cells }],
      offers: cell ? [{ ...cell, id: "offer", itemId: item.id, cell, text: suggestion?.text }] : [],
    };
  });
}
