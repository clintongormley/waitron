import { editSecondName } from "./form-translations.test-fixture.js";
import { commands, page, userEvent } from "vitest/browser";
import { afterEach, expect, it, vi } from "vitest";
import { EMPTY_REQUIRED, registerIcons } from "@waitron/ui";
import { createLeaveCoordinator } from "@waitron/ui-core/unsaved-changes";
import { DASHBOARD_ICONS } from "../icons.js";
import {
  cleanupWidgets,
  closeReportsDelivered,
  dialogClosed,
  mountWidget,
} from "./test-helpers.js";
import {
  formMessageOf,
  middleWithin,
  rowBlankSpot,
  textLines,
} from "@waitron/ui/src/test-helpers.js";
// Value import (not `import type`): pulls the module in for its `@customElement` side effect, so
// `mountWidget` can create `dashboard-option-list-form`.
import { OptionListForm } from "./option-list-form.js";
import type { OptionLabelForm } from "./option-label-form.js";
import type { OptionList, OptionListInput } from "../api/client.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";

registerIcons(DASHBOARD_ICONS);
afterEach(cleanupWidgets);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const RARE = "11111111-1111-4111-8111-111111111111";
const MEDIUM = "22222222-2222-4222-8222-222222222222";
const WELL = "55555555-5555-4555-8555-555555555555";

/**
 * The three names read DIFFERENTLY everywhere in this fixture (CLAUDE.md §3): a surface that shows
 * the staff name where the customer name belongs fails instead of passing by coincidence.
 */
const cooked: OptionList = {
  id: "33333333-3333-4333-8333-333333333333",
  name: "Cooked",
  customerName: { en: "How would you like it?", es: "How well done?" },
  kitchenName: "COOK",
  defaultLabelId: MEDIUM,
  active: true,
  labels: [
    {
      id: RARE,
      name: "Rare",
      customerName: { en: "Barely cooked", es: "Lightly cooked" },
      kitchenName: "R",
      available: true,
    },
    {
      id: MEDIUM,
      name: "Medium",
      customerName: { en: "Pink in the middle", es: "Medium rare" },
      kitchenName: "M",
      available: true,
    },
  ],
};

const wellDone = {
  id: WELL,
  name: "Well done",
  customerName: {},
  kitchenName: "W",
  available: true,
};

const languages = { defaultLanguage: "en", languages: ["en", "es"] };

async function mount(props: Partial<OptionListForm> = {}) {
  return mountWidget<OptionListForm>("dashboard-option-list-form", {
    open: true,
    languages,
    ...props,
  });
}

function field<T extends Element = HTMLElementTagNameMap["wt-input"]>(
  el: OptionListForm | OptionLabelForm,
  name: string,
): T {
  return el.shadowRoot!.querySelector<T>(`[name="${name}"]`)!;
}

/** Type into a `wt-input` the way the primitive announces a change. */
async function type(el: OptionListForm | OptionLabelForm, name: string, value: string) {
  field(el, name).dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

/** Flip a `wt-switch` the way the primitive announces a change. */
async function toggle(el: OptionListForm | OptionLabelForm, name: string, checked: boolean) {
  field(el, name).dispatchEvent(
    new CustomEvent("wt-change", { detail: { checked }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

async function click(el: OptionListForm | OptionLabelForm, testId: string): Promise<void> {
  el.shadowRoot!.querySelector<HTMLElement>(`[data-test="${testId}"]`)!.click();
  await el.updateComplete;
}

async function bottomOf(el: OptionListForm): Promise<string> {
  const actions = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>(
    "wt-modal wt-form-actions",
  )!;
  return (await formMessageOf(actions))?.textContent?.trim() ?? "";
}

const saveOf = (el: OptionListForm | OptionLabelForm): HTMLElementTagNameMap["wt-button"] =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>('wt-modal [data-test="save"]')!;

/** Save as a form opened and left untouched draws it: quiet and disabled. */
function expectSaveQuiet(el: OptionListForm): void {
  expect(saveOf(el).disabled).toBe(true);
  expect(saveOf(el).variant).toBe("secondary");
}

function editor(el: OptionListForm): OptionLabelForm {
  return el.shadowRoot!.querySelector<OptionLabelForm>("dashboard-option-label-form")!;
}

async function openEditor(el: OptionListForm, index: number): Promise<OptionLabelForm> {
  await click(el, `edit-label-${index}`);
  await editor(el).updateComplete;
  return editor(el);
}

async function saveEditor(el: OptionListForm): Promise<void> {
  await click(editor(el), "save");
  await el.updateComplete;
}

async function addOption(el: OptionListForm, name: string) {
  await type(el, "new-option", name);
  await click(el, "add-option");
}

/** Edits one option through its row's editor. */
async function editOption(
  el: OptionListForm,
  index: number,
  fill: (form: OptionLabelForm) => Promise<void>,
) {
  const form = await openEditor(el, index);
  await fill(form);
  await saveEditor(el);
}

function text(el: OptionListForm, testId: string): string {
  return el.shadowRoot!.querySelector(`[data-test="${testId}"]`)!.textContent!.trim();
}

function rowErrors(el: OptionListForm, index: number): string[] {
  return [...el.shadowRoot!.querySelectorAll(`[data-test="label-${index}-error"]`)].map((node) =>
    node.textContent!.trim(),
  );
}

function radio(el: OptionListForm, index: number): HTMLInputElement {
  return el.shadowRoot!.querySelector<HTMLInputElement>(`[data-test="label-${index}-default"]`)!;
}

function checkedDefault(el: OptionListForm): number[] {
  return [...el.shadowRoot!.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
    .map((input, index) => (input.checked ? index : -1))
    .filter((index) => index >= 0);
}

/** Counts submissions as well as capturing the last one: a composed event re-emitted without
 * stopping the original arrives twice, and a single-shot listener cannot see that. */
function record(host: HTMLElement) {
  const seen: OptionListInput[] = [];
  host.addEventListener("wt-submit", (event) => {
    seen.push((event as CustomEvent<{ value: OptionListInput }>).detail.value);
  });
  return seen;
}

it.each([1440, 390])(
  "places Add beside New option within the Name field at %ipx",
  async (frame) => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(frame, 844);
    try {
      const { el } = await mount();
      const add = el.shadowRoot!.querySelector('[data-test="add-option"]')!;
      const nameBox = field(el, "name").getBoundingClientRect();
      const entryBox = field(el, "new-option").getBoundingClientRect();
      const addBox = add.getBoundingClientRect();
      expect(entryBox.left).toBeCloseTo(nameBox.left);
      expect(addBox.left).toBeGreaterThan(entryBox.right);
      expect(addBox.right).toBeCloseTo(nameBox.right);
    } finally {
      await page.viewport(innerWidth, innerHeight);
    }
  },
);

it("adds trimmed available options from Enter and Add and keeps focus in New option", async () => {
  const { el, host } = await mount();
  const submitted = record(host);
  await type(el, "name", "Cooked");
  const input = page.getByRole("textbox", { name: "New option", exact: true });
  await expect.element(input).toBeVisible();
  const add = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    '[data-test="add-option"]',
  )!;
  await input.fill("   ");
  expect(add.disabled).toBe(true);
  expect(saveOf(el).disabled).toBe(false);
  await expect.element(input).toHaveAccessibleDescription("Type a name and press Enter");
  await input.fill(" Rare ");
  expect(saveOf(el).disabled).toBe(true);
  expect(input.element().getAttribute("aria-invalid")).toBe("false");
  await expect.element(input).toHaveAccessibleDescription("Type a name and press Enter");
  expect(el.shadowRoot!.textContent).not.toContain(
    "Add the new option or clear its name before saving.",
  );
  input.element().dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "Enter",
      isComposing: true,
      bubbles: true,
      composed: true,
    }),
  );
  await el.updateComplete;
  expect(el.shadowRoot!.querySelectorAll("tbody tr")).toHaveLength(0);
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(field(el, "new-option").shadowRoot!.activeElement).toBe(input.element()),
  );
  expect(field(el, "new-option").value).toBe("");
  expect(text(el, "label-0-name")).toBe("Rare");
  expect(checkedDefault(el)).toEqual([]);
  await userEvent.keyboard("{Enter}");
  expect(submitted).toEqual([]);
  await input.fill("Medium");
  add.shadowRoot!.querySelector("button")!.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(field(el, "new-option").shadowRoot!.activeElement).toBe(input.element()),
  );
  expect(text(el, "label-1-name")).toBe("Medium");
  expect(submitted).toEqual([]);
  await click(el, "save");
  expect(submitted[0]!.labels.map(({ name, available }) => ({ name, available }))).toEqual([
    { name: "Rare", available: true },
    { name: "Medium", available: true },
  ]);
  expect(submitted[0]).not.toHaveProperty("newOption");
});

it("treats an unadded name as a draft and restores it when the operator discards", async () => {
  const choose = vi.fn(async () => "discard" as const);
  const coordinator = createLeaveCoordinator(choose, window);
  const accept = (event: Event) =>
    (event as CustomEvent<{ accept(value: typeof coordinator): void }>).detail.accept(coordinator);
  document.body.addEventListener("wt-leave-coordinator", accept);
  try {
    const { el, host } = await mount({ value: cooked });
    const submitted = record(host);
    await type(el, "new-option", "   ");
    expect(coordinator.isDirty()).toBe(false);
    await type(el, "new-option", "Blue");
    await click(el, "save");
    expect(submitted).toEqual([]);
    expect(coordinator.isDirty()).toBe(true);
    await coordinator.request({ scopes: [el], reason: "navigation", proceed() {} });
    await el.updateComplete;
    expect(choose).toHaveBeenCalledOnce();
    expect(field(el, "new-option").value).toBe("");
    expectSaveQuiet(el);
  } finally {
    document.body.removeEventListener("wt-leave-coordinator", accept);
    coordinator.dispose();
  }
});

it("labels the new option field in Catalan", async ({ onTestFinished }) => {
  const locale = currentLocale();
  onTestFinished(() => setLocale(locale));
  setLocale("ca-ES");
  await mount();
  await expect.element(page.getByRole("textbox", { name: "Opció nova" })).toBeVisible();
});

