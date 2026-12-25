import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  cleanupWidgets,
  drawnRange,
  linesOf,
  mountWidget,
  pageAt,
  resetPage,
  shownGroups,
  shownOptions,
  usePhoneFont,
} from "./test-helpers.js";
import type { WtCombobox } from "@waitron/ui";
import { printerDetailWords } from "@waitron/ui/src/i18n/printer-detail.js";
import { setLocale } from "../i18n/t.js";
import { en, es } from "../i18n/strings.js";
import { galicianCorrections } from "../i18n/strings/corrections-gl.js";
import { galicianFindBill } from "../i18n/strings/find-bill-gl.js";
import type {
  CorrectiveChoice,
  GiveBackPreview,
  GiveBackRequest,
  GiveBackWrite,
  SentCorrective,
} from "../api/give-back-types.js";
import { GiveBackSession } from "../state/give-back.js";
import { InvoiceCorrectionSession } from "../state/invoice-correction.js";
import {
  SCOPE,
  completedFor,
  fakeGiveBackApi,
  openRefundMethod,
  refundBackButton,
  previewFor,
  refundsOn,
  sentCorrective,
} from "./give-back-dialog.test-helpers.js";
import { chosenDelivery, withCorrective } from "./corrective-choice.js";
import "./give-back-dialog.js";
import type { TillGiveBackDialog } from "./give-back-dialog.js";

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
  localStorage.clear();
});

const PRINTERS: CorrectiveChoice["printers"] = [
  { id: "office", name: "Office", kind: "a4" },
  { id: "bar", name: "Bar", kind: "receipt" },
];
const A4: CorrectiveChoice = {
  default: { medium: "a4", printerId: "office", printerName: "Office" },
  printers: PRINTERS,
  emailAvailable: true,
  emailNeedsReceiptContact: false,
};
const EMAILED: CorrectiveChoice = {
  default: { medium: "email", recipient: "ana@example.com" },
  printers: PRINTERS,
  emailAvailable: true,
  emailNeedsReceiptContact: false,
};

function answering(corrective: GiveBackPreview["corrective"]) {
  const api = fakeGiveBackApi();
  api.previewGiveBack.mockImplementation(
    async (_saleId: string, request: GiveBackRequest): Promise<GiveBackPreview> => ({
      ...previewFor(request),
      ...(corrective === undefined ? {} : { corrective }),
    }),
  );
  return api;
}

const root = (el: TillGiveBackDialog) => el.shadowRoot!;
/** The corrective line's own shadow root, where the line, Change and the sheet are drawn. */
const choiceRoot = (el: TillGiveBackDialog) =>
  root(el).querySelector("till-corrective-choice")?.shadowRoot ?? null;
const text = (node: Element | null) => node?.textContent?.replace(/\s+/g, " ").trim() ?? "";
const line = (el: TillGiveBackDialog) =>
  text(choiceRoot(el)?.querySelector("[data-corrective-way]") ?? null);
const lineError = (el: TillGiveBackDialog) =>
  text(choiceRoot(el)?.querySelector("[data-corrective-error]") ?? null);
const sheet = (el: TillGiveBackDialog) =>
  choiceRoot(el)?.querySelector("till-corrective-sheet") ?? null;
const inSheet = <T extends Element = HTMLElement>(el: TillGiveBackDialog, selector: string) =>
  sheet(el)!.shadowRoot!.querySelector<T>(selector);
const bottom = (el: TillGiveBackDialog) =>
  [root(el).querySelector("wt-form-actions")!.error].flat().join("\n");
const asked = (api: ReturnType<typeof fakeGiveBackApi>) =>
  api.giveBack.mock.calls.map(([, body]) => body.request);
/** What a press sends when staff keep {@link A4}'s way. */
const KEPT_OFFICE = { medium: "print", printerId: "office", byDefault: true };

/** Opens the goodwill form for €5.00 with a reason, and waits for Refund to be ready. */
async function mount(api = answering(A4)) {
  const { el } = await mountWidget<TillGiveBackDialog>("till-give-back-dialog", {
    api,
    session: new GiveBackSession(SCOPE, api),
    corrections: new InvoiceCorrectionSession(SCOPE, api),
    refunds: refundsOn(api),
    capabilities: ["take-cash", "integrated-card-payment"],
    saleId: "sale-1",
    invoiceNumber: "A/1042",
    namesLocale: "en",
    fullInvoice: true,
  });
  await vi.waitFor(() => expect(root(el).querySelector("[data-loading]")).toBeNull());
  root(el).querySelector<HTMLElement>("[data-choice=goodwill]")!.click();
  await el.updateComplete;
  const amount = root(el).querySelector("wt-price-input[name=amount]")!;
  await (amount as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  await userEvent.fill(page.elementLocator(amount.shadowRoot!.querySelector("input")!), "5");
  root(el)
    .querySelector("wt-combobox[name=reason]")!
    .dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "complaint" },
        bubbles: true,
        composed: true,
      }),
    );
  await openRefundMethod(el);
  await vi.waitFor(() =>
    expect(
      root(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-submit]")!.variant,
    ).toBe("primary"),
  );
  await el.updateComplete;
  return { el, api };
}

async function openSheet(el: TillGiveBackDialog) {
  choiceRoot(el)!.querySelector<HTMLElement>("[data-corrective-change]")!.click();
  await vi.waitFor(() => expect(sheet(el)).not.toBeNull());
  await sheet(el)!.updateComplete;
}
async function chooseWay(el: TillGiveBackDialog, value: string) {
  inSheet(el, "wt-combobox[name=delivery]")!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await sheet(el)!.updateComplete;
}
async function typeEmail(el: TillGiveBackDialog, value: string) {
  const field = inSheet<HTMLElement & { updateComplete: Promise<unknown> }>(
    el,
    "wt-input[name=email]",
  )!;
  await field.updateComplete;
  await userEvent.fill(page.elementLocator(field.shadowRoot!.querySelector("input")!), value);
  await sheet(el)!.updateComplete;
}
const emailError = (el: TillGiveBackDialog) =>
  inSheet<HTMLElement & { error: string }>(el, "wt-input[name=email]")!.error;
