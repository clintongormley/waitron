import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { chooseOption, formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { cleanupWidgets, mountWidget, paymentWays } from "./test-helpers.js";
import type { Booking, BookingApi, BookingPaymentInput, PaymentDeliveryWays } from "./client.js";
import type { BookingPaymentDialog, RecordBookingPaymentDetail } from "./booking-payment-dialog.js";
import type { BookingsScreen } from "./bookings-screen.js";
import "./booking-payment-dialog.js";
import "./bookings-screen.js";
import { BOOKINGS_STRINGS, type BookingsKey } from "./strings.js";

const ANA: Booking = {
  id: "bk-ana",
  bookingDate: "2026-12-14",
  bookingTime: "21:00:00",
  partySize: 4,
  contactName: "Ana Lopez",
  contactPhone: null,
  notes: null,
  tableId: null,
  tableName: null,
  tabId: null,
  status: "booked",
  payments: [],
};

const BAR = { id: "bar", name: "Bar", paper: "80mm", switchedOff: false } as const;
const TERRACE = { id: "terrace", name: "Terrace", paper: "58mm", switchedOff: false } as const;
const OFFICE = { id: "office", name: "Office", paper: "a4", switchedOff: false } as const;

const NO_WAY = paymentWays({
  receipt: { printers: [], startsOn: null },
  invoice: { printers: [], startsOn: null },
  emailAvailable: false,
});
const EMAIL_ONLY = { ...NO_WAY, emailAvailable: true };
/** Two receipt printers and an A4 one, with none of them the venue's own. */
const NONE_CHOSEN = paymentWays({
  receipt: { printers: [BAR, TERRACE], startsOn: null },
  invoice: { printers: [BAR, OFFICE, TERRACE], startsOn: null },
});

let locale: string;
beforeEach(async () => {
  await page.viewport(1280, 900);
  locale = currentLocale();
  setLocale("en");
});
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

type Dialog = BookingPaymentDialog;
type Tag = keyof HTMLElementTagNameMap;
const find = <T extends Tag>(el: Dialog, tag: T, rest = "") =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap[T]>(`${tag}${rest}`);
const fields = (el: Dialog) => find(el, "wt-invoice-recipient-fields");
const bar = (el: Dialog) => find(el, "wt-segmented-control", "[name=delivery]");
const printer = (el: Dialog) => find(el, "wt-combobox", "[name=printer]");
const address = (el: Dialog) => find(el, "wt-input", "[name=email]");
const swap = (el: Dialog) => find(el, "wt-button", "[data-test=swap-invoice-kind]");
const record = (el: Dialog) => find(el, "wt-button", "[data-test=record-payment]")!;
const noWay = (el: Dialog) => el.shadowRoot!.querySelector("[data-test=no-way]");
const failedRead = (el: Dialog) => el.shadowRoot!.querySelector("[data-first-read-failed]");
/** The address field as drawn: its value, its error, and whether it is marked invalid. */
const addressMarks = (el: Dialog) => {
  const field = address(el)!;
  return [
    field.value,
    field.error,
    field.shadowRoot!.querySelector("input")!.getAttribute("aria-invalid") === "true",
  ];
};
const words = (el: Element | null) => el?.textContent?.trim() ?? null;

async function settle(el: Dialog): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    await fields(el)?.updateComplete;
  }
}

async function change(el: Dialog, name: string, value: string): Promise<void> {
  el.shadowRoot!.querySelector(`[name=${name}]`)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await settle(el);
}

async function press(el: Dialog, button: HTMLElement): Promise<void> {
  button.click();
  await settle(el);
}

async function fillCompany(el: Dialog): Promise<void> {
  for (const [name, value] of [
    ["taxId", "B12345674"],
    ["legalName", "Acme SL"],
    ["address", "Calle Mayor 12"],
    ["postalCode", "46001"],
    ["locality", "Valencia"],
    ["province", "Valencia"],
  ] as const)
    await change(el, name, value);
}

async function foot(el: Dialog): Promise<string | null> {
  return words(await formMessageOf(find(el, "wt-form-actions")!));
}

/** Opens Record a payment with an amount and a kind of payment, so only the receipt is left. */
async function open(
  ways: PaymentDeliveryWays | (() => Promise<PaymentDeliveryWays>),
  amount = "40.00",
) {
  const readPaymentDelivery = vi.fn(typeof ways === "function" ? ways : async () => ways);
  const { el, host } = await mountWidget<Dialog>("dashboard-booking-payment-dialog", {
    api: { readPaymentDelivery } as unknown as BookingApi,
    booking: ANA,
    open: true,
  });
  const sent: BookingPaymentInput[] = [];
  el.addEventListener("record-booking-payment", (event) =>
    sent.push((event as CustomEvent<RecordBookingPaymentDetail>).detail.body),
  );
  await settle(el);
  if (amount !== "") {
    await chooseOption(find(el, "wt-segmented-control", "[name=purpose]")!, "deposit");
    await change(el, "amount", amount);
  }
  return { el, host, sent, readPaymentDelivery };
}

