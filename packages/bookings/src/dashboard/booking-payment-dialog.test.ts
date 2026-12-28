import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { chooseOption, formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { cleanupWidgets, mountWidget, paymentWays } from "./test-helpers.js";
import type { Booking, BookingApi } from "./client.js";
import type { BookingPaymentDialog, RecordBookingPaymentDetail } from "./booking-payment-dialog.js";
import "./booking-payment-dialog.js";
import { BOOKINGS_CODE_MESSAGES, BOOKINGS_STRINGS } from "./strings.js";

const ACME: Booking = {
  id: "bk-acme",
  bookingDate: "2026-12-14",
  bookingTime: "21:00:00",
  partySize: 40,
  contactName: "Acme SL",
  contactPhone: null,
  notes: null,
  tableId: "t-7",
  tableName: "Table 7",
  tabId: null,
  status: "booked",
  payments: [],
};

let locale: string;
beforeEach(() => {
  locale = currentLocale();
  setLocale("en");
});
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

/** Opens Record a payment and, unless `purpose` is null, chooses that kind of payment. */
async function open(
  purpose: "deposit" | "advance" | null = "deposit",
): Promise<{ el: BookingPaymentDialog; sent: RecordBookingPaymentDetail[] }> {
  const { el } = await mountWidget<BookingPaymentDialog>("dashboard-booking-payment-dialog", {
    api: { readPaymentDelivery: async () => paymentWays() } as unknown as BookingApi,
    booking: ACME,
    open: true,
  });
  const sent: RecordBookingPaymentDetail[] = [];
  el.addEventListener("record-booking-payment", (e) =>
    sent.push((e as CustomEvent<RecordBookingPaymentDetail>).detail),
  );
  await expect.poll(() => q(el, "wt-invoice-recipient-fields")).not.toBeNull();
  await settle(el);
  if (purpose !== null) await choosePurpose(el, purpose);
  return { el, sent };
}

async function choosePurpose(el: BookingPaymentDialog, purpose: "deposit" | "advance") {
  await chooseOption(q(el, "wt-segmented-control[name=purpose]")!, purpose);
  await settle(el);
}

async function settle(el: BookingPaymentDialog): Promise<void> {
  await el.updateComplete;
  await el.shadowRoot!.querySelector("wt-modal")!.updateComplete;
}

const q = <T extends Element = HTMLElement>(el: BookingPaymentDialog, selector: string): T | null =>
  el.shadowRoot!.querySelector<T>(selector) as T | null;

async function typeAmount(el: BookingPaymentDialog, text: string): Promise<void> {
  const field = q<HTMLElementTagNameMap["wt-price-input"]>(el, "wt-price-input[name=amount]")!;
  const input = field.shadowRoot!.querySelector("input")!;
  input.value = text;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await settle(el);
}

const swapLink = (el: BookingPaymentDialog) => q(el, "[data-test=swap-invoice-kind]")!;
const taxId = (el: BookingPaymentDialog) =>
  q<HTMLElementTagNameMap["wt-input"]>(el, "wt-input[name=taxId]");

/** Presses the link that names `kind`. */
async function choose(el: BookingPaymentDialog, kind: "ticket" | "full"): Promise<void> {
  const words = BOOKINGS_STRINGS[currentLocale() === "es" ? "es" : "en"];
  expect(swapLink(el).textContent!.trim()).toBe(
    words[kind === "full" ? "payment.full_instead" : "payment.receipt_instead"],
  );
  swapLink(el).click();
  await settle(el);
  await q<HTMLElementTagNameMap["wt-invoice-recipient-fields"]>(el, "wt-invoice-recipient-fields")!
    .updateComplete;
}

async function confirm(el: BookingPaymentDialog): Promise<void> {
  q(el, "[data-test=record-payment]")!.click();
  await settle(el);
}

async function bottomMessage(el: BookingPaymentDialog): Promise<string | null> {
  const message = await formMessageOf(q(el, "wt-form-actions")!);
  // A locale's amount keeps its sign with a no-break space.
  return message?.textContent?.replace(/\s+/g, " ").trim() ?? null;
}

describe("Record a payment", () => {
  it("names the booking under its heading and opens on today's date, as a receipt, with no kind of payment chosen and Record payment greyed", async () => {
    const { el } = await open(null);
    const modal = q<HTMLElementTagNameMap["wt-modal"]>(el, "wt-modal")!;
    expect(modal.heading).toBe("Record a payment");
    expect(modal.description).toBe("Acme SL · 14 Dec 2026 · 40 guests");
    const received = q<HTMLElementTagNameMap["wt-input"]>(el, "wt-input[name=received-on]")!;
    expect(received.type).toBe("date");
    expect(received.value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(q(el, "wt-segmented-control[name=invoice-kind]")).toBeNull();
    expect(swapLink(el).textContent!.trim()).toBe("Full invoice instead");
    expect(taxId(el)).toBeNull();
    expect(
      q<HTMLElementTagNameMap["wt-segmented-control"]>(
        el,
        "wt-segmented-control[name=delivery]",
      )!.options.map(({ label }) => label),
    ).toEqual(["Print receipt", "Email receipt"]);
    const purpose = q<HTMLElementTagNameMap["wt-segmented-control"]>(
      el,
      "wt-segmented-control[name=purpose]",
    )!;
    expect(purpose.value).toBe("");
    expect(purpose.label).toBe("Kind of payment");
    expect(purpose.hideLabel).toBe(false);
    expect(purpose.required).toBe(true);
    expect(purpose.shadowRoot!.querySelector(".label")!.textContent!.replace(/\s+/g, "")).toBe(
      "Kindofpayment*",
    );
    expect(purpose.options.map(({ value, label }) => [value, label])).toEqual([
      ["deposit", "Deposit"],
      ["advance", "Advance payment"],
    ]);
    // The kind of payment comes first, above Amount.
    const fields = [...el.shadowRoot!.querySelectorAll("wt-modal > *")].map(
      (f) => f.getAttribute("name") ?? f.localName,
    );
    expect(fields.slice(0, 2)).toEqual(["purpose", "amount"]);
    expect(q<HTMLElementTagNameMap["wt-button"]>(el, "[data-test=record-payment]")!.disabled).toBe(
      true,
    );
  });

  it("fits its content, and with the company fields stays inside the window and scrolls", async () => {
    await page.viewport(1280, 800);
    const { el } = await open();
    const dialog = () =>
      q(el, "wt-modal")!.shadowRoot!.querySelector<HTMLElement>("[part=dialog]")!;
    const actions = q(el, "wt-form-actions")!;
    // Receipt: the foot follows the link, with no empty band between them.
    const gap = actions.getBoundingClientRect().top - swapLink(el).getBoundingClientRect().bottom;
    expect(gap).toBeLessThan(120);
    const receiptHeight = dialog().getBoundingClientRect().height;
    const note = q(el, "[name=note]")!;
    const bounds = note.getBoundingClientRect();
    expect(bounds.top - note.previousElementSibling!.getBoundingClientRect().bottom).toBe(8);
    expect(receiptHeight - bounds.height - 8).toBeLessThan(620);
    const body = q(el, "wt-modal")!.shadowRoot!.querySelector<HTMLElement>("[part=body]")!;
    expect(body.scrollHeight).toBe(body.clientHeight);

    await choose(el, "full");
    const box = dialog().getBoundingClientRect();
    expect(box.bottom).toBeLessThanOrEqual(window.innerHeight);
    expect(box.height).toBeGreaterThan(receiptHeight);
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
  });

  it("refuses Record payment beside the choice while no kind of payment is chosen, then sends the one chosen", async () => {
    const { el, sent } = await open(null);
    await typeAmount(el, "40.00");
    const purpose = q<HTMLElementTagNameMap["wt-segmented-control"]>(
      el,
      "wt-segmented-control[name=purpose]",
    )!;
    expect(purpose.error).toBe("");
    await confirm(el);
    expect(sent).toEqual([]);
    await purpose.updateComplete;
    expect(purpose.invalid).toBe(true);
    expect(purpose.error).toBe("");
    expect(purpose.shadowRoot!.querySelector("[data-error]")).toBeNull();
    const record = q<HTMLElementTagNameMap["wt-button"]>(el, "[data-test=record-payment]")!;
    expect(record.disabled).toBe(true);
    expect(record.variant).toBe("primary");

    await choosePurpose(el, "advance");
    expect(purpose.error).toBe("");
    expect(record.disabled).toBe(false);
    expect(record.variant).toBe("primary");
    await confirm(el);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body.purpose).toBe("advance");
  });

  it("sends Deposit when the person chose it", async () => {
    const { el, sent } = await open("deposit");
    await typeAmount(el, "40.00");
    await confirm(el);
    expect(sent.map(({ body }) => body.purpose)).toEqual(["deposit"]);
  });

  it.each(["es", "gl-ES", "ca-ES", "ca-ES-valencia"] as const)(
    "names the kinds of payment in %s",
    async (language) => {
      const words = { ...BOOKINGS_STRINGS["ca-ES"], ...BOOKINGS_STRINGS[language] };
      const [deposit, advance, label] = [
        words["payment.purpose_deposit"],
        words["payment.purpose_advance"],
        words["payment.purpose"],
      ];
      expect(new Set([deposit, advance, label]).size).toBe(3);
      expect(deposit).not.toBe(BOOKINGS_STRINGS.en["payment.purpose_deposit"]);
      setLocale(language);
      const { el } = await open(null);
      const purpose = q<HTMLElementTagNameMap["wt-segmented-control"]>(
        el,
        "wt-segmented-control[name=purpose]",
      )!;
      expect(purpose.label).toBe(label);
      expect(purpose.options.map((o) => o.label)).toEqual([deposit, advance]);
    },
  );

  it("shows the company fields only for a full invoice, and requires them there", async () => {
    const { el, sent } = await open();
    await typeAmount(el, "1000.00");
    expect(taxId(el)).toBeNull();

    await choose(el, "full");
    expect(taxId(el)).not.toBeNull();
    await confirm(el);
    expect(sent).toEqual([]);
    expect(taxId(el)!.error).not.toBe("");
    expect(await bottomMessage(el)).toMatch(/fields are not valid\.$/);

    await choose(el, "ticket");
    expect(taxId(el)).toBeNull();
    await confirm(el);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body.invoice).toEqual({ kind: "ticket" });
  });

  it("sends a full invoice with the company the person entered", async () => {
    const { el, sent } = await open();
    await typeAmount(el, "1000.00");
    await choose(el, "full");
    const fill = async (name: string, value: string) => {
      const field = el.shadowRoot!.querySelector(`[name=${name}]`)!;
      field.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );
      await settle(el);
    };
    await fill("taxId", "B12345674");
    await fill("legalName", "Acme SL");
    await fill("address", "Calle Mayor 12");
    await fill("postalCode", "46001");
    await fill("locality", "Valencia");
    await fill("province", "Valencia");
    await confirm(el);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.bookingId).toBe("bk-acme");
    expect(sent[0]!.body.amount).toBe("1000.00");
    expect(sent[0]!.body.invoice).toMatchObject({
      kind: "full",
      recipient: { taxId: "B12345674", legalName: "Acme SL", countryCode: "ES" },
    });
  });

  it("sends an amount typed 1000,00 in Spanish as 1000.00", async () => {
    setLocale("es");
    const { el, sent } = await open();
    await typeAmount(el, "1000,00");
    await confirm(el);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body.amount).toBe("1000.00");
  });

  it("refuses an amount it cannot send, or none, beside the Amount field", async () => {
    const { el, sent } = await open();
    await typeAmount(el, "0");
    q(el, "wt-price-input[name=amount]")!.dispatchEvent(new FocusEvent("focusout"));
    await settle(el);
    const amount = q<HTMLElementTagNameMap["wt-price-input"]>(el, "wt-price-input[name=amount]")!;
    expect(amount.error).toBe("Enter an amount over zero, such as 1000.00.");
    const record = q<HTMLElementTagNameMap["wt-button"]>(el, "[data-test=record-payment]")!;
    expect([record.variant, record.disabled]).toEqual(["primary", true]);

    await typeAmount(el, "");
    await confirm(el);
    expect([amount.invalid, amount.error]).toEqual([true, ""]);
    expect([record.variant, record.disabled]).toEqual(["primary", true]);
    expect(sent).toEqual([]);
  });

  it("shows a refusal as one bottom message and leaves Record payment enabled", async () => {
    const { el } = await open();
    await typeAmount(el, "1000.00");
    await confirm(el);
    el.refusal = { code: "server.internal" };
    await settle(el);
    expect(await bottomMessage(el)).toBe("Request unsuccessful, please try again.");
    expect(el.shadowRoot!.querySelectorAll("[role=alert], .error").length).toBe(0);
    expect(q<HTMLElementTagNameMap["wt-button"]>(el, "[data-test=record-payment]")!.disabled).toBe(
      false,
    );
  });

  it.each([
    ["en", "This payment is over the €3,000.00 limit for a receipt."],
    ["es", BOOKINGS_STRINGS.es["payment.over_limit"].replace("{limit}", "3000,00 €")],
  ])("names the limit when a receipt is over it (%s)", async (language, expected) => {
    setLocale(language);
    const { el } = await open();
    await typeAmount(el, "3500.00");
    await confirm(el);
    el.refusal = {
      code: "sale.total_exceeds_simplified_limit",
      params: { total: "3500.00", limit: "3000.00" },
    };
    await settle(el);
    expect(await bottomMessage(el)).toBe(expected);
  });

  it.each([
    ["en", "This payment was already recorded with other details."],
    ["es", BOOKINGS_STRINGS.es["payment.already_recorded"]],
  ])(
    "says the payment exists when a retry is refused as already recorded (%s)",
    async (language, expected) => {
      setLocale(language);
      const { el } = await open();
      await typeAmount(el, "1000.00");
      await confirm(el);
      el.refusal = { code: "submission.id_reused", params: { submissionId: "s-1" } };
      await settle(el);
      expect(await bottomMessage(el)).toBe(expected);
    },
  );

  it("drops the limit refusal once the person chooses a full invoice", async () => {
    const { el } = await open();
    await typeAmount(el, "3500.00");
    await confirm(el);
    el.refusal = {
      code: "sale.total_exceeds_simplified_limit",
      params: { total: "3500.00", limit: "3000.00" },
    };
    await settle(el);
    await choose(el, "full");
    expect(await bottomMessage(el)).toBeNull();
  });

  it.each([
    ["en", "The customer's invoice details are invalid."],
    ["es", BOOKINGS_CODE_MESSAGES["invoice.recipient_invalid"]?.es],
  ])(
    "puts a refused company name beside its field, gone once it is edited (%s)",
    async (language, words) => {
      expect(words).toBeTruthy();
      setLocale(language);
      const { el } = await open();
      await typeAmount(el, "1000.00");
      await choose(el, "full");
      el.refusal = { code: "invoice.recipient_invalid", params: { field: "legalName" } };
      await settle(el);
      const name = () => q<HTMLElementTagNameMap["wt-input"]>(el, "wt-input[name=legalName]")!;
      expect(name().error).toBe(words);
      expect(await bottomMessage(el)).toBeNull();

      name().dispatchEvent(
        new CustomEvent("wt-change", {
          detail: { value: "Acme SL" },
          bubbles: true,
          composed: true,
        }),
      );
      await settle(el);
      expect(name().error).toBe("");
    },
  );

  it.each([
    [
      "en",
      "The business's registered address is missing, so a full invoice cannot be issued or corrected.",
    ],
    ["es", BOOKINGS_CODE_MESSAGES["fiscal.taxpayer_domicile_missing"]?.es],
  ])("says when the business's registered address is missing (%s)", async (language, words) => {
    expect(words).toBeTruthy();
    setLocale(language);
    const { el } = await open();
    await typeAmount(el, "1000.00");
    await choose(el, "full");
    el.refusal = { code: "fiscal.taxpayer_domicile_missing" };
    await settle(el);
    expect(await bottomMessage(el)).toBe(words);
  });

  it("puts a refused date beside Received on", async () => {
    const { el } = await open();
    await typeAmount(el, "1000.00");
    await confirm(el);
    el.refusal = { code: "management.request_invalid", params: { field: "receivedOn" } };
    await settle(el);
    const received = q<HTMLElementTagNameMap["wt-input"]>(el, "wt-input[name=received-on]")!;
    expect(received.error).toBe("The date is after today.");
    expect(await bottomMessage(el)).toBeNull();
  });
});