const sheetBottom = (el: TillGiveBackDialog) =>
  inSheet<HTMLElement & { error: string }>(el, "wt-form-actions")!.error;
const done = (el: TillGiveBackDialog) =>
  inSheet<HTMLElement & { disabled: boolean }>(el, "[data-corrective-done]")!;
async function press(el: TillGiveBackDialog, api: ReturnType<typeof fakeGiveBackApi>) {
  root(el).querySelector<HTMLElement>("[data-submit]")!.click();
  await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalled());
}

describe("what a press sends for the corrective invoice's way", () => {
  const REQUEST = { purpose: "goodwill", amount: "5.00", extra: "0.00", way: "cash" } as const;
  const HIDDEN: CorrectiveChoice = {
    default: { medium: "email", recipient: null },
    printers: [],
    emailAvailable: false,
    emailNeedsReceiptContact: false,
  };

  it.each([
    ["the A4 printer", A4, { medium: "print", printerId: "office", byDefault: true }],
    [
      "the receipt printer",
      { ...A4, default: { medium: "receipt", printerId: "bar", printerName: "Bar" } },
      { medium: "print", printerId: "bar", byDefault: true },
    ],
    ["the address", EMAILED, { medium: "email", recipient: "ana@example.com", byDefault: true }],
  ] as const)("sends %s the form shows, marked as kept, when staff keep it", (_, choice, kept) => {
    expect(withCorrective(REQUEST, choice, null)).toEqual({ ...REQUEST, correctiveDelivery: kept });
    const same =
      kept.medium === "print"
        ? { medium: "print" as const, printerId: kept.printerId }
        : { medium: "email" as const, recipient: kept.recipient };
    expect(chosenDelivery(choice, same)).toBeUndefined();
    expect(withCorrective(REQUEST, choice, same)).toEqual({
      ...REQUEST,
      correctiveDelivery: kept,
    });
  });

  it("sends another way staff chose as it is, not marked as kept", () => {
    const chosen = { medium: "print" as const, printerId: "bar" };
    expect(chosenDelivery(A4, chosen)).toEqual(chosen);
    expect(withCorrective(REQUEST, A4, chosen)).toEqual({ ...REQUEST, correctiveDelivery: chosen });
    const typed = { medium: "email" as const, recipient: "luis@example.com" };
    expect(withCorrective(REQUEST, EMAILED, typed)).toEqual({
      ...REQUEST,
      correctiveDelivery: typed,
    });
  });

  it.each([
    ["the form shows no way", { ...A4, default: null }],
    ["the form hides the address", HIDDEN],
    ["the give-back files no corrective full invoice", undefined],
  ] as const)("sends no way when %s and staff choose none", (_, choice) => {
    expect(withCorrective(REQUEST, choice, null)).toEqual(REQUEST);
  });
});

