import { EMPTY_REQUIRED } from "@waitron/ui-core/field-styles";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import {
  createLeaveCoordinator,
  type ConfirmLeave,
  type LeaveCoordinator,
} from "@waitron/ui-core/unsaved-changes";
import { cleanup, mount as mountHost } from "../test-helpers.js";
import { englishRecipientLabels as labels } from "../../test/invoice-recipient-labels.js";
import type { WtCombobox } from "./wt-combobox.js";
import type { WtSegmentedControl } from "./wt-segmented-control.js";
import "./wt-invoice-recipient-fields.js";
import type { InvoiceRecipient, WtInvoiceRecipientFields } from "./wt-invoice-recipient-fields.js";

afterEach(cleanup);

const printers = () => [
  { value: "office", label: "Office HP (A4)" },
  { value: "receipt", label: "Receipt printer" },
];

const SAVED: InvoiceRecipient = {
  taxId: "B12345674",
  legalName: "Customer",
  address: "2 Main Street, 28013 Madrid, Madrid",
  countryCode: "ES",
};

async function mount(
  props: Partial<WtInvoiceRecipientFields> = {},
  coordinator?: LeaveCoordinator,
) {
  const host = await mountHost("<div></div>");
  if (coordinator)
    host.addEventListener("wt-leave-coordinator", (event) =>
      (event as CustomEvent<{ accept(value: LeaveCoordinator): void }>).detail.accept(coordinator),
    );
  const el = document.createElement("wt-invoice-recipient-fields");
  Object.assign(el, { labels, locale: "en", printers: printers(), offerSend: true, ...props });
  host.appendChild(el);
  await el.updateComplete;
  return el;
}

const value = (el: WtInvoiceRecipientFields, name: string) =>
  el.querySelector<HTMLElement & { value: string }>(`[name=${name}]`)?.value;
const error = (el: WtInvoiceRecipientFields, name: string) =>
  el.querySelector<HTMLElement & { error: string }>(`[name=${name}]`)!.error;

async function edit(el: WtInvoiceRecipientFields, name: string, text: string) {
  el.querySelector(`[name=${name}]`)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: text }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

it("opens with every field of the saved recipient filled in, unchanged", async () => {
  const el = await mount({ recipient: SAVED });
  expect(
    ["taxId", "legalName", "countryCode", "address", "postalCode", "locality", "province"].map(
      (name) => value(el, name),
    ),
  ).toEqual(["B12345674", "Customer", "ES", "2 Main Street", "28013", "Madrid", "Madrid"]);
  expect(el.identifier).toEqual({ taxId: "B12345674" });
  expect(el.changed).toBe(false);
});

it("treats a lowercase tax number as the saved number", async () => {
  const el = await mount({ recipient: SAVED });
  await edit(el, "taxId", "b12345674");
  expect(value(el, "taxId")).toBe("b12345674");
  expect(el.changed).toBe(false);
  expect(el.check()?.recipient).toEqual(SAVED);
});

it("ignores spaces around the saved customer name", async () => {
  const el = await mount({ recipient: SAVED });
  await edit(el, "legalName", "  Customer  ");
  expect(value(el, "legalName")).toBe("  Customer  ");
  expect(el.changed).toBe(false);
  expect(el.check()?.recipient).toEqual(SAVED);
});

it("drops the passport's issuing country from the comparison on returning to a tax number", async () => {
  const el = await mount({ recipient: SAVED });
  await edit(el, "identifierType", "passport");
  await edit(el, "identifierCountryCode", "FR");
  expect(value(el, "identifierCountryCode")).toBe("FR");
  expect(el.changed).toBe(true);

  await edit(el, "identifierType", "tax-number");
  expect(el.querySelector("[name=identifierCountryCode]")).toBeNull();
  expect(el.changed).toBe(false);
  expect(el.check()?.recipient).toEqual(SAVED);
});

it("leaves a blank recipient unchanged when only spaces are entered for the tax number", async () => {
  const el = await mount();
  await edit(el, "taxId", "   ");
  expect(value(el, "taxId")).toBe("   ");
  expect(el.changed).toBe(false);
});

it("opens a saved document with its type and issuing country", async () => {
  const el = await mount({
    recipient: {
      ...SAVED,
      taxId: "X1234",
      identifierType: "passport",
      identifierCountryCode: "FR",
    },
  });
  expect(el.identifier).toEqual({
    taxId: "X1234",
    identifierType: "passport",
    identifierCountryCode: "FR",
  });
  expect(el.changed).toBe(false);
});

