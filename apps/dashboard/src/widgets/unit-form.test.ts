import { editName } from "./form-translations.test-fixture.js";
import { formLanguageName } from "./form-fields.js";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanupWidgets,
  closeReportsDelivered,
  expectHintUnderLabel,
  mountWidget,
} from "./test-helpers.js";
import { chooseOption, formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { unitRefusalErrors, type UnitForm } from "./unit-form.js";

afterEach(cleanupWidgets);
const initialLocale = currentLocale();
afterEach(() => setLocale(initialLocale));

it("shows the precision field label in Catalan", async () => {
  setLocale("ca-ES");
  await mountWidget<UnitForm>("dashboard-unit-form", { open: true });
  await expect.element(page.getByText("Decimals", { exact: true })).toBeVisible();
});

it.each(["ca-ES", "ca-ES-valencia"])("keeps the measure example together in %s", async (locale) => {
  setLocale(locale);
  const { el } = await mountWidget<UnitForm>("dashboard-unit-form", { open: true });
  const hint = el.shadowRoot!.querySelector('wt-switch[name="measure"]')!.parentElement!;
  expect(hint.textContent).toContain("250\u00a0g");
});

it("shows the Valencian guest heading and omits the staff description", async () => {
  setLocale("ca-ES-valencia");
  const { el } = await mountWidget<UnitForm>("dashboard-unit-form", { open: true });
  await expect.element(page.getByText("En els tiquets i en la carta dels clients")).toBeVisible();
  expect(el.shadowRoot!.querySelector("fieldset .hint")).toBeNull();
  const legend = el.shadowRoot!.querySelector("legend")!;
  expect(
    legend.nextElementSibling!.getBoundingClientRect().top - legend.getBoundingClientRect().bottom,
  ).toBeGreaterThan(0);
});

function change(el: UnitForm, testId: string, value: string): void {
  const field = el.shadowRoot!.querySelector(`[name=${testId}]`)!;
  if (field.localName === "wt-combobox") {
    void chooseOption(field, value);
  } else {
    field.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
    );
  }
}

async function bottomOf(el: UnitForm): Promise<string> {
  const actions = el.shadowRoot!.querySelector("wt-form-actions")!;
  return (await formMessageOf(actions))?.textContent?.trim() ?? "";
}

const errorOf = (el: UnitForm, testId: string): string | null =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(`[name=${testId}]`)!.error;

const saveOf = (el: UnitForm): HTMLElementTagNameMap["wt-button"] =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=submit]")!;

type PrecisionBox = HTMLElement & {
  value: string;
  label: string;
  error: string;
  search: string;
  required: boolean;
  disabled: boolean;
  options: { value: string; label: string }[];
  updateComplete: Promise<unknown>;
};

const precisionBox = (el: UnitForm): PrecisionBox =>
  el.shadowRoot!.querySelector<PrecisionBox>('wt-combobox[name="precision"]')!;

/** What the closed dropdown shows on its trigger, not what its properties say it holds. */
async function shownPrecision(el: UnitForm): Promise<string | undefined> {
  const box = precisionBox(el);
  await box.updateComplete;
  return box.shadowRoot!.querySelector(".trigger .value")?.textContent?.trim();
}