describe("the corrective invoice's way on the form", () => {
  it("fits the Galician refund method heading and back label on a phone", async () => {
    onTestFinished(resetPage);
    await pageAt(390, 844);
    await usePhoneFont();
    setLocale("gl-ES");
    const { el } = await mount();
    const bar = root(el).querySelector("wt-top-bar")!;
    await bar.updateComplete;
    await document.fonts.ready;

    const heading = bar.shadowRoot!.querySelector('[part="heading"]')!;
    const back = bar.shadowRoot!.querySelector('[part="back-label"]')!;
    const subtitle = bar.shadowRoot!.querySelector('[part="subtitle"]')!;
    expect(linesOf(drawnRange(heading, galicianCorrections["give_back.how"]))).toBe(1);
    expect(linesOf(drawnRange(back, galicianCorrections["give_back.goodwill"]))).toBe(1);
    expect(linesOf(drawnRange(subtitle, `${galicianFindBill["give_back.title"]} · 5,00 €`))).toBe(
      1,
    );
  });

  it("says it is printed on the A4 printer it goes to", async () => {
    const { el } = await mount();
    expect(line(el)).toBe("Invoice correction: printed on A4 · Office");
  });

  it("says it is printed on the receipt printer it goes to, by name", async () => {
    const { el } = await mount(
      answering({ ...A4, default: { medium: "receipt", printerId: "bar", printerName: "Bar" } }),
    );
    expect(line(el)).toBe("Invoice correction: printed on the receipt printer · Bar");
  });

  it("says only the receipt printer when the box does not name it", async () => {
    const { el } = await mount(
      answering({ ...A4, default: { medium: "receipt", printerId: "bar", printerName: "" } }),
    );
    expect(line(el)).toBe("Invoice correction: printed on the receipt printer");
  });

  it("says it is emailed to the address it goes to", async () => {
    const { el } = await mount(answering(EMAILED));
    expect(line(el)).toBe("Invoice correction: emailed to ana@example.com");
  });

  it("says it is emailed to the customer, with no Change, on a device that may not print", async () => {
    const { el } = await mount(
      answering({
        default: { medium: "email", recipient: null },
        printers: [],
        emailAvailable: false,
        emailNeedsReceiptContact: false,
      }),
    );
    expect(line(el)).toBe("Invoice correction: emailed to the customer");
    expect(choiceRoot(el)!.querySelector("[data-corrective-change]")).toBeNull();
  });

  it("says where to find it when it is not sent", async () => {
    const { el } = await mount(answering({ ...A4, default: null }));
    expect(line(el)).toBe("Invoice correction: not sent; available in Find a bill or receipt");
  });

  it("is not there when the give-back files no corrective full invoice", async () => {
    const { el } = await mount(answering(undefined));
    expect(root(el).querySelector("till-corrective-choice")).toBeNull();
  });

  it("names a cancellation invoice on the line and the sheet when the box says it takes the invoice to zero, and an invoice correction when not", async () => {
    const heading = (el: TillGiveBackDialog) =>
      inSheet<HTMLElement & { heading: string }>(el, "wt-dialog")!.heading;
    const cancelled = await mount(answering({ ...EMAILED, cancellation: true }));
    expect(line(cancelled.el)).toBe("Cancellation invoice: emailed to ana@example.com");
    await openSheet(cancelled.el);
    expect(heading(cancelled.el)).toBe("Cancellation invoice");
    cleanupWidgets();
    const corrected = await mount(answering(EMAILED));
    expect(line(corrected.el)).toBe("Invoice correction: emailed to ana@example.com");
    await openSheet(corrected.el);
    expect(heading(corrected.el)).toBe("Invoice correction");
  });

  it.each<[string, CorrectiveChoice, string]>([
    [
      "printed on the receipt printer it goes to, by name",
      { ...A4, default: { medium: "receipt", printerId: "bar", printerName: "Bar" } },
      "Cancellation invoice: printed on the receipt printer · Bar",
    ],
    [
      "printed on the receipt printer the box does not name",
      { ...A4, default: { medium: "receipt", printerId: "bar", printerName: "" } },
      "Cancellation invoice: printed on the receipt printer",
    ],
    [
      "emailed to the customer",
      { ...EMAILED, default: { medium: "email", recipient: null } },
      "Cancellation invoice: emailed to the customer",
    ],
    [
      "not sent",
      { ...A4, default: null },
      "Cancellation invoice: not sent; available in Find a bill or receipt",
    ],
  ])("names a cancellation invoice when it is %s", async (_, choice, expected) => {
    const { el } = await mount(answering({ ...choice, cancellation: true }));
    expect(line(el)).toBe(expected);
  });

  it("in Spanish, names a cancellation invoice on the line and the sheet", async () => {
    setLocale("es-ES");
    const { el } = await mount(answering({ ...A4, cancellation: true }));
    expect(line(el)).toBe(es["give_back.cancellation_printed_a4"].replace("{printer}", "Office"));
    await openSheet(el);
    expect(inSheet<HTMLElement & { heading: string }>(el, "wt-dialog")!.heading).toBe(
      es["give_back.cancellation_heading"],
    );
  });

  it("in Spanish, says the way in Spanish", async () => {
    setLocale("es-ES");
    const { el } = await mount(answering({ ...A4, default: null }));
    expect(line(el)).toBe(es["give_back.corrective_not_sent"]);
  });

  it("in Spanish, says it is printed on A4 or the receipt printer", async () => {
    setLocale("es-ES");
    const { el } = await mount();
    expect(line(el)).toBe(es["give_back.corrective_printed_a4"].replace("{printer}", "Office"));
    await openSheet(el);
    await chooseWay(el, "print:bar");
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    expect(line(el)).toBe(
      es["give_back.corrective_printed_receipt_on"].replace("{printer}", "Bar"),
    );
  });
});

