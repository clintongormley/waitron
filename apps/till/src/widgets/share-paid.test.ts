import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { html, nothing, render } from "lit";
import { formatMoney } from "@waitron/shared";
import { applyTokens, type WtButton, type WtShareList } from "@waitron/ui";
import { currentLocale, fill, setLocale } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import { ShareRun, type ShareTaken } from "../state/share-run.js";
import type { BillBalance } from "../api/payments-api.js";
import type { DeviceEquipment } from "../api/device-session-api.js";
import { BAR_PRINTER, equipmentItem, roleOf } from "../../test/pay-equipment-fixtures.js";
import { payPrinterOf } from "../state/pay-equipment.js";
import type { PayInvoice, PayInvoiceDelivery } from "./pay-invoice-line.js";
import { sharePaidScreen, sharePaidStyles, type SharePaid } from "./share-paid.js";
import { tokenColour } from "./test-helpers.js";
import type { TillPaidScreen } from "./paid-screen.js";

const originalLocale = currentLocale();
let host: HTMLElement;
beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
});
afterEach(() => {
  host.remove();
  setLocale(originalLocale);
});

const money = (amount: string) => formatMoney(amount, currentLocale());
const balance: BillBalance = {
  workingOrderId: "wo-4",
  revision: 0,
  status: "open",
  total: "73.30",
  received: "24.44",
  reserved: "0.00",
  outstanding: "48.86",
  tips: "0.00",
  payments: [],
};
const printers = (available: boolean | null): DeviceEquipment => ({
  roles: [
    roleOf(
      "receipt",
      available === null ? null : equipmentItem(BAR_PRINTER.id, "Bar", { available }),
      [],
    ),
  ],
});

interface Share {
  applied?: string;
  method?: "card" | "cash";
  tip?: string;
  ownReceipt?: boolean;
  taken?: ShareTaken;
  /** The device's equipment when the payment was answered. */
  equipment?: DeviceEquipment | null;
  /** The invoice line sent with the payment's own receipt. */
  invoice?: PayInvoice;
}

/** A full invoice saved on the bill, sent by `delivery`. */
const invoicedBy = (delivery: PayInvoiceDelivery): PayInvoice => ({
  name: "Acme SL",
  delivery,
  receiptAllowed: true,
});

/** Guest 1 of 3 paid as `share` describes. */
function recorded(share: Share = {}): ShareRun {
  const run = new ShareRun();
  run.sending(
    3,
    share.applied ?? "24.44",
    share.method ?? "card",
    share.tip ?? "0.00",
    share.ownReceipt ?? false,
    share.invoice ?? null,
  );
  const equipment = share.equipment === undefined ? printers(true) : share.equipment;
  run.taken(share.taken ?? {}, equipment === null ? null : payPrinterOf(equipment));
  return run;
}

function drawn(run: ShareRun, over: Partial<SharePaid> = {}): TillPaidScreen {
  const noop = () => {};
  render(
    sharePaidScreen({
      run,
      balance,
      billName: "Bill 1",
      place: "Table 4",
      slip: null,
      fullInvoice: false,
      change: null,
      result: nothing,
      notices: html``,
      payments: nothing,
      refusal: nothing,
      next: noop,
      changeCount: noop,
      close: noop,
      ...over,
    }),
    host,
  );
  return host.querySelector<TillPaidScreen>("till-paid-screen")!;
}

/** Guest 1 of 3 paid as `share` describes, drawn as Paid. */
const shown = (share: Share = {}, over: Partial<SharePaid> = {}): TillPaidScreen =>
  drawn(recorded(share), over);

/** Guest 1 of 3 paid, drawn as Paid inside a shadow root carrying the dialog's share styles. */
function styled(over: Partial<SharePaid> = {}): ShadowRoot {
  const shadow = host.attachShadow({ mode: "open" });
  applyTokens(host);
  shadow.adoptedStyleSheets = sharePaidStyles.map((style) => style.styleSheet!);
  const noop = () => {};
  render(
    sharePaidScreen({
      run: recorded(),
      balance,
      billName: "Bill 1",
      place: "Table 4",
      slip: null,
      fullInvoice: false,
      change: null,
      result: nothing,
      notices: html``,
      payments: nothing,
      refusal: nothing,
      next: noop,
      changeCount: noop,
      close: noop,
      ...over,
    }),
    shadow,
  );
  return shadow;
}