it("submits a new list once, minting an id for every option so a brand-new one can be the default", async () => {
  const { el, host } = await mount();
  const submitted = record(host);

  await type(el, "name", "Cooked");
  await type(el, "customer-name-en", "How would you like it?");
  await editSecondName(el, "How well done?");
  await type(el, "kitchen-name", "COOK");
  await addOption(el, "Rare");
  await editOption(el, 0, async (form) => {
    await type(form, "label-customer-name-en", "Barely cooked");
    await type(form, "label-kitchen-name", "R");
  });
  await addOption(el, "Medium");
  await editOption(el, 1, async (form) => {
    await editSecondName(form, "Medium rare");
    await type(form, "label-kitchen-name", "M");
  });
  await click(el, "label-1-default");
  await click(el, "save");

  expect(submitted).toHaveLength(1);
  const value = submitted[0]!;
  expect(value.labels.map((label) => label.id)).toEqual([
    expect.stringMatching(UUID),
    expect.stringMatching(UUID),
  ]);
  expect(value.defaultLabelId).toBe(value.labels[1]!.id);
  expect(value).toEqual({
    name: "Cooked",
    customerName: { en: "How would you like it?", es: "How well done?" },
    kitchenName: "COOK",
    active: true,
    defaultLabelId: value.labels[1]!.id,
    labels: [
      {
        id: value.labels[0]!.id,
        name: "Rare",
        customerName: { en: "Barely cooked" },
        kitchenName: "R",
        available: true,
      },
      {
        id: value.labels[1]!.id,
        name: "Medium",
        customerName: { es: "Medium rare" },
        kitchenName: "M",
        available: true,
      },
    ],
  });
});

it("submits an edit under the ids it was given, keeping the names it did not touch", async () => {
  const { el, host } = await mount({ value: cooked });
  const submitted = record(host);

  await editOption(el, 0, (form) => type(form, "label-kitchen-name", "RR"));
  await toggle(el, "active", false);
  await click(el, "save");

  expect(submitted).toEqual([
    {
      name: "Cooked",
      customerName: cooked.customerName,
      kitchenName: "COOK",
      active: false,
      defaultLabelId: MEDIUM,
      labels: [{ ...cooked.labels[0]!, kitchenName: "RR" }, { ...cooked.labels[1]! }],
    },
  ]);
});

it("refuses an active list with no available option itself, at the new option field", async () => {
  const { el, host } = await mount({ value: cooked });
  const submitted = record(host);

  await editOption(el, 0, (form) => toggle(form, "label-available", false));
  await editOption(el, 1, (form) => toggle(form, "label-available", false));
  await click(el, "save");

  expect(submitted).toEqual([]);
  expect(field(el, "new-option").error).toBe(EMPTY_REQUIRED);
  expect(el.shadowRoot!.querySelector('[data-test="labels-error"]')).toBeNull();
  expect(field(el, "new-option").required).toBe(true);
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(field(el, "new-option"));
  expect(await bottomOf(el)).toBe("");
  expect(saveOf(el).hasAttribute("disabled")).toBe(true);

  await toggle(el, "active", false);
  await click(el, "save");
  expect(submitted).toHaveLength(1);
  expect(submitted[0]!.active).toBe(false);
});

it("refuses a list with no staff name, beside the name field", async () => {
  const { el, host } = await mount();
  const submitted = record(host);

  await addOption(el, "Rare");
  await click(el, "save");

  expect(submitted).toEqual([]);
  expect(field(el, "name").error).toBe(EMPTY_REQUIRED);
  expect(await bottomOf(el)).toBe("");
  expect(el.shadowRoot!.querySelector("wt-form-error-summary")).toBeNull();
});

it("shows each option as text with a Default radio, a Sold out lozenge only when it is off, and a menu of actions", async () => {
  const { el } = await mount({
    value: { ...cooked, labels: [...cooked.labels, { ...wellDone, available: false }] },
  });

  expect(el.shadowRoot!.querySelector(".table-wrap")!.getAttribute("aria-label")).toBe(
    t("options.list_options"),
  );
  const rows = [...el.shadowRoot!.querySelectorAll("tbody tr")];
  expect(rows).toHaveLength(3);
  for (const row of rows) expect(row.querySelector("wt-input")).toBeNull();
  expect([0, 1, 2].map((index) => text(el, `label-${index}-name`))).toEqual([
    "Rare",
    "Medium",
    "Well done",
  ]);
  expect(
    [0, 1, 2].map(
      (index) =>
        el.shadowRoot!.querySelector(`[data-test="label-${index}-unavailable"]`)?.tagName ?? null,
    ),
  ).toEqual([null, null, "WT-LOZENGE"]);
  expect(text(el, "label-2-unavailable")).toBe(t("product.unavailable_badge"));
  expect(checkedDefault(el)).toEqual([1]);
  expect(radio(el, 2).disabled).toBe(true);
  expect(radio(el, 0).getAttribute("aria-label")).toBe(`${t("options.default")}: Rare`);

  const actions = rows[0]!.querySelector("wt-row-actions")!;
  expect(actions.label).toBe(`${t("options.option_actions")}: Rare`);
  expect(
    [...actions.querySelectorAll<HTMLElement>("a[href], wt-button")].map((action) => [
      action.dataset.test,
      action.textContent!.trim(),
    ]),
  ).toEqual([
    ["edit-label-0", t("action.edit")],
    ["remove-label-0", t("action.delete")],
  ]);
});

it.each([null, cooked])(
  "shows the main field and translated name immediately when opening case %#",
  async (value) => {
    const { el } = await mount({ value });
    expect(namesSection(el).querySelector("dd")!.checkVisibility()).toBe(true);
    const input = field(el, "customer-name-en");
    await input.updateComplete;
    expect(input.shadowRoot!.querySelector("input")!.checkVisibility()).toBe(true);
  },
);

it("shows names in staff, kitchen, then customer-language order", async () => {
  const { el } = await mount({ value: cooked });
  const order = [
    ...el.shadowRoot!.querySelectorAll<HTMLElement>(
      '.names [name], [data-test="customer-names-heading"]',
    ),
  ].map((node) => node.getAttribute("name") ?? node.dataset.test);
  expect(order).toEqual([
    "name",
    "kitchen-name",
    "customer-names-heading",
    "customer-name-en",
    "active",
  ]);
  expect(field(el, "kitchen-name").value).toBe("COOK");
  expect(field(el, "kitchen-name").checkVisibility()).toBe(true);
});

it.each([
  ["customerName", "customer-name-en"],
  ["kitchenName", "kitchen-name"],
  ["name", "name"],
])("shows the server's %s refusal beside its visible field", async (path, name) => {
  const { el } = await mount({ value: cooked, fieldErrors: { [path]: "Refused." } });
  const input = field(el, name);
  await input.updateComplete;
  expect(input.error).toBe("Refused.");
  expect(input.shadowRoot!.querySelector("input")!.checkVisibility()).toBe(true);
});

const namesSection = (el: OptionListForm) =>
  el.shadowRoot!.querySelector<HTMLFieldSetElement>('[data-test="names-section"]')!;

it.each([
  ["en", "Customer-facing names"],
  ["es", "Nombres para el cliente"],
])("heads the visible customer-facing fields (%s)", async (locale, words) => {
  const previous = currentLocale();
  setLocale(locale);
  try {
    const { el } = await mount({ value: cooked });
    expect(namesSection(el).querySelector("legend")!.textContent!.trim()).toBe(words);
  } finally {
    setLocale(previous);
  }
});

it("hints each blank name with what it falls back to, following the fields it copies as they are typed", async () => {
  const { el } = await mount({ value: { ...cooked, customerName: {}, kitchenName: null } });
  const hints = () => [
    ...["kitchen-name", "customer-name-en"].map((name) => field(el, name).inherited?.value),
    el.shadowRoot!.querySelector("dl dd dashboard-inherited-mark")?.textContent?.trim(),
  ];

  expect(hints()).toEqual(["Cooked", "Cooked", "Cooked"]);
  await type(el, "customer-name-en", "How would you like it?");
  expect(hints()).toEqual(["Cooked", "Cooked", "How would you like it?"]);
  await type(el, "name", "Doneness");
  expect(hints()).toEqual(["Doneness", "Doneness", "How would you like it?"]);
  await type(el, "customer-name-en", "");
  expect(hints()).toEqual(["Doneness", "Doneness", "Doneness"]);
});

it("never hints a customer-facing name with the kitchen name, which keeps its own text", async () => {
  const { el } = await mount({ value: { ...cooked, customerName: {} } });
  const hints = () => [
    field(el, "customer-name-en").inherited?.value,
    el.shadowRoot!.querySelector("dl dd dashboard-inherited-mark")?.textContent?.trim(),
  ];

  expect(field(el, "kitchen-name").value).toBe("COOK");
  expect(hints()).toEqual(["Cooked", "Cooked"]);
  await type(el, "customer-name-en", "How would you like it?");
  expect(hints()).toEqual(["Cooked", "How would you like it?"]);
  await type(el, "kitchen-name", "STEAK");
  expect(field(el, "kitchen-name").value).toBe("STEAK");
  expect(hints()).toEqual(["Cooked", "How would you like it?"]);
});

it("shows the customer-facing names in their own fields, separate from the kitchen name", async () => {
  const { el } = await mount({ value: cooked });

  expect(namesShown(el).line).toEqual([
    { label: "EN", value: "How would you like it?" },
    { label: "ES", value: "How well done?" },
  ]);
});

it.each([
  ["en", ["Customer-facing name · English", "Customer-facing name · Spanish"]],
  ["es", ["Nombre para el cliente · Inglés", "Nombre para el cliente · Español"]],
])("labels each customer-facing field with its language name (%s)", async (locale, labels) => {
  const previous = currentLocale();
  setLocale(locale);
  try {
    const { el } = await mount({ value: cooked });
    expect(field(el, "customer-name-en").label).toBe(labels[0]);
    expect(namesSection(el).querySelector("dt")!.textContent).toBe(labels[1]!.split(" · ")[1]);
  } finally {
    setLocale(previous);
  }
});

function namesShown(el: OptionListForm) {
  const inputs = [
    ...namesSection(el).querySelectorAll<HTMLElementTagNameMap["wt-input"]>("wt-input"),
  ];
  expect(inputs).toHaveLength(1);
  expect(inputs[0]!.checkVisibility()).toBe(true);
  const second = namesSection(el).querySelector("dd")!;
  expect(second.checkVisibility()).toBe(true);
  const inherited = second.querySelector("dashboard-inherited-mark");
  const text = second.querySelector(".translation-missing") ? "" : second.textContent!.trim();
  const shown = [
    ...inputs,
    {
      name: "customer-name-" + el.languages.languages[1],
      value: inherited ? "" : text,
      inherited: inherited ? { value: text } : undefined,
    },
  ];
  return {
    line: shown.flatMap((input) => {
      const label = input.name.slice("customer-name-".length).toUpperCase();
      return input.value
        ? [{ label, value: input.value }]
        : input.inherited?.value
          ? [{ label, value: input.inherited?.value, placeholder: true }]
          : [];
    }),
    hints: shown.map((input) => (input.value ? "" : (input.inherited?.value ?? ""))),
  };
}