describe("unit-form", () => {
  it("gives the first group room below the title and uses the small group-label size", async () => {
    const before = [window.innerWidth, window.innerHeight] as const;
    try {
      await page.viewport(1440, 844);
      const { el } = await mountWidget<UnitForm>("dashboard-unit-form", { open: true });
      const title = el.shadowRoot!.querySelector("wt-modal")!.shadowRoot!.querySelector("h2")!;
      const label = el.shadowRoot!.querySelector("legend")!;
      expect
        .soft(label.getBoundingClientRect().top - title.getBoundingClientRect().bottom)
        .toBeGreaterThanOrEqual(20);
      expect(getComputedStyle(label).fontSize).toBe("12px");
    } finally {
      await page.viewport(...before);
    }
  });

  it("aligns the staff and receipt abbreviations in the desktop editor", async () => {
    const before = [window.innerWidth, window.innerHeight] as const;
    try {
      await page.viewport(1440, 844);
      const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
        open: true,
        locales: ["es", "en"],
      });
      const edge = (field: string, side: "left" | "right") =>
        el.shadowRoot!.querySelector(`[name=${field}]`)!.getBoundingClientRect()[side];
      expect(edge("abbreviation-es", "left")).toBeCloseTo(edge("staffAbbreviation", "left"), 0);
      expect(el.shadowRoot!.querySelectorAll(".guests wt-input")).toHaveLength(2);
      expect(edge("name-es", "right")).toBeCloseTo(edge("staffName", "right"), 0);
    } finally {
      await page.viewport(...before);
    }
  });

  it("warns with the affected extras list and menu on a precision edit while Save stays available", async () => {
    const getUnitExtraUsage = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue([
        {
          productId: "p1",
          productName: "Ham",
          lists: [{ id: "l1", name: "Toppings", menus: [{ id: "m1", name: "Dinner" }] }],
        },
      ]);
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["en"],
      value: {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        id: "u1",
        name: { en: "kilogram" },
        abbreviation: { en: "kg" },
        precision: 3,
      },
      api: { getUnitExtraUsage, getUnitAttachedExtrasCount: vi.fn() },
    });

    await chooseOption(precisionBox(el), "2");
    const retry = () => el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
    await expect.poll(retry).not.toBeNull();
    retry()!.click();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=precision-usage-warning]")).not.toBeNull(),
    );
    expect(
      el.shadowRoot!.querySelector("[data-test=precision-usage-warning]")!.textContent,
    ).toContain("Ham: Toppings (Dinner)");
    expect(getUnitExtraUsage).toHaveBeenCalledWith("u1");
    expect(saveOf(el).disabled).toBe(false);
    await chooseOption(precisionBox(el), "3");
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-test=precision-usage-warning]")).toBeNull();
  });

  it("picks decimal places from a required shared dropdown with examples", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["en"],
      value: {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        id: "u1",
        name: { en: "kilogram" },
        abbreviation: { en: "kg" },
        precision: 3,
      },
    });
    const box = precisionBox(el);
    expect(box).not.toBeNull();
    expect(box.label).toBe(t("units.precision"));
    expect(box.required).toBe(true);
    expect(box.search).toBe("auto");
    expect(box.options).toEqual([
      { value: "0", label: "0 — 250 su" },
      { value: "1", label: "1 — 2.5 su" },
      { value: "2", label: "2 — 1.25 su" },
      { value: "3", label: "3 — 1.250 su" },
    ]);
    expect(box.value).toBe("3");
    expect(await shownPrecision(el)).toBe("3 — 1.250 su");
    expect(box.error).toBe("");

    await chooseOption(box, "1");
    await el.updateComplete;
    expect(await shownPrecision(el)).toBe("1 — 2.5 su");
    const submitted = new Promise<CustomEvent>((resolve) =>
      el.addEventListener("wt-submit", (event) => resolve(event as CustomEvent), { once: true }),
    );
    saveOf(el).click();
    expect((await submitted).detail.value.precision).toBe(1);
  });

  it("shows an example with the typed abbreviation and the dashboard's decimal mark", async () => {
    setLocale("es-ES");
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["en"],
      value: null,
    });
    const box = precisionBox(el);
    expect(await shownPrecision(el)).toBe("0 — 250");
    change(el, "staffAbbreviation", "kg");
    await el.updateComplete;
    expect(box.options[3]?.label).toBe("3 — 1,250 kg");
    expect(box.querySelector("wt-help-tooltip")).toBeNull();
  });

  it("focuses the native Name input when Add unit opens", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", { open: true });
    const field = el.shadowRoot!.querySelector<HTMLElement>("[data-test=staffName]")!;
    await vi.waitFor(() =>
      expect(field.shadowRoot!.activeElement).toBe(field.shadowRoot!.querySelector("input")),
    );
  });

  it("groups staff, guest and selling fields in order and shows each language's name", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["es", "en"],
    });
    const groups = [...el.shadowRoot!.querySelectorAll("fieldset")];
    expect(groups.map((group) => group.querySelector("legend")?.textContent?.trim())).toEqual([
      "For staff",
      "On receipts and the guest menu",
      "Selling",
    ]);
    expect(groups[0]?.querySelector("[data-test=staffName]")).toBeTruthy();
    expect(groups[1]?.querySelector("[name=name-es]")).toBeTruthy();
    expect(groups[1]?.querySelector("wt-input")?.label).toContain(formLanguageName("es"));
    expect(groups[1]?.textContent).toContain("English");
    expect(groups[2]?.querySelector("[data-test=measure]")).toBeTruthy();
  });

  it("offers precision as exactly 0, 1, 2 or 3", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["en"],
    });

    const precision = precisionBox(el);
    expect(precision).not.toBeNull();
    expect(precision.options.map((option) => option.value)).toEqual(["0", "1", "2", "3"]);
  });

  it("shows an existing unit's precision in the dropdown", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["en"],
      value: {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        id: "u1",
        name: { en: "kilogram" },
        abbreviation: { en: "kg" },
        precision: 3,
      },
    });

    expect(precisionBox(el).value).toBe("3");
    expect(await shownPrecision(el)).toBe("3 — 1.250 su");
  });

  it("returns a canonical input without mutating the supplied unit", async () => {
    const value = {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      id: "u1",
      name: { es: "carton", en: "box", fr: "case" },
      abbreviation: { es: "cj", en: "bx", fr: "bt" },
      precision: 0,
    };
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["es", "en"],
      value,
    });
    change(el, "name-es", " new carton ");
    change(el, "precision", "2");
    await el.updateComplete;

    const submitted = new Promise<CustomEvent>((resolve) =>
      el.addEventListener("wt-submit", (event) => resolve(event as CustomEvent), { once: true }),
    );
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
    const event = await submitted;

    expect(event.detail).toEqual({
      value: {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        name: { es: "new carton", en: "box", fr: "case" },
        abbreviation: { es: "cj", en: "bx", fr: "bt" },
        precision: 2,
        measure: false,
      },
    });
    expect(event.bubbles).toBe(true);
    expect(event.composed).toBe(true);
    expect(value).toEqual({
      staffName: "Staff unit",
      staffAbbreviation: "su",
      id: "u1",
      name: { es: "carton", en: "box", fr: "case" },
      abbreviation: { es: "cj", en: "bx", fr: "bt" },
      precision: 0,
    });
  });

  it("marks the empty staff pair and precision without sentences", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["es", "en"],
    });
    change(el, "precision", "");
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
    await el.updateComplete;

    for (const [testId, message] of [
      ["staffName", EMPTY_REQUIRED],
      ["staffAbbreviation", EMPTY_REQUIRED],
    ])
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(`[name=${testId}]`)!.error,
      ).toBe(message);
    expect(precisionBox(el).error).toBe(EMPTY_REQUIRED);
    expect(await bottomOf(el)).toBe("");
    expect(el.shadowRoot!.querySelector("wt-form-error-summary")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=staffName]")!.hasAttribute("required")).toBe(
      true,
    );
    expect(el.shadowRoot!.querySelector("[name=name-en]")).toBeNull();
    expect(
      el.shadowRoot!.querySelector("[data-test=staffAbbreviation]")!.hasAttribute("required"),
    ).toBe(true);
    expect(el.shadowRoot!.querySelector("[name=abbreviation-en]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[name=name-es]")!.hasAttribute("required")).toBe(false);
    expect(el.shadowRoot!.querySelector("[name=abbreviation-es]")!.hasAttribute("required")).toBe(
      false,
    );
  });

  it("emits the abbreviation with the submitted unit", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["en"],
    });
    change(el, "staffName", "Staff box");
    change(el, "staffAbbreviation", "staff-bx");
    change(el, "name-en", "box");
    change(el, "abbreviation-en", " bx ");
    change(el, "precision", "0");
    await el.updateComplete;

    const submitted = new Promise<CustomEvent>((resolve) =>
      el.addEventListener("wt-submit", (event) => resolve(event as CustomEvent), { once: true }),
    );
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
    const event = await submitted;

    expect(event.detail.value.abbreviation).toEqual({ en: "bx" });
  });

  it("blocks submit with a blank staff abbreviation", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["en"],
    });
    change(el, "name-en", "box");
    change(el, "staffName", "Staff box");
    change(el, "precision", "0");

    let submitted = false;
    el.addEventListener("wt-submit", () => (submitted = true), { once: true });
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
    await el.updateComplete;

    expect(submitted).toBe(false);
    expect(
      el.shadowRoot!.querySelector("[data-test=staffAbbreviation]")!.getAttribute("error"),
    ).not.toBe("");
  });

  it("saves when the default language became one the draft holds no abbreviation for", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["es"],
      value: {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        id: "u1",
        name: { es: "carton", en: "box" },
        abbreviation: { es: "cj" },
        precision: 0,
      },
    });
    el.locales = ["en", "es"];
    await el.updateComplete;
    await chooseOption(precisionBox(el), "1");
    await el.updateComplete;

    const submit = vi.fn();
    el.addEventListener("wt-submit", submit);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
    await el.updateComplete;

    expect(submit).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        detail: {
          value: {
            staffName: "Staff unit",
            staffAbbreviation: "su",
            name: { es: "carton", en: "box" },
            abbreviation: { es: "cj" },
            precision: 1,
            measure: false,
          },
        },
      }),
    );
    expect(errorOf(el, "abbreviation-en")).toBe("");
    expect(errorOf(el, "name-en")).toBe("");
  });

  it("saves when the default language became one the draft holds no name for", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["es"],
      value: {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        id: "u1",
        name: { es: "carton" },
        abbreviation: { es: "cj", en: "bx" },
        precision: 0,
      },
    });
    el.locales = ["en", "es"];
    await el.updateComplete;
    await chooseOption(precisionBox(el), "1");
    await el.updateComplete;

    const submit = vi.fn();
    el.addEventListener("wt-submit", submit);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
    await el.updateComplete;

    expect(submit).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        detail: {
          value: {
            staffName: "Staff unit",
            staffAbbreviation: "su",
            name: { es: "carton" },
            abbreviation: { es: "cj", en: "bx" },
            precision: 1,
            measure: false,
          },
        },
      }),
    );
    expect(errorOf(el, "name-en")).toBe("");
  });

  for (const field of ["name", "abbreviation"])
    it(`shows a refused ${field} translation beside the language the server named, not the first`, async () => {
      const message = codeMessage("unit.translation_required");
      const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
        open: true,
        locales: ["es", "en"],
        value: {
          staffName: "Staff unit",
          staffAbbreviation: "su",
          id: "u1",
          name: { es: "carton" },
          abbreviation: { es: "cj" },
          precision: 0,
        },
      });
      await chooseOption(precisionBox(el), "1");
      el.fieldErrors = unitRefusalErrors({
        code: "unit.translation_required",
        params: { field, language: "en" },
      });
      await el.updateComplete;

      expect(el.shadowRoot!.querySelector(`dl.${field} .error`)?.textContent).toBe(message);
      expect(errorOf(el, `${field}-es`)).toBe("");
      expect(await bottomOf(el)).toBe("");
      expect(saveOf(el).disabled).toBe(false);
    });

  it("keeps a refused translation for a language the form does not show in its bottom message, leaving Save working", async () => {
    const message = codeMessage("unit.translation_required");
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["es", "en"],
    });
    await chooseOption(precisionBox(el), "1");
    el.fieldErrors = unitRefusalErrors({
      code: "unit.translation_required",
      params: { field: "name", language: "fr" },
    });
    await el.updateComplete;

    expect(await bottomOf(el)).toBe(message);
    expect(saveOf(el).hasAttribute("disabled")).toBe(false);
    expect(el.shadowRoot!.querySelector("dl .error")).toBeNull();
    for (const testId of ["name-es", "abbreviation-es"]) expect(errorOf(el, testId)).toBe("");
  });

  it("puts the duplicate staff name under Name and lets the manager correct it", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", { open: true });
    change(el, "staffName", "Box");
    change(el, "staffAbbreviation", "bx");
    await el.updateComplete;
    el.fieldErrors = unitRefusalErrors({
      code: "unit.name_taken",
      params: { field: "staffName", name: "Box" },
    });
    await el.updateComplete;
    expect(errorOf(el, "staffName")).toBe("Another unit is already called Box.");
    expect(await bottomOf(el)).toBe("");
    expect(saveOf(el).disabled).toBe(false);
    change(el, "staffName", "Carton");
    await el.updateComplete;
    expect(errorOf(el, "staffName")).toBe("");
  });

  it("emits the shared cancel event and disables actions while busy", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      busy: true,
      locales: ["es"],
    });
    expect(el.shadowRoot!.querySelector("[data-test=submit]")!.hasAttribute("disabled")).toBe(true);

    el.busy = false;
    await el.updateComplete;
    const cancelled = new Promise<CustomEvent>((resolve) =>
      el.addEventListener("wt-cancel", (event) => resolve(event as CustomEvent), { once: true }),
    );
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!.click();
    const event = await cancelled;
    expect(event.detail).toEqual({});
    expect(event.bubbles).toBe(true);
    expect(event.composed).toBe(true);
  });

  it("sends one wt-cancel when the dialog reports its close after the form has been closed", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["en"],
    });
    let cancels = 0;
    el.addEventListener("wt-cancel", () => cancels++);

    el.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!.click();
    el.open = false;
    await el.updateComplete;
    await el.shadowRoot!.querySelector("wt-modal")!.updateComplete;
    await closeReportsDelivered();

    expect(cancels).toBe(1);
  });

  it("sends one wt-cancel when its dialog is dismissed with Escape while the form is open", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["en"],
    });
    let cancels = 0;
    el.addEventListener("wt-cancel", () => cancels++);

    const closed = new Promise((resolve) =>
      el
        .shadowRoot!.querySelector("wt-modal")!
        .addEventListener("wt-close", resolve, { once: true }),
    );
    await userEvent.keyboard("{Escape}");
    await closed;
    await vi.waitFor(() => expect(cancels).toBe(1));
    await closeReportsDelivered();

    expect(el.shadowRoot!.querySelector("wt-modal")!.open).toBe(false);
    expect(cancels).toBe(1);
  });

  it("initializes an open edit form when its locales arrive after mounting", async () => {
    const value = {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      id: "u1",
      name: { es: "carton" },
      abbreviation: { es: "cj" },
      precision: 2,
    };
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: [],
      value,
    });
    el.locales = ["es"];
    await el.updateComplete;
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { value: string }>("[name=name-es]")!.value,
    ).toBe("carton");
  });

  it("leaves out an optional translation that is blank, or that was enabled after the form opened", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["es", "en"],
    });
    change(el, "staffName", "Staff unit");
    change(el, "staffAbbreviation", "su");
    change(el, "name-es", "carton");
    change(el, "abbreviation-es", "cj");
    el.locales = ["es", "en", "fr"];
    await el.updateComplete;
    for (const field of ["name", "abbreviation"]) {
      const list = el.shadowRoot!.querySelector(`dl.${field}`)!;
      expect(
        [...list.querySelectorAll(".translation-missing")].map((row) => row.textContent),
      ).toEqual([t("translations.filter_missing"), t("translations.filter_missing")]);
      expect(
        list.getBoundingClientRect().top -
          list.previousElementSibling!.getBoundingClientRect().bottom,
      ).toBeGreaterThanOrEqual(12);
    }
    const submit = vi.fn();
    el.addEventListener("wt-submit", submit);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
    expect(submit.mock.calls[0]![0].detail).toStrictEqual({
      value: {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        name: { es: "carton" },
        abbreviation: { es: "cj" },
        precision: 0,
        measure: false,
      },
    });
  });

  it("submits when Enter is pressed in a field", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["en"],
    });
    change(el, "staffName", "Staff unit");
    change(el, "staffAbbreviation", "su");
    change(el, "name-en", "box");
    change(el, "abbreviation-en", "bx");
    await el.updateComplete;
    const submit = vi.fn();
    el.addEventListener("wt-submit", submit);
    const field =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name-en]")!;
    await field.updateComplete;
    field
      .shadowRoot!.querySelector("input")!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
    expect(submit).toHaveBeenCalledOnce();
    expect(submit.mock.calls[0]![0].detail.value).toEqual({
      staffName: "Staff unit",
      staffAbbreviation: "su",
      name: { en: "box" },
      abbreviation: { en: "bx" },
      precision: 0,
      measure: false,
    });
  });

  it("neither submits nor cancels while busy", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      busy: true,
      locales: ["en"],
      value: {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        id: "u1",
        name: { en: "box" },
        abbreviation: { en: "bx" },
        precision: 0,
      },
    });
    const seen = vi.fn();
    el.addEventListener("wt-submit", seen);
    el.addEventListener("wt-cancel", seen);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!.click();
    el.shadowRoot!.querySelector("wt-modal")!.dispatchEvent(
      new CustomEvent("wt-close", { bubbles: true, composed: true }),
    );
    expect(seen).not.toHaveBeenCalled();
  });

  it("says nothing about errors before the first submission, and Save works", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["es"],
    });
    change(el, "name-es", "carton");
    await el.updateComplete;

    expect(errorOf(el, "abbreviation-es")).toBe("");
    expect(await bottomOf(el)).toBe("");
    expect(saveOf(el).hasAttribute("disabled")).toBe(false);
  });

  it("on an invalid submission focuses the first invalid field and disables Save", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["es"],
    });
    change(el, "staffName", "Staff box");
    await el.updateComplete;
    saveOf(el).click();
    await el.updateComplete;
    await new Promise((resolve) => setTimeout(resolve));

    const abbreviation = el.shadowRoot!.querySelector("[data-test=staffAbbreviation]")!;
    expect(abbreviation.shadowRoot!.activeElement).toBe(
      abbreviation.shadowRoot!.querySelector("input"),
    );
    expect(saveOf(el).hasAttribute("disabled")).toBe(true);
  });

  it("re-checks every change after a failed submission, and Save works again once all are fixed", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["es"],
    });
    await chooseOption(precisionBox(el), "1");
    await el.updateComplete;
    saveOf(el).click();
    await el.updateComplete;

    change(el, "staffName", "box");
    await el.updateComplete;
    expect(errorOf(el, "staffName")).toBe("");
    expect(errorOf(el, "staffAbbreviation")).toBe(EMPTY_REQUIRED);
    expect(saveOf(el).hasAttribute("disabled")).toBe(true);

    change(el, "staffName", " ");
    await el.updateComplete;
    expect(errorOf(el, "staffName")).toBe(EMPTY_REQUIRED);

    change(el, "staffName", "box");
    change(el, "staffAbbreviation", "cj");
    await el.updateComplete;
    expect(errorOf(el, "staffAbbreviation")).toBe("");
    expect(await bottomOf(el)).toBe("");
    expect(saveOf(el).hasAttribute("disabled")).toBe(false);
  });

  it("keeps a field's refusal until that field changes, with Save working throughout", async () => {
    const message = codeMessage("unit.precision_invalid");
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["es"],
      value: {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        id: "u1",
        name: { es: "carton" },
        abbreviation: { es: "cj" },
        precision: 0,
      },
    });
    change(el, "name-es", "medium carton");
    el.fieldErrors = unitRefusalErrors({ code: "unit.precision_invalid", params: {} });
    await el.updateComplete;
    expect(precisionBox(el).error).toBe(message);
    expect(saveOf(el).disabled).toBe(false);

    change(el, "name-es", "large carton");
    await el.updateComplete;
    expect(precisionBox(el).error).toBe(message);
    expect(saveOf(el).disabled).toBe(false);

    change(el, "precision", "1");
    await el.updateComplete;
    expect(precisionBox(el).error).toBe("");
    expect(await bottomOf(el)).toBe("");
    expect(saveOf(el).hasAttribute("disabled")).toBe(false);
  });

  it("focuses the field a refusal names when the refusal arrives", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["es"],
      value: {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        id: "u1",
        name: { es: "carton" },
        abbreviation: { es: "cj" },
        precision: 0,
      },
    });
    el.fieldErrors = unitRefusalErrors({ code: "unit.precision_invalid", params: {} });
    await el.updateComplete;
    await new Promise((resolve) => setTimeout(resolve));

    expect(el.shadowRoot!.activeElement).toBe(
      el.shadowRoot!.querySelector("[data-test=precision]"),
    );
  });

  it("drops a refusal that names no field when the form is submitted again", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["es"],
      fieldErrors: unitRefusalErrors({ code: "server.internal" }),
    });
    expect(await bottomOf(el)).toBe(codeMessage("server.internal"));

    await chooseOption(precisionBox(el), "1");
    await el.updateComplete;
    saveOf(el).click();
    await el.updateComplete;
    expect(await bottomOf(el)).toBe("");
  });

  it("keeps the request refusal alongside inline field errors", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["es"],
      fieldErrors: {
        _form: codeMessage("server.internal"),
        precision: codeMessage("unit.precision_invalid"),
      },
    });
    expect(await bottomOf(el)).toBe(codeMessage("server.internal"));
  });

  it("starts again when reopened: no messages, Save quiet, and working after an edit", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["es"],
    });
    await chooseOption(precisionBox(el), "1");
    await el.updateComplete;
    saveOf(el).click();
    await el.updateComplete;
    expect(errorOf(el, "staffName")).toBe(EMPTY_REQUIRED);
    el.open = false;
    await el.updateComplete;
    el.open = true;
    await el.updateComplete;

    expect(errorOf(el, "staffName")).toBe("");
    expect(await bottomOf(el)).toBe("");
    expect(saveOf(el).hasAttribute("disabled")).toBe(true);
    expect(saveOf(el).variant).toBe("secondary");
    change(el, "name-es", "carton");
    await el.updateComplete;
    expect(errorOf(el, "abbreviation-es")).toBe("");
    expect(await bottomOf(el)).toBe("");
    expect(saveOf(el).hasAttribute("disabled")).toBe(false);
  });
});

