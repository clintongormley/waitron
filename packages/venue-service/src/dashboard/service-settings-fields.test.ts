import { clickServiceChoice } from "../testing/service-settings-fixture.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { applyTokens } from "@waitron/ui";
import { setLocale } from "@waitron/dashboard-kit";
import { cleanup, mountInShadowRoot } from "@waitron/ui/src/test-helpers.js";
import type { ServiceSettingsFields, ServiceSettingsValue } from "./service-settings-fields.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";

import "./service-settings-fields.js";
const department: ServiceSettingsValue = {
  orderStart: "table",
  paidWhen: "prepay",
  collectionNumber: "numbered",
};
const counterDepartment: ServiceSettingsValue = { ...department, orderStart: "counter" };
const inherited: ServiceSettingsValue = {
  orderStart: null,
  paidWhen: null,
  collectionNumber: null,
};
const fields = ["orderStart", "paidWhen", "collectionNumber"] as const;
beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanup();
  setLocale("en");
});
async function mount(value = department, follows?: ServiceSettingsValue, disabled = false) {
  expect(
    customElements.get("dashboard-service-settings-fields"),
    "shared service fields are registered",
  ).toBeDefined();
  const el = (await mountInShadowRoot(
    "<dashboard-service-settings-fields></dashboard-service-settings-fields>",
  )) as ServiceSettingsFields;
  applyTokens(el);
  el.value = { ...value };
  el.follows = follows;
  el.disabled = disabled;
  await settle(el);
  return el;
}
it("offers service choices without automatic receipt printing", async () => {
  const el = await mount();
  expect(el.shadowRoot!.querySelector('[name="receiptPrintMode"]')).toBeNull();
  expect(el.shadowRoot!.querySelector('[name="collectionNumber"]')).not.toBeNull();
});
async function settle(el: ServiceSettingsFields) {
  await el.updateComplete;
  await Promise.all(
    [
      ...el.shadowRoot!.querySelectorAll<HTMLElement & { updateComplete: Promise<unknown> }>(
        "wt-segmented-control, wt-switch",
      ),
    ].map((control) => control.updateComplete),
  );
}
function box(el: ServiceSettingsFields, field: keyof ServiceSettingsValue) {
  const control = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
    `wt-segmented-control[name="${field}"]`,
  );
  expect(control, field).not.toBeNull();
  return control!;
}
async function choose(el: ServiceSettingsFields, field: keyof ServiceSettingsValue, value: string) {
  await clickServiceChoice(box(el, field), value);
  await settle(el);
}
async function emitted(
  el: ServiceSettingsFields,
  action: () => Promise<void>,
  want: ServiceSettingsValue,
) {
  const heard: unknown[] = [];
  const raw: unknown[] = [];
  const listen = (event: Event) => heard.push((event as CustomEvent).detail);
  const primitive = (event: Event) => raw.push(event);
  document.addEventListener("service-settings-change", listen);
  document.addEventListener("wt-change", primitive);
  try {
    await action();
  } finally {
    document.removeEventListener("service-settings-change", listen);
    document.removeEventListener("wt-change", primitive);
  }
  expect(heard).toEqual([{ value: want }]);
  expect(raw).toEqual([]);
  expect(el.value).toEqual(want);
}