describe("Record a payment: how the receipt goes", () => {
  it("requires a place even with one drawer and clears a lost drawer before retry", async () => {
    const { el, sent } = await open(
      vi
        .fn()
        .mockResolvedValueOnce(paymentWays({ drawers: [BAR] }))
        .mockResolvedValue(paymentWays()),
    );
    const place = find(el, "wt-segmented-control", "[name=place]")!;
    expect(place?.label).toBe("Where the money went");
    expect(place.options.map((o) => o.label)).toEqual(["Cash", "Outside Waitron"]);
    await press(el, record(el));
    expect(sent).toHaveLength(0);
    expect(place.invalid).toBe(true);
    expect(place.error).toBe("");
    expect(el.shadowRoot!.activeElement).toBe(place);
    expect(record(el).disabled).toBe(true);
    await chooseOption(place, "cash");
    await settle(el);
    const drawer = find(el, "wt-combobox", "[name=drawer]")!;
    expect(drawer.label).toBe("Cash to");
    expect(drawer.options.map((o) => o.label)).toEqual(["Bar drawer"]);
    expect(drawer.value).toBe("bar");
    await press(el, record(el));
    expect(sent[0]?.place).toBe("bar");
    el.refusal = { code: "drawer.assignment_changed" };
    await settle(el);
    expect(find(el, "wt-combobox", "[name=drawer]")).toBeNull();
    expect(find(el, "wt-segmented-control", "[name=place]")).toBeNull();
    expect(await foot(el)).toBe("That drawer is unavailable.");
    await change(el, "note", "  Transfer 34  ");
    await press(el, record(el));
    expect(sent[1]).toEqual({ ...sent[0], place: "outside_waitron", note: "Transfer 34" });
  });

  it("keeps both answers while switching and only sends the chosen one", async () => {
    const { el, sent } = await open(paymentWays({ drawers: [BAR, TERRACE] }));
    const place = find(el, "wt-segmented-control", "[name=place]")!;
    expect(place).not.toBeNull();
    await change(el, "place", "cash");
    await press(el, record(el));
    expect(find(el, "wt-combobox", "[name=drawer]")?.invalid).toBe(true);
    expect(el.shadowRoot!.activeElement?.getAttribute("name")).toBe("drawer");
    await change(el, "drawer", "terrace");
    await change(el, "place", "outside_waitron");
    const note = () => find(el, "wt-input", "[name=note]");
    expect(note()?.shadowRoot!.querySelector("input")!.maxLength).toBe(200);
    await change(el, "note", "Transfer 34");
    await change(el, "place", "cash");
    expect(note()).toBeNull();
    await press(el, record(el));
    expect(sent[0]?.place).toBe("terrace");
    expect(sent[0]).not.toHaveProperty("note");
    await change(el, "place", "outside_waitron");
    expect(note()?.value).toBe("Transfer 34");
    await change(el, "note", "   ");
    await press(el, record(el));
    expect(sent[1]).toEqual({ ...sent[0], place: "outside_waitron" });
  });

  it("clears a drawer that disappeared while reloading receipt printers", async () => {
    const { el } = await open(
      vi
        .fn()
        .mockResolvedValueOnce(paymentWays({ drawers: [BAR] }))
        .mockResolvedValue(paymentWays({ drawers: [TERRACE] })),
    );
    await change(el, "place", "cash");
    await change(el, "drawer", "bar");
    await press(el, record(el));
    el.refusal = { code: "invoice_delivery.printer_invalid" };
    await settle(el);
    expect(find(el, "wt-combobox", "[name=drawer]")?.error).toBe("That drawer is unavailable.");
  });

  it("does not offer a refused drawer when reloading the list fails", async () => {
    const { el } = await open(
      vi
        .fn()
        .mockResolvedValueOnce(paymentWays({ drawers: [BAR, TERRACE] }))
        .mockRejectedValue({ code: "server.internal" }),
    );
    await change(el, "place", "cash");
    await change(el, "drawer", "bar");
    await press(el, record(el));
    el.refusal = { code: "drawer.assignment_changed" };
    await settle(el);
    expect(failedRead(el)).not.toBeNull();
    expect(find(el, "wt-combobox", "[name=drawer]")!.options.map((o) => o.value)).toEqual([
      "terrace",
    ]);
  });

  it("offers the receipt printers with their paper, starting on the venue's own", async () => {
    const { el, sent, readPaymentDelivery } = await open(
      paymentWays({ receipt: { printers: [BAR, TERRACE], startsOn: "terrace" } }),
    );
    expect(readPaymentDelivery).toHaveBeenCalledExactlyOnceWith("bk-ana");
    const label = el.shadowRoot!.querySelector(".refund-place")!;
    const muted = document.createElement("span");
    muted.style.color = "var(--wt-color-text-muted)";
    label.after(muted);
    expect(getComputedStyle(label).color).toBe(getComputedStyle(muted).color);
    expect(printer(el)!.label).toBe("Receipt printer");
    expect(printer(el)!.options).toEqual([
      { value: "bar", label: "Bar", trailing: "80 mm" },
      { value: "terrace", label: "Terrace", trailing: "58 mm" },
    ]);
    expect(printer(el)!.value).toBe("terrace");
    await press(el, record(el));
    expect(sent).toHaveLength(1);
    expect(sent[0]?.place).toBe("outside_waitron");
    expect(sent[0]).toMatchObject({
      invoice: { kind: "ticket" },
      delivery: { medium: "print", printerId: "terrace" },
    });
  });

  it("marks the venue's own printer when it is switched off, and still prints on it", async () => {
    const { el, sent } = await open(
      paymentWays({
        receipt: { printers: [{ ...BAR, switchedOff: true }, TERRACE], startsOn: "bar" },
      }),
    );
    expect(printer(el)!.options[0]!.trailing).toBe("80 mm · switched off");
    await press(el, record(el));
    expect(sent[0]!.delivery).toEqual({ medium: "print", printerId: "bar" });
  });

  it("draws one printer already filled in, with no bar when email does not work", async () => {
    const { el, sent } = await open(
      paymentWays({ receipt: { printers: [BAR], startsOn: "bar" }, emailAvailable: false }),
    );
    expect(bar(el)).toBeNull();
    expect(printer(el)!.value).toBe("bar");
    await press(el, record(el));
    expect(sent).toHaveLength(1);
  });

  it("refuses a press with no printer chosen: the sentence under the list, and a pale teal button", async () => {
    const { el, sent } = await open(NONE_CHOSEN);
    expect(printer(el)!.value).toBe("");
    expect(printer(el)!.error).toBe("");
    expect([record(el).variant, record(el).disabled]).toEqual(["primary", false]);
    await press(el, record(el));
    expect(sent).toEqual([]);
    expect(printer(el)!.error).toBe("No printer is selected.");
    expect([record(el).variant, record(el).disabled]).toEqual(["primary", true]);
    expect(await foot(el)).toBeNull();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.activeElement?.getAttribute("name")).toBe("printer"),
    );

    await change(el, "printer", "bar");
    expect(printer(el)!.error).toBe("");
    expect(record(el).disabled).toBe(false);
    await press(el, record(el));
    expect(sent.map(({ delivery }) => delivery)).toEqual([{ medium: "print", printerId: "bar" }]);
  });

  it("marks a missing kind of payment and a missing printer at the same press", async () => {
    const { el, sent } = await open(NONE_CHOSEN, "");
    await change(el, "amount", "40.00");
    await press(el, record(el));
    expect(sent).toEqual([]);
    expect(find(el, "wt-segmented-control", "[name=purpose]")!.invalid).toBe(true);
    expect(printer(el)!.error).toBe("No printer is selected.");
    await vi.waitFor(() =>
      expect(el.shadowRoot!.activeElement?.getAttribute("name")).toBe("purpose"),
    );
  });

  it("emails the receipt to the address typed, once it is an address", async () => {
    const { el, sent } = await open(NONE_CHOSEN);
    await change(el, "delivery", "email");
    expect(printer(el)).toBeNull();
    expect(address(el)!.label).toBe("Email for the receipt");
    await press(el, record(el));
    expect(sent).toEqual([]);
    expect(address(el)!.error).toBe("Enter an email address such as name@example.com.");
    await change(el, "email", "ana@example.com");
    await press(el, record(el));
    expect(sent.map(({ delivery }) => delivery)).toEqual([
      { medium: "email", recipient: "ana@example.com" },
    ]);
  });

  it("asks only for the address when there is no printer", async () => {
    const { el, sent } = await open(EMAIL_ONLY);
    expect(bar(el)).toBeNull();
    expect(printer(el)).toBeNull();
    expect(words(swap(el))).toBe("Full invoice instead");
    await change(el, "email", "ana@example.com");
    await press(el, record(el));
    expect(sent[0]!.delivery).toEqual({ medium: "email", recipient: "ana@example.com" });
  });

  it.each([
    ["en", "The receipt cannot be printed or emailed."],
    ["es", "El ticket no se puede imprimir ni enviar por correo."],
  ])("records with no choice when there is neither way (%s)", async (language, sentence) => {
    setLocale(language);
    const { el, sent } = await open(NO_WAY, language === "es" ? "40,00" : "40.00");
    expect([bar(el), printer(el), address(el), swap(el)]).toEqual([null, null, null, null]);
    expect(words(noWay(el))).toBe(sentence);
    expect(record(el).disabled).toBe(false);
    await press(el, record(el));
    expect(sent).toHaveLength(1);
    expect(sent[0]!.delivery).toBeNull();
  });

  it("still offers a full invoice when only an A4 printer works", async () => {
    const { el } = await open(
      paymentWays({
        ...NO_WAY,
        invoice: { printers: [OFFICE], startsOn: "office" },
      }),
    );
    expect(words(noWay(el))).toBe("The receipt cannot be printed or emailed.");
    await press(el, swap(el)!);
    expect(noWay(el)).toBeNull();
    expect(printer(el)!.value).toBe("office");
  });

  it("waits for the printers behind a grey shape, and Record payment waits with it", async () => {
    let answer!: (ways: PaymentDeliveryWays) => void;
    const { el, sent } = await open(() => new Promise((resolve) => (answer = resolve)));
    expect(record(el).disabled).toBe(true);
    await press(el, record(el));
    expect(sent).toEqual([]);
    expect(swap(el)).toBeNull();
    await expect.poll(() => el.shadowRoot!.querySelector("wt-placeholder")).not.toBeNull();
    answer(NONE_CHOSEN);
    await settle(el);
    expect(el.shadowRoot!.querySelector("wt-placeholder")).toBeNull();
    expect(printer(el)).not.toBeNull();
    expect(record(el).disabled).toBe(false);
  });

  it("keeps 8 px between the grey shape and the slow notice", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    onTestFinished(() => void vi.useRealTimers());
    const { el } = await open(() => new Promise(() => {}));
    const gap = () =>
      find(el, "wt-input", "[name=received-on]")!.getBoundingClientRect().top -
      find(el, "wt-price-input")!.getBoundingClientRect().bottom;
    const before = gap();
    await vi.advanceTimersByTimeAsync(5_000);
    vi.useRealTimers();
    await settle(el);
    const notice = el.shadowRoot!.querySelector(".first-read-notice[data-stage=waiting]")!;
    expect(el.shadowRoot!.querySelectorAll("wt-placeholder")).toHaveLength(2);
    expect(gap()).toBeCloseTo(before, 0);
    const shape = el.shadowRoot!.querySelector("[data-test=delivery-loading] wt-placeholder")!;
    expect(
      Math.round(notice.getBoundingClientRect().top - shape.getBoundingClientRect().bottom),
    ).toBe(8);
  });

  it("offers Try again when the printers could not be read, keeping what was typed", async () => {
    const read = vi
      .fn<() => Promise<PaymentDeliveryWays>>()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockResolvedValue(NONE_CHOSEN);
    await page.viewport(1280, 800);
    const { el } = await open(read);
    const amount = find(el, "wt-price-input")!.shadowRoot!.querySelector<HTMLElement>(
      ".amount-box",
    )!;
    expect((failedRead(el) as HTMLElement).offsetWidth).toBe(amount.offsetWidth);
    expect(failedRead(el)!.querySelector("[role=alert]")!.textContent!.trim()).toBe(
      "The drawers and printers could not be loaded.",
    );
    expect(record(el).disabled).toBe(true);
    failedRead(el)!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await settle(el);
    expect(failedRead(el)).toBeNull();
    expect(printer(el)).not.toBeNull();
    expect(find(el, "wt-price-input")!.value).toBe("40.00");
    expect(record(el).disabled).toBe(false);
  });

  it("reads the printers again at each opening, and ignores an answer to an earlier one", async () => {
    const answers: ((ways: PaymentDeliveryWays) => void)[] = [];
    const { el } = await open(() => new Promise((resolve) => answers.push(resolve)));
    el.open = false;
    await settle(el);
    el.open = true;
    await settle(el);
    expect(answers).toHaveLength(2);
    answers[1]!(NONE_CHOSEN);
    await settle(el);
    answers[0]!(NO_WAY);
    await settle(el);
    expect(printer(el)).not.toBeNull();
  });
});

