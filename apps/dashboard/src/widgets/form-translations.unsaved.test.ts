import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { TranslationItem } from "@waitron/menu/src/content-translation-types.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import "./form-translations.js";
import type { FormTranslations } from "./form-translations.js";
import { currentLocale, setLocale } from "../i18n/t.js";

const initial = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(initial);
});

async function open(saved = true) {
  setLocale("en");
  const config = { defaultLanguage: "en", languages: ["en", "fr"] };
  const id = saved ? "cup" : "";
  const owners = { kind: "product", parentId: null } as const;
  const item: TranslationItem = {
    kind: "product",
    id,
    name: "Staff cup",
    parent: { id: "drinks", name: "Drinks" },
    owners,
    cells: config.languages.map((language) => ({
      kind: "product",
      id,
      language,
      owners,
      field: "name",
      eligible: true,
      text: null,
      effectiveText: null,
      defaultText: null,
      inheritedText: null,
      effectiveDefaultText: null,
      inheritedDefaultText: null,
      staffText: "Staff cup",
      unavailableReason: null,
      expected: language,
    })),
  };
  const value = { customerName: { en: "Draft cup" }, description: { en: "Hot" } };
  const done = vi.fn();
  const cancel = vi.fn();
  const { el } = await mountWidget<FormTranslations>("dashboard-form-translations", {
    config,
    item,
    value,
    done,
    cancel,
    offers: saved
      ? [
          {
            id: "offer",
            offered: true,
            kind: item.kind,
            itemId: id,
            item,
            language: "fr",
            text: "Suggested cup",
            placeholder: false,
            stale: false,
            fix: null,
            cell: item.cells[1]!,
            expected: "fr",
          },
        ]
      : [],
  });
  const button = page.getByRole("button", { name: "Done", exact: true });
  await expect.element(button).toBeVisible();
  const fields = el.shadowRoot!.querySelector("dashboard-content-translation-window")!.shadowRoot!;
  const area = fields.querySelectorAll("wt-textarea")[1]!.shadowRoot!.querySelector("textarea")!;
  return { button, fields, area, done, cancel, value };
}

it("returns the waiting name and typed description together only on Done", async () => {
  const { button, fields, area, done, value } = await open();
  expect([...fields.querySelectorAll("wt-input")].map((input) => input.value)).toEqual([
    "Draft cup",
    "Suggested cup",
  ]);
  await userEvent.fill(area, "Very hot");
  expect(done).not.toHaveBeenCalled();
  await button.click();
  expect(done).toHaveBeenCalledWith({
    customerName: { en: "Draft cup", fr: "Suggested cup" },
    description: { en: "Hot", fr: "Very hot" },
    reviewedNames: {
      edits: [
        {
          kind: "product",
          id: "cup",
          field: "name",
          language: "fr",
          expected: "fr",
          text: "Suggested cup",
        },
      ],
    },
  });
  expect(value.description).toEqual({ en: "Hot" });
});

it("leaves a waiting suggestion and the form untouched on Cancel", async () => {
  const { area, done, cancel, value } = await open();
  await userEvent.fill(area, "Discard me");
  await page.getByRole("button", { name: "Cancel" }).click();
  await vi.waitFor(() => expect(cancel).toHaveBeenCalledOnce());
  expect(done).not.toHaveBeenCalled();
  expect(value).toEqual({ customerName: { en: "Draft cup" }, description: { en: "Hot" } });
});

it("enables Done only while changed and gives a new product no saved review", async () => {
  const { button, area, done } = await open(false);
  await expect.element(button).toBeDisabled();
  await userEvent.fill(area, "New");
  await expect.element(button).toBeEnabled();
  await userEvent.clear(area);
  await expect.element(button).toBeDisabled();
  await userEvent.fill(area, "New");
  await button.click();
  expect(done).toHaveBeenCalledWith({
    customerName: { en: "Draft cup" },
    description: { en: "Hot", fr: "New" },
  });
});

it("undo returns only the dismissal of the waiting offer and no link back into the open editor", async () => {
  const { fields, button, done } = await open();
  await userEvent.click(
    fields.querySelector("wt-icon-button")!.shadowRoot!.querySelector("button")!,
  );
  expect(fields.querySelector("a")).toBeNull();
  expect(page.getByRole("dialog", { name: "Staff cup" }).query()).toBeTruthy();
  expect(fields.textContent).toContain("Product · Drinks");
  expect(fields.querySelector("wt-textarea")!.label).toBe("Description");
  expect(getComputedStyle(fields.querySelector(".row")!).borderBottomWidth).toBe("0px");
  await button.click();
  expect(done).toHaveBeenCalledWith({
    customerName: { en: "Draft cup" },
    description: { en: "Hot" },
    reviewedNames: {
      edits: [
        {
          kind: "product",
          id: "cup",
          field: "name",
          language: "fr",
          text: null,
          expected: "fr",
          suggestionId: "offer",
        },
      ],
    },
  });
  expect(page.getByRole("dialog", { name: "Staff cup" }).query()).toBeNull();
});