it("draws the department's stored choices, with semantic names and no empty choice", async () => {
  const el = await mount();
  for (const [field, text] of [
    ["orderStart", "Table service"],
    ["paidWhen", "Paid before preparation"],
  ] as const) {
    const control = box(el, field);
    expect(control.shadowRoot!.querySelector('[aria-checked="true"]')!.textContent!.trim()).toBe(
      text,
    );
    expect(control.name).toBe(field);
    expect(control.options.map((option) => option.value)).not.toContain("");
  }
  const control = el.shadowRoot!.querySelector('wt-switch[name="collectionNumber"]')!;
  const input = control.shadowRoot!.querySelector("input")!;
  expect(input.checked).toBe(true);
  expect(input.name).toBe("collectionNumber");
  expect(input.getAttribute("aria-label")).toBe("Print a numbered collection ticket");
});
it.each([
  ["orderStart", "counter"],
  ["paidWhen", "ticket_then_pay"],
] as const)("changing department %s forwards exactly one whole value", async (field, value) => {
  const el = await mount();
  await emitted(el, () => choose(el, field, value), { ...department, [field]: value });
});
it.each(["numbered", "none"] as const)(
  "the department collection switch changes %s to its opposite",
  async (collectionNumber) => {
    const value = { ...department, collectionNumber };
    const el = await mount(value);
    await emitted(
      el,
      () =>
        userEvent.click(
          el.shadowRoot!.querySelector("wt-switch")!.shadowRoot!.querySelector("label")!,
        ),
      { ...value, collectionNumber: collectionNumber === "numbered" ? "none" : "numbered" },
    );
  },
);
describe.each([
  ["en", ["Counter service", "Paid before preparation", "Print"], "Inherit"],
  [
    "es",
    [
      VENUE_SERVICE_STRINGS.es["venue.counter_service"],
      VENUE_SERVICE_STRINGS.es["venue.paid_before_preparation"],
      VENUE_SERVICE_STRINGS.es["venue.print"],
    ],
    VENUE_SERVICE_STRINGS.es["inherit.choice"],
  ],
] as const)("zone inheritance in %s", (locale, values, inheritLabel) => {
  it("offers the localized department value in an inheritance row and as a fixed choice", async () => {
    setLocale(locale);
    const el = await mount(inherited, counterDepartment);
    const suffix = locale === "en" ? "inherited" : VENUE_SERVICE_STRINGS.es["routing.inherited"];
    const group = box(el, "orderStart").shadowRoot!.querySelector('[role="radiogroup"]')!;
    await expect
      .element(page.elementLocator(group))
      .toHaveAccessibleDescription(`${values[0]}, ${suffix}`);
    for (const [index, field] of fields.entries()) {
      const control = box(el, field);
      expect(control.value).toBe("");
      expect(control.hint).toBe("");
      expect(control.inheritedSuffix).toBe(suffix);
      expect(control.options[0]).toEqual({
        value: "",
        label: inheritLabel,
        inherited: true,
      });
      expect(control.options).toContainEqual({
        value: counterDepartment[field],
        label: values[index],
      });
    }
  });
  it("names the other department values in the inheritance row", async () => {
    setLocale(locale);
    const el = await mount(inherited, {
      orderStart: "counter",
      paidWhen: "ticket_then_pay",
      collectionNumber: "none",
    });
    const want =
      locale === "en"
        ? ["Counter service", "Paid at collection", "Don't print"]
        : [
            VENUE_SERVICE_STRINGS.es["venue.counter_service"],
            VENUE_SERVICE_STRINGS.es["venue.paid_at_collection"],
            VENUE_SERVICE_STRINGS.es["venue.dont_print"],
          ];
    fields.forEach((field, index) =>
      expect(
        box(el, field).options.find(({ value }) => value === box(el, field).inheritedValue)?.label,
      ).toBe(want[index]),
    );
  });
});
it.each(fields)("clearing zone %s sends null and returns to inheritance", async (field) => {
  const el = await mount(counterDepartment, counterDepartment);
  await emitted(el, () => choose(el, field, ""), { ...counterDepartment, [field]: null });
  expect(box(el, field).value).toBe("");
  expect(box(el, field).options[0]).toMatchObject({ value: "", inherited: true });
});
it("can fix a zone choice to the same value as its department", async () => {
  const el = await mount(inherited, department);
  await emitted(el, () => choose(el, "orderStart", "table"), { ...inherited, orderStart: "table" });
  const field = box(el, "orderStart");
  expect(field.value).toBe("table");
  expect(field.options.find(({ value }) => value === "table")).toEqual({
    value: "table",
    label: "Table service",
  });
  expect(field.options[0]).toMatchObject({ value: "", inherited: true });
});
it.each([
  ["numbered", "Print"],
  ["none", "Don't print"],
] as const)("zone collection choice %s sends its value", async (value, label) => {
  const el = await mount(inherited, counterDepartment);
  expect(box(el, "collectionNumber").options.find((option) => option.value === value)!.label).toBe(
    label,
  );
  await emitted(el, () => choose(el, "collectionNumber", value), {
    ...inherited,
    collectionNumber: value,
  });
});

it.each(["en", "es"] as const)(
  "department table-service hint and field labels in %s",
  async (locale) => {
    setLocale(locale);
    const el = await mount();
    expect(box(el, "orderStart").label).toBe(
      locale === "en" ? "How orders start" : VENUE_SERVICE_STRINGS.es["venue.order_start"],
    );
    expect(box(el, "paidWhen").label).toBe(
      locale === "en"
        ? "When counter service is used"
        : VENUE_SERVICE_STRINGS.es["venue.counter_paid_when"],
    );
    expect(box(el, "paidWhen").hint).toBe(
      locale === "en"
        ? "Also used by zones set to counter service"
        : VENUE_SERVICE_STRINGS.es["venue.counter_paid_when_hint"],
    );
    await choose(el, "orderStart", "counter");
    expect(box(el, "paidWhen").hint).toBe("");
  },
);
it.each([false, true])(
  "disables all native controls and blocks synthetic changes (zone=%s)",
  async (zone) => {
    const value = zone ? counterDepartment : department;
    const el = await mount(value, zone ? counterDepartment : undefined, true);
    const heard: unknown[] = [];
    el.addEventListener("service-settings-change", (event) =>
      heard.push((event as CustomEvent).detail),
    );
    for (const field of fields) {
      const control = el.shadowRoot!.querySelector(`[name="${field}"]`)!;
      const native = control.shadowRoot!.querySelector<HTMLButtonElement | HTMLInputElement>(
        "button, input",
      )!;
      expect(native.disabled, field).toBe(true);
      native.click();
      control.dispatchEvent(
        new CustomEvent("wt-change", {
          detail: field === "collectionNumber" && !zone ? { checked: false } : { value: "" },
          bubbles: true,
          composed: true,
        }),
      );
    }
    expect(heard).toEqual([]);
    expect(el.value).toEqual(value);
  },
);
it.each([false, true])(
  "shows every supplied field error beside its field (zone=%s)",
  async (zone) => {
    const el = await mount(
      zone ? counterDepartment : department,
      zone ? counterDepartment : undefined,
    );
    el.errors = {
      orderStart: "Choose how orders start.",
      paidWhen: "Choose when payment happens.",
      collectionNumber: "Choose whether to print a ticket.",
    };
    await settle(el);
    for (const field of fields) {
      const control = el.shadowRoot!.querySelector(`[name="${field}"]`)!;
      if (field === "collectionNumber" && !zone) {
        expect(
          el
            .shadowRoot!.querySelector('[data-field-error="collectionNumber"]')!
            .textContent!.trim(),
        ).toBe(el.errors[field]);
        expect(control.shadowRoot!.querySelector('[id$="-description"]')!.textContent).toBe(
          el.errors[field],
        );
      } else
        expect(control.shadowRoot!.querySelector("[data-error]")!.textContent!.trim()).toBe(
          el.errors[field],
        );
    }
  },
);