describe("Change", () => {
  it("sends the way it shows, marked as kept, when the way is left as it is", async () => {
    const { el, api } = await mount();
    await press(el, api);
    expect(asked(api)[0]!.correctiveDelivery).toEqual(KEPT_OFFICE);
    expect(
      api.previewGiveBack.mock.calls.every(([, request]) => !("correctiveDelivery" in request)),
    ).toBe(true);
  });

  it("prints on another printer chosen, and the press carries it", async () => {
    const { el, api } = await mount();
    await openSheet(el);
    await chooseWay(el, "print:bar");
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    expect(line(el)).toBe("Invoice correction: printed on the receipt printer · Bar");
    await press(el, api);
    expect(asked(api)[0]!.correctiveDelivery).toEqual({ medium: "print", printerId: "bar" });
    expect(
      api.previewGiveBack.mock.calls.every(([, request]) => !("correctiveDelivery" in request)),
    ).toBe(true);
  });

  it("emails another address typed, and the press carries it", async () => {
    const { el, api } = await mount(answering(EMAILED));
    await openSheet(el);
    expect(inSheet<HTMLElement & { value: string }>(el, "wt-input[name=email]")!.value).toBe(
      "ana@example.com",
    );
    await typeEmail(el, "luis@example.com");
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    expect(line(el)).toBe("Invoice correction: emailed to luis@example.com");
    await press(el, api);
    expect(asked(api)[0]!.correctiveDelivery).toEqual({
      medium: "email",
      recipient: "luis@example.com",
    });
  });

  it("names which of two receipt printers was chosen", async () => {
    const { el, api } = await mount(
      answering({
        default: { medium: "receipt", printerId: "bar", printerName: "Bar" },
        printers: [
          { id: "bar", name: "Bar", kind: "receipt" },
          { id: "terrace", name: "Terrace", kind: "receipt" },
        ],
        emailAvailable: false,
        emailNeedsReceiptContact: false,
      }),
    );
    expect(line(el)).toBe("Invoice correction: printed on the receipt printer · Bar");
    await openSheet(el);
    await chooseWay(el, "print:terrace");
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    expect(line(el)).toBe("Invoice correction: printed on the receipt printer · Terrace");
    await press(el, api);
    expect(asked(api)[0]!.correctiveDelivery).toEqual({ medium: "print", printerId: "terrace" });
  });

  it("choosing the way it already goes sends it marked as kept", async () => {
    const { el, api } = await mount();
    await openSheet(el);
    await chooseWay(el, "print:bar");
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    await openSheet(el);
    await chooseWay(el, "print:office");
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    await press(el, api);
    expect(asked(api)[0]!.correctiveDelivery).toEqual(KEPT_OFFICE);
  });

  it("says nothing about an address while it is typed, and Done works, until Done is pressed", async () => {
    const { el } = await mount();
    await openSheet(el);
    await chooseWay(el, "email");
    expect(done(el).disabled).toBe(false);
    await typeEmail(el, "ana@");
    expect(emailError(el)).toBe("");
    expect(sheetBottom(el)).toBe("");
    expect(done(el).disabled).toBe(false);
  });

  it("after Done with an address that is not one, marks it, says so once and holds Done until it is fixed", async () => {
    const { el, api } = await mount();
    await openSheet(el);
    await chooseWay(el, "email");
    await typeEmail(el, "ana@");
    done(el).click();
    await sheet(el)!.updateComplete;
    expect(sheet(el)).not.toBeNull();
    expect(emailError(el)).toBe("Enter an email address such as name@example.com.");
    expect(sheetBottom(el)).toBe("");
    expect(done(el).disabled).toBe(true);
    await vi.waitFor(() =>
      expect(sheet(el)!.shadowRoot!.activeElement?.getAttribute("name")).toBe("email"),
    );
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(api.giveBack).not.toHaveBeenCalled();
    expect(sheet(el)).not.toBeNull();
    await typeEmail(el, "ana@example.com");
    expect(emailError(el)).toBe("");
    expect(sheetBottom(el)).toBe("");
    expect(done(el).disabled).toBe(false);
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    expect(line(el)).toBe("Invoice correction: emailed to ana@example.com");
  });

  it("Done with no address marks the field and keeps the sheet open", async () => {
    const { el } = await mount();
    await openSheet(el);
    await chooseWay(el, "email");
    done(el).click();
    await sheet(el)!.updateComplete;
    expect(sheet(el)).not.toBeNull();
    expect(emailError(el)).toBe("Enter an email address such as name@example.com.");
    expect(sheetBottom(el)).toBe("");
  });

  it("Enter on an address that is not one presses Done, which marks it, and not Give back", async () => {
    const { el, api } = await mount();
    await openSheet(el);
    await chooseWay(el, "email");
    await typeEmail(el, "ana@");
    await userEvent.keyboard("{Enter}");
    await sheet(el)!.updateComplete;
    expect(emailError(el)).toBe("Enter an email address such as name@example.com.");
    expect(api.giveBack).not.toHaveBeenCalled();
    expect(sheet(el)).not.toBeNull();
  });

  it("Enter in the address field chooses it", async () => {
    const { el } = await mount(answering(EMAILED));
    await openSheet(el);
    await typeEmail(el, "luis@example.com");
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    expect(line(el)).toBe("Invoice correction: emailed to luis@example.com");
  });

  it("opens on the first printer shown when the invoice would not be sent", async () => {
    const { el } = await mount(answering({ ...A4, default: null }));
    await openSheet(el);
    const field = inSheet<WtCombobox>(el, "wt-combobox[name=delivery]")!;
    expect((await shownOptions(field))[0]).toBe("Office A4");
    expect(field.options.slice(0, 2).map((option) => [option.label, option.trailing])).toEqual([
      ["Office", "A4"],
      ["Bar", "receipt paper"],
    ]);
    expect(field.value).toBe("print:office");
  });

  it("groups the printers as a full invoice does, A4 then receipt, the one it goes to first, Email last", async () => {
    const printer = (name: string, kind: "a4" | "receipt") => ({ id: name, name, kind });
    const printers = [
      printer("Kitchen", "receipt"),
      printer("Upstairs office", "a4"),
      printer("Bar", "receipt"),
      printer("Office", "a4"),
      printer("Downstairs", "receipt"),
    ];
    const { el } = await mount(
      answering({
        default: { medium: "receipt", printerId: "Kitchen", printerName: "Kitchen" },
        printers,
        emailAvailable: true,
        emailNeedsReceiptContact: false,
      }),
    );
    await openSheet(el);
    const field = inSheet<WtCombobox>(el, "wt-combobox[name=delivery]")!;
    expect(await shownGroups(field)).toEqual([
      ["A4 printers", ["Office A4", "Upstairs office A4"]],
      [
        "Receipt printers",
        ["Kitchen receipt paper", "Bar receipt paper", "Downstairs receipt paper"],
      ],
      [null, ["Email"]],
    ]);
    expect(field.value).toBe("print:Kitchen");
  });

  it("shows Email without scrolling at 1024 by 768 when five printers sit under the two headings", async () => {
    const [width, height] = [innerWidth, innerHeight];
    await page.viewport(1024, 768);
    const printer = (name: string, kind: "a4" | "receipt") => ({ id: name, name, kind });
    const { el } = await mount(
      answering({
        default: { medium: "a4", printerId: "Office", printerName: "Office" },
        printers: [
          printer("Office", "a4"),
          printer("Upstairs office", "a4"),
          printer("Bar", "receipt"),
          printer("Downstairs terrace receipt printer", "receipt"),
          printer("Kitchen", "receipt"),
        ],
        emailAvailable: true,
        emailNeedsReceiptContact: false,
      }),
    );
    try {
      await openSheet(el);
      const field = inSheet<WtCombobox>(el, "wt-combobox[name=delivery]")!;
      await shownGroups(field);
      const list = field.shadowRoot!.querySelector<HTMLElement>(".list")!;
      const rows = [...list.querySelectorAll("[role=option]")];
      expect(rows.map((row) => row.textContent!.trim()).at(-1)).toBe("Email");
      // As for any six-choice list, the last row may sit under the list's top padding.
      const bottom =
        list.getBoundingClientRect().bottom + parseFloat(getComputedStyle(list).paddingTop);
      expect(list.scrollTop).toBe(0);
      expect(rows.at(-1)!.getBoundingClientRect().bottom).toBeLessThanOrEqual(bottom + 0.5);
    } finally {
      await page.viewport(width, height);
    }
  });

  it("opens on email, with no address, when no printer is offered", async () => {
    const { el } = await mount(
      answering({
        default: null,
        printers: [],
        emailAvailable: true,
        emailNeedsReceiptContact: false,
      }),
    );
    await openSheet(el);
    expect(inSheet<HTMLElement & { value: string }>(el, "wt-combobox[name=delivery]")!.value).toBe(
      "email",
    );
    expect(inSheet<HTMLElement & { value: string }>(el, "wt-input[name=email]")!.value).toBe("");
    expect(done(el).disabled).toBe(false);
  });

  it("offers email only when the box can send it", async () => {
    const { el } = await mount(answering({ ...A4, emailAvailable: false }));
    await openSheet(el);
    const options = inSheet<HTMLElement & { options: { value: string }[] }>(
      el,
      "wt-combobox[name=delivery]",
    )!.options;
    expect(options.map((option) => option.value)).toEqual(["print:office", "print:bar"]);
  });

  it("lists the printer it goes to first in its group, then the others by name", async () => {
    setLocale("es");
    const printer = (name: string) => ({ id: name, name, kind: "receipt" as const });
    const { el } = await mount(
      answering({
        default: { medium: "receipt", printerId: "Zeta", printerName: "Zeta" },
        printers: [printer("Kitchen"), printer("Zeta"), printer("beta"), printer("Alley")],
        emailAvailable: false,
        emailNeedsReceiptContact: false,
      }),
    );
    await openSheet(el);
    const field = inSheet<WtCombobox>(el, "wt-combobox[name=delivery]")!;
    expect(await shownGroups(field)).toEqual([
      [
        es["invoice.printers_receipt"],
        ["Zeta", "Alley", "beta", "Kitchen"].map(
          (name) => `${name} ${printerDetailWords("es-ES").receipt}`,
        ),
      ],
    ]);
    expect(field.options.map((option) => [option.label, option.trailing])).toEqual(
      ["Zeta", "Alley", "beta", "Kitchen"].map((name) => [
        name,
        printerDetailWords("es-ES").receipt,
      ]),
    );
  });

  it("says where Email would be that email needs the receipt's contact address", async () => {
    const { el } = await mount(
      answering({ ...A4, emailAvailable: false, emailNeedsReceiptContact: true }),
    );
    await openSheet(el);
    const options = inSheet<HTMLElement & { options: { value: string }[] }>(
      el,
      "wt-combobox[name=delivery]",
    )!.options;
    expect(options.map((option) => option.value)).toEqual(["print:office", "print:bar"]);
    expect(text(inSheet(el, "[data-email-note]"))).toBe(en["invoice.email_needs_receipt_contact"]);
  });

  it("in Spanish, says email needs the receipt's contact address", async () => {
    setLocale("es-ES");
    const { el } = await mount(
      answering({ ...A4, emailAvailable: false, emailNeedsReceiptContact: true }),
    );
    await openSheet(el);
    expect(text(inSheet(el, "[data-email-note]"))).toBe(es["invoice.email_needs_receipt_contact"]);
  });

  it("says nothing about a contact address when email is offered, or the box cannot send it", async () => {
    const { el } = await mount();
    await openSheet(el);
    expect(inSheet(el, "[data-email-note]")).toBeNull();
    cleanupWidgets();
    const { el: offline } = await mount(answering({ ...A4, emailAvailable: false }));
    await openSheet(offline);
    expect(inSheet(offline, "[data-email-note]")).toBeNull();
  });

  it("Cancel keeps the way it had", async () => {
    const { el, api } = await mount();
    await openSheet(el);
    await chooseWay(el, "print:bar");
    inSheet(el, "[data-corrective-cancel]")!.click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    expect(line(el)).toBe("Invoice correction: printed on A4 · Office");
    await press(el, api);
    expect(asked(api)[0]!.correctiveDelivery).toEqual(KEPT_OFFICE);
  });
});

