import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, mount as mountHost } from "../test-helpers.js";
import { englishRecipientLabels } from "../../test/invoice-recipient-labels.js";
import type { WtCombobox } from "./wt-combobox.js";
import type { WtInput } from "./wt-input.js";
import "./wt-invoice-recipient-fields.js";
import type { WtInvoiceRecipientFields } from "./wt-invoice-recipient-fields.js";

afterEach(cleanup);

const labels = { ...englishRecipientLabels, printerRequired: "No printer is selected." };
const printers = [
  { value: "bar", label: "Bar" },
  { value: "terrace", label: "Terrace" },
];

/** A form that offers the send choice alone and requires one of its answers. */
async function mount(props: Partial<WtInvoiceRecipientFields> = {}) {
  const host = await mountHost("<div></div>");
  const el = document.createElement("wt-invoice-recipient-fields");
  Object.assign(el, {
    labels,
    locale: "en",
    printers,
    startPrinter: "",
    send: { by: "print", printer: "" },
    emailOffered: true,
    offerSend: true,
    sendOnly: true,
    hideSendHeading: true,
    ...props,
  });
  host.appendChild(el);
  await el.updateComplete;
  return el;
}

const names = (el: Element) =>
  [...el.querySelectorAll("[name]")].map((f) => f.getAttribute("name"));
const printer = (el: Element) => el.querySelector<WtCombobox>("[name=printer]")!;
const email = (el: Element) => el.querySelector<WtInput>("[name=email]")!;