it("fills the address with the remembered fields only when they composed the saved address", async () => {
  const fields = {
    streetAddress: "2 Main Street, Floor 3",
    postalCode: "28013",
    locality: "Madrid",
    province: "Madrid",
  };
  const remembered = await mount({
    recipient: SAVED,
    rememberedAddress: { address: SAVED.address, fields },
  });
  expect(value(remembered, "address")).toBe("2 Main Street, Floor 3");
  cleanup();
  const split = await mount({
    recipient: SAVED,
    rememberedAddress: { address: "Elsewhere", fields },
  });
  expect(value(split, "address")).toBe("2 Main Street");
});

it("counts opening as a change when the opener says so", async () => {
  const el = await mount({ openedChanged: true });
  expect(el.changed).toBe(true);
});

it("keeps the opened email only for the recipient it was opened with", async () => {
  const el = await mount({
    recipient: SAVED,
    emailOffered: true,
    send: { by: "email", address: "ana@example.com" },
  });
  expect(value(el, "email")).toBe("ana@example.com");
  await edit(el, "taxId", "12345678Z");
  expect(value(el, "email")).toBe("");
  await edit(el, "taxId", "b12345674");
  expect(value(el, "email")).toBe("ana@example.com");
});

it("stops following the recipient once an email is typed", async () => {
  const el = await mount({
    recipient: SAVED,
    emailOffered: true,
    send: { by: "email", address: "ana@example.com" },
  });
  await edit(el, "email", "bo@example.com");
  await edit(el, "taxId", "12345678Z");
  expect(value(el, "email")).toBe("bo@example.com");
});

it("leaves a saved email choice for the start printer while another recipient is typed", async () => {
  const el = await mount({
    recipient: SAVED,
    emailAddress: "ana@example.com",
    unconfirmedLabel: "Saved choice: email",
    send: { by: "saved" },
    startPrinter: "office",
  });
  await edit(el, "taxId", "12345678Z");
  expect(value(el, "printer")).toBe("office");
  await edit(el, "taxId", "B12345674");
  expect(value(el, "printer")).toBe("saved");
  await edit(el, "printer", "receipt");
  await edit(el, "taxId", "12345678Z");
  await edit(el, "taxId", "B12345674");
  expect(value(el, "printer")).toBe("receipt");
});

it("replaces the saved A4 choice with receipt paper when the box cannot offer it", async () => {
  const el = await mount({
    recipient: SAVED,
    printers: [{ value: "receipt", label: "Receipt paper" }],
    unconfirmedLabel: "Saved choice: A4",
    send: { by: "saved" },
  });
  const choices = () => el.querySelector<WtCombobox>("[name=printer]")!.options;
  expect(choices()).toEqual([
    { value: "receipt", label: "Receipt paper" },
    { value: "saved", label: "Saved choice: A4" },
  ]);
  expect(value(el, "printer")).toBe("saved");
  expect(el.changed).toBe(false);

  el.unconfirmedLabel = "";
  el.send = undefined;
  await el.updateComplete;
  expect(choices()).toEqual([{ value: "receipt", label: "Receipt paper" }]);
  expect(value(el, "printer")).toBe("receipt");
  expect(el.changed).toBe(true);
  expect(el.check()).toMatchObject({ recipient: SAVED, send: undefined });
});

it("keeps Email through a printer refresh and returns to Office when Email is withdrawn", async () => {
  const el = await mount({
    recipient: SAVED,
    emailOffered: true,
    send: { by: "print", printer: "office" },
  });
  const delivery = el.querySelector<WtSegmentedControl>("[name=delivery]")!;
  expect(delivery.options).toEqual([
    { value: "print", label: labels.sendPrint },
    { value: "email", label: labels.sendEmail },
  ]);
  expect(value(el, "delivery")).toBe("print");
  expect(value(el, "printer")).toBe("office");

  await edit(el, "delivery", "email");
  await edit(el, "email", "ana@example.com");
  el.printers = [
    { value: "office", label: "Upstairs HP (A4)" },
    { value: "receipt", label: "Receipt printer" },
  ];
  await el.updateComplete;
  expect(value(el, "delivery")).toBe("email");
  expect(value(el, "email")).toBe("ana@example.com");
  expect(el.changed).toBe(true);
  expect(el.check()?.send).toEqual({ by: "email", address: "ana@example.com" });

  el.emailOffered = false;
  await el.updateComplete;
  expect(el.querySelector("[name=delivery]")).toBeNull();
  expect(el.querySelector("[name=email]")).toBeNull();
  expect(value(el, "printer")).toBe("office");
  expect(el.check()?.send).toEqual({ by: "print", printer: "office" });
  expect(el.changed).toBe(false);
});