it("hints the staff name in every visible blank customer-facing field", async () => {
  const { el, host } = await mount({ value: { ...cooked, customerName: null } });
  const submitted = record(host);

  expect(namesShown(el)).toEqual({
    line: [
      { label: "EN", value: "Cooked", placeholder: true },
      { label: "ES", value: "Cooked", placeholder: true },
    ],
    hints: ["Cooked", "Cooked"],
  });
  await type(el, "name", "Doneness");
  expect(namesShown(el)).toEqual({
    line: [
      { label: "EN", value: "Doneness", placeholder: true },
      { label: "ES", value: "Doneness", placeholder: true },
    ],
    hints: ["Doneness", "Doneness"],
  });
  expect(field(el, "customer-name-en").value).toBe("");
  await click(el, "save");
  expect(submitted).toHaveLength(1);
  expect(submitted[0]!.customerName).toBeNull();
});

it("falls every blank language back to the default language's name in the visible fields, and back to the staff name when it is cleared", async () => {
  const { el, host } = await mount({
    value: { ...cooked, customerName: { en: "How would you like it?" } },
  });
  const submitted = record(host);

  expect(namesShown(el)).toEqual({
    line: [
      { label: "EN", value: "How would you like it?" },
      { label: "ES", value: "How would you like it?", placeholder: true },
    ],
    hints: ["", "How would you like it?"],
  });
  await type(el, "kitchen-name", "CK");
  await click(el, "save");
  expect(submitted[0]!.customerName).toEqual({ en: "How would you like it?" });

  await type(el, "customer-name-en", "");
  expect(namesShown(el)).toEqual({
    line: [
      { label: "EN", value: "Cooked", placeholder: true },
      { label: "ES", value: "Cooked", placeholder: true },
    ],
    hints: ["Cooked", "Cooked"],
  });
});

it("keeps disabled regional names out of the main fields and preserves them when another field changes", async () => {
  const stored = { "en-GB": "How would you like it?", "es-ES": "How well done?" };
  const { el, host } = await mount({ value: { ...cooked, customerName: stored } });
  const submitted = record(host);

  expect(field(el, "customer-name-en").value).toBe("");
  expect(namesShown(el)).toEqual({
    line: [
      { label: "EN", value: "Cooked", placeholder: true },
      { label: "ES", value: "Cooked", placeholder: true },
    ],
    hints: ["Cooked", "Cooked"],
  });
  await type(el, "kitchen-name", "CK");
  await click(el, "save");
  expect(submitted[0]!.customerName).toEqual(stored);
});

it("ignores a regional-only name when the main and default names are blank", async () => {
  const { el } = await mount({
    value: { ...cooked, customerName: { "en-GB": "How would you like it?" } },
  });

  expect(namesShown(el)).toEqual({
    line: [
      { label: "EN", value: "Cooked", placeholder: true },
      { label: "ES", value: "Cooked", placeholder: true },
    ],
    hints: ["Cooked", "Cooked"],
  });
});

it("saves an edited main name while keeping its separately stored regional names", async () => {
  const { el, host } = await mount({
    value: {
      ...cooked,
      customerName: { "en-GB": "How would you like it?", "es-ES": "How well done?" },
    },
  });
  const submitted = record(host);

  await type(el, "customer-name-en", "How done?");
  await click(el, "save");
  expect(submitted[0]!.customerName).toEqual({
    en: "How done?",
    "en-GB": "How would you like it?",
    "es-ES": "How well done?",
  });
});

it("never falls a blank default language back to another language's name in the visible fields", async () => {
  const { el, host } = await mount({
    value: { ...cooked, customerName: { es: "How well done?" } },
  });
  const submitted = record(host);

  expect(namesShown(el)).toEqual({
    line: [
      { label: "EN", value: "Cooked", placeholder: true },
      { label: "ES", value: "How well done?" },
    ],
    hints: ["Cooked", ""],
  });
  await type(el, "kitchen-name", "CK");
  await click(el, "save");
  expect(submitted[0]!.customerName).toEqual({ es: "How well done?" });
});

it("follows a change of default or content languages in the visible fields, in the languages' order", async () => {
  const { el } = await mount({ value: { ...cooked, customerName: { es: "How well done?" } } });

  el.languages = { defaultLanguage: "es", languages: ["es", "en"] };
  await el.updateComplete;
  expect(namesShown(el)).toEqual({
    line: [
      { label: "ES", value: "How well done?" },
      { label: "EN", value: "How well done?", placeholder: true },
    ],
    hints: ["", "How well done?"],
  });

  el.languages = { defaultLanguage: "en", languages: ["en", "ca"] };
  await el.updateComplete;
  expect(namesShown(el)).toEqual({
    line: [
      { label: "EN", value: "Cooked", placeholder: true },
      { label: "CA", value: "Cooked", placeholder: true },
    ],
    hints: ["Cooked", "Cooked"],
  });
});

it("keeps blank fields and their fallbacks empty until a customer or staff name is entered", async () => {
  const { el } = await mount();

  expect(namesShown(el).line).toEqual([]);
  await editSecondName(el, "How well done?");
  expect(namesShown(el).line).toEqual([{ label: "ES", value: "How well done?" }]);
  await type(el, "name", "Cooked");
  expect(namesShown(el).line).toEqual([
    { label: "EN", value: "Cooked", placeholder: true },
    { label: "ES", value: "How well done?" },
  ]);
});

it("shows a kitchen-name refusal under the kitchen field without marking customer-facing fields", async () => {
  const { el } = await mount({ value: cooked, fieldErrors: { kitchenName: "Too long." } });
  expect(field(el, "kitchen-name").error).toBe("Too long.");
  expect(field(el, "customer-name-en").error).toBe("");
  expect(field(el, "customer-name-en").checkVisibility()).toBe(true);
  expect(namesSection(el).querySelector("dd .error")).toBeNull();
});

it("focuses the kitchen field when a refusal naming it arrives, keeping customer-facing fields visible", async () => {
  const { el } = await mount({ value: cooked });
  el.fieldErrors = { kitchenName: "Too long." };
  await el.updateComplete;
  await new Promise((resolve) => setTimeout(resolve));

  expect(field(el, "customer-name-en").checkVisibility()).toBe(true);
  expect(field(el, "kitchen-name").shadowRoot!.activeElement).toBe(
    field(el, "kitchen-name").shadowRoot!.querySelector("input"),
  );
});

it("opens the option editor on a row's option, and Done replaces that row without sending the list", async () => {
  const { el, host } = await mount({ value: cooked });
  const submitted = record(host);

  const form = await openEditor(el, 1);
  expect(form.open).toBe(true);
  expect(form.value).toEqual({ ...cooked.labels[1]!, kitchenName: "M" });
  expect(form.errors).toEqual({});
  expect(saveOf(form).textContent?.trim()).toBe(t("action.done"));
  expect(el.shadowRoot!.querySelector(`tr[data-label="${MEDIUM}"]`)!.hasAttribute("tabindex")).toBe(
    false,
  );
  await type(form, "label-name", "Medium rare");
  await saveEditor(el);

  expect(submitted).toEqual([]);
  expect(form.open).toBe(false);
  expect(text(el, "label-1-name")).toBe("Medium rare");
  expect(el.shadowRoot!.querySelectorAll("tbody tr")).toHaveLength(2);
  await click(el, "save");
  expect(submitted[0]!.labels.map((label) => [label.id, label.name])).toEqual([
    [RARE, "Rare"],
    [MEDIUM, "Medium rare"],
  ]);
});

/** The control over an option's row that opens its editor. */
function rowActivator(el: OptionListForm, index: number): HTMLElement {
  return el.shadowRoot!.querySelector<HTMLElement>(`[data-test="open-label-${index}"]`)!;
}

/** Clicks `target` at `position` as a pointer does, after checking option `index`'s activator is
 * what lies there. */
async function clickOverRowActivator(
  el: OptionListForm,
  index: number,
  target: Element,
  position: { x: number; y: number },
): Promise<void> {
  const { button, click } = await rowBlankSpot(target, position);
  expect(button).toBe(rowActivator(el, index));
  await click();
}

it("offers the same saved option address on the row and its Edit action", async () => {
  const { el } = await mount({ value: cooked });
  const expected =
    "/options/list/33333333-3333-4333-8333-333333333333/edit-option/22222222-2222-4222-8222-222222222222";
  for (const action of ["open-label-1", "edit-label-1"]) {
    const link = el.shadowRoot!.querySelector<HTMLAnchorElement>(`a[data-test="${action}"]`);
    expect(link?.getAttribute("href")).toBe(expected);
    expect(link?.draggable).toBe(false);
    for (const [type, options] of [
      ["click", { ctrlKey: true }],
      ["click", { metaKey: true }],
      ["auxclick", { button: 1 }],
    ] as const) {
      let leftToBrowser = false;
      const event = new MouseEvent(type, {
        ...options,
        bubbles: true,
        composed: true,
        cancelable: true,
      });
      const observe = (received: Event) => {
        if (received !== event) return;
        leftToBrowser = !received.defaultPrevented;
        received.preventDefault();
      };
      window.addEventListener(type, observe);
      try {
        link!.dispatchEvent(event);
      } finally {
        window.removeEventListener(type, observe);
      }
      expect(leftToBrowser).toBe(true);
      expect(editor(el).open).toBe(false);
    }
  }

  await userEvent.dragAndDrop(rowActivator(el, 1), rowActivator(el, 1), {
    sourcePosition: { x: 80, y: 12 },
    targetPosition: { x: 92, y: 12 },
  });
  await expect.poll(() => editor(el).value?.id).toBe(MEDIUM);
});

it("keeps a draft-only option's Row and Edit actions as buttons", async () => {
  const { el } = await mount({ value: cooked });
  await addOption(el, "New option");
  expect(rowActivator(el, 2).tagName).toBe("BUTTON");
  expect(el.shadowRoot!.querySelector('[data-test="edit-label-2"]')?.tagName).toBe("WT-BUTTON");
  await openEditor(el, 2);
  expect(editor(el).value?.name).toBe("New option");
});