async function edit(el: WtInvoiceRecipientFields, name: string, value: string) {
  el.querySelector(`[name=${name}]`)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

async function fillCompany(el: WtInvoiceRecipientFields) {
  for (const [name, value] of [
    ["taxId", "B12345674"],
    ["legalName", "Customer"],
    ["address", "2 Main Street"],
    ["postalCode", "28013"],
    ["locality", "Madrid"],
    ["province", "Madrid"],
  ] as const)
    await edit(el, name, value);
}

describe("the send choice alone", () => {
  it("makes no room below for the printer list when it floats", async () => {
    const el = await mount({ floatPrinterList: true });
    expect(printer(el).openBelow).toBe(false);
  });

  it.each([
    ["printers and email", printers, true, ["delivery", "printer"]],
    ["printers only", printers, false, ["printer"]],
    ["email only", [], true, ["email"]],
    ["neither", [], false, []],
  ] as const)("draws only what %s need, with no company field", async (_, on, emailOn, drawn) => {
    const el = await mount({
      printers: [...on],
      emailOffered: emailOn,
      ...(on.length === 0 ? { send: { by: "email", address: "" } } : {}),
    });
    expect(names(el)).toEqual(drawn);
    expect(el.querySelector("[data-send-heading]")).toBeNull();
  });

  it("names the bar by the heading it leaves out, and draws the heading unless told not to", async () => {
    const el = await mount();
    expect(
      el.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>("[name=delivery]")!.label,
    ).toBe(labels.sendHeading);
    el.hideSendHeading = false;
    await el.updateComplete;
    expect(el.querySelector("[data-send-heading]")!.textContent).toBe(labels.sendHeading);
  });

  it("marks an empty printer only once checked, focuses it, and returns nothing", async () => {
    const el = await mount();
    expect(printer(el).required).toBe(true);
    expect(printer(el).error).toBe("");
    expect(el.failed).toBe(false);
    expect(el.checkSend()).toBeUndefined();
    await el.updateComplete;
    expect(printer(el).error).toBe("No printer is selected.");
    expect(el.failed).toBe(true);
    expect(el.invalidFieldCount("", "")).toBe(1);
    await vi.waitFor(() =>
      expect(el.querySelector(":focus-within")?.getAttribute("name")).toBe("printer"),
    );
  });

  it("marks without moving the focus when asked not to", async () => {
    const el = await mount();
    expect(el.checkSend(false)).toBeUndefined();
    await el.updateComplete;
    expect(printer(el).error).toBe("No printer is selected.");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(el.querySelector(":focus-within")).toBeNull();
  });

  it("returns the printer chosen, and counts choosing it as a change until it is committed", async () => {
    const el = await mount();
    el.checkSend();
    await edit(el, "printer", "terrace");
    expect(printer(el).error).toBe("");
    expect(el.changed).toBe(true);
    expect(el.chosenSend).toEqual({ by: "print", printer: "terrace" });
    expect(el.checkSend()).toEqual({ send: { by: "print", printer: "terrace" } });
    expect(el.commit()()).toBe(true);
    expect(el.changed).toBe(false);
  });

  it("starts on the printer it is given", async () => {
    const el = await mount({ send: { by: "print", printer: "bar" }, startPrinter: "bar" });
    expect(printer(el).value).toBe("bar");
    expect(el.changed).toBe(false);
    expect(el.checkSend()).toEqual({ send: { by: "print", printer: "bar" } });
  });

  it("requires a valid address for email", async () => {
    const el = await mount();
    await edit(el, "delivery", "email");
    expect(el.checkSend()).toBeUndefined();
    await el.updateComplete;
    expect(email(el).error).toBe(labels.emailInvalid);
    await edit(el, "email", "ana@example.com");
    expect(el.checkSend()).toEqual({ send: { by: "email", address: "ana@example.com" } });
  });

  it("checks and returns nothing once its screen has closed", async () => {
    const el = await mount({ send: { by: "print", printer: "bar" } });
    el.close();
    expect(el.checkSend()).toBeUndefined();
  });

  it("empties a printer that is withdrawn, and marks it if it was checked", async () => {
    const el = await mount();
    await edit(el, "printer", "terrace");
    el.checkSend();
    el.printers = [printers[0]!];
    await el.updateComplete;
    expect(printer(el).value).toBe("");
    expect(printer(el).error).toBe("No printer is selected.");
  });

  it("shows a refused printer's sentence rather than the empty field's", async () => {
    const el = await mount();
    el.checkSend();
    el.refusal = "That printer is unavailable.";
    el.refusalField = "printer";
    await el.updateComplete;
    expect(printer(el).error).toBe("That printer is unavailable.");
    expect(el.invalidFieldCount(el.refusal, el.refusalField)).toBe(1);
  });

  it("shows no refusal of a company field, which it does not draw", async () => {
    const el = await mount();
    expect(el.showsRefusal("Refused.", "legalName")).toBe(false);
    expect(el.showsRefusal("Refused.", "identifierCountryCode")).toBe(false);
  });
});

describe("the send choice under the company fields", () => {
  it("marks the empty printer together with the company fields", async () => {
    const el = await mount({ sendOnly: false });
    expect(names(el).slice(-2)).toEqual(["delivery", "printer"]);
    expect(el.check()).toBeUndefined();
    await el.updateComplete;
    expect(printer(el).error).toBe("No printer is selected.");
    expect(el.querySelector<WtInput>("[name=legalName]")!.error).toBe(labels.nameRequired);

    await fillCompany(el);
    expect(el.check()).toBeUndefined();
    await edit(el, "printer", "bar");
    expect(el.check()?.send).toEqual({ by: "print", printer: "bar" });
  });

  it("requires no printer when none is offered", async () => {
    const el = await mount({ sendOnly: false, printers: [], emailOffered: false });
    await fillCompany(el);
    expect(el.check()?.recipient.legalName).toBe("Customer");
  });

  it("requires no printer, and marks none required, without a sentence for it", async () => {
    const el = await mount({ sendOnly: false, labels: englishRecipientLabels });
    expect(printer(el).required).toBe(false);
    await fillCompany(el);
    expect(el.check()).toBeDefined();
    expect(printer(el).error).toBe("");
  });
});

it("reports no send choice while no printer is chosen", async () => {
  const el = await mount();
  expect(el.chosenSend).toBeUndefined();
  await edit(el, "printer", "bar");
  expect(el.chosenSend).toEqual({ by: "print", printer: "bar" });
});