describe("Record a payment: a full invoice", () => {
  it("opens the company fields in place, and prints on any printer, A4 included", async () => {
    const { el, sent } = await open(
      paymentWays({ invoice: { printers: [BAR, OFFICE], startsOn: "office" } }),
      "1000.00",
    );
    await press(el, swap(el)!);
    expect(words(swap(el))).toBe("Receipt instead");
    expect(bar(el)!.options.map(({ label }) => label)).toEqual(["Print invoice", "Email invoice"]);
    expect(printer(el)!.label).toBe("Printer");
    expect(printer(el)!.options.map(({ trailing }) => trailing)).toEqual(["80 mm", "A4"]);
    expect(printer(el)!.value).toBe("office");
    const drawn = [...fields(el)!.querySelectorAll("[name]")].map((f) => f.getAttribute("name"));
    expect(drawn[0]).toBe("taxId");
    expect(drawn.slice(-2)).toEqual(["delivery", "printer"]);

    await fillCompany(el);
    await press(el, record(el));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      invoice: { kind: "full", recipient: { taxId: "B12345674", legalName: "Acme SL" } },
      delivery: { medium: "print", printerId: "office" },
    });
  });

  it("opens with no field marked after a refused press on the receipt", async () => {
    const { el } = await open(NONE_CHOSEN);
    await press(el, record(el));
    await press(el, swap(el)!);
    const marked = [...fields(el)!.querySelectorAll<HTMLElement & { error?: string }>("[name]")];
    expect(marked.map(({ error }) => error ?? "").filter(Boolean)).toEqual([]);
    expect(record(el).disabled).toBe(false);
  });

  it("marks only the printer when the company is complete, with no line above the buttons", async () => {
    const { el, sent } = await open(NONE_CHOSEN, "1000.00");
    await press(el, swap(el)!);
    await fillCompany(el);
    await press(el, record(el));
    expect(sent).toEqual([]);
    expect(printer(el)!.error).toBe("No printer is selected.");
    expect(await foot(el)).toBeNull();
    expect([record(el).variant, record(el).disabled]).toEqual(["primary", true]);
  });

  it("counts the printer with the company fields above the buttons", async () => {
    const { el } = await open(NONE_CHOSEN, "1000.00");
    await press(el, swap(el)!);
    await fillCompany(el);
    await change(el, "legalName", "");
    await press(el, record(el));
    expect(await foot(el)).toBe("2 fields are not valid.");
  });

  it("drops the company and the A4 printer on going back to a receipt", async () => {
    const { el, sent } = await open(NONE_CHOSEN);
    await press(el, swap(el)!);
    await fillCompany(el);
    await change(el, "printer", "office");
    await press(el, swap(el)!);
    expect(words(swap(el))).toBe("Full invoice instead");
    expect(el.shadowRoot!.querySelector("[name=legalName]")).toBeNull();
    expect(printer(el)!.value).toBe("");
    await press(el, record(el));
    expect(sent).toEqual([]);
    await change(el, "printer", "bar");
    await press(el, record(el));
    expect(sent[0]).toMatchObject({
      invoice: { kind: "ticket" },
      delivery: { medium: "print", printerId: "bar" },
    });

    await press(el, swap(el)!);
    expect(find(el, "wt-input", "[name=legalName]")!.value).toBe("");
  });

  it("keeps a printer or an address already chosen that the other document can use", async () => {
    const { el } = await open(
      paymentWays({
        receipt: { printers: [BAR, TERRACE], startsOn: "bar" },
        invoice: { printers: [BAR, OFFICE, TERRACE], startsOn: "office" },
      }),
    );
    await change(el, "printer", "terrace");
    await press(el, swap(el)!);
    expect(printer(el)!.value).toBe("terrace");

    await change(el, "delivery", "email");
    await change(el, "email", "ana@example.com");
    await press(el, swap(el)!);
    expect(address(el)!.value).toBe("ana@example.com");
    expect(address(el)!.label).toBe("Email for the receipt");
  });
});