it("opens the option editor on an option when its name is clicked", async () => {
  const { el } = await mount({ value: cooked });

  const name = el.shadowRoot!.querySelector('[data-test="label-1-name"]')!;
  const box = name.getBoundingClientRect();
  await clickOverRowActivator(el, 1, name, { x: box.width / 2, y: box.height / 2 });
  await el.updateComplete;
  await editor(el).updateComplete;

  expect(editor(el).open).toBe(true);
  expect(editor(el).value).toEqual({ ...cooked.labels[1]!, kitchenName: "M" });
  expect(field(editor(el), "label-name").value).toBe("Medium");
});

it("opens a saved option from the rest of its row and with Enter", async () => {
  const { el } = await mount({ value: cooked });
  const row = el.shadowRoot!.querySelector<HTMLTableRowElement>(`tr[data-label="${MEDIUM}"]`)!;

  await clickOverRowActivator(el, 1, row.querySelector("td:nth-child(2)")!, { x: 2, y: 2 });
  await el.updateComplete;
  expect(editor(el).open).toBe(true);
  expect(editor(el).value).toEqual({ ...cooked.labels[1]!, kitchenName: "M" });

  await click(editor(el), "cancel");
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(rowActivator(el, 1)));
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  expect(editor(el).open).toBe(true);
  expect(editor(el).value).toEqual({ ...cooked.labels[1]!, kitchenName: "M" });
});

it("opens an option once from a click on a later cell's blank space", async () => {
  const { el } = await mount({ value: { ...cooked, defaultLabelId: RARE } });
  const opened = vi.spyOn(editor(el), "value", "set");
  const cell = el.shadowRoot!.querySelector<HTMLElement>(
    `tr[data-label="${MEDIUM}"] td:nth-child(3)`,
  )!;
  const box = cell.getBoundingClientRect();

  await clickOverRowActivator(el, 1, cell, { x: 2, y: box.height - 2 });
  await el.updateComplete;
  await editor(el).updateComplete;

  expect(editor(el).open).toBe(true);
  expect(editor(el).value).toEqual({ ...cooked.labels[1]!, kitchenName: "M" });
  expect(opened).toHaveBeenCalledTimes(1);
  expect(checkedDefault(el)).toEqual([0]);
});

it("does not open an option when a pointer gesture ends in another cell of its row", async () => {
  const { el } = await mount({ value: cooked });
  const row = el.shadowRoot!.querySelector<HTMLTableRowElement>(`tr[data-label="${RARE}"]`)!;
  const handle = row.querySelector<HTMLElement>(".handle")!;
  const nameCell = row.querySelector("td:nth-child(2)")!;

  await userEvent.dragAndDrop(handle, nameCell, { force: true });
  await el.updateComplete;

  expect(editor(el).open).toBe(false);
  expect(el.shadowRoot!.querySelector(`tr[data-label="${RARE}"]`)).toBe(row);
});

it("does not open an option when a pointer gesture from its name ends on its Default radio", async () => {
  const { el } = await mount({ value: cooked });
  const row = el.shadowRoot!.querySelector<HTMLTableRowElement>(`tr[data-label="${RARE}"]`)!;
  const name = row.querySelector<HTMLElement>('[data-test="label-0-name"]')!;
  const defaultCell = row.querySelector("td:nth-child(3)")!;

  await userEvent.dragAndDrop(name, defaultCell, { force: true });
  await el.updateComplete;

  expect(editor(el).open).toBe(false);
});

it("lets Enter open the row menu without opening the option editor", async () => {
  const { el } = await mount({ value: cooked });
  const row = el.shadowRoot!.querySelector<HTMLTableRowElement>(`tr[data-label="${RARE}"]`)!;
  const trigger = row.querySelector("wt-row-actions")!.shadowRoot!.querySelector("button")!;

  trigger.focus();
  await userEvent.keyboard("{Enter}");
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect(editor(el).open).toBe(false);
});

it("leaves the handle, Default radio and row menu to their own actions", async () => {
  const { el } = await mount({ value: cooked });
  const row = el.shadowRoot!.querySelector<HTMLTableRowElement>(`tr[data-label="${RARE}"]`)!;

  row.querySelector<HTMLElement>(".handle")!.click();
  await el.updateComplete;
  expect(editor(el).open).toBe(false);

  row.querySelector<HTMLElement>(".pick")!.click();
  await el.updateComplete;
  expect(checkedDefault(el)).toEqual([0]);
  expect(editor(el).open).toBe(false);

  row.querySelector<HTMLElement>("wt-row-actions")!.click();
  await el.updateComplete;
  expect(editor(el).open).toBe(false);
});

it("names the saved option's link and draws it over the whole row including its name", async () => {
  const { el } = await mount({ value: cooked });
  const link = rowActivator(el, 0);

  expect(link.tagName).toBe("A");
  expect(link.getAttribute("aria-label")).toBe(`${t("options.edit_option")}: Rare`);
  const name = el.shadowRoot!.querySelector('[data-test="label-0-name"]')!.getBoundingClientRect();
  expect(
    el.shadowRoot!.elementFromPoint(name.left + name.width / 2, name.top + name.height / 2),
  ).toBe(link);
});

