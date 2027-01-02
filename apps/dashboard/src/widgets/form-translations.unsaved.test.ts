import { deferred } from "../testing/department-receipt-editor-fixture.js";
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

async function open(saved = true, api = {}, languages = ["en", "fr"]) {
  setLocale("en");
  const config = { defaultLanguage: "en", languages };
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
      inheritedText: language === "de" ? "Inherited name" : null,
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
    api,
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
  return { el, button, fields, area, done, cancel, value };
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

const translate = () => page.getByRole("button", { name: "Translate", exact: true });
async function paid(saved = false, languages?: string[]) {
  const reply = deferred<{ names: Record<string, string>; placeholder?: boolean }>();
  const suggestDraftNames = vi.fn<(draft: unknown, signal: AbortSignal) => typeof reply.promise>(
    () => reply.promise,
  );
  const form = await open(
    saved,
    {
      getContentSuggestions: async () => ({ service: "on" }),
      suggestDraftNames,
    },
    languages,
  );
  const input = form.fields.querySelectorAll("wt-input")[1]!;
  return { ...form, input, reply, suggestDraftNames };
}

it("asks only on Translate and lets staff undo a private name before Done", async () => {
  const { fields, button, input, reply, suggestDraftNames } = await paid();
  await expect.element(translate()).toBeVisible();
  expect(suggestDraftNames).not.toHaveBeenCalled();
  await translate().click();
  expect(suggestDraftNames).toHaveBeenCalledWith(
    {
      kind: "product",
      staffName: "Staff cup",
      category: "Drinks",
      names: { en: "Draft cup", fr: "" },
    },
    expect.any(AbortSignal),
  );
  expect(fields.querySelectorAll("wt-spinner")).toHaveLength(1);
  reply.resolve({ names: { fr: "Cup suggestion" } });
  await vi.waitFor(() => expect(input.value).toBe("Cup suggestion"));
  expect(input.suggestion).toBeTruthy();
  await vi.waitFor(() =>
    expect(input.shadowRoot!.activeElement).toBe(input.shadowRoot!.querySelector("input")),
  );
  expect(fields.querySelector("wt-spinner")).toBeNull();
  await expect.element(button).toBeEnabled();
  expect(translate().query()).toBeNull();
  await userEvent.click(
    fields.querySelector("wt-icon-button")!.shadowRoot!.querySelector("button")!,
  );
  expect(input.value).toBe("");
  await expect.element(button).toBeDisabled();
});

it("keeps a saved offer dismissal after undoing its private replacement", async () => {
  const { fields, input, button, reply, done } = await paid(true);
  const undo = () =>
    userEvent.click(fields.querySelector("wt-icon-button")!.shadowRoot!.querySelector("button")!);
  expect(translate().query()).toBeNull();
  await undo();
  await translate().click();
  reply.resolve({ names: { fr: "Another" } });
  await vi.waitFor(() => expect(input.value).toBe("Another"));
  await undo();
  await button.click();
  expect(done.mock.calls[0]![0].reviewedNames.edits).toEqual([
    {
      kind: "product",
      id: "cup",
      field: "name",
      language: "fr",
      text: null,
      expected: "fr",
      suggestionId: "offer",
    },
  ]);
});

it("leaves a name alone if staff typed and cleared it during the request", async () => {
  const { fields, input, reply } = await paid();
  await translate().click();
  const native = input.shadowRoot!.querySelector("input")!;
  await userEvent.fill(native, "Mine");
  await userEvent.clear(native);
  reply.resolve({ names: { fr: "Too late" } });
  await reply.promise;
  await expect.element(translate()).toBeEnabled();
  expect(fields.querySelector("wt-spinner")).toBeNull();
  expect(input.value).toBe("");
});

it("aborts on Done and keeps the edit made while waiting", async () => {
  const { button, area, reply, suggestDraftNames, done, input } = await paid();
  await translate().click();
  await userEvent.fill(area, "Handwritten");
  await button.click();
  await vi.waitFor(() => expect(suggestDraftNames.mock.calls[0]![1].aborted).toBe(true));
  reply.resolve({ names: { fr: "Late" } });
  await reply.promise;
  expect(input.value).toBe("");
  expect(done).toHaveBeenCalledWith({
    customerName: { en: "Draft cup" },
    description: { en: "Hot", fr: "Handwritten" },
  });
});

it("shows a failed request above the buttons and still accepts a typed name", async () => {
  const { input, button, reply, done } = await paid();
  await translate().click();
  reply.reject(new Error("offline"));
  await expect.element(page.getByText("Request unsuccessful, please try again.")).toBeVisible();
  await userEvent.fill(input.shadowRoot!.querySelector("input")!, "Mine");
  expect(page.getByText("Request unsuccessful, please try again.").query()).toBeNull();
  await button.click();
  expect(done.mock.calls[0]![0].customerName.fr).toBe("Mine");
});

it("keeps a free venue on manual entry even with blank names", async () => {
  const { button, fields, done } = await open(false, {
    getContentSuggestions: async () => ({ service: "off" }),
    suggestDraftNames: vi.fn(),
  });
  const input = fields.querySelectorAll("wt-input")[1]!;
  await userEvent.fill(input.shadowRoot!.querySelector("input")!, "Typed");
  await userEvent.clear(input.shadowRoot!.querySelector("input")!);
  expect(translate().query()).toBeNull();
  await userEvent.fill(input.shadowRoot!.querySelector("input")!, "Typed");
  await button.click();
  expect(done.mock.calls[0]![0].customerName.fr).toBe("Typed");
});

it("cancels the request when the window closes without Done", async () => {
  const { cancel, reply, suggestDraftNames, done } = await paid();
  await translate().click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await vi.waitFor(() => expect(cancel).toHaveBeenCalledOnce());
  expect(suggestDraftNames.mock.calls[0]![1].aborted).toBe(true);
  reply.resolve({ names: { fr: "Late" } });
  await reply.promise;
  expect(done).not.toHaveBeenCalled();
});

it("keeps regional names editable without asking for them", async () => {
  const { suggestDraftNames, reply, fields } = await paid(false, ["en", "fr", "en-GB", "de"]);
  await translate().click();
  expect(suggestDraftNames.mock.calls[0]![0]).toMatchObject({ names: { fr: "" } });
  expect(suggestDraftNames.mock.calls[0]![0]).not.toHaveProperty("names.en-GB");
  expect(suggestDraftNames.mock.calls[0]![0]).not.toHaveProperty("names.de");
  reply.resolve({ names: { fr: "Cup" } });
  await vi.waitFor(() => expect(translate().query()).toBeNull());
  await userEvent.fill(
    fields.querySelectorAll("wt-input")[2]!.shadowRoot!.querySelector("input")!,
    "Mug",
  );
});

it("keeps Undo after typing over a private suggestion", async () => {
  const { input, reply, button } = await paid();
  await translate().click();
  const top = input.getBoundingClientRect().top;
  reply.resolve({ names: { fr: "Cup" } });
  await vi.waitFor(() => expect(input.value).toBe("Cup"));
  expect(input.getBoundingClientRect().top).toBe(top);
  await userEvent.fill(input.shadowRoot!.querySelector("input")!, "Mug");
  expect(input.suggestion).toBeFalsy();
  await page.getByRole("button", { name: "Undo suggestion" }).click({ timeout: 1500 });
  expect(input.value).toBe("");
  await expect.element(button).toBeDisabled();
});

it("shows Translate working beside the item details", async () => {
  const { fields, reply } = await paid();
  await translate().click();
  const action = fields.querySelector("slot")!.assignedElements()[0];
  expect(action?.hasAttribute("loading")).toBe(true);
  reply.resolve({ names: {} });
});

it("explains a blank when Cloud cannot identify the item", async () => {
  const { reply } = await paid();
  await translate().click();
  reply.resolve({ names: {}, placeholder: true });
  await expect
    .element(page.getByText("This name doesn't say what it is, so there is no suggestion."))
    .toBeVisible();
});

it("shows the refusal from the translation service", async () => {
  const { reply, input } = await paid();
  await translate().click();
  reply.reject({ code: "content.suggestion_limit_reached", params: { fits: 0 } });
  await expect.element(page.getByText("This month's translation limit is reached.")).toBeVisible();
  await userEvent.fill(input.shadowRoot!.querySelector("input")!, "Typed");
  expect(page.getByText("This month's translation limit is reached.").query()).toBeNull();
});

it("leaves a cleared category out of the item details", async () => {
  const { el, fields } = await open(false);
  el.category = null;
  await el.updateComplete;
  await vi.waitFor(() =>
    expect(fields.querySelector(".item-details")?.textContent).not.toContain("Drinks"),
  );
});