describe("unitRefusalErrors", () => {
  const refusal = (code: string, params?: Record<string, unknown>) => ({
    code,
    params,
    status: 400,
  });

  it("puts a refusal beside the unit field it concerns", () => {
    expect(unitRefusalErrors(refusal("unit.precision_invalid", {}))).toEqual({
      precision: codeMessage("unit.precision_invalid"),
    });
    for (const field of ["name", "abbreviation", "precision"])
      expect(unitRefusalErrors(refusal("management.request_invalid", { field }))).toEqual({
        [field]: codeMessage("management.request_invalid"),
      });
  });

  it("puts a missing translation beside the field and language the refusal names", () => {
    const message = codeMessage("unit.translation_required");
    for (const field of ["name", "abbreviation"])
      for (const language of ["es", "en"])
        expect(
          unitRefusalErrors(refusal("unit.translation_required", { field, language })),
        ).toEqual({ [`${field}-${language}`]: message });
  });

  it("keeps a refusal that names no field of the form for the bottom message alone", () => {
    for (const error of [
      refusal("content.translation_invalid", {}),
      refusal("content.translation_required", { language: "es" }),
      refusal("unit.translation_required", { language: "es" }),
      refusal("unit.translation_required", { field: "name" }),
      refusal("management.request_invalid", { field: "productIds" }),
      refusal("management.request_invalid"),
      refusal("server.internal"),
    ])
      expect(unitRefusalErrors(error)).toEqual({ _form: codeMessage(error.code) });
  });
});

