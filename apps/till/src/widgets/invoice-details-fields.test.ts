import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import "./invoice-details-fields.js";
import type { TillInvoiceDetailsFields } from "./invoice-details-fields.js";

afterEach(cleanupWidgets);
beforeEach(() => setLocale("en"));

async function mount(props: Partial<TillInvoiceDetailsFields> = {}) {
  return (
    await mountWidget<TillInvoiceDetailsFields>("till-invoice-details-fields", {
      printers: [{ value: "office", label: "A4 on Office HP" }],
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
  await edit(el, "delivery", choice);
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
  await edit(el, "delivery", "office");
  expect(el.check()?.send).toEqual({ by: "print", printer: "office" });
});

it("keeps the chosen send and stays quiet when given an equal but new printer list", async () => {
  const el = await mount({ send: { by: "print", printer: "office" } });
  await edit(el, "delivery", "email");
  await edit(el, "email", "ana@example.com");
  const changes = vi.fn();
  el.addEventListener("invoice-details-change", changes);
  el.printers = [{ value: "office", label: "A4 on Office HP" }];
  await el.updateComplete;
  expect(changes).not.toHaveBeenCalled();
  await fill(el);
  changes.mockClear();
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