describe("Record a payment: what counts as entered", () => {
  const VENUES_OWN = paymentWays({
    receipt: { printers: [BAR, TERRACE], startsOn: "bar" },
    invoice: { printers: [BAR, OFFICE, TERRACE], startsOn: "office" },
  });

  it("frees Record payment on going back to a receipt that has no way, from a refused invoice", async () => {
    const { el, sent } = await open(
      paymentWays({ ...NO_WAY, invoice: { printers: [OFFICE], startsOn: "office" } }),
    );
    await press(el, swap(el)!);
    await press(el, record(el));
    expect(record(el).disabled).toBe(true);
    await press(el, swap(el)!);
    expect(record(el).disabled).toBe(false);
    await press(el, record(el));
    expect(sent.map(({ delivery }) => delivery)).toEqual([null]);
  });

  it.each([
    ["nothing", () => Promise.resolve(), false],
    ["an A4 printer", (el: Dialog) => change(el, "printer", "office"), false],
    ["the receipt's own printer", (el: Dialog) => change(el, "printer", "bar"), false],
    ["another printer", (el: Dialog) => change(el, "printer", "terrace"), true],
  ])(
    "after choosing %s for an invoice and going back, counts a changed receipt: %s",
    async (_, act, changed) => {
      const { el } = await open(VENUES_OWN, "");
      await press(el, swap(el)!);
      await act(el);
      await press(el, swap(el)!);
      expect(fields(el)!.changed).toBe(changed);
      expect(printer(el)!.value).toBe(changed ? "terrace" : "bar");
    },
  );

  it("counts an address left empty as nothing entered", async () => {
    const { el } = await open(EMAIL_ONLY, "");
    await press(el, swap(el)!);
    await press(el, swap(el)!);
    expect(fields(el)!.changed).toBe(false);
  });
});