it("returns to the opener's send choice when the chosen printer is withdrawn", async () => {
  const el = await mount();
  await edit(el, "printer", "office");
  const changes = vi.fn();
  el.addEventListener("wt-invoice-recipient-change", changes);
  el.printers = [{ value: "receipt", label: "Receipt printer" }];
  await el.updateComplete;
  expect(value(el, "printer")).toBe("receipt");
  expect(changes).toHaveBeenCalled();
});

it("returns Print it to the printer chosen before Email it, or the start printer once withdrawn", async () => {
  const el = await mount({ emailOffered: true, startPrinter: "receipt" });
  await edit(el, "printer", "office");
  await edit(el, "delivery", "email");
  await edit(el, "delivery", "print");
  expect(value(el, "printer")).toBe("office");
  await edit(el, "delivery", "email");
  el.printers = [{ value: "receipt", label: "Receipt printer" }];
  await el.updateComplete;
  await edit(el, "delivery", "print");
  expect(value(el, "printer")).toBe("receipt");
});

it.each([
  ["", "legalName", {}, false],
  ["Refused", "unknown", {}, false],
  ["Refused", "legalName", {}, true],
  ["Refused", "taxId", {}, true],
  ["Refused", "identifierType", {}, true],
  ["Refused", "address", {}, true],
  ["Refused", "countryCode", {}, true],
  ["Refused", "identifierCountryCode", {}, false],
  ["Refused", "identifierCountryCode", { identifierType: "passport" }, true],
  ["Refused", "printer", {}, true],
  ["Refused", "email", {}, false],
  ["Refused", "email", { delivery: "email" }, true],
  ["Refused", "printer", { delivery: "email" }, false],
] as const)(
  "showsRefusal(%j, %j) after %j answers %s",
  async (refusal, field, edits: Record<string, string>, shown) => {
    const el = await mount({ emailOffered: true });
    for (const [name, text] of Object.entries(edits)) await edit(el, name, text);
    expect(el.showsRefusal(refusal, field)).toBe(shown);
  },
);

it("shows no send refusal when no send choice is offered", async () => {
  const el = await mount({ offerSend: false });
  expect(el.showsRefusal("Refused", "printer")).toBe(false);
});

it.each([
  ["identifierCountryCode", { identifierType: "passport" }, EMPTY_REQUIRED],
  ["locality", { locality: "Madrid, Centro" }, labels.localityComma],
  ["province", { province: "Balears, Illes" }, labels.provinceComma],
  ["email", { delivery: "email", email: "ana" }, labels.emailInvalid],
] as const)("check() marks %s with the expected feedback", async (field, edits, sentence) => {
  const el = await mount({ emailOffered: true });
  for (const [name, text] of Object.entries(edits)) await edit(el, name, text);
  expect(el.check()).toBeUndefined();
  await el.updateComplete;
  expect(error(el, field)).toBe(sentence);
});

it("has no leave guard without an application to ask", async () => {
  const el = await mount();
  expect(el.beforeLeave).toBeUndefined();
});

it("lets the screen close unasked when nothing changed, and asks once something has", async () => {
  const confirm = vi.fn<ConfirmLeave>(async () => "keep");
  const coordinator = createLeaveCoordinator(confirm, window);
  onTestFinished(() => coordinator.dispose());
  const el = await mount({ recipient: SAVED }, coordinator);
  expect(await el.beforeLeave!("escape")).toBe(true);
  expect(confirm).not.toHaveBeenCalled();
  await edit(el, "legalName", "Other");
  expect(await el.beforeLeave!("escape")).toBe(false);
  expect(confirm).toHaveBeenCalledOnce();
  expect(value(el, "legalName")).toBe("Other");
});