it("draws the name as text under the row link, a full tap target even for a one-letter name, lighting the row on hover, with the keyboard focus ring from tokens", async () => {
  const { el, host } = await mount({
    value: { ...cooked, labels: [{ ...cooked.labels[0]!, name: "S" }, cooked.labels[1]!] },
  });
  host.style.setProperty("--wt-color-text", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-font-size-md", "17px");
  host.style.setProperty("--wt-focus-ring", "3px solid rgb(4, 5, 6)");
  host.style.setProperty("--wt-focus-offset", "5px");
  const link = rowActivator(el, 0);
  const name = el.shadowRoot!.querySelector<HTMLElement>('[data-test="label-0-name"]')!;

  expect(getComputedStyle(name).color).toBe("rgb(1, 2, 3)");
  expect(getComputedStyle(name).fontSize).toBe("17px");
  const style = getComputedStyle(link);
  expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(style.borderTopWidth).toBe("0px");
  expect(style.cursor).toBe("pointer");
  host.style.setProperty("--wt-tap-min", "52px");
  expect(link.getBoundingClientRect().height).toBeGreaterThanOrEqual(52);
  expect(link.getBoundingClientRect().width).toBeGreaterThanOrEqual(52);

  host.style.setProperty("--wt-color-surface-lifted", "rgb(7, 8, 9)");
  const cell = name.closest("td")!;
  expect(getComputedStyle(cell).backgroundColor).not.toBe("rgb(7, 8, 9)");
  const box = name.getBoundingClientRect();
  await userEvent.hover(name, { position: { x: box.width / 2, y: box.height / 2 }, force: true });
  expect(getComputedStyle(cell).backgroundColor).toBe("rgb(7, 8, 9)");
  await commands.parkPointer();
  expect(getComputedStyle(cell).backgroundColor).not.toBe("rgb(7, 8, 9)");

  await userEvent.keyboard("{Tab}");
  link.focus();
  expect(link.matches(":focus-visible")).toBe(true);
  expect(getComputedStyle(link).outlineColor).toBe("rgb(4, 5, 6)");
  expect(getComputedStyle(link).outlineWidth).toBe("3px");
  expect(getComputedStyle(link).outlineOffset).toBe("-5px");
});

it.each(["{Enter}", " "])("opens a draft-only option with its row button and %s", async (key) => {
  const { el } = await mount();
  await addOption(el, "Rare");
  const input = field(el, "new-option").shadowRoot!.querySelector("input");
  await expect.poll(() => field(el, "new-option").shadowRoot!.activeElement).toBe(input);

  rowActivator(el, 0).focus();
  await userEvent.keyboard(key);
  await el.updateComplete;
  await editor(el).updateComplete;

  expect(editor(el).open).toBe(true);
  expect(editor(el).value?.name).toBe("Rare");
});

it("keeps the Default radio's click to itself: it chooses the default and opens no editor", async () => {
  const { el } = await mount({ value: cooked });

  await userEvent.click(radio(el, 0));
  await el.updateComplete;

  expect(checkedDefault(el)).toEqual([0]);
  expect(editor(el).open).toBe(false);
});

it("changes nothing when the option editor is cancelled", async () => {
  const { el, host } = await mount({ value: cooked });
  const submitted = record(host);
  let cancels = 0;
  host.addEventListener("wt-cancel", () => cancels++);

  const form = await openEditor(el, 0);
  await type(form, "label-name", "Changed");
  await click(form, "cancel");
  await el.updateComplete;

  expect(form.open).toBe(false);
  // The editor's own cancel is the list's business, not the screen's: the list stays open.
  expect(cancels).toBe(0);
  expect(text(el, "label-0-name")).toBe("Rare");
  expectSaveQuiet(el);
  await type(el, "kitchen-name", "CK");
  await click(el, "save");
  expect(submitted[0]!.labels[0]!.name).toBe("Rare");
});

it("offers no Clear default on a saved preference", async () => {
  const { el } = await mount({ value: cooked });
  expect(el.shadowRoot!.querySelector('[data-test="clear-default"]')).toBeNull();
  expect(checkedDefault(el)).toEqual([1]);
});

it("leaves a new list without a default", async () => {
  const { el, host } = await mount();
  const submitted = record(host);

  await type(el, "name", "Cooked");
  await addOption(el, "Rare");
  await addOption(el, "Medium");
  expect(checkedDefault(el)).toEqual([]);
  await click(el, "save");

  expect(submitted[0]!.defaultLabelId).toBeNull();
});

it("leaves the first available addition unpicked", async () => {
  const { el, host } = await mount({
    value: {
      ...cooked,
      active: false,
      defaultLabelId: null,
      labels: [{ ...cooked.labels[0]!, available: false }],
    },
  });
  const submitted = record(host);
  expect(checkedDefault(el)).toEqual([]);

  await addOption(el, "Medium");
  await click(el, "save");

  expect(submitted[0]!.defaultLabelId).toBeNull();
});

it("clears a deleted preference", async () => {
  const { el, host } = await mount({
    value: {
      ...cooked,
      defaultLabelId: WELL,
      labels: [{ ...cooked.labels[0]!, available: false }, cooked.labels[1]!, wellDone],
    },
  });
  const submitted = record(host);

  await click(el, "remove-label-2");
  await click(el, "save");

  expect(submitted[0]!.labels.map((label) => label.id)).toEqual([RARE, MEDIUM]);
  expect(submitted[0]!.defaultLabelId).toBeNull();
});

it("keeps a sold-out preference checked", async () => {
  const { el, host } = await mount({ value: cooked });
  const submitted = record(host);

  await editOption(el, 1, (form) => toggle(form, "label-available", false));
  expect(checkedDefault(el)).toEqual([1]);
  await click(el, "save");

  expect(submitted[0]!.defaultLabelId).toBe(MEDIUM);
  expect(await bottomOf(el)).toBe("");
});

it("keeps the chosen default when another option is switched off", async () => {
  const { el, host } = await mount({ value: cooked });
  const submitted = record(host);

  await editOption(el, 0, (form) => toggle(form, "label-available", false));
  await click(el, "save");

  expect(submitted[0]!.defaultLabelId).toBe(MEDIUM);
});

it("leaves no default once the last available option is removed", async () => {
  const { el, host } = await mount({
    value: { ...cooked, labels: [{ ...cooked.labels[0]!, available: false }, cooked.labels[1]!] },
  });
  const submitted = record(host);

  await click(el, "remove-label-1");
  await toggle(el, "active", false);
  await click(el, "save");

  expect(submitted[0]!.labels.map((label) => label.id)).toEqual([RARE]);
  expect(submitted[0]!.defaultLabelId).toBeNull();
});

it("reopens a blank preference without selecting a label", async () => {
  const { el, host } = await mount({ value: { ...cooked, defaultLabelId: null } });
  const submitted = record(host);

  expect(checkedDefault(el)).toEqual([]);
  expectSaveQuiet(el);
  await type(el, "kitchen-name", "CK");
  await click(el, "save");
  expect(submitted[0]!.defaultLabelId).toBeNull();
});

it("shows an unavailable default checked and disabled", async () => {
  const withdrawn: OptionList = {
    ...cooked,
    labels: [cooked.labels[0]!, { ...cooked.labels[1]!, available: false }],
  };
  const { el, host } = await mount({ value: withdrawn });
  const submitted = record(host);

  expect(radio(el, 1).checked).toBe(true);
  expect(radio(el, 1).disabled).toBe(true);
  host.style.setProperty("--wt-color-text-muted", "rgb(60, 70, 80)");
  const mark = getComputedStyle(radio(el, 1));
  const native = getComputedStyle(radio(el, 0));
  expect([mark.width, mark.height]).toEqual([native.width, native.height]);
  expect(mark.borderTopColor).toBe("rgb(60, 70, 80)");
  expect(mark.backgroundColor).toBe("rgb(60, 70, 80)");
  expect(mark.backgroundClip).toBe("content-box");
  expect(radio(el, 0).checked).toBe(false);
  expect(await bottomOf(el)).toBe("");
  expect(el.shadowRoot!.querySelector('[data-test="labels-error"]')).toBeNull();
  expectSaveQuiet(el);

  await type(el, "kitchen-name", "CK");
  await click(el, "save");
  expect(submitted[0]!.defaultLabelId).toBe(MEDIUM);
});

it("shows a refusal naming an option's field under its row, and beside the field in its editor, with Save working once anything changes", async () => {
  const { el } = await mount({
    value: cooked,
    fieldErrors: { kitchenName: "Too long for the kitchen.", "labels.1.name": "Already used." },
  });

  expect(field(el, "kitchen-name").error).toBe("Too long for the kitchen.");
  expect(rowErrors(el, 1)).toEqual(["Already used."]);
  expect(rowErrors(el, 0)).toEqual([]);
  expect(await bottomOf(el)).toBe("");
  expectSaveQuiet(el);

  await type(el, "name", "Doneness");
  expect(field(el, "kitchen-name").error).toBe("Too long for the kitchen.");
  expect(rowErrors(el, 1)).toEqual(["Already used."]);
  expect(await bottomOf(el)).toBe("");
  expect(saveOf(el).disabled).toBe(false);

  const form = await openEditor(el, 1);
  expect(form.errors).toEqual({ "label-name": "Already used." });
  expect(field(form, "label-name").error).toBe("Already used.");
  await click(form, "cancel");
  const other = await openEditor(el, 0);
  expect(other.errors).toEqual({});
});

it("keeps a rejected option's message on that option after it is moved", async () => {
  const { el } = await mount({ value: cooked, fieldErrors: { "labels.1.name": "Already used." } });
  // A refusal takes focus when it arrives; let it land before the handle is focused.
  await new Promise((resolve) => setTimeout(resolve));

  const handle = el.shadowRoot!.querySelector<HTMLElement>(`[data-test="drag-${MEDIUM}"]`)!;
  handle.focus();
  await userEvent.keyboard("{ArrowUp}");
  await el.updateComplete;

  expect(rowErrors(el, 0)).toEqual(["Already used."]);
  expect(rowErrors(el, 1)).toEqual([]);
  expect((await openEditor(el, 0)).errors).toEqual({ "label-name": "Already used." });
});

it("submits the options in the order the operator moved them into", async () => {
  const { el, host } = await mount({ value: cooked });
  const submitted = record(host);

  const handle = el.shadowRoot!.querySelector<HTMLElement>(`[data-test="drag-${RARE}"]`)!;
  handle.focus();
  await userEvent.keyboard("{ArrowDown}");
  await el.updateComplete;
  await click(el, "save");

  expect(submitted[0]!.labels.map((label) => label.id)).toEqual([MEDIUM, RARE]);
  expect(submitted[0]!.labels.map((label) => label.name)).toEqual(["Medium", "Rare"]);
  expect(submitted[0]!.defaultLabelId).toBe(MEDIUM);
});

it("removes an option, and the list it submits no longer carries it", async () => {
  const { el, host } = await mount({ value: cooked });
  const submitted = record(host);

  await click(el, "remove-label-1");
  await click(el, "save");

  expect(submitted[0]!.labels.map((label) => label.id)).toEqual([RARE]);
  expect(submitted[0]!.defaultLabelId).toBeNull();
});

it("emits one wt-cancel, and neither event while it is saving", async () => {
  const { el, host } = await mount({ value: cooked, busy: true });
  let cancels = 0;
  host.addEventListener("wt-cancel", () => cancels++);
  const submitted = record(host);

  await click(el, "cancel");
  await click(el, "save");
  expect(cancels).toBe(0);
  expect(submitted).toEqual([]);

  el.busy = false;
  await el.updateComplete;
  await click(el, "cancel");
  expect(cancels).toBe(1);
});

it("sends one wt-cancel when the dialog reports its close after the form has been closed", async () => {
  const { el, host } = await mount({ value: cooked });
  let cancels = 0;
  host.addEventListener("wt-cancel", () => cancels++);

  await click(el, "cancel");
  el.open = false;
  await el.updateComplete;
  await el.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  await closeReportsDelivered();

  expect(cancels).toBe(1);
});

it("sends one wt-cancel when its dialog is dismissed with Escape while the form is open", async () => {
  const { el, host } = await mount({ value: cooked });
  let cancels = 0;
  host.addEventListener("wt-cancel", () => cancels++);

  const closed = modalClosed(el);
  await userEvent.keyboard("{Escape}");
  await closed;
  await vi.waitFor(() => expect(cancels).toBe(1));
  await closeReportsDelivered();

  expect(el.shadowRoot!.querySelector("wt-modal")!.open).toBe(false);
  expect(cancels).toBe(1);
});

it("paints field errors with shared feedback and keeps the row controls tappable", async () => {
  const { el, host } = await mount({ value: cooked });
  host.style.setProperty("--wt-color-danger", "rgb(13, 14, 15)");
  host.style.setProperty("--wt-tap-min", "44px");
  host.style.setProperty("--wt-font-size-sm", "13px");
  host.style.setProperty("--wt-space-1", "5px");

  el.fieldErrors = { labels: "Something is wrong.", "labels.0.name": "Already used." };
  await el.updateComplete;

  for (const testId of ["labels-error", "label-0-error"]) {
    const error = el.shadowRoot!.querySelector<HTMLElement>(`[data-test="${testId}"]`)!;
    const { color, fontSize, marginTop } = getComputedStyle(error);
    expect({ color, fontSize, marginTop }, testId).toEqual({
      color: "rgb(13, 14, 15)",
      fontSize: "13px",
      marginTop: "5px",
    });
  }

  const actions = el
    .shadowRoot!.querySelector("wt-row-actions")!
    .shadowRoot!.querySelector("button")!;
  for (const [testId, box] of [
    [`drag-${RARE}`, el.shadowRoot!.querySelector<HTMLElement>(`[data-test="drag-${RARE}"]`)!],
    ["label-0-pick", el.shadowRoot!.querySelector<HTMLElement>('[data-test="label-0-pick"]')!],
    ["actions", actions],
  ] as const) {
    const { width, height } = box.getBoundingClientRect();
    expect({ testId, width: width >= 44, height: height >= 44 }).toEqual({
      testId,
      width: true,
      height: true,
    });
  }
});

/**
 * The preselect control is a native radio, so the user agent draws its CHECKED dot and only
 * `accent-color` hands that drawing the brand colour. The UNCHECKED fill is a separate matter settled
 * by `color-scheme`, which this says nothing about.
 */
it("hands the preselect radio the brand colour to draw its checked dot with", async () => {
  const { el, host } = await mount({ value: cooked });
  host.style.setProperty("--wt-color-primary", "rgb(1, 2, 3)");

  expect(getComputedStyle(radio(el, 0)).accentColor).toBe("rgb(1, 2, 3)");
});

it("puts a customer-name refusal beside the first language, and an active one in the bottom message", async () => {
  const { el } = await mount({
    value: cooked,
    fieldErrors: {
      customerName: "Needs a customer-facing name.",
      active: "Cannot be switched off.",
      "labels.0.customerName": "The option needs one too.",
    },
  });

  expect(field(el, "customer-name-en").error).toBe("Needs a customer-facing name.");
  expect(namesSection(el).querySelector("dd .error")).toBeNull();
  expect(rowErrors(el, 0)).toEqual(["The option needs one too."]);
  expect(el.shadowRoot!.querySelector('[data-test="labels-error"]')).toBeNull();
  expect(await bottomOf(el)).toBe("Cannot be switched off.");

  const form = await openEditor(el, 0);
  expect(form.errors).toEqual({ "label-customer-name-en": "The option needs one too." });
  expect(field(form, "label-customer-name-en").error).toBe("The option needs one too.");
});

it.each([
  ["an option as a whole", "labels.0"],
  ["an option field with no input", "labels.0.available"],
  ["an option the form does not hold", "labels.9.name"],
])(
  "shows a refusal naming %s under the options table, with Save working once anything changes",
  async (_what, path) => {
    const { el } = await mount({ value: cooked, fieldErrors: { [path]: "Something is wrong." } });

    expect(text(el, "labels-error")).toBe("Something is wrong.");
    expect(await bottomOf(el)).toBe("");
    expectSaveQuiet(el);

    await type(el, "name", "Doneness");
    expect(text(el, "labels-error")).toBe("Something is wrong.");
    expect(await bottomOf(el)).toBe("");
    expect(saveOf(el).disabled).toBe(false);
  },
);

it("moves a rejected option's message under the options table once that option is removed", async () => {
  const { el } = await mount({ value: cooked, fieldErrors: { "labels.1.name": "Already used." } });
  expect(el.shadowRoot!.querySelector('[data-test="labels-error"]')).toBeNull();

  await click(el, "remove-label-1");

  expect(text(el, "labels-error")).toBe("Already used.");
  // Removing the option was the change to the field the refusal named, so nothing is left to fix.
  expect(await bottomOf(el)).toBe("");
  expect(saveOf(el).hasAttribute("disabled")).toBe(false);
});

it("reads an option with no kitchen name as blank and submits blank kitchen names as null", async () => {
  const { el, host } = await mount({
    value: { ...cooked, labels: [{ ...cooked.labels[0]!, kitchenName: null }, cooked.labels[1]!] },
  });
  const submitted = record(host);
  const form = await openEditor(el, 0);
  expect(field(form, "label-kitchen-name").value).toBe("");
  await click(form, "cancel");

  await type(el, "kitchen-name", "  ");
  await editOption(el, 1, (other) => type(other, "label-kitchen-name", " "));
  await click(el, "save");

  expect(submitted).toHaveLength(1);
  expect(submitted[0]!.kitchenName).toBeNull();
  expect(submitted[0]!.labels.map((label) => label.kitchenName)).toEqual([null, null]);
});

it("trims an option's name when the list is saved", async () => {
  const { el, host } = await mount({ value: cooked });
  const submitted = record(host);

  await editOption(el, 0, (form) => type(form, "label-name", "  Blue  "));
  await click(el, "save");

  expect(submitted[0]!.labels[0]!.name).toBe("Blue");
});

it("holds the dialog open against Escape only while it is saving", async () => {
  const { el } = await mount({ value: cooked });
  const modal = el.shadowRoot!.querySelector("wt-modal")!;
  const press = (key: string) => {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    modal.dispatchEvent(event);
    return event.defaultPrevented;
  };

  expect(press("Escape")).toBe(false);
  el.busy = true;
  await el.updateComplete;
  expect(press("Escape")).toBe(true);
  expect(press("Enter")).toBe(false);
});

it("ignores a drag whose row was removed mid-gesture, leaving the save's messages in place", async () => {
  const { el, host } = await mount({ value: { ...cooked, labels: [...cooked.labels, wellDone] } });
  const submitted = record(host);
  const handle = el.shadowRoot!.querySelector<HTMLElement>(`[data-test="drag-${RARE}"]`)!;
  handle.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 }));

  await click(el, "remove-label-0");
  await type(el, "name", "");
  await click(el, "save");
  expect(field(el, "name").error).toBe(EMPTY_REQUIRED);
  expect(await bottomOf(el)).toBe("");

  const firstRow = el.shadowRoot!.querySelector("tbody tr")!.getBoundingClientRect();
  document.dispatchEvent(
    new PointerEvent("pointermove", {
      bubbles: true,
      pointerId: 1,
      clientY: firstRow.top + firstRow.height / 2,
    }),
  );
  document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }));
  await el.updateComplete;

  expect(field(el, "name").error).toBe(EMPTY_REQUIRED);
  expect(await bottomOf(el)).toBe("");
  await type(el, "name", "Cooked");
  await click(el, "save");
  expect(submitted[0]!.labels.map((label) => label.id)).toEqual([MEDIUM, WELL]);
});