describe("unit-form measure switch", () => {
  type MeasureSwitch = HTMLElementTagNameMap["wt-switch"];
  const measureSwitch = (el: UnitForm): MeasureSwitch | null =>
    el.shadowRoot!.querySelector<MeasureSwitch>('wt-switch[name="measure"]');
  const locale = currentLocale();
  afterEach(() => setLocale(locale));

  const storedUnit = {
    id: "u1",
    staffName: "Portion",
    staffAbbreviation: "pt",
    name: {},
    abbreviation: {},
    precision: 0,
  };
  async function switchMeasure(el: UnitForm): Promise<void> {
    const toggle = measureSwitch(el)!;
    await toggle.updateComplete;
    await userEvent.click(toggle.shadowRoot!.querySelector("label")!);
    await el.updateComplete;
  }

  it("draws the measure hint under the switch's label, smaller and muted", async () => {
    setLocale("en");
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      value: storedUnit,
      api: { getUnitExtraUsage: vi.fn(), getUnitAttachedExtrasCount: vi.fn() },
    });
    await measureSwitch(el)!.updateComplete;
    expectHintUnderLabel(
      measureSwitch(el)!.parentElement!,
      "The till asks for the amount, such as 250 pt, and the product takes no extras.",
    );
  });

  it.each([2, 0])("waits for a pending count of %i before a fast Save", async (dishCount) => {
    let resolve!: (value: { dishCount: number }) => void;
    const pending = new Promise<{ dishCount: number }>((done) => {
      resolve = done;
    });
    const getUnitAttachedExtrasCount = vi.fn(() => pending);
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      value: storedUnit,
      api: { getUnitExtraUsage: vi.fn(), getUnitAttachedExtrasCount },
    });
    let submits = 0;
    el.addEventListener("wt-submit", () => submits++);
    await switchMeasure(el);
    saveOf(el).click();
    await el.updateComplete;
    expect(submits).toBe(0);
    expect(getUnitAttachedExtrasCount).toHaveBeenCalledExactlyOnceWith("u1");
    resolve({ dishCount });
    await pending;
    await new Promise(requestAnimationFrame);
    await el.updateComplete;
    expect(submits).toBe(dishCount === 0 ? 1 : 0);
    expect(Boolean(el.shadowRoot!.querySelector("[data-test=measure-usage-warning]"))).toBe(
      dishCount > 0,
    );
    if (dishCount > 0) {
      saveOf(el).click();
      await el.updateComplete;
      expect(submits).toBe(1);
    }
    await switchMeasure(el);
    expect(el.shadowRoot!.querySelector("[data-test=measure-usage-warning]")).toBeNull();
  });

  it("retries both usage checks together for one outage", async () => {
    setLocale("en-GB");
    expect(t("units.measure_consequence")).toContain("extras on its dishes");
    const failed = () => vi.fn().mockRejectedValueOnce({ code: "connection.failed" });
    const api = {
      getUnitExtraUsage: failed().mockResolvedValue([]),
      getUnitAttachedExtrasCount: failed().mockResolvedValue({ dishCount: 2 }),
    };
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      value: storedUnit,
      api,
    });
    await chooseOption(precisionBox(el), "2");
    await switchMeasure(el);
    const root = el.shadowRoot!;
    expect(root.querySelectorAll("[data-first-read-retry]")).toHaveLength(1);
    expect(root.querySelector("[data-stage=unreachable]")!.textContent).toContain(
      t("units.measure_consequence"),
    );
    root.querySelector<HTMLElement>("[data-stage=unreachable] [data-first-read-retry]")!.click();
    await expect.poll(() => root.querySelector("[data-test=measure-usage-warning]")).not.toBeNull();
    expect(api.getUnitExtraUsage).toHaveBeenCalledTimes(2);
    expect(root.querySelector("[data-first-read-failed]")).toBeNull();
  });

  it("waits for the retried count before accepting Save", async () => {
    let resolve!: (value: { dishCount: number }) => void;
    const promise = new Promise<{ dishCount: number }>((done) => {
      resolve = done;
    });
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      value: storedUnit,
      api: {
        getUnitExtraUsage: vi.fn(),
        getUnitAttachedExtrasCount: vi
          .fn()
          .mockRejectedValueOnce(new Error("offline"))
          .mockReturnValue(promise),
      },
    });
    let submits = 0;
    el.addEventListener("wt-submit", () => submits++);
    await switchMeasure(el);
    const retry = () => el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
    await expect.poll(retry).not.toBeNull();
    retry()!.click();
    saveOf(el).click();
    resolve({ dishCount: 2 });
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=measure-usage-warning]"))
      .not.toBeNull();
    expect(submits).toBe(0);
    saveOf(el).click();
    await new Promise(requestAnimationFrame);
    expect(submits).toBe(1);
  });

  it("shows a failed-count warning and permits the next Save", async () => {
    let reject!: (reason: Error) => void;
    const pending = new Promise<{ dishCount: number }>((_, fail) => {
      reject = fail;
    });
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      value: storedUnit,
      api: {
        getUnitExtraUsage: vi.fn(),
        getUnitAttachedExtrasCount: vi.fn(() => pending),
      },
    });
    let submits = 0;
    el.addEventListener("wt-submit", () => submits++);
    await switchMeasure(el);
    saveOf(el).click();
    expect(submits).toBe(0);
    reject(new Error("offline"));
    await pending.catch(() => {});
    await new Promise(requestAnimationFrame);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-test=measure-usage-unavailable]")).not.toBeNull();
    expect(submits).toBe(0);
    saveOf(el).click();
    await el.updateComplete;
    expect(submits).toBe(1);
  });

  it("discards a pending count when the switch is turned back off", async () => {
    let resolve!: (value: { dishCount: number }) => void;
    const pending = new Promise<{ dishCount: number }>((done) => {
      resolve = done;
    });
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      value: storedUnit,
      api: { getUnitExtraUsage: vi.fn(), getUnitAttachedExtrasCount: vi.fn(() => pending) },
    });
    await switchMeasure(el);
    await switchMeasure(el);
    resolve({ dishCount: 2 });
    await pending;
    await new Promise(requestAnimationFrame);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-test=measure-usage-warning]")).toBeNull();
    expect(saveOf(el).disabled).toBe(true);
  });

  it.each([{ precision: 2 }, { hardwareUnit: "g" as const }])(
    "does not warn when the stored unit already disallows extras (%j)",
    async (value) => {
      const getUnitAttachedExtrasCount = vi.fn().mockResolvedValue({ dishCount: 2 });
      const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
        open: true,
        value: { ...storedUnit, ...value },
        api: { getUnitExtraUsage: vi.fn(), getUnitAttachedExtrasCount },
      });
      await switchMeasure(el);
      let submits = 0;
      el.addEventListener("wt-submit", () => submits++);
      saveOf(el).click();
      await el.updateComplete;
      expect(submits).toBe(1);
      expect(getUnitAttachedExtrasCount).not.toHaveBeenCalled();
      expect(el.shadowRoot!.querySelector("[data-test=measure-usage-warning]")).toBeNull();
    },
  );

  it("opens unchecked on a new unit and checked on a stored measure unit", async () => {
    const { el: fresh } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["en"],
      value: null,
    });
    expect(measureSwitch(fresh)).not.toBeNull();
    expect(measureSwitch(fresh)!.checked).toBe(false);
    cleanupWidgets();
    const { el: stored } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["en"],
      value: {
        id: "ml",
        staffName: "Staff unit",
        staffAbbreviation: "su",
        name: { en: "millilitre" },
        abbreviation: { en: "ml" },
        precision: 0,
        measure: true,
      },
    });
    expect(measureSwitch(stored)!.checked).toBe(true);
    expect(measureSwitch(stored)!.getAttribute("data-test")).toBe("measure");
  });

  it("labels the switch in the owner's words in Spanish and in English", async () => {
    setLocale("es-ES");
    const { el: spanish } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["es"],
    });
    expect(measureSwitch(spanish)!.label).toBe("Se vende por peso o volumen");
    cleanupWidgets();
    setLocale("en-GB");
    const { el: english } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["en"],
    });
    expect(measureSwitch(english)!.label).toBe("Sold by weight or volume");
    expect(english.shadowRoot!.textContent).toContain(
      "The till asks for the amount, such as 250 g, and the product takes no extras.",
    );
    change(english, "staffAbbreviation", "ml");
    await english.updateComplete;
    expect(english.shadowRoot!.textContent).toContain(
      "The till asks for the amount, such as 250 ml, and the product takes no extras.",
    );
  });

  it("places the selling hint directly under the switch label", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["en"],
    });
    const toggle = measureSwitch(el)!;
    const label = toggle.shadowRoot!.querySelector("label")!.getBoundingClientRect();
    const hint = toggle.nextElementSibling!.getBoundingClientRect();
    expect(hint.top - label.bottom).toBeGreaterThanOrEqual(0);
    expect(hint.top - label.bottom).toBeLessThan(8);
  });

  it("sends measure: true after the switch is turned on and Save pressed", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      locales: ["en"],
      value: {
        id: "u1",
        staffName: "Staff unit",
        staffAbbreviation: "su",
        name: { en: "millilitre" },
        abbreviation: { en: "ml" },
        precision: 0,
      },
    });
    const toggle = measureSwitch(el)!;
    await toggle.updateComplete;
    await userEvent.click(toggle.shadowRoot!.querySelector("label")!);
    await el.updateComplete;
    expect(toggle.checked).toBe(true);
    const submitted = new Promise<CustomEvent>((resolve) =>
      el.addEventListener("wt-submit", (event) => resolve(event as CustomEvent), { once: true }),
    );
    saveOf(el).click();
    expect((await submitted).detail.value.measure).toBe(true);
  });

  it("is disabled while busy", async () => {
    const { el } = await mountWidget<UnitForm>("dashboard-unit-form", {
      open: true,
      busy: true,
      locales: ["en"],
    });
    expect(measureSwitch(el)!.disabled).toBe(true);
  });
});