describe("how the department sells", () => {
  const selling: ServiceSettingsValue = {
    ...department,
    dining: "eat_in",
    diningStartsAs: "eat_in",
  };
  async function mountSelling(value = selling, takeawayVat = true, follows?: ServiceSettingsValue) {
    const el = await mount(value, follows);
    el.takeawayVat = takeawayVat;
    await settle(el);
    return el;
  }
  it.each(["en", "es"] as const)(
    "offers the three ways and hides Starts as until the till chooses (%s)",
    async (locale) => {
      setLocale(locale);
      const el = await mountSelling();
      const dining = box(el, "dining");
      expect(dining.label).toBe(
        locale === "en" ? "How it sells" : VENUE_SERVICE_STRINGS.es["venue.dining"],
      );
      expect(dining.shadowRoot!.querySelector('[aria-checked="true"]')!.textContent!.trim()).toBe(
        dining.options[0]!.label,
      );
      expect(dining.options).toEqual(
        locale === "en"
          ? [
              { value: "eat_in", label: "Eaten in" },
              { value: "takeaway", label: "Taken away" },
              { value: "till_choice", label: "Chosen on the till" },
            ]
          : [
              { value: "eat_in", label: VENUE_SERVICE_STRINGS.es["venue.dining_eat_in"] },
              { value: "takeaway", label: VENUE_SERVICE_STRINGS.es["venue.dining_takeaway"] },
              { value: "till_choice", label: VENUE_SERVICE_STRINGS.es["venue.dining_till_choice"] },
            ],
      );
      expect(el.shadowRoot!.querySelector('[name="diningStartsAs"]')).toBeNull();
      await emitted(el, () => choose(el, "dining", "till_choice"), {
        ...selling,
        dining: "till_choice",
      });
      const startsAs = box(el, "diningStartsAs");
      expect(startsAs.label).toBe(
        locale === "en" ? "Starts as" : VENUE_SERVICE_STRINGS.es["venue.dining_starts_as"],
      );
      expect(startsAs.options).toEqual(
        locale === "en"
          ? [
              { value: "eat_in", label: "Eaten here" },
              { value: "takeaway", label: "Taken away" },
            ]
          : [
              { value: "eat_in", label: VENUE_SERVICE_STRINGS.es["venue.dining_starts_eat_in"] },
              { value: "takeaway", label: VENUE_SERVICE_STRINGS.es["venue.dining_takeaway"] },
            ],
      );
      await emitted(el, () => choose(el, "diningStartsAs", "takeaway"), {
        ...selling,
        dining: "till_choice",
        diningStartsAs: "takeaway",
      });
    },
  );
  it("draws neither choice without takeaway VAT, nor for a zone", async () => {
    for (const el of [
      await mountSelling({ ...selling, dining: "till_choice" }, false),
      await mountSelling({ ...inherited, dining: "till_choice" }, true, selling),
    ]) {
      expect(el.shadowRoot!.querySelector('[name="dining"]')).toBeNull();
      expect(el.shadowRoot!.querySelector('[name="diningStartsAs"]')).toBeNull();
      cleanup();
    }
  });
  it("shows each supplied error beside its field and disables both", async () => {
    const el = await mountSelling({ ...selling, dining: "till_choice" });
    el.errors = { dining: "Choose how it sells.", diningStartsAs: "Choose how it starts." };
    el.disabled = true;
    await settle(el);
    for (const field of ["dining", "diningStartsAs"] as const) {
      const control = box(el, field);
      expect(control.shadowRoot!.querySelector("[data-error]")!.textContent!.trim()).toBe(
        el.errors[field],
      );
      expect(control.shadowRoot!.querySelector("button")!.disabled).toBe(true);
    }
  });
});