describe("Record a payment: its own fields and keys", () => {
  const receivedOn = (el: BookingPaymentDialog) =>
    q<HTMLElementTagNameMap["wt-input"]>(el, "wt-input[name=received-on]")!;
  const amountField = (el: BookingPaymentDialog) =>
    q<HTMLElementTagNameMap["wt-price-input"]>(el, "wt-price-input[name=amount]")!;

  async function setReceivedOn(el: BookingPaymentDialog, value: string): Promise<void> {
    receivedOn(el).dispatchEvent(
      new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
    );
    await settle(el);
  }

  it("names a party of one as one guest", async () => {
    const { el } = await mountWidget<BookingPaymentDialog>("dashboard-booking-payment-dialog", {
      booking: { ...ACME, partySize: 1 },
      open: true,
    });
    await settle(el);
    expect(q<HTMLElementTagNameMap["wt-modal"]>(el, "wt-modal")!.description).toBe(
      "Acme SL · 14 Dec 2026 · 1 guest",
    );
  });

  it("sends the day the person chose as the day the money arrived", async () => {
    const { el, sent } = await open();
    await typeAmount(el, "1000.00");
    await setReceivedOn(el, "2026-12-01");
    await confirm(el);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body.receivedOn).toBe("2026-12-01");
  });

  it("explains a partly entered payment date and sends nothing", async () => {
    const { el, sent } = await open();
    await typeAmount(el, "1000.00");
    const root = receivedOn(el).shadowRoot!;
    const input = root.querySelector("input")!;
    await userEvent.clear(input);
    await userEvent.type(input, "12");
    await confirm(el);
    expect(input.validity.badInput).toBe(true);
    expect(root.querySelector("[data-error]")?.textContent).toBe("Enter a valid date.");
    expect(sent).toEqual([]);
  });

  it("asks for the day the money arrived when it is cleared, and sends nothing", async () => {
    const { el, sent } = await open();
    await typeAmount(el, "1000.00");
    await setReceivedOn(el, "");
    await confirm(el);
    expect(sent).toEqual([]);
    const root = receivedOn(el).shadowRoot!;
    expect(root.querySelector("input")!.getAttribute("aria-invalid")).toBe("true");
    expect(root.querySelector("[data-error]")).toBeNull();
    const record = q<HTMLElementTagNameMap["wt-button"]>(el, "[data-test=record-payment]")!;
    expect([record.variant, record.disabled]).toEqual(["primary", true]);
  });

  it("puts a refused amount beside Amount, gone once the amount is edited", async () => {
    const { el } = await open();
    await typeAmount(el, "1000.00");
    await confirm(el);
    el.refusal = { code: "management.request_invalid", params: { field: "amount" } };
    await settle(el);
    expect(amountField(el).error).toBe("Enter an amount over zero, such as 1000.00.");
    expect(await bottomMessage(el)).toBeNull();

    await typeAmount(el, "1200.00");
    expect(amountField(el).error).toBe("");
  });

  it("keeps a refused date beside Received on while only the amount is edited", async () => {
    const { el } = await open();
    await typeAmount(el, "1000.00");
    await confirm(el);
    el.refusal = { code: "management.request_invalid", params: { field: "receivedOn" } };
    await settle(el);
    await typeAmount(el, "1200.00");
    expect(receivedOn(el).error).toBe("The date is after today.");
  });

  it("shows a refused request naming none of its own fields as the bottom message", async () => {
    const { el } = await open();
    await typeAmount(el, "1000.00");
    await confirm(el);
    el.refusal = { code: "management.request_invalid", params: { field: "invoice" } };
    await settle(el);
    expect(amountField(el).error).toBe("");
    expect(receivedOn(el).error).toBe("");
    expect(await bottomMessage(el)).toBe("Request unsuccessful, please try again.");
  });

  it("shows refused invoice details naming no field as the bottom message", async () => {
    const { el } = await open();
    await typeAmount(el, "1000.00");
    await choose(el, "full");
    el.refusal = { code: "invoice.recipient_invalid" };
    await settle(el);
    expect(await bottomMessage(el)).toBe("The customer's invoice details are invalid.");
  });

  it("records the payment when the person presses Enter in the amount", async () => {
    const { el, sent } = await open();
    await typeAmount(el, "1000.00");
    amountField(el).shadowRoot!.querySelector("input")!.focus();
    await userEvent.keyboard("{Enter}");
    await settle(el);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body.amount).toBe("1000.00");
  });

  it("records a full invoice when the person presses Enter in a company field", async () => {
    const { el, sent } = await open();
    await typeAmount(el, "1000.00");
    await choose(el, "full");
    const fill = async (name: string, value: string) => {
      el.shadowRoot!.querySelector(`[name=${name}]`)!.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );
      await settle(el);
    };
    await fill("taxId", "B12345674");
    await fill("legalName", "Acme SL");
    await fill("address", "Calle Mayor 12");
    await fill("postalCode", "46001");
    await fill("locality", "Valencia");
    await fill("province", "Valencia");
    q(el, "wt-input[name=legalName]")!.shadowRoot!.querySelector("input")!.focus();
    await userEvent.keyboard("{Enter}");
    await settle(el);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body.invoice).toMatchObject({
      kind: "full",
      recipient: { taxId: "B12345674" },
    });
  });

  it("does not report a recording as done once the dialog it was taken from has closed", async () => {
    const { el, sent } = await open();
    await typeAmount(el, "1000.00");
    await confirm(el);
    expect(sent).toHaveLength(1);
    const completion = el.writeCompletion();
    el.open = false;
    await settle(el);
    expect(completion.isCurrent()).toBe(false);
    expect(completion.succeeded()).toBe(false);
  });
});