it("puts the opened values back when the person discards the change", async () => {
  const coordinator = createLeaveCoordinator(async () => "discard", window);
  onTestFinished(() => coordinator.dispose());
  const el = await mount({ recipient: SAVED }, coordinator);
  await edit(el, "legalName", "Other");
  expect(await el.beforeLeave!("escape")).toBe(true);
  await el.updateComplete;
  expect(value(el, "legalName")).toBe("Customer");
  expect(el.changed).toBe(false);
});

it("keeps counting a change after forgetCheck(), as the save kept none of the fields", async () => {
  const el = await mount({ recipient: SAVED });
  await edit(el, "legalName", "Other");
  expect(el.check()).toBeDefined();
  el.forgetCheck();
  expect(el.commit()()).toBe(true);
  expect(el.changed).toBe(true);
});

it("answers that something changed during the save when an edit followed the check", async () => {
  const el = await mount({ recipient: SAVED });
  await edit(el, "legalName", "Other");
  el.check();
  const complete = el.commit();
  await edit(el, "legalName", "Third");
  expect(complete()).toBe(false);
  expect(el.changed).toBe(true);
});

it("ignores a save that completes after the fields were closed or reopened", async () => {
  const el = await mount({ recipient: SAVED });
  await edit(el, "legalName", "Other");
  el.check();
  const reopened = el.commit();
  const parent = el.parentElement!;
  el.remove();
  parent.appendChild(el);
  await el.updateComplete;
  expect(reopened()).toBe(false);
  const closed = el.commit();
  el.close();
  expect(closed()).toBe(false);
  expect(el.check()).toBeUndefined();
});

it.each(["taxId", "legalName", "address", "postalCode", "locality", "province", "email"])(
  "Enter in %s presses the opener's submit button",
  async (name) => {
    const button = document.createElement("button");
    const pressed = vi.fn();
    button.addEventListener("click", pressed);
    const el = await mount({ emailOffered: true, submitButton: () => button });
    if (name === "email") await edit(el, "delivery", "email");
    const field = el.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      `[name=${name}]`,
    )!;
    await field.updateComplete;
    field
      .shadowRoot!.querySelector("input")!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
    expect(pressed).toHaveBeenCalledOnce();
  },
);

it("shows the opener's note under the send choice", async () => {
  const el = await mount({ emailNote: "Email needs the box online." });
  expect(el.querySelector("[data-email-note]")?.textContent).toBe("Email needs the box online.");
});

const PASSPORT: InvoiceRecipient = {
  ...SAVED,
  taxId: "B12345674",
  identifierType: "passport",
  identifierCountryCode: "FR",
};

it("treats a document number as typed, so another case is another number", async () => {
  const el = await mount({ recipient: PASSPORT });
  await edit(el, "legalName", "  Customer  ");
  expect(el.changed).toBe(false);
  await edit(el, "taxId", "b12345674");
  expect(el.changed).toBe(true);
  expect(el.check()?.recipient).toEqual({ ...PASSPORT, taxId: "b12345674" });
});

it("starts a document with no issuing country for a customer saved by tax number", async () => {
  const el = await mount({ recipient: SAVED });
  await edit(el, "identifierType", "passport");
  expect(value(el, "identifierCountryCode")).toBe("");
});

it("empties the opened email while the document's issuing country is another", async () => {
  const el = await mount({
    recipient: PASSPORT,
    emailOffered: true,
    send: { by: "email", address: "ana@example.com" },
  });
  await edit(el, "identifierCountryCode", "DE");
  expect(value(el, "email")).toBe("");
  await edit(el, "identifierCountryCode", "FR");
  expect(value(el, "email")).toBe("ana@example.com");
});

it("empties the opened email while a document replaces the tax number, and brings it back after", async () => {
  const el = await mount({
    recipient: SAVED,
    emailOffered: true,
    send: { by: "email", address: "ana@example.com" },
  });
  await edit(el, "identifierType", "passport");
  expect(value(el, "email")).toBe("");
  await edit(el, "identifierCountryCode", "FR");
  await edit(el, "identifierType", "tax-number");
  expect(value(el, "email")).toBe("ana@example.com");
});

it("keeps an email the opener gave with no customer when the tax number is typed", async () => {
  const el = await mount({
    emailOffered: true,
    send: { by: "email", address: "ana@example.com" },
  });
  await edit(el, "taxId", "B12345674");
  expect(value(el, "email")).toBe("ana@example.com");
});

