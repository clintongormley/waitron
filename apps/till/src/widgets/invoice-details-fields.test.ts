import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import "./invoice-details-fields.js";
import type { TillInvoiceDetailsFields } from "./invoice-details-fields.js";

afterEach(cleanupWidgets);
beforeEach(() => setLocale("en"));

/** The opener passes receipt paper's row with the printers. */
const printers = () => [
  { value: "office", label: "Office HP (A4)" },
  { value: "receipt", label: t("invoice.delivery_receipt") },
];

async function mount(props: Partial<TillInvoiceDetailsFields> = {}) {
  return (
    await mountWidget<TillInvoiceDetailsFields>("till-invoice-details-fields", {
      printers: printers(),
      emailOffered: true,
      offerSend: true,
      ...props,
    })
  ).el;
}

async function edit(el: TillInvoiceDetailsFields, name: string, value: string) {
  const control = el.querySelector(`[name=${name}]`);
  expect(control, `rendered ${name}`).not.toBeNull();
  control!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

async function fill(el: TillInvoiceDetailsFields) {
  for (const [name, value] of [
    ["taxId", "b12345674"],
    ["legalName", "Customer"],
    ["address", "2 Main Street"],
    ["postalCode", "28013"],
    ["locality", "Madrid"],
    ["province", "Madrid"],
  ] as const)
    await edit(el, name, value);
}

function shownErrors(el: TillInvoiceDetailsFields) {
  return [...el.querySelectorAll<HTMLElement & { error: string }>("[name]")]
    .map((field) => field.error)
    .filter(Boolean);
}

it("marks no error until check() is called, then marks them, focuses the first and returns nothing", async () => {
  const el = await mount();
  expect(shownErrors(el)).toEqual([]);
  expect(el.check()).toBeUndefined();
  await el.updateComplete;
  expect(shownErrors(el)).toContain(t("invoice.identifier_required"));
  await vi.waitFor(() =>
    expect(el.querySelector(":focus-within")?.getAttribute("name")).toBe("taxId"),
  );
  expect(el.failed).toBe(true);
});

it.each([
  ["receipt", undefined],
  ["office", { by: "print", printer: "office" }],
  ["email", { by: "email", address: "ana@example.com" }],
] as const)("check() returns the recipient and the send choice for %s", async (choice, send) => {
  const el = await mount();
  await fill(el);
  await edit(el, choice === "email" ? "delivery" : "printer", choice);
  if (choice === "email") await edit(el, "email", "ana@example.com");
  expect(el.check()).toEqual({
    recipient: {
      taxId: "B12345674",
      legalName: "Customer",
      address: "2 Main Street, 28013 Madrid, Madrid",
      countryCode: "ES",
    },
    send,
    typedAddress: {
      address: "2 Main Street, 28013 Madrid, Madrid",
      fields: {
        streetAddress: "2 Main Street",
        postalCode: "28013",
        locality: "Madrid",
        province: "Madrid",
      },
    },
  });
});

it("neither checks nor returns an email once the send choice is no longer shown", async () => {
  const el = await mount();
  await fill(el);
  await edit(el, "delivery", "email");
  el.offerSend = false;
  await el.updateComplete;
  expect(el.querySelector("[name=email]")).toBeNull();
  const details = el.check();
  expect(details?.send).toBeUndefined();
  expect(el.failed).toBe(false);
});

it("sends nothing when checked", async () => {
  const el = await mount();
  await fill(el);
  const dispatch = vi.spyOn(el, "dispatchEvent");
  el.check();
  expect(dispatch).not.toHaveBeenCalled();
});

it("returns an unconfirmed saved choice as saved until another is chosen", async () => {
  const el = await mount({ unconfirmedLabel: "Saved choice: email", send: { by: "saved" } });
  await fill(el);
  expect(el.check()?.send).toEqual({ by: "saved" });
  await edit(el, "printer", "office");
  expect(el.check()?.send).toEqual({ by: "print", printer: "office" });
});

it("opens the printer list below the field, inside the scrolling form", async () => {
  const el = await mount();
  expect(el.querySelector("wt-combobox[name=printer]")?.hasAttribute("open-below")).toBe(true);
});

it("keeps the chosen send when given an equal but new printer list", async () => {
  const el = await mount({ send: { by: "print", printer: "office" } });
  await edit(el, "delivery", "email");
  await edit(el, "email", "ana@example.com");
  const changes = vi.fn();
  el.addEventListener("invoice-details-change", changes);
  el.printers = printers();
  await el.updateComplete;
  expect(changes).not.toHaveBeenCalled();
  await fill(el);
  expect(el.check()?.send).toEqual({ by: "email", address: "ana@example.com" });
});

it("stays quiet when given a new empty printer list with nothing offered", async () => {
  const el = await mount({ printers: [], emailOffered: false, offerSend: false });
  const changes = vi.fn();
  el.addEventListener("invoice-details-change", changes);
  el.printers = [];
  await el.updateComplete;
  expect(changes).not.toHaveBeenCalled();
});

it("does not draw again for an equal but new send", async () => {
  const el = await mount({ send: { by: "print", printer: "office" } });
  el.send = { by: "print", printer: "office" };
  expect(el.isUpdatePending).toBe(false);
});

it("sends its events across shadow roots", async () => {
  const el = await mount({ refusal: "Refused", refusalField: "legalName" });
  const composed: Record<string, boolean> = {};
  for (const name of ["invoice-details-change", "invoice-details-edit"])
    el.addEventListener(name, (event) => (composed[name] = event.composed));
  await edit(el, "legalName", "Customer");
  expect(composed).toEqual({ "invoice-details-change": true, "invoice-details-edit": true });
});

it("focuses the tax number on request", async () => {
  const el = await mount();
  el.focusTaxId();
  expect(el.querySelector(":focus-within")?.getAttribute("name")).toBe("taxId");
});

it("tells the opener when the refused field is edited, and only that field", async () => {
  const el = await mount({ refusal: "Refused", refusalField: "legalName" });
  const edits: string[] = [];
  el.addEventListener("invoice-details-edit", (event) =>
    edits.push((event as CustomEvent<{ field: string }>).detail.field),
  );
  await edit(el, "taxId", "B12345674");
  await edit(el, "legalName", "Customer");
  expect(edits).toEqual(["legalName"]);
});

it("counts a change until commit() takes the checked values as the starting point", async () => {
  const el = await mount();
  expect(el.changed).toBe(false);
  await fill(el);
  expect(el.changed).toBe(true);
  el.check();
  const complete = el.commit();
  const changes = vi.fn(() => el.changed);
  el.addEventListener("invoice-details-change", changes);
  expect(complete()).toBe(true);
  expect(el.changed).toBe(false);
  expect(changes).toHaveReturnedWith(false);
});

it.each([
  ["en", "Customer city"],
  ["es-ES", es["invoice.locality"]],
] as const)("labels the town field as the city in %s", async (locale, label) => {
  const previousLocale = currentLocale();
  try {
    setLocale(locale);
    const el = await mount();
    expect(
      el.querySelector<HTMLElement & { label: string }>("wt-input[name=locality]")!.label,
    ).toBe(label);
  } finally {
    setLocale(previousLocale);
  }
});

it("shows Spain in the selected language", async () => {
  const el = await mount();
  const country = el.querySelector<HTMLElement & { value: string }>(
    "wt-combobox[name=countryCode]",
  )!;
  expect(country.value).toBe("ES");
  expect(
    (country as HTMLElementTagNameMap["wt-combobox"]).options.find((o) => o.value === "ES")?.label,
  ).toBe("Spain");
});

it("turns off autocorrect, the capital first letter and spellcheck on the tax number", async () => {
  const el = await mount();
  const field = el.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=taxId]")!;
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector("input")!;
  expect(
    ["autocapitalize", "autocorrect", "spellcheck"].map((name) => input.getAttribute(name)),
  ).toEqual(["none", "off", "false"]);
});