describe("the sheet", () => {
  const emailValue = (el: TillGiveBackDialog) =>
    inSheet<HTMLElement & { value: string }>(el, "wt-input[name=email]")!.value;
  const changeFocused = (el: TillGiveBackDialog) =>
    choiceRoot(el)!.activeElement?.hasAttribute("data-corrective-change") === true;

  it("starts the address from the original's after a printer was chosen", async () => {
    const { el } = await mount(answering(EMAILED));
    await openSheet(el);
    await chooseWay(el, "print:bar");
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    await openSheet(el);
    await chooseWay(el, "email");
    expect(emailValue(el)).toBe("ana@example.com");
  });

  it("starts the address from the last one chosen, after a printer was chosen", async () => {
    const { el } = await mount(answering(EMAILED));
    await openSheet(el);
    await typeEmail(el, "luis@example.com");
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    await openSheet(el);
    await chooseWay(el, "print:bar");
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    await openSheet(el);
    await chooseWay(el, "email");
    expect(emailValue(el)).toBe("luis@example.com");
  });

  it("gives focus back to Change after Done", async () => {
    const { el } = await mount();
    await openSheet(el);
    await chooseWay(el, "print:bar");
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    await vi.waitFor(() => expect(changeFocused(el)).toBe(true));
  });

  it("gives focus back to Change after Cancel", async () => {
    const { el } = await mount();
    await openSheet(el);
    inSheet(el, "[data-corrective-cancel]")!.click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    await vi.waitFor(() => expect(changeFocused(el)).toBe(true));
  });

  it("gives focus back to Change after Escape", async () => {
    const { el } = await mount();
    await openSheet(el);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    await vi.waitFor(() => expect(changeFocused(el)).toBe(true));
    expect(
      root(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-submit]")!.variant,
    ).toBe("primary");
  });

  it("draws Done quiet and disabled until the way changes, and again once it is changed back", async () => {
    const { el } = await mount();
    await openSheet(el);
    const doneButton = () =>
      inSheet<HTMLElement & { disabled: boolean; variant: string }>(el, "[data-corrective-done]")!;
    expect(doneButton().disabled).toBe(true);
    expect(doneButton().variant).toBe("secondary");
    doneButton().click();
    await sheet(el)!.updateComplete;
    expect(sheet(el)).not.toBeNull();
    await chooseWay(el, "print:bar");
    expect(doneButton().disabled).toBe(false);
    expect(doneButton().variant).toBe("primary");
    await chooseWay(el, "print:office");
    expect(doneButton().disabled).toBe(true);
    expect(doneButton().variant).toBe("secondary");
  });

  it("draws Done ready at once when the invoice would not be sent, so the first printer can be chosen", async () => {
    const { el, api } = await mount(answering({ ...A4, default: null }));
    await openSheet(el);
    expect(done(el).disabled).toBe(false);
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    expect(line(el)).toBe("Invoice correction: printed on A4 · Office");
    await press(el, api);
    expect(asked(api)[0]!.correctiveDelivery).toEqual({ medium: "print", printerId: "office" });
  });
});