describe("sharePaidScreen", () => {
  it("counts a guest's tip in what was taken, and names it on their row", () => {
    const screen = shown({ tip: "2.44" });

    expect(screen.sentence).toBe(`${money("26.88")} by card`);
    const row = host.querySelector<WtShareList>("wt-share-list")!.shares[0]!;
    expect([row.detail, row.amount]).toEqual([`card · tip ${money("2.44")}`, money("24.44")]);
  });

  it("says the change to give from €30.00 handed over for a €24.43 share, and none for exact cash", () => {
    const cash = { applied: "24.43", method: "cash" } as const;

    const handed = shown(cash, { change: "5.57" });
    expect([handed.sentence, handed.extraLine]).toEqual([
      `${money("24.43")} in cash`,
      `Give ${money("5.57")} in change`,
    ]);
    expect(shown(cash, { change: "0.00" }).extraLine).toBeNull();
  });

  it.each([
    ["a switched-on receipt printer", printers(true), "Separate receipt sent to Bar"],
    [
      "no receipt printer",
      printers(null),
      "Separate receipt not printed: no receipt printer is assigned to this device",
    ],
    [
      "its receipt printer switched off",
      printers(false),
      "Separate receipt not printed: Bar is switched off",
    ],
  ])("says where an own receipt went on a device with %s", (_, equipment, line) => {
    expect(shown({ ownReceipt: true, equipment }).receiptLine).toBe(line);
  });

  it("says an own receipt waits for a card still at the reader, unless no receipt printer is on", () => {
    const pending = { ownReceipt: true, taken: { pending: "24.44" } };
    expect(shown(pending).receiptLine).toBe("Separate receipt prints when the card goes through");
    expect(shown({ ...pending, equipment: printers(false) }).receiptLine).toBe(
      "Separate receipt not printed: Bar is switched off",
    );
  });

  it("on a full-invoice bill, says the own invoice waits for the card, and how it went in Spanish", () => {
    const invoice = invoicedBy({ by: "email", address: "acme@example.es" });
    const pending = { ownReceipt: true, taken: { pending: "24.44" }, invoice };
    expect(shown(pending).receiptLine).toBe("Separate invoice is sent when the card goes through");
    setLocale("es");
    expect(shown({ ownReceipt: true, invoice }).receiptLine).toBe(
      fill(es["paid.own_invoice_emailed"], { address: "acme@example.es" }),
    );
    expect(
      shown({ ownReceipt: true, invoice: invoicedBy({ by: "print", printer: "Office" }) })
        .receiptLine,
    ).toBe(fill(es["paid.own_invoice_goes_to"], { printer: "Office" }));
  });

  it.each([
    [
      { by: "email", address: "acme@example.es" },
      "Separate invoice is being emailed to acme@example.es",
    ],
    [{ by: "print", printer: null, printerId: "a4-1" }, "Separate invoice goes to the A4 printer"],
    [{ by: "print", printer: "Office", printerId: "a4-1" }, "Separate invoice goes to Office"],
  ] as const)(
    "on a full-invoice bill, says where the own invoice goes without saying it went (%o)",
    (delivery, line) => {
      expect(shown({ ownReceipt: true, invoice: invoicedBy(delivery) }).receiptLine).toBe(line);
    },
  );

  it("on a full-invoice bill, says in Spanish that the own invoice goes to the A4 printer", () => {
    setLocale("es");
    const invoice = invoicedBy({ by: "print", printer: null, printerId: "a4-1" });
    expect(shown({ ownReceipt: true, invoice }).receiptLine).toBe(es["paid.own_invoice_a4"]);
  });

  const notPrinted = "Separate invoice not printed: no receipt printer is assigned to this device";
  const barOff = "Separate invoice not printed: Bar is switched off";
  const onBar = { by: "print", printer: "Bar", printerId: BAR_PRINTER.id } as const;
  it.each([
    [
      "no saved delivery, its receipt printer on",
      printers(true),
      null,
      "Separate invoice sent to Bar",
    ],
    ["no saved delivery, its receipt printer off", printers(false), null, barOff],
    ["no saved delivery, no receipt printer", printers(null), null, notPrinted],
    ["the bill's delivery on its receipt printer, switched off", printers(false), onBar, barOff],
    [
      "the bill's delivery on its receipt printer, switched on",
      printers(true),
      onBar,
      "Separate invoice sent to Bar",
    ],
  ] as const)(
    "on a full-invoice bill, says where an own invoice went with %s",
    (_, equipment, delivery, line) => {
      const invoice = invoicedBy(delivery);
      expect(shown({ ownReceipt: true, equipment, invoice }).receiptLine).toBe(line);
    },
  );

  it("on a full-invoice bill with no saved delivery, says the own invoice waits for the card, in Spanish too", () => {
    const invoice = invoicedBy(null);
    const pending = { ownReceipt: true, taken: { pending: "24.44" }, invoice };
    expect(shown(pending).receiptLine).toBe("Separate invoice is sent when the card goes through");
    setLocale("es");
    expect(shown({ ownReceipt: true, equipment: printers(false), invoice }).receiptLine).toBe(
      fill(es["paid.own_invoice_printer_off"], { printer: "Bar" }),
    );
  });

  it("names the printer the device has when the guest's card goes through", () => {
    const taken: ShareTaken = { pending: "24.44" };
    const run = recorded({ ownReceipt: true, taken });
    run.received(taken, { kind: "ready", id: "p2", name: "Kitchen" });

    expect(drawn(run).receiptLine).toBe("Separate receipt sent to Kitchen");
  });

  it("a full invoice to Acme emailed says Separate invoice is being emailed to acme@example.com", () => {
    const taken: ShareTaken = { pending: "24.44" };
    const invoice = invoicedBy({ by: "email", address: "acme@example.com" });
    const run = recorded({ ownReceipt: true, taken, invoice });
    run.received(taken, payPrinterOf(printers(true)));

    expect(drawn(run).receiptLine).toBe("Separate invoice is being emailed to acme@example.com");
  });

  it("an own receipt the run recorded with no invoice says Separate receipt sent to Bar, even on a bill now set for a full invoice", () => {
    const taken: ShareTaken = { pending: "24.44" };
    const run = recorded({ ownReceipt: true, taken });
    run.received(taken, payPrinterOf(printers(true)));

    expect(drawn(run, { fullInvoice: true }).receiptLine).toBe("Separate receipt sent to Bar");
  });

  it("says nothing of where the receipt went when the equipment was not read as the card went through", () => {
    const taken: ShareTaken = { pending: "24.44" };
    const run = recorded({ ownReceipt: true, taken });
    run.received(taken, null);

    expect(drawn(run).receiptLine).toBe("");
  });

  it("refuses above the foot's buttons with the shared form message", async () => {
    const screen = shown({}, { refusal: html`Not allowed here.` });
    await screen.updateComplete;

    const message = screen.shadowRoot!.querySelector('.form-message[role="alert"]')!;
    expect(message.closest("wt-foot-button-bar")).not.toBeNull();
    expect(message.textContent).toBe("Not allowed here.");
  });

  it("with a refusal and a slip that could not print, says both on the one refusal line, the slip last", async () => {
    const screen = shown(
      {},
      { refusal: html`Not allowed here.`, slip: { print: () => {}, state: "failed" } },
    );
    await screen.updateComplete;

    const alerts = [
      ...screen.shadowRoot!.querySelectorAll('[role="alert"]'),
      ...screen.querySelectorAll('[role="alert"]'),
    ];
    expect(alerts.map((alert) => alert.textContent!.replace(/\s+/g, " ").trim())).toEqual([
      "Not allowed here. The payment slip could not print.",
    ]);
    expect(alerts[0]!.classList.contains("form-message")).toBe(true);
  });

  it("keeps Paid's next and back to itself, and acts on each once", async () => {
    let [nexts, closes] = [0, 0];
    const screen = shown({}, { next: () => (nexts += 1), close: () => (closes += 1) });
    const heard: string[] = [];
    for (const type of ["paid-next", "paid-back"])
      host.addEventListener(type, () => heard.push(type));
    await screen.updateComplete;
    screen.shadowRoot!.querySelector<HTMLElement>("[data-pay-next]")!.click();
    screen.shadowRoot!.querySelector<HTMLElement>("[data-pay-close]")!.click();

    expect([nexts, closes, heard]).toEqual([1, 1, []]);
  });

  it("says nothing of an own receipt while the device's equipment has not been read", async () => {
    const screen = shown({ ownReceipt: true, equipment: null });
    await screen.updateComplete;

    expect(screen.receiptLine).toBe("");
    const status = screen.shadowRoot!.querySelector('[role="status"]')!;
    expect(status.querySelectorAll('[slot="breakdown"] > *')).toHaveLength(0);
  });

  it("titles a guest's card still at the reader Split equally, and says the card is at the reader", () => {
    const pending = shown(
      { taken: { pending: "24.44" } },
      { result: html`<p>We don't know yet</p>` },
    );
    expect([pending.heading, pending.label]).toEqual([
      "Split equally",
      "Guest 1: card at the reader",
    ]);

    const paid = shown();
    expect([paid.heading, paid.label]).toEqual(["Paid", "Guest 1 paid"]);
  });

  it("insets the notices above the list like the list", async () => {
    const shadow = styled({ notices: html`<p role="alert" data-capture-warning>Charged less</p>` });
    await shadow.querySelector<TillPaidScreen>("till-paid-screen")!.updateComplete;
    const notice = getComputedStyle(shadow.querySelector("[data-capture-warning]")!);
    expect([notice.marginLeft, notice.marginRight]).toEqual(["12px", "12px"]);
  });

  it("spaces the notices apart and leaves the list's inset below the last one", async () => {
    const shadow = styled({
      notices: html`<div data-first>Charged less</div>
        <div data-second>Refund still to make</div>`,
    });
    await shadow.querySelector<TillPaidScreen>("till-paid-screen")!.updateComplete;
    const space = (token: string) => {
      const probe = document.createElement("div");
      probe.style.paddingTop = `var(${token})`;
      shadow.append(probe);
      const value = parseFloat(getComputedStyle(probe).paddingTop);
      probe.remove();
      return value;
    };
    const first = shadow.querySelector("[data-first]")!.getBoundingClientRect();
    const second = shadow.querySelector("[data-second]")!.getBoundingClientRect();
    const list = shadow.querySelector("wt-share-list")!.getBoundingClientRect();

    expect([second.top - first.bottom, list.top - second.bottom]).toEqual([
      space("--wt-space-2"),
      space("--wt-space-3"),
    ]);
  });

  it("takes no room for notices when there are none", async () => {
    const shadow = styled();
    await shadow.querySelector<TillPaidScreen>("till-paid-screen")!.updateComplete;
    const notices = shadow.querySelector(".share-paid-notices")!;
    const list = shadow.querySelector("wt-share-list")!.getBoundingClientRect();

    expect([notices.getBoundingClientRect().height, list.top]).toEqual([
      0,
      notices.getBoundingClientRect().top,
    ]);
  });

  it("draws Change the number of guests in the link colour", async () => {
    const shadow = styled();
    const change = shadow.querySelector<WtButton>("[data-paid-change-count]")!;
    await change.updateComplete;
    expect(getComputedStyle(change.shadowRoot!.querySelector("button")!).color).toBe(
      tokenColour(shadow, "--wt-color-primary-text"),
    );
  });

  it("draws Change the number of guests as a text link, underlined at normal weight and a tap tall", async () => {
    const shadow = styled();
    const change = shadow.querySelector<WtButton>("[data-paid-change-count]")!;
    await change.updateComplete;
    const button = change.shadowRoot!.querySelector("button")!;
    const style = getComputedStyle(button);
    const tapMin = parseFloat(getComputedStyle(change).getPropertyValue("--wt-tap-min"));
    expect({
      variant: change.getAttribute("variant"),
      underline: style.textDecorationLine,
      weight: style.fontWeight,
      tall: button.getBoundingClientRect().height >= tapMin,
    }).toEqual({ variant: "link", underline: "underline", weight: "400", tall: true });
  });

  it.each([
    ["en", "Receipt at the end, with the bill", "Full invoice at the end, with the bill"],
    ["es", es["paid.receipt_at_end"], es["paid.invoice_at_end"]],
  ] as const)(
    "names the bill's document as it is set now for a share without its own receipt in %s",
    (locale, receipt, invoice) => {
      setLocale(locale);
      expect(shown().receiptLine).toBe(receipt);
      expect(shown({}, { fullInvoice: true }).receiptLine).toBe(invoice);
      expect(shown({ invoice: invoicedBy(null) }).receiptLine).toBe(receipt);
    },
  );
});