describe("Record a payment: its words", () => {
  const LANGUAGES = ["en", "es", "gl-ES", "ca-ES", "ca-ES-valencia"] as const;
  it.each(LANGUAGES)("draws the choice, the lists and the links in %s", async (language) => {
    const text: Partial<Record<BookingsKey, string>> = {
      ...BOOKINGS_STRINGS["ca-ES"],
      ...BOOKINGS_STRINGS[language],
    };
    setLocale(language);
    const { el } = await open(NONE_CHOSEN);
    const drawn = async () => {
      const [print, email] = bar(el)!.options.map(({ label }) => label);
      const list = printer(el)!.label;
      await change(el, "delivery", "email");
      return [print, email, list, address(el)!.label, words(swap(el))];
    };
    expect(await drawn()).toEqual([
      text["payment.print_receipt"],
      text["payment.email_receipt"],
      text["payment.receipt_printer"],
      text["payment.receipt_address"],
      text["payment.full_instead"],
    ]);
    await press(el, swap(el)!);
    await change(el, "delivery", "print");
    expect(await drawn()).toEqual([
      text["payment.print_invoice"],
      text["payment.email_invoice"],
      text["payment.invoice_printer"],
      text["payment.invoice_address"],
      text["payment.receipt_instead"],
    ]);
  });
});

/** The bookings screen over a box that keeps the box's own rules: one payment for one submission
 * id, the same id with other details refused, and a way that is not there refused. */
async function openOnScreen(first: PaymentDeliveryWays) {
  const box = {
    ways: first,
    payments: new Map<string, string>(),
    unreadable: false,
    /** While set, each read waits for it before answering. */
    held: null as Promise<void> | null,
  };
  const refusal = (code: string, field: string) => ({ code, params: { field }, status: 409 });
  const recordBookingPayment = vi.fn(async (_id: string, body: BookingPaymentInput) => {
    const { submissionId, ...details } = body;
    const recorded = box.payments.get(submissionId);
    if (recorded !== undefined && recorded !== JSON.stringify(details))
      throw refusal("submission.id_reused", "submissionId");
    const document = body.invoice.kind === "ticket" ? box.ways.receipt : box.ways.invoice;
    const { delivery } = body;
    if (delivery == null) {
      if (document.printers.length > 0 || box.ways.emailAvailable)
        throw refusal("management.request_invalid", "delivery");
    } else if (delivery.medium === "email") {
      if (!box.ways.emailAvailable)
        throw refusal("invoice_delivery.email_unavailable", "delivery.recipient");
    } else if (!document.printers.some(({ id }) => id === delivery.printerId))
      throw refusal("invoice_delivery.printer_invalid", "delivery.printerId");
    box.payments.set(submissionId, JSON.stringify(details));
    return { saleId: "sale-1" };
  });
  const readPaymentDelivery = vi.fn(async () => {
    await box.held;
    if (box.unreadable) throw { code: "server.internal" };
    return box.ways;
  });
  const { el: screen } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
    api: {
      listTables: async () => [],
      listBookings: async () => [ANA],
      readPaymentDelivery,
      recordBookingPayment,
    } as unknown as BookingApi,
  });
  await expect
    .poll(() => screen.shadowRoot!.querySelector("[data-test=record-payment-bk-ana]"))
    .not.toBeNull();
  screen.shadowRoot!.querySelector<HTMLElement>("[data-test=record-payment-bk-ana]")!.click();
  await screen.updateComplete;
  const el = screen.shadowRoot!.querySelector("dashboard-booking-payment-dialog")!;
  await settle(el);
  await chooseOption(find(el, "wt-segmented-control", "[name=purpose]")!, "deposit");
  await change(el, "amount", "40.00");
  return { el, box, recordBookingPayment, readPaymentDelivery };
}