describe("a refusal of the chosen way", () => {
  it("shows a printer no longer offered beside the line, and a new choice is sent", async () => {
    const api = answering(A4);
    api.giveBack.mockRejectedValueOnce({
      code: "invoice_delivery.printer_invalid",
      field: "correctiveDelivery.printerId",
      status: 409,
    });
    const { el } = await mount(api);
    await openSheet(el);
    await chooseWay(el, "print:bar");
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    await press(el, api);
    await vi.waitFor(() => expect(lineError(el)).toBe("That printer is no longer available."));
    expect(bottom(el)).toBe("");
    expect(
      root(el).querySelector<HTMLElement & { disabled: boolean }>("[data-submit]")!.disabled,
    ).toBe(false);
    await openSheet(el);
    await chooseWay(el, "print:office");
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    expect(lineError(el)).toBe("");
    root(el).querySelector<HTMLElement>("[data-submit]")!.click();
    await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledTimes(2));
    expect(asked(api)[1]!.correctiveDelivery).toEqual(KEPT_OFFICE);
  });

  it("words email that cannot be sent now", async () => {
    const api = answering(EMAILED);
    api.giveBack.mockRejectedValueOnce({
      code: "invoice_delivery.email_unavailable",
      field: "correctiveDelivery.recipient",
      status: 409,
    });
    const { el } = await mount(api);
    await openSheet(el);
    await typeEmail(el, "luis@example.com");
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    await press(el, api);
    await vi.waitFor(() => expect(lineError(el)).toBe("Email cannot be sent now."));
  });

  it("words an address the box refused, and Give back can be pressed again", async () => {
    const api = answering(EMAILED);
    api.giveBack.mockRejectedValueOnce({
      code: "management.request_invalid",
      field: "correctiveDelivery.recipient",
      status: 400,
    });
    const { el } = await mount(api);
    await openSheet(el);
    await typeEmail(el, "luis@example.com");
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    await press(el, api);
    await vi.waitFor(() => expect(lineError(el)).toBe("It cannot be sent this way."));
    const submit = root(el).querySelector<HTMLElement & { disabled: boolean }>("[data-submit]")!;
    expect(submit.disabled).toBe(false);
    submit.click();
    await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledTimes(2));
    expect(asked(api)[1]!.correctiveDelivery).toEqual({
      medium: "email",
      recipient: "luis@example.com",
    });
  });
});

describe("a refused address, then another way", () => {
  it("sends a new press carrying the way chosen after the refusal", async () => {
    const api = answering(EMAILED);
    api.giveBack.mockRejectedValueOnce({
      code: "management.request_invalid",
      field: "correctiveDelivery.recipient",
      status: 400,
    });
    const { el } = await mount(api);
    await openSheet(el);
    await typeEmail(el, "luis@example.com");
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    await press(el, api);
    await vi.waitFor(() => expect(lineError(el)).toBe("It cannot be sent this way."));
    await openSheet(el);
    await chooseWay(el, "print:bar");
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    root(el).querySelector<HTMLElement>("[data-submit]")!.click();
    await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledTimes(2));
    expect(asked(api)[1]!.correctiveDelivery).toEqual({ medium: "print", printerId: "bar" });
    const ids = api.giveBack.mock.calls.map(([, body]) => body.submissionIds.refund);
    expect(ids[1]).not.toBe(ids[0]);
    await vi.waitFor(() => expect(root(el).querySelector("[data-outcome]")).not.toBeNull());
  });
});