function mountTranslatedUnit(existing: boolean, outdated = false) {
  const value: UnitForm["value"] = {
    id: "u",
    staffName: "Box",
    staffAbbreviation: "bx",
    name: outdated ? { en: "Case", es: "Carton" } : { en: "Case" },
    abbreviation: outdated ? { en: "cs", es: "ct" } : { en: "cs" },
    precision: 0,
  };
  const locales = ["en", "es"];
  const usage = { getUnitExtraUsage: vi.fn(), getUnitAttachedExtrasCount: vi.fn() };
  const target = { kind: "unit", id: value.id };
  const cells = locales.flatMap((language) =>
    (["name", "abbreviation"] as const).map((field) => ({
      ...target,
      field,
      language,
      eligible: true,
      expected: field,
      text: language === "en" ? value[field].en : (value[field].es ?? null),
      was: outdated && language === "es" ? "Old" : undefined,
      inheritedText: null,
    })),
  );
  const getContentTranslationTargets = vi.fn().mockResolvedValue({
    config: { defaultLanguage: "en", languages: locales },
    rows: [{ ...target, name: value.staffName, cells }],
  });
  return mountWidget<UnitForm>("dashboard-unit-form", {
    open: true,
    locales,
    value: existing ? value : null,
    api: { ...usage, getContentTranslationTargets },
  });
}