describe("Record a payment: what the box refuses", () => {
  const TWO = paymentWays({
    receipt: { printers: [BAR, TERRACE], startsOn: "bar" },
    invoice: { printers: [BAR, OFFICE, TERRACE], startsOn: "office" },
  });
  const WITHOUT_BAR = paymentWays({
    receipt: { printers: [TERRACE], startsOn: "terrace" },
    invoice: { printers: [OFFICE, TERRACE], startsOn: "office" },
  });

  it("says a refused printer is unavailable, reads the list again without choosing another, and then records once", async () => {
    const { el, box, recordBookingPayment, readPaymentDelivery } = await openOnScreen(TWO);
    box.ways = WITHOUT_BAR;
    await press(el, record(el));
    expect(readPaymentDelivery).toHaveBeenCalledTimes(2);
    expect(el.open).toBe(true);
    expect(printer(el)!.options.map(({ value }) => value)).toEqual(["terrace"]);
    expect(printer(el)!.value).toBe("");
    expect(printer(el)!.error).toBe("That printer is unavailable.");
    expect(await foot(el)).toBeNull();

    await change(el, "printer", "terrace");
    expect(printer(el)!.error).toBe("");
    await press(el, record(el));
    await expect.poll(() => el.open).toBe(false);
    expect(recordBookingPayment).toHaveBeenCalledTimes(2);
    expect(box.payments.size).toBe(1);
    expect([...box.payments.values()][0]).toContain('"printerId":"terrace"');
  });

  it("holds Record payment until the ways are read again, so a second press sends nothing", async () => {
    const { el, box, recordBookingPayment } = await openOnScreen(TWO);
    let answer!: () => void;
    box.held = new Promise((resolve) => (answer = resolve));
    box.ways = WITHOUT_BAR;
    await press(el, record(el));
    expect(record(el).disabled).toBe(true);
    record(el).dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
    await settle(el);
    expect(recordBookingPayment).toHaveBeenCalledTimes(1);

    answer();
    await settle(el);
    await change(el, "printer", "terrace");
    expect(record(el).disabled).toBe(false);
    await press(el, record(el));
    await expect.poll(() => el.open).toBe(false);
    expect(recordBookingPayment).toHaveBeenCalledTimes(2);
    expect(box.payments.size).toBe(1);
  });

  it("frees Record payment when the ways cannot be read again", async () => {
    const { el, box } = await openOnScreen(TWO);
    box.unreadable = true;
    box.ways = { ...TWO, emailAvailable: false };
    await change(el, "delivery", "email");
    await change(el, "email", "ana@example.com");
    await press(el, record(el));
    expect(failedRead(el)).not.toBeNull();
    expect(record(el).disabled).toBe(false);
  });

  it("holds a reopened window only for its own reads", async () => {
    const answers: (() => void)[] = [];
    const { el } = await open(
      () => new Promise((resolve) => answers.push(() => resolve(NONE_CHOSEN))),
    );
    const enter = async () => {
      await chooseOption(find(el, "wt-segmented-control", "[name=purpose]")!, "deposit");
      await change(el, "amount", "40.00");
      await change(el, "printer", "bar");
    };
    const refuse = async () => {
      el.refusal = { code: "invoice_delivery.printer_invalid" };
      await settle(el);
    };
    answers[0]!();
    await settle(el);
    await enter();
    await refuse();
    expect(answers).toHaveLength(2);
    expect(record(el).disabled).toBe(true);

    el.open = false;
    el.refusal = null;
    await settle(el);
    el.open = true;
    await settle(el);
    answers[2]!();
    await settle(el);
    await enter();
    expect(record(el).disabled).toBe(false);

    await refuse();
    expect(answers).toHaveLength(4);
    answers[1]!();
    await settle(el);
    // The person's own edit answers the refusal, so only the pending read still holds the button.
    await change(el, "printer", "terrace");
    expect(record(el).disabled).toBe(true);
    answers[3]!();
    await settle(el);
    expect(record(el).disabled).toBe(false);
  });

  it("says a refused printer is unavailable above the buttons when only email is left", async () => {
    const { el, box } = await openOnScreen(TWO);
    box.ways = EMAIL_ONLY;
    await press(el, record(el));
    expect(printer(el)).toBeNull();
    expect(address(el)!.value).toBe("");
    expect(await foot(el)).toBe("That printer is unavailable.");
    await change(el, "email", "ana@example.com");
    await press(el, record(el));
    expect(box.payments.size).toBe(1);
  });

  it("records without a document sent when the last way has gone", async () => {
    const { el, box } = await openOnScreen(TWO);
    box.ways = NO_WAY;
    await press(el, record(el));
    expect(words(noWay(el))).toBe("The receipt cannot be printed or emailed.");
    expect(swap(el)).toBeNull();
    expect(await foot(el)).toBe("That printer is unavailable.");
    await press(el, record(el));
    expect(box.payments.size).toBe(1);
    expect([...box.payments.values()][0]).toContain('"delivery":null');
  });

  it.each([
    ["receipt", "Receipt email is unavailable."],
    ["full invoice", "Invoice email is unavailable."],
  ])(
    "says refused email of a %s is unavailable above the buttons, keeps the address unmarked, and prints instead",
    async (kind, sentence) => {
      const { el, box } = await openOnScreen(TWO);
      if (kind === "full invoice") {
        await press(el, swap(el)!);
        await fillCompany(el);
      }
      await change(el, "delivery", "email");
      await change(el, "email", "ana@example.com");
      box.ways = { ...TWO, emailAvailable: false };
      let answer!: () => void;
      box.held = new Promise((resolve) => (answer = resolve));
      await press(el, record(el));
      expect(await foot(el)).toBe(sentence);
      expect(record(el).disabled).toBe(true);

      answer();
      await settle(el);
      expect(await foot(el)).toBe(sentence);
      expect(addressMarks(el)).toEqual(["ana@example.com", "", false]);
      expect(bar(el)!.options.map(({ value }) => value)).toEqual(["print", "email"]);
      expect(record(el).disabled).toBe(false);
      expect(record(el).variant).toBe("primary");

      await change(el, "delivery", "print");
      expect(await foot(el)).toBeNull();
      expect(printer(el)!.error).toBe("");
      await press(el, record(el));
      await expect.poll(() => el.open).toBe(false);
      expect(box.payments.size).toBe(1);
    },
  );

  const refusedEmail = async () => {
    const opened = await openOnScreen(TWO);
    const { el, box } = opened;
    await change(el, "delivery", "email");
    await change(el, "email", "ana@example.com");
    box.ways = { ...TWO, emailAvailable: false };
    await userEvent.click(record(el));
    await expect.poll(() => foot(el)).toBe("Receipt email is unavailable.");
    await settle(el);
    return opened;
  };

  it("leaves the focus alone when email is refused", async () => {
    const { el } = await refusedEmail();
    expect(el.shadowRoot!.activeElement?.getAttribute("name") ?? null).toBeNull();
  });

  it("drops the refused email's line when the address is edited", async () => {
    const { el } = await refusedEmail();
    await change(el, "email", "ana@example.org");
    expect(await foot(el)).toBeNull();
    expect(addressMarks(el)).toEqual(["ana@example.org", "", false]);
  });

  it("drops the refused email's line for the other document, which keeps the address", async () => {
    const { el } = await refusedEmail();
    await press(el, swap(el)!);
    expect(await foot(el)).toBeNull();
    expect(addressMarks(el)).toEqual(["ana@example.com", "", false]);
  });

  it("drops the refused email's line while a new press is under way", async () => {
    const { el, recordBookingPayment } = await refusedEmail();
    recordBookingPayment.mockImplementationOnce(() => new Promise(() => {}));
    await press(el, record(el));
    expect(recordBookingPayment).toHaveBeenCalledTimes(2);
    expect(await foot(el)).toBeNull();
  });

  it("records without a document sent when email was the only way and has gone", async () => {
    const { el, box } = await openOnScreen(EMAIL_ONLY);
    await change(el, "email", "ana@example.com");
    box.ways = NO_WAY;
    await press(el, record(el));
    expect(words(noWay(el))).toBe("The receipt cannot be printed or emailed.");
    expect(await foot(el)).toBe("Receipt email is unavailable.");
    await press(el, record(el));
    expect(box.payments.size).toBe(1);
  });

  it("keeps the company when an invoice's last way has gone, and records it", async () => {
    const { el, box } = await openOnScreen(TWO);
    await press(el, swap(el)!);
    await fillCompany(el);
    box.ways = NO_WAY;
    await press(el, record(el));
    expect(words(noWay(el))).toBe("The invoice cannot be printed or emailed.");
    expect(find(el, "wt-input", "[name=legalName]")!.value).toBe("Acme SL");
    await press(el, record(el));
    expect([...box.payments.values()]).toHaveLength(1);
    expect([...box.payments.values()][0]).toContain("Acme SL");
  });

  it("reads the ways again when one appeared while the window was open", async () => {
    const { el, box, readPaymentDelivery } = await openOnScreen(NO_WAY);
    box.ways = NONE_CHOSEN;
    await press(el, record(el));
    expect(readPaymentDelivery).toHaveBeenCalledTimes(2);
    expect(noWay(el)).toBeNull();
    expect(printer(el)!.options).toHaveLength(2);
    expect(await foot(el)).toBe(
      "The payment was not recorded because the printers or email changed.",
    );
    await change(el, "printer", "bar");
    expect(await foot(el)).toBeNull();
    await press(el, record(el));
    await expect.poll(() => el.open).toBe(false);
    expect(box.payments.size).toBe(1);
  });

  it("focuses the emptied drawer list after a refused mouse submission", async () => {
    const { el, box, recordBookingPayment } = await openOnScreen({ ...TWO, drawers: [BAR] });
    await change(el, "place", "cash");
    await change(el, "drawer", "bar");
    box.ways = { ...TWO, drawers: [TERRACE] };
    recordBookingPayment.mockRejectedValueOnce({ code: "drawer.assignment_changed", status: 409 });
    await userEvent.click(record(el));
    await expect.poll(() => el.shadowRoot!.activeElement?.getAttribute("name")).toBe("drawer");
    expect(find(el, "wt-combobox", "[name=drawer]")!.error).toBe("That drawer is unavailable.");
  });

  it("puts the focus in the emptied list when the refusal leaves it nowhere", async () => {
    const { el, box } = await openOnScreen(TWO);
    box.ways = WITHOUT_BAR;
    await userEvent.click(record(el));
    await expect.poll(() => el.shadowRoot!.activeElement?.getAttribute("name")).toBe("printer");
  });

  it.each([
    ["delivery.printerId", "That printer is unavailable."],
    ["delivery.recipient", "Enter an email address such as name@example.com."],
  ])("shows a request refused for its %s under that field", async (field, sentence) => {
    const { el } = await open(NONE_CHOSEN);
    if (field === "delivery.recipient") {
      await change(el, "delivery", "email");
      await change(el, "email", "ana@example.com");
    } else await change(el, "printer", "bar");
    el.refusal = { code: "management.request_invalid", params: { field } };
    await settle(el);
    expect((address(el) ?? printer(el))!.error).toBe(sentence);
    expect(await foot(el)).toBeNull();
  });

  it("drops a printer's refusal with the document it was for", async () => {
    const { el, box } = await openOnScreen(TWO);
    box.ways = WITHOUT_BAR;
    await press(el, record(el));
    await press(el, swap(el)!);
    expect(printer(el)!.error).toBe("");
    expect(printer(el)!.value).toBe("office");
    expect(await foot(el)).toBeNull();
  });

  it("keeps the window as it was when the list cannot be read again, with Try again", async () => {
    const { el, box } = await openOnScreen(TWO);
    await press(el, swap(el)!);
    await fillCompany(el);
    box.ways = { ...TWO, invoice: { printers: [TERRACE], startsOn: "terrace" } };
    box.unreadable = true;
    await press(el, record(el));
    expect(failedRead(el)).not.toBeNull();
    expect(printer(el)!.error).toBe("That printer is unavailable.");
    expect(find(el, "wt-input", "[name=legalName]")!.value).toBe("Acme SL");
    box.unreadable = false;
    failedRead(el)!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await settle(el);
    expect(failedRead(el)).toBeNull();
    expect(printer(el)!.options.map(({ value }) => value)).toEqual(["terrace"]);
  });
});