describe("a chosen printer a later preview no longer offers", () => {
  it("keeps the choice and its name, says beside the line that it is no longer offered, and the press carries it", async () => {
    const api = answering(A4);
    const { el } = await mount(api);
    await openSheet(el);
    await chooseWay(el, "print:bar");
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    expect(line(el)).toBe("Invoice correction: printed on the receipt printer · Bar");
    expect(lineError(el)).toBe("");
    api.previewGiveBack.mockImplementation(async (_saleId, request) => ({
      ...previewFor(request),
      corrective: { ...A4, printers: [PRINTERS[0]!] },
    }));
    refundBackButton(el).click();
    await el.updateComplete;
    const amount = root(el).querySelector("wt-price-input[name=amount]")!;
    await userEvent.fill(page.elementLocator(amount.shadowRoot!.querySelector("input")!), "4");
    await openRefundMethod(el);
    await vi.waitFor(() =>
      expect(api.previewGiveBack).toHaveBeenLastCalledWith(
        "sale-1",
        expect.objectContaining({ amount: "4.00" }),
      ),
    );
    await vi.waitFor(() => expect(lineError(el)).toBe("That printer is no longer available."));
    expect(line(el)).toBe("Invoice correction: printed on the receipt printer · Bar");
    expect(bottom(el)).toBe("");
    expect(
      root(el).querySelector<HTMLElement & { disabled: boolean }>("[data-submit]")!.disabled,
    ).toBe(false);
    await press(el, api);
    expect(asked(api)[0]!.correctiveDelivery).toEqual({ medium: "print", printerId: "bar" });
  });

  it("says email is no longer offered when a later preview cannot send it", async () => {
    const api = answering(EMAILED);
    const { el } = await mount(api);
    await openSheet(el);
    await typeEmail(el, "luis@example.com");
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    api.previewGiveBack.mockImplementation(async (_saleId, request) => ({
      ...previewFor(request),
      corrective: { ...A4, emailAvailable: false },
    }));
    refundBackButton(el).click();
    await el.updateComplete;
    const amount = root(el).querySelector("wt-price-input[name=amount]")!;
    await userEvent.fill(page.elementLocator(amount.shadowRoot!.querySelector("input")!), "4");
    await openRefundMethod(el);
    await vi.waitFor(() => expect(lineError(el)).toBe("Email cannot be sent now."));
    expect(line(el)).toBe("Invoice correction: emailed to luis@example.com");
  });

  it("opens the sheet on the way the invoice goes anyway, and choosing it clears the message", async () => {
    const api = answering(A4);
    const { el } = await mount(api);
    await openSheet(el);
    await chooseWay(el, "print:bar");
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    api.previewGiveBack.mockImplementation(async (_saleId, request) => ({
      ...previewFor(request),
      corrective: { ...A4, printers: [PRINTERS[0]!] },
    }));
    refundBackButton(el).click();
    await el.updateComplete;
    const amount = root(el).querySelector("wt-price-input[name=amount]")!;
    await userEvent.fill(page.elementLocator(amount.shadowRoot!.querySelector("input")!), "4");
    await openRefundMethod(el);
    await vi.waitFor(() => expect(lineError(el)).not.toBe(""));
    await openSheet(el);
    expect(inSheet<HTMLElement & { value: string }>(el, "wt-combobox[name=delivery]")!.value).toBe(
      "print:office",
    );
    expect(done(el).disabled).toBe(false);
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    expect(lineError(el)).toBe("");
    expect(line(el)).toBe("Invoice correction: printed on A4 · Office");
    await press(el, api);
    expect(asked(api)[0]!.correctiveDelivery).toEqual(KEPT_OFFICE);
  });
});

describe("a press whose answer was lost", () => {
  it("sends the same way again", async () => {
    const api = answering(A4);
    api.giveBack.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { el } = await mount(api);
    await openSheet(el);
    await chooseWay(el, "print:bar");
    done(el).click();
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    await press(el, api);
    await vi.waitFor(() => expect(root(el).querySelector("[data-send-again]")).not.toBeNull());
    root(el).querySelector<HTMLElement>("[data-send-again]")!.click();
    await vi.waitFor(() => expect(api.giveBack).toHaveBeenCalledTimes(2));
    expect(asked(api)[1]!.correctiveDelivery).toEqual({ medium: "print", printerId: "bar" });
  });
});