it.each([true, false])(
  "stages both unit fields together until Save (existing %s)",
  async (existing) => {
    const { el } = await mountTranslatedUnit(existing);
    if (!existing) {
      change(el, "staffName", "Box");
      change(el, "staffAbbreviation", "bx");
      change(el, "name-en", "Case");
      change(el, "abbreviation-en", "cs");
    }
    await el.updateComplete;
    const submit = vi.fn();
    el.addEventListener("wt-submit", submit);
    expect(el.shadowRoot!.querySelector("wt-input[name=name-es]")).toBeNull();
    await editName(el, 2, "Carton");
    await editName(el, 3, "ct");
    el.locales = [...el.locales, "fr"];
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".translation-action")!.textContent).toContain(
      t("translations.not_saved"),
    );
    expect(submit).not.toHaveBeenCalled();
    saveOf(el).click();
    const body = submit.mock.calls[0]![0].detail.value;
    expect(body.name).toEqual({ en: "Case", es: "Carton" });
    expect(body.abbreviation).toEqual({ en: "cs", es: "ct" });
    if (existing)
      expect(body.reviewedNames.edits).toMatchObject([
        { language: "es", field: "name", text: "Carton", expected: "name" },
        { language: "es", field: "abbreviation", text: "ct", expected: "abbreviation" },
      ]);
    else expect(body.reviewedNames).toBeUndefined();
  },
);