// ---------------------------------------------------------------------------
// The option editor stacked over the list

function modalClosed(form: OptionListForm | OptionLabelForm): Promise<unknown> {
  return dialogClosed(form.shadowRoot!.querySelector("wt-modal")!);
}

function dialogOf(form: OptionListForm | OptionLabelForm): HTMLDialogElement {
  return form.shadowRoot!.querySelector("wt-modal")!.shadowRoot!.querySelector("dialog")!;
}

/** Opens a row's editor the way a person does — real clicks on the kebab and then on Edit — so the
 * browser treats the second dialog as opened by the user. */
async function openByHand(
  el: OptionListForm,
  index: number,
): Promise<HTMLElementTagNameMap["wt-row-actions"]> {
  const actions = el.shadowRoot!.querySelectorAll("wt-row-actions")[index]!;
  await userEvent.click(actions.shadowRoot!.querySelector("button")!);
  await userEvent.click(el.shadowRoot!.querySelector(`[data-test="edit-label-${index}"]`)!);
  await el.updateComplete;
  await editor(el).updateComplete;
  await vi.waitFor(() => expect(dialogOf(editor(el)).open).toBe(true));
  return actions;
}

it("closes only the option editor on Escape, and puts focus back on that row's actions", async () => {
  const { el, host } = await mount({ value: cooked });
  let cancels = 0;
  host.addEventListener("wt-cancel", () => cancels++);
  const actions = await openByHand(el, 1);

  const closed = modalClosed(editor(el));
  await userEvent.keyboard("{Escape}");
  await closed;
  await vi.waitFor(() => expect(editor(el).open).toBe(false));
  await vi.waitFor(() => expect(dialogOf(editor(el)).open).toBe(false));

  expect(dialogOf(el).open).toBe(true);
  expect(el.open).toBe(true);
  expect(cancels).toBe(0);
  await vi.waitFor(() => {
    expect(el.shadowRoot!.activeElement).toBe(actions);
    expect(actions.shadowRoot!.activeElement).toBe(actions.shadowRoot!.querySelector("button"));
  });
});

it("puts focus back on that row's actions after the option editor saves", async () => {
  const { el } = await mount({ value: cooked });
  const actions = await openByHand(el, 0);

  await type(editor(el), "label-name", "Blue");
  await userEvent.click(editor(el).shadowRoot!.querySelector('[data-test="save"]')!);
  await vi.waitFor(() => expect(dialogOf(editor(el)).open).toBe(false));

  expect(text(el, "label-0-name")).toBe("Blue");
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(actions));
});

it("puts focus back on the row link when the editor it opened closes", async () => {
  const { el } = await mount({ value: cooked });
  const nameCell = el.shadowRoot!.querySelector(`tr[data-label="${MEDIUM}"] td:nth-child(2)`)!;
  await clickOverRowActivator(el, 1, nameCell, { x: 2, y: 2 });
  await el.updateComplete;
  await editor(el).updateComplete;
  await vi.waitFor(() => expect(dialogOf(editor(el)).open).toBe(true));

  const closed = modalClosed(editor(el));
  await userEvent.keyboard("{Escape}");
  await closed;
  await vi.waitFor(() => expect(dialogOf(editor(el)).open).toBe(false));

  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(rowActivator(el, 1)));
});

it("focuses the next option's actions after deleting a middle option", async () => {
  const { el } = await mount({ value: { ...cooked, labels: [...cooked.labels, wellDone] } });
  const actions = el.shadowRoot!.querySelectorAll("wt-row-actions")[1]!;
  await userEvent.click(actions.shadowRoot!.querySelector("button")!);
  await userEvent.click(el.shadowRoot!.querySelector('[data-test="remove-label-1"]')!);
  await el.updateComplete;
  const next = el.shadowRoot!.querySelector<HTMLElement>(
    `tr[data-label="${WELL}"] wt-row-actions`,
  )!;
  expect(next).not.toBeNull();
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(next));
});

it("focuses New option after deleting the only option", async () => {
  const { el } = await mount({ value: { ...cooked, labels: [cooked.labels[0]!] } });
  const actions = el.shadowRoot!.querySelector("wt-row-actions")!;
  await userEvent.click(actions.shadowRoot!.querySelector("button")!);
  await userEvent.click(el.shadowRoot!.querySelector('[data-test="remove-label-0"]')!);
  await el.updateComplete;
  const input = field(el, "new-option");
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(input));
});

it("renders the option editor outside the list's saving wrapper, and passes it the saving state", async () => {
  const { el } = await mount({ value: cooked });
  const form = editor(el);

  expect(form.closest(".fields")).toBeNull();
  expect(form.closest("[inert]")).toBeNull();
  expect(form.busy).toBe(false);
  el.busy = true;
  await el.updateComplete;
  expect(form.busy).toBe(true);
  expect(form.closest("[inert]")).toBeNull();
  expect(el.shadowRoot!.querySelector(".fields")!.hasAttribute("inert")).toBe(true);
});

it("keeps the option editor's own save and cancel from reaching the screen", async () => {
  const { el, host } = await mount({ value: cooked });
  const submitted = record(host);
  let cancels = 0;
  host.addEventListener("wt-cancel", () => cancels++);

  await editOption(el, 0, (form) => type(form, "label-name", "Blue"));
  const form = await openEditor(el, 1);
  await click(form, "cancel");

  expect(submitted).toEqual([]);
  expect(cancels).toBe(0);
});

it("closes the option editor when the list is closed or reopened", async () => {
  const { el } = await mount({ value: cooked });
  await openEditor(el, 0);
  expect(editor(el).open).toBe(true);

  el.open = false;
  await el.updateComplete;
  expect(editor(el).open).toBe(false);

  await openEditor(el, 0);
  el.open = true;
  await el.updateComplete;
  expect(editor(el).open).toBe(false);
});

it.each([1280, 390])(
  "centres an option's name, radio and menu on one line at %ipx",
  async (frame) => {
    const width = window.innerWidth,
      height = window.innerHeight;
    await page.viewport(frame, 844);
    try {
      const { el } = await mount({ value: cooked });
      const row = el.shadowRoot!.querySelector(`tr[data-label="${RARE}"]`)!;
      const middle = (box: DOMRect) => box.top + box.height / 2;
      const lines = textLines(row.querySelector('[data-test="label-0-name"]')!);
      const name = middle(lines[0]!);
      const pick = middle(
        row.querySelector('[data-test="label-0-default"]')!.getBoundingClientRect(),
      );
      const menu = middle(
        row
          .querySelector("wt-row-actions")!
          .shadowRoot!.querySelector("button")!
          .getBoundingClientRect(),
      );

      expect(window.innerWidth).toBe(frame);
      expect(lines.length, "the name fits one line").toBe(1);
      expect(Math.abs(pick - name), "radio").toBeLessThanOrEqual(1);
      expect(Math.abs(menu - name), "menu").toBeLessThanOrEqual(1);
    } finally {
      await page.viewport(width, height);
    }
  },
);