describe("the end screen", () => {
  const filed = sentCorrective;
  /** A goodwill correction of €5.00, filed with `corrective`. */
  function correcting(corrective: SentCorrective) {
    const api = answering(A4);
    api.previewGiveBack.mockImplementation(async (_saleId, request) => ({
      ...previewFor(request),
      parts: [{ kind: "correction", amount: request.amount, way: request.way, lineIds: [] }],
      corrective: A4,
    }));
    api.giveBack.mockImplementation(async (_saleId: string, body: GiveBackWrite) => {
      const outcome = completedFor(body);
      return { ...outcome, parts: outcome.parts.map((part) => ({ ...part, corrective })) };
    });
    return api;
  }
  const outcome = (el: TillGiveBackDialog) =>
    [...root(el).querySelectorAll("[data-outcome] p")].map((node) => text(node));
  const said = (key: keyof typeof en, words: Record<string, string>, money: string, email = "") =>
    words[key]
      .replace("{customer}", "Acme SL")
      .replace("{amount}", money)
      .replace("{email}", email)
      .replace(/\s+/g, " ");
  async function ended(corrective: SentCorrective) {
    const api = correcting(corrective);
    const { el } = await mount(api);
    await press(el, api);
    await vi.waitFor(() => expect(root(el).querySelector("[data-outcome]")).not.toBeNull());
    return el;
  }

  it.each([
    ["on A4", { medium: "a4" as const, printerName: "Office" }],
    ["on the receipt printer", { medium: "receipt" as const, id: null }],
  ])("says it is printing %s, for whom and its own amount", async (_case, delivery) => {
    const el = await ended(filed(delivery));
    expect(outcome(el)).toContain("Invoice correction R/7");
    expect(outcome(el)).toContain("The invoice correction for Acme SL (−\u2060€4.50) is printing.");
  });

  it("says it is being emailed, to which address", async () => {
    const el = await ended(filed({ invoiceRecipientEmail: "ana@example.com" }));
    expect(outcome(el)).toContain(
      "The invoice correction for Acme SL (−\u2060€4.50) is being emailed to ana@example.com.",
    );
  });

  it("says it is being emailed while it is sending", async () => {
    const el = await ended(filed({ status: "sending", invoiceRecipientEmail: "ana@example.com" }));
    expect(outcome(el)).toContain(
      "The invoice correction for Acme SL (−\u2060€4.50) is being emailed to ana@example.com.",
    );
  });

  it("says it has been emailed once it was sent", async () => {
    const el = await ended(filed({ status: "sent", invoiceRecipientEmail: "ana@example.com" }));
    expect(outcome(el)).toContain(
      "The invoice correction for Acme SL (−\u2060€4.50) has been emailed to ana@example.com.",
    );
  });

  it("in Spanish, says each way in Spanish", async () => {
    setLocale("es-ES");
    const money = "−4,50 €";
    const printing = await ended(filed({ medium: "a4" }));
    expect(outcome(printing)).toContain(said("give_back.corrective_done_printing", es, money));
    cleanupWidgets();
    localStorage.clear();
    const queued = await ended(filed({ invoiceRecipientEmail: "ana@example.com" }));
    expect(outcome(queued)).toContain(
      said("give_back.corrective_done_emailing", es, money, "ana@example.com"),
    );
    cleanupWidgets();
    localStorage.clear();
    const sentEmail = await ended(
      filed({ status: "sent", invoiceRecipientEmail: "ana@example.com" }),
    );
    expect(outcome(sentEmail)).toContain(
      said("give_back.corrective_done_emailed", es, money, "ana@example.com"),
    );
  });

  it("says nothing of the way when nothing was sent, and that it is in Find a bill", async () => {
    const el = await ended(filed(null));
    expect(outcome(el).some((shown) => shown.startsWith("The invoice correction for"))).toBe(false);
    expect(outcome(el)).toContain(en["give_back.print_later_invoice"]);
  });

  it.each([["queued" as const], ["sending" as const], ["sent" as const]])(
    "does not say it is in Find a bill when its send is %s",
    async (status) => {
      const el = await ended(filed({ status, invoiceRecipientEmail: "ana@example.com" }));
      expect(outcome(el)).not.toContain(en["give_back.print_later_invoice"]);
    },
  );

  it.each([["failed" as const], ["unknown" as const]])(
    "says nothing of the way when its send %s, and that it is in Find a bill",
    async (status) => {
      const el = await ended(filed({ status, invoiceRecipientEmail: "ana@example.com" }));
      expect(outcome(el).some((shown) => shown.startsWith("The invoice correction for"))).toBe(
        false,
      );
      expect(outcome(el)).toContain(en["give_back.print_later_invoice"]);
    },
  );

  it("says nothing of an email whose address the box does not show this device", async () => {
    const el = await ended(filed({}));
    expect(outcome(el).some((shown) => shown.startsWith("The invoice correction for"))).toBe(false);
  });

  it("says it is printing, and on the receipt printer instead of A4, without contradiction", async () => {
    const el = await ended({ ...filed({ medium: "receipt" }), printedOnReceiptNotA4: true });
    expect(outcome(el)).toEqual(
      expect.arrayContaining([
        "The invoice correction for Acme SL (−\u2060€4.50) is printing.",
        en["give_back.printing_on_receipt_not_a4"],
      ]),
    );
  });

  it.each([["a4" as const], ["receipt" as const]])(
    "says it is printing while its %s print is in progress",
    async (medium) => {
      const el = await ended(filed({ medium, status: "sending" }));
      expect(outcome(el)).toContain(
        "The invoice correction for Acme SL (−\u2060€4.50) is printing.",
      );
    },
  );

  it.each([["a4" as const], ["receipt" as const]])(
    "says it has been printed, not that it is printing, once its %s print completed",
    async (medium) => {
      const el = await ended(filed({ medium, status: "sent" }));
      expect(outcome(el)).toContain(
        "The invoice correction for Acme SL (−\u2060€4.50) has been printed.",
      );
      expect(outcome(el).some((shown) => shown.includes("is printing"))).toBe(false);
      expect(outcome(el)).not.toContain(en["give_back.print_later_invoice"]);
    },
  );

  it("says it is printing on the receipt printer while that job is in progress", async () => {
    const el = await ended({
      ...filed({ medium: "receipt", status: "sending" }),
      printedOnReceiptNotA4: true,
    });
    expect(outcome(el)).toContain(en["give_back.printing_on_receipt_not_a4"]);
  });

  it("says it was printed on the receipt printer, not that it is printing, once that job completed", async () => {
    const el = await ended({
      ...filed({ medium: "receipt", status: "sent" }),
      printedOnReceiptNotA4: true,
    });
    expect(outcome(el)).toEqual(
      expect.arrayContaining([
        "The invoice correction for Acme SL (−\u2060€4.50) has been printed.",
        "The invoice correction was printed on the receipt printer, instead of A4.",
      ]),
    );
    expect(outcome(el).some((shown) => shown.includes("is printing"))).toBe(false);
  });

  it.each([["failed" as const], ["unknown" as const]])(
    "when the receipt printer's job %s, says only that it is in Find a bill",
    async (status) => {
      const el = await ended({
        ...filed({ medium: "receipt", status }),
        printedOnReceiptNotA4: true,
      });
      expect(outcome(el)).toContain(en["give_back.print_later_invoice"]);
      expect(outcome(el).some((shown) => shown.includes("receipt printer"))).toBe(false);
      expect(outcome(el).some((shown) => shown.includes("printing"))).toBe(false);
    },
  );

  it("says nothing of the receipt printer once a later print went to A4", async () => {
    const el = await ended({ ...filed({ medium: "a4" }), printedOnReceiptNotA4: true });
    expect(outcome(el)).toContain("The invoice correction for Acme SL (−\u2060€4.50) is printing.");
    expect(outcome(el).some((shown) => shown.includes("receipt printer"))).toBe(false);
  });

  it("in Spanish, says it has been printed, and on the receipt printer, in Spanish", async () => {
    setLocale("es-ES");
    const money = "−4,50 €";
    const el = await ended({
      ...filed({ medium: "receipt", status: "sent" }),
      printedOnReceiptNotA4: true,
    });
    expect(outcome(el)).toEqual(
      expect.arrayContaining([
        said("give_back.corrective_done_printed", es, money),
        said("give_back.printed_on_receipt_not_a4", es, money),
      ]),
    );
  });
});