it("keeps a unit name without clearing the abbreviation warning in the same language", async () => {
  setLocale("en-GB");
  const { el } = await mountTranslatedUnit(true, true);
  const submit = vi.fn();
  el.addEventListener("wt-submit", submit);
  const keep = page.getByRole("button", { name: /Keep as it is.*Spanish/ });
  await vi.waitFor(() => expect(keep.elements()).toHaveLength(2));
  await keep.first().click();
  expect(keep.elements()).toHaveLength(1);
  await page.getByRole("button", { name: "Edit translations" }).click();
  const dialog = el.shadowRoot!.querySelector("dashboard-form-translations")!;
  const fields = dialog.shadowRoot!.querySelector(
    "dashboard-content-translation-window",
  )!.shadowRoot!;
  expect(
    fields.querySelector('[name="translation-unit-u-es-abbreviation"]')?.getAttribute("help-text"),
  ).toContain("Old");
  await page.elementLocator(dialog).getByRole("button", { name: "Cancel" }).click();
  await vi.waitFor(() => expect(dialog.isConnected).toBe(false));
  expect(el.shadowRoot!.textContent).toContain("Not saved yet");
  expect(saveOf(el).disabled).toBe(false);
  saveOf(el).click();
  expect(submit.mock.calls[0]![0].detail.value.reviewedNames.edits).toEqual([
    { kind: "unit", id: "u", language: "es", field: "name", text: "Carton", expected: "name" },
  ]);
});