it.each([
  [1280, "en"],
  [1280, "es"],
  [390, "en"],
  [390, "es"],
] as const)(
  "keeps the option controls narrow beside a short name at %ipx in %s",
  async (frame, locale) => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    await page.viewport(frame, 844);
    setLocale(locale);
    try {
      const { el } = await mount({ value: cooked });
      const cells = el
        .shadowRoot!.querySelector(`tr[data-label="${RARE}"]`)!
        .querySelectorAll("td");
      const widths = [...cells].map((cell) => cell.getBoundingClientRect().width);
      const handle = cells[0]!.querySelector<HTMLElement>("[data-test^=drag-]")!;
      const pick = cells[2]!.querySelector<HTMLElement>(".pick")!;
      const menu = cells[3]!.querySelector("wt-row-actions")!;

      expect(widths[0], "handle column").toBeLessThanOrEqual(
        handle.getBoundingClientRect().width + 2,
      );
      expect(widths[2], "Default column").toBeLessThanOrEqual(
        pick.getBoundingClientRect().width + 8,
      );
      expect(widths[3], "menu column").toBeLessThanOrEqual(menu.getBoundingClientRect().width + 2);
      expect(widths[1], "Name receives the spare space").toBeGreaterThan(
        el.shadowRoot!.querySelector("table")!.getBoundingClientRect().width / 2,
      );
    } finally {
      setLocale("en");
      await page.viewport(width, height);
    }
  },
);

it.each([
  [1280, "en"],
  [1280, "es"],
  [390, "en"],
  [390, "es"],
] as const)(
  "keeps an empty options table's Default heading readable at %ipx in %s",
  async (frame, locale) => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    await page.viewport(frame, 844);
    setLocale(locale);
    try {
      const { el } = await mount({ value: { ...cooked, labels: [] } });
      const heading = el.shadowRoot!.querySelectorAll("thead th")[2]!;
      const range = document.createRange();
      range.selectNodeContents(heading);
      expect(range.getClientRects().length, `${frame}px in ${locale}`).toBeLessThanOrEqual(2);
      const text = range.getBoundingClientRect();
      const visible = el.shadowRoot!.querySelector(".table-wrap")!.getBoundingClientRect();
      expect(text.left, `${frame}px in ${locale}`).toBeGreaterThanOrEqual(visible.left);
      expect(text.right, `${frame}px in ${locale}`).toBeLessThanOrEqual(visible.right);
    } finally {
      setLocale("en");
      await page.viewport(width, height);
    }
  },
);

it("clears a refusal held for an option once that option is saved in its editor, and only that option's", async () => {
  const { el } = await mount({
    value: cooked,
    fieldErrors: { "labels.0.kitchenName": "Too long.", "labels.1.name": "Already used." },
  });

  await editOption(el, 1, (form) => type(form, "label-name", "Medium rare"));

  expect(rowErrors(el, 1)).toEqual([]);
  expect(await bottomOf(el)).toBe("");
  expect((await openEditor(el, 1)).errors).toEqual({});
  await click(editor(el), "cancel");
  expect(rowErrors(el, 0)).toEqual(["Too long."]);
  expect((await openEditor(el, 0)).errors).toEqual({ "label-kitchen-name": "Too long." });
});

it("opens a refused option's editor with Save active, and an untouched Save there clears its refusal", async () => {
  const { el, host } = await mount({
    value: cooked,
    fieldErrors: { "labels.1.name": "Already used." },
  });
  const submitted = record(host);
  await type(el, "name", "Doneness");

  const form = await openEditor(el, 1);
  expect(field(form, "label-name").error).toBe("Already used.");
  expect(saveOf(form).disabled).toBe(false);
  expect(saveOf(form).variant).toBe("primary");
  await saveEditor(el);

  expect(editor(el).open).toBe(false);
  expect(rowErrors(el, 1)).toEqual([]);
  await click(el, "save");
  expect(submitted).toHaveLength(1);
  expect(submitted[0]!.labels.map((label) => label.name)).toEqual(["Rare", "Medium"]);
});

it("keeps a refusal held for an option when its editor is cancelled", async () => {
  const { el } = await mount({ value: cooked, fieldErrors: { "labels.1.name": "Already used." } });

  const form = await openEditor(el, 1);
  await type(form, "label-name", "Medium rare");
  await click(form, "cancel");
  await el.updateComplete;

  expect(rowErrors(el, 1)).toEqual(["Already used."]);
  expect(await bottomOf(el)).toBe("");
});

// ---------------------------------------------------------------------------
// When it speaks about errors

it("says nothing about errors before the first submission, and Save works", async () => {
  const { el } = await mount({ value: cooked });
  await type(el, "name", "");
  await editOption(el, 0, (form) => toggle(form, "label-available", false));
  await editOption(el, 1, (form) => toggle(form, "label-available", false));

  expect(field(el, "name").error).toBe("");
  expect(el.shadowRoot!.querySelector('[data-test="labels-error"]')).toBeNull();
  expect(await bottomOf(el)).toBe("");
  expect(saveOf(el).hasAttribute("disabled")).toBe(false);
});

it("on an invalid submission focuses the name, keeps what was typed and disables Save", async () => {
  const { el } = await mount({ value: cooked });
  await type(el, "kitchen-name", "CK");
  await type(el, "name", " ");
  await click(el, "save");
  await new Promise((resolve) => setTimeout(resolve));

  expect(field(el, "name").shadowRoot!.activeElement).toBe(
    field(el, "name").shadowRoot!.querySelector("input"),
  );
  expect(field(el, "kitchen-name").value).toBe("CK");
  expect(saveOf(el).hasAttribute("disabled")).toBe(true);
});

it("focuses New option when the active list is empty", async () => {
  const { el } = await mount();
  await type(el, "name", "Cooked");
  await click(el, "save");
  await new Promise((resolve) => setTimeout(resolve));

  expect(el.shadowRoot!.activeElement).toBe(field(el, "new-option"));
  await type(el, "new-option", "Rare");
  expect(field(el, "new-option").error).toBe("");
  expect(saveOf(el).hasAttribute("disabled")).toBe(true);
});

it("re-checks every change after a failed submission, and Save works again once all are fixed", async () => {
  const { el } = await mount();
  await type(el, "kitchen-name", "CK");
  await click(el, "save");
  expect(field(el, "name").error).toBe(EMPTY_REQUIRED);
  expect(field(el, "new-option").error).toBe(EMPTY_REQUIRED);
  expect(el.shadowRoot!.querySelector('[data-test="labels-error"]')).toBeNull();

  await type(el, "name", "Cooked");
  expect(field(el, "name").error).toBe("");
  expect(saveOf(el).hasAttribute("disabled")).toBe(true);

  await type(el, "name", " ");
  expect(field(el, "name").error).toBe(EMPTY_REQUIRED);

  await type(el, "name", "Cooked");
  await addOption(el, "Rare");
  expect(el.shadowRoot!.querySelector('[data-test="labels-error"]')).toBeNull();
  expect(await bottomOf(el)).toBe("");
  expect(saveOf(el).hasAttribute("disabled")).toBe(false);
});

it("keeps a field's refusal until that field changes, with Save working once anything changes", async () => {
  const { el } = await mount({ value: cooked, fieldErrors: { kitchenName: "Too long." } });
  expect(field(el, "kitchen-name").error).toBe("Too long.");
  expectSaveQuiet(el);

  await type(el, "name", "Cooking");
  expect(field(el, "kitchen-name").error).toBe("Too long.");
  expect(saveOf(el).disabled).toBe(false);

  await type(el, "kitchen-name", "CK");
  expect(field(el, "kitchen-name").error).toBe("");
  expect(await bottomOf(el)).toBe("");
  expect(saveOf(el).hasAttribute("disabled")).toBe(false);
});

it("clears a translated name's refusal only when that language's value changes", async () => {
  const { el } = await mount({
    value: cooked,
    fieldErrors: { customerName: "Rejected English." },
  });

  await editSecondName(el, "How should we cook it?");
  expect(field(el, "customer-name-en").error).toBe("Rejected English.");
  expect(saveOf(el).disabled).toBe(false);

  await type(el, "customer-name-en", "How do you like it?");
  expect(field(el, "customer-name-en").error).toBe("");
  expect(saveOf(el).hasAttribute("disabled")).toBe(false);
});

it("clears a refusal about the options as a whole once the options change", async () => {
  const { el } = await mount({ value: cooked, fieldErrors: { labels: "Something is wrong." } });
  expect(text(el, "labels-error")).toBe("Something is wrong.");
  expectSaveQuiet(el);

  await click(el, "label-0-default");

  expect(el.shadowRoot!.querySelector('[data-test="labels-error"]')).toBeNull();
  expect(saveOf(el).hasAttribute("disabled")).toBe(false);
});

it("focuses the visible field a refusal names when the refusal arrives", async () => {
  const { el } = await mount({ value: cooked });
  el.fieldErrors = { customerName: "Too long." };
  await el.updateComplete;
  await new Promise((resolve) => setTimeout(resolve));

  expect(field(el, "customer-name-en").shadowRoot!.querySelector("input")!.checkVisibility()).toBe(
    true,
  );
  expect(field(el, "customer-name-en").shadowRoot!.activeElement).toBe(
    field(el, "customer-name-en").shadowRoot!.querySelector("input"),
  );
});

it("keeps a refusal naming no field in the bottom message alone, leaving Save working until it is submitted again", async () => {
  const { el, host } = await mount({ value: cooked, fieldErrors: { _form: "Not found." } });
  const submitted = record(host);

  expect(await bottomOf(el)).toBe("Not found.");
  expect(el.shadowRoot!.querySelector('[data-test="labels-error"]')).toBeNull();
  expectSaveQuiet(el);

  await type(el, "kitchen-name", "CK");
  expect(await bottomOf(el)).toBe("Not found.");
  expect(saveOf(el).hasAttribute("disabled")).toBe(false);

  await click(el, "save");
  expect(submitted).toHaveLength(1);
  expect(await bottomOf(el)).toBe("");
});