describe("Record a payment: its look", () => {
  it.each([390, 1280])(
    "keeps the bar and the list as wide as Amount, and centres the link under them, at %i px",
    async (width) => {
      await page.viewport(width, 844);
      const { el } = await open(NONE_CHOSEN);
      const box = (part: Element) => part.getBoundingClientRect();
      const amount = box(find(el, "wt-price-input")!.shadowRoot!.querySelector(".amount-box")!);
      const segments = box(bar(el)!.shadowRoot!.querySelector("[role=radiogroup]")!);
      const list = box(printer(el)!);
      for (const { left, width } of [segments, list]) {
        expect(Math.abs(width - amount.width)).toBeLessThanOrEqual(1);
        expect(Math.abs(left - amount.left)).toBeLessThanOrEqual(1);
      }
      const dialog = find(el, "wt-modal")!.shadowRoot!.querySelector("[part=dialog]")!;
      expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth);
      const link = box(swap(el)!.shadowRoot!.querySelector("button")!);
      expect(
        Math.abs(link.left + link.width / 2 - (segments.left + segments.width / 2)),
      ).toBeLessThanOrEqual(1);
      expect(link.height).toBeGreaterThanOrEqual(44);
    },
  );

  it("puts the list 8 px under the bar and 16 px between the company fields", async () => {
    const { el } = await open(NONE_CHOSEN);
    await press(el, swap(el)!);
    const all = [...fields(el)!.children].filter((child) => child.matches("[name], .pair"));
    const gaps = all
      .slice(1)
      .map((child, i) =>
        Math.round(child.getBoundingClientRect().top - all[i]!.getBoundingClientRect().bottom),
      );
    expect(gaps.pop()).toBe(8);
    expect(new Set(gaps)).toEqual(new Set([16]));
  });

  it("keeps the company fields as wide as Amount in a wide window", async () => {
    await page.viewport(1280, 800);
    const { el } = await open(NONE_CHOSEN);
    await press(el, swap(el)!);
    const amount = find(el, "wt-price-input")!.shadowRoot!.querySelector(".amount-box")!;
    const right = (part: Element) => part.getBoundingClientRect().right;
    expect(
      Math.abs(right(fields(el)!.querySelector(".pair")!) - right(amount)),
    ).toBeLessThanOrEqual(1);
  });

  it.each(["receipt", "invoice"])(
    "opens the %s's printer list over the window, moving nothing",
    async (document) => {
      await page.viewport(390, 844);
      const { el } = await open(NONE_CHOSEN);
      if (document === "invoice") await press(el, swap(el)!);
      swap(el)!.scrollIntoView({ block: "end" });
      const dialog = find(el, "wt-modal")!.shadowRoot!.querySelector("[part=dialog]")!;
      const places = () =>
        [dialog, swap(el)!].map((part) => {
          const { top, height } = part.getBoundingClientRect();
          return [Math.round(top), Math.round(height)];
        });
      const before = places();
      const trigger = printer(el)!.shadowRoot!.querySelector<HTMLElement>("[role=combobox]")!;
      trigger.click();
      await settle(el);
      expect(trigger.getAttribute("aria-expanded")).toBe("true");
      expect(places()).toEqual(before);
    },
  );

  it("opens the full invoice from the keyboard and keeps the focus on the link", async () => {
    const { el } = await open(NONE_CHOSEN);
    swap(el)!.focus();
    await userEvent.keyboard("{Enter}");
    await settle(el);
    expect(find(el, "wt-input", "[name=legalName]")).not.toBeNull();
    expect(el.shadowRoot!.activeElement).toBe(swap(el));
  });
});