it("keeps a saved choice that is no known email when another recipient is typed", async () => {
  const el = await mount({
    recipient: SAVED,
    unconfirmedLabel: "Saved choice: A4",
    send: { by: "saved" },
    startPrinter: "office",
  });
  await edit(el, "taxId", "12345678Z");
  expect(value(el, "printer")).toBe("saved");
});

it("stays on Email it, chosen over the saved choice, when another recipient is typed", async () => {
  const el = await mount({
    recipient: SAVED,
    emailOffered: true,
    emailAddress: "ana@example.com",
    unconfirmedLabel: "Saved choice: email",
    send: { by: "saved" },
  });
  await edit(el, "delivery", "email");
  await edit(el, "taxId", "12345678Z");
  expect(value(el, "delivery")).toBe("email");
  expect(value(el, "email")).toBe("");
});

it("goes from an opened email to receipt paper, and from an opened printer back to that printer", async () => {
  const byEmail = await mount({
    emailOffered: true,
    send: { by: "email", address: "ana@example.com" },
  });
  await edit(byEmail, "delivery", "print");
  expect(value(byEmail, "printer")).toBe("receipt");
  cleanup();
  const byPrinter = await mount({ emailOffered: true, send: { by: "print", printer: "office" } });
  await edit(byPrinter, "delivery", "email");
  await edit(byPrinter, "delivery", "print");
  expect(value(byPrinter, "printer")).toBe("office");
});

it("keeps the way of sending while the opener hides the choice and shows it again", async () => {
  const el = await mount({ emailOffered: true });
  await edit(el, "delivery", "email");
  await edit(el, "email", "ana@example.com");
  el.offerSend = false;
  await el.updateComplete;
  expect(el.chosenSend).toBeUndefined();
  el.offerSend = true;
  await el.updateComplete;
  expect(el.chosenSend).toEqual({ by: "email", address: "ana@example.com" });
});

it("tells the opener when a discard puts the opened values back", async () => {
  const coordinator = createLeaveCoordinator(async () => "discard", window);
  onTestFinished(() => coordinator.dispose());
  const el = await mount({ recipient: SAVED }, coordinator);
  await edit(el, "legalName", "Other");
  const changes = vi.fn(() => el.changed);
  el.addEventListener("wt-invoice-recipient-change", changes);
  await el.beforeLeave!("escape");
  expect(changes).toHaveReturnedWith(false);
});

it("keeps what was typed when taken off the page and put back, and tells the opener", async () => {
  const el = await mount({ recipient: SAVED });
  await edit(el, "legalName", "Other");
  const parent = el.parentElement!;
  el.remove();
  await el.updateComplete;
  expect(el.changed).toBe(false);
  const changes = vi.fn(() => el.changed);
  el.addEventListener("wt-invoice-recipient-change", changes);
  parent.appendChild(el);
  await el.updateComplete;
  expect(value(el, "legalName")).toBe("Other");
  expect(changes).toHaveReturnedWith(true);
});

it("still compares with the saved values after a save when put back on the page", async () => {
  const el = await mount({ recipient: SAVED });
  await edit(el, "legalName", "Other");
  el.check();
  expect(el.commit()()).toBe(true);
  const parent = el.parentElement!;
  el.remove();
  parent.appendChild(el);
  await el.updateComplete;
  expect(el.changed).toBe(false);
  await edit(el, "legalName", "Customer");
  expect(el.changed).toBe(true);
});

it.each([
  ["closed", (el: WtInvoiceRecipientFields) => el.close()],
  ["taken off the page", (el: WtInvoiceRecipientFields) => el.remove()],
])("leaves nothing unsaved behind once %s, even when drawn again", async (_, end) => {
  const coordinator = createLeaveCoordinator(async () => "keep", window);
  onTestFinished(() => coordinator.dispose());
  const el = await mount({ recipient: SAVED }, coordinator);
  await edit(el, "legalName", "Other");
  expect(coordinator.isDirty()).toBe(true);
  end(el);
  el.refusal = "Refused";
  await el.updateComplete;
  expect(coordinator.isDirty()).toBe(false);
  expect(el.changed).toBe(false);
});

it("ignores a new printer and a new way of sending once closed", async () => {
  const el = await mount({ emailOffered: true, send: { by: "print", printer: "office" } });
  el.close();
  await edit(el, "printer", "receipt");
  expect(el.chosenSend).toEqual({ by: "print", printer: "office" });
  await edit(el, "delivery", "email");
  expect(el.chosenSend).toEqual({ by: "print", printer: "office" });
});