it("shows a fresh refusal after the same fields were edited and submitted again", async () => {
  const refused = { kitchenName: "Too long.", _form: "Not found." };
  const { el, host } = await mount({ value: cooked, fieldErrors: refused });
  const submitted = record(host);

  await type(el, "kitchen-name", "CK");
  expect(field(el, "kitchen-name").error).toBe("");
  await click(el, "save");
  expect(submitted).toHaveLength(1);
  expect(await bottomOf(el)).toBe("");

  el.fieldErrors = { ...refused };
  await el.updateComplete;
  expect(field(el, "kitchen-name").error).toBe("Too long.");
  expect(await bottomOf(el)).toBe("Not found.");
  expect(saveOf(el).disabled).toBe(false);
});

it("starts again when reopened: no messages, Save quiet, and working after an edit", async () => {
  const { el } = await mount();
  await type(el, "kitchen-name", "CK");
  await click(el, "save");
  expect(field(el, "name").error).toBe(EMPTY_REQUIRED);
  expect(saveOf(el).hasAttribute("disabled")).toBe(true);

  el.open = false;
  await el.updateComplete;
  el.open = true;
  await el.updateComplete;

  expect(field(el, "name").error).toBe("");
  expect(el.shadowRoot!.querySelector('[data-test="labels-error"]')).toBeNull();
  expect(await bottomOf(el)).toBe("");
  expectSaveQuiet(el);

  await type(el, "name", "Cooked");
  expect(field(el, "name").error).toBe("");
  expect(el.shadowRoot!.querySelector('[data-test="labels-error"]')).toBeNull();
  expect(saveOf(el).hasAttribute("disabled")).toBe(false);
});

it.each([
  [1280, "light"],
  [1280, "dark"],
  [390, "light"],
  [390, "dark"],
] as const)(
  "puts an option's grip, default and row menu on the first line of a wrapping name at %ipx (%s)",
  async (frame, theme) => {
    const width = window.innerWidth,
      height = window.innerHeight;
    await page.viewport(frame, 844);
    try {
      const { el } = await mountWidget<OptionListForm>(
        "dashboard-option-list-form",
        {
          open: true,
          languages,
          value: {
            ...cooked,
            labels: [
              {
                ...cooked.labels[0]!,
                name: "Rare, seared hard on the outside and left cool and red in the middle, ".repeat(
                  6,
                ),
              },
              cooked.labels[1]!,
            ],
          },
        },
        theme,
      );
      expect(el.parentElement!.getAttribute("data-theme")).toBe(theme);
      const row = el.shadowRoot!.querySelector<HTMLElement>(`tr[data-label="${RARE}"]`)!;
      const name = row.querySelector('[data-test="label-0-name"]')!;
      const handle = row.querySelector<HTMLElement>(".handle")!;

      expect(window.innerWidth).toBe(frame);
      expect(row.getBoundingClientRect().height).toBeGreaterThan(
        handle.getBoundingClientRect().height * 1.5,
      );
      expect(textLines(name).length, "the name wraps").toBeGreaterThan(1);
      const line = textLines(name)[0]!;
      const within = middleWithin(line);
      const icon = (handle.querySelector("wt-icon") ?? handle).getBoundingClientRect();
      const radio = row.querySelector('[data-test="label-0-default"]')!.getBoundingClientRect();
      const menu = row.querySelector("wt-row-actions")!.getBoundingClientRect();
      expect(
        { icon: within(icon), radio: within(radio), menu: within(menu) },
        JSON.stringify({ line, icon, radio, menu }),
      ).toEqual({ icon: true, radio: true, menu: true });
    } finally {
      await page.viewport(width, height);
    }
  },
);

it("puts an option's Sold out badge 8 px after its name, or flush under a wrapping name, without making the name's line taller", async () => {
  const width = window.innerWidth,
    height = window.innerHeight;
  await page.viewport(1280, 844);
  try {
    const { el, host } = await mount({
      value: {
        ...cooked,
        labels: [
          cooked.labels[0]!,
          { ...cooked.labels[1]!, available: false },
          {
            ...wellDone,
            name: "Well done, seared hard on the outside and cooked right through to the middle, ".repeat(
              3,
            ),
            available: false,
          },
        ],
      },
    });
    host.style.width = "600px";
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    const box = (testId: string) =>
      el.shadowRoot!.querySelector(`[data-test="${testId}"]`)!.getBoundingClientRect();
    const lineOf = (testId: string) =>
      el.shadowRoot!.querySelector(`[data-test="${testId}"]`)!.closest(".option-name")!;

    const short = box("label-1-name");
    const shortBadge = box("label-1-unavailable");
    expect(Math.abs(shortBadge.left - short.right - 8)).toBeLessThanOrEqual(0.5);
    expect(
      Math.abs(
        lineOf("label-1-name").getBoundingClientRect().height -
          lineOf("label-0-name").getBoundingClientRect().height,
      ),
    ).toBeLessThanOrEqual(0.5);

    const long = el.shadowRoot!.querySelector('[data-test="label-2-name"]')!;
    const lines = [...textLines(long)];
    expect(lines.length, "the long name wraps").toBeGreaterThan(1);
    const longName = long.getBoundingClientRect();
    const longBadge = box("label-2-unavailable");
    expect(
      Math.abs(longName.left - Math.min(...lines.map(({ left }) => left))),
    ).toBeLessThanOrEqual(0.5);
    expect(Math.abs(longBadge.left - longName.left)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(longBadge.top - longName.bottom - 8)).toBeLessThanOrEqual(0.5);
  } finally {
    await page.viewport(width, height);
  }
});

it.each([
  { locale: "en", font: "default" },
  { locale: "es", font: "default" },
  { locale: "en", font: "Verdana" },
  { locale: "es", font: "Verdana" },
])(
  "keeps every option row's menu on screen at 390 px ($locale, font: $font)",
  async ({ locale, font }) => {
    const width = window.innerWidth,
      height = window.innerHeight;
    const previous = currentLocale();
    try {
      setLocale(locale);
      await page.viewport(390, 844);
      expect(window.innerWidth).toBe(390);
      const { el, host } = await mount({
        value: {
          ...cooked,
          labels: [
            {
              ...cooked.labels[0]!,
              name: "Rare, seared hard on the outside and left cool and red in the middle",
            },
            { ...cooked.labels[1]!, name: "Mediumandstillpinkandjuicythroughitscentre" },
            wellDone,
          ],
        },
      });
      if (font === "Verdana") {
        const family = getComputedStyle(host).getPropertyValue("--wt-font-family");
        expect(family).not.toBe("");
        host.style.setProperty("--wt-font-family", `Verdana, ${family}`);
      }
      await el.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const menus = [...el.shadowRoot!.querySelectorAll("tbody wt-row-actions")];
      expect(menus).toHaveLength(3);
      const wrap = menus[0]!.closest<HTMLElement>(".table-wrap")!;
      expect(wrap.scrollWidth).toBeLessThanOrEqual(wrap.clientWidth);
      const edge = wrap.getBoundingClientRect().right;
      for (const [index, menu] of menus.entries()) {
        const box = menu.getBoundingClientRect();
        expect(box.width, `row ${index} is drawn`).toBeGreaterThan(0);
        expect(box.right, `row ${index}`).toBeLessThanOrEqual(edge);
        expect(box.right, `row ${index} against the screen`).toBeLessThanOrEqual(window.innerWidth);
      }
    } finally {
      setLocale(previous);
      await page.viewport(width, height);
    }
  },
);

it("keeps its native dialog open through repeated Escape while busy without a coordinator", async () => {
  const { el, host } = await mount({ value: cooked });
  const modal = el.shadowRoot!.querySelector("wt-modal")!;
  await modal.updateComplete;
  const field = el.shadowRoot!.querySelector("wt-input")!;
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector("input")!;
  input.focus();
  expect(field.shadowRoot!.activeElement).toBe(input);
  const cancelled = vi.fn();
  host.addEventListener("wt-cancel", cancelled);
  el.busy = true;
  await el.updateComplete;
  await modal.updateComplete;
  for (let press = 0; press < 2; press++) {
    await userEvent.keyboard("{Escape}");
    await closeReportsDelivered();
    expect(modal.shadowRoot!.querySelector("dialog")!.open).toBe(true);
  }
  expect(cancelled).not.toHaveBeenCalled();
  el.busy = false;
  await el.updateComplete;
  await modal.updateComplete;
  input.focus();
  const closed = new Promise((resolve) =>
    modal.addEventListener("wt-close", resolve, { once: true }),
  );
  await userEvent.keyboard("{Escape}");
  await closed;
  expect(cancelled).toHaveBeenCalledOnce();
});

it.each([true, false])("reviews list and options together (active %s)", async (active) => {
  const getContentTranslationTargets = vi.fn().mockImplementation(async ({ targets: [target] }) => {
    const item = target.id === cooked.id ? cooked : cooked.labels[0]!;
    return {
      config: languages,
      offers: [],
      rows: [
        {
          ...target,
          name: item.name,
          cells: languages.languages.map((language) => ({
            ...target,
            language,
            field: "name",
            eligible: active,
            unavailableReason: active ? null : "inactive",
            expected: "saved",
            text: item.customerName![language],
            inheritedText: null,
          })),
        },
      ],
    };
  });
  const { el, host } = await mount({
    value: { ...cooked, active },
    api: { getContentTranslationTargets },
  });
  const bodies: unknown[] = [];
  host.addEventListener("wt-submit", (event) => bodies.push((event as CustomEvent).detail.body));
  expect(getContentTranslationTargets).toHaveBeenCalledOnce();
  await editSecondName(el, "Choose doneness");
  await editOption(el, 0, (form) => editSecondName(form, "Rare steak"));
  await addOption(el, "Blue");
  await editOption(el, 2, (form) => editSecondName(form, "Blue steak"));
  expect(getContentTranslationTargets).toHaveBeenCalledTimes(2);
  await click(el, "save");
  expect(bodies).toMatchObject([
    {
      reviewedNames: {
        edits: [
          { kind: "option_list", id: cooked.id, language: "es", text: "Choose doneness" },
          { kind: "option_label", id: RARE, language: "es", text: "Rare steak" },
        ],
      },
      labels: [
        { customerName: { es: "Rare steak" } },
        { id: MEDIUM },
        { customerName: { es: "Blue steak" } },
      ],
    },
  ]);
});
