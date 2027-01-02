import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { TillApp } from "./till-app.js";
import { cleanupWidgets, tokenLength } from "./widgets/test-helpers.js";
import { currentLocale, fill as fillText, setLocale } from "./i18n/t.js";
import { en, es } from "./i18n/strings.js";
import { codeMessage } from "./i18n/codes.js";
import { emit, flush, lock, openTable, resetBillPayDrafts, shell } from "../test/bill-pay-app.js";
import {
  OFFICE,
  SPANISH_CUSTOMER,
  fill,
  receiptInstead,
  useFullInvoice,
} from "../test/invoice-choice-requests-app.js";
import { invoiceBack, invoiceMessage, invoiceScreen } from "../test/invoice-screen.js";
import { billRow } from "../test/find-bill-fixtures.js";
import { attempt, made, openDetails, openReceipt, recipient } from "../test/full-invoice-app.js";
import { TABLE_REQUEST_LIMIT_MS } from "./state/draft-sync.js";

const originalLocale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const line = (el: TillApp) =>
  el
    .shadowRoot!.querySelector("till-ticket-view")!
    .shadowRoot!.querySelector("[data-full-invoice-line]")
    ?.textContent!.replace(/\s+/g, " ")
    .trim();

function deepActive(): Element | null {
  let focused = document.activeElement;
  while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
  return focused;
}

describe("Make it a full invoice's details", () => {
  it("opens over the receipt with its own words and sends receipt paper where nothing else is offered", async () => {
    const makeFullInvoice = vi.fn().mockResolvedValue(made(attempt({})));
    const { api, el, form } = await openDetails({}, makeFullInvoice);
    expect(api.getInvoiceDeliveryOptions).toHaveBeenCalledWith("wo-4", expect.anything());
    expect(el.shadowRoot!.querySelector("till-ticket-view")).not.toBeNull();
    expect(form.shadowRoot!.querySelector("[data-invoice-save]")!.textContent!.trim()).toBe(
      "Make it a full invoice",
    );
    const top = form.shadowRoot!.querySelector("wt-top-bar")!;
    expect(top.backLabel).toBe("Receipt");
    expect(top.subtitle).toBe("T-0007");
    expect(form.shadowRoot!.querySelector("[data-invoice-simplified]")).toBeNull();
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    expect(makeFullInvoice.mock.calls).toEqual([
      [
        "receipt-1",
        { recipient, delivery: { medium: "receipt" } },
        { signal: expect.any(AbortSignal) },
      ],
    ]);
  });

  it("offers and sends no named receipt printer, which the box refuses", async () => {
    const makeFullInvoice = vi.fn().mockResolvedValue(made(attempt({})));
    const own = { id: "p-1", name: "Bar", kind: "receipt", own: "invoice" };
    const { el, form } = await openDetails({ printers: [OFFICE, own] }, makeFullInvoice);
    expect(form.deliveryOptions!.printers).toEqual([OFFICE]);
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    expect(makeFullInvoice.mock.calls[0]![1].delivery).not.toHaveProperty("printerId");
  });

  it("says the bill was shown reopened, and shows why the box refused once it no longer was", async () => {
    const makeFullInvoice = vi.fn().mockRejectedValue({ code: "bill.changed", status: 409 });
    const previewFullInvoice = vi.fn().mockResolvedValue({ reopened: true });
    const { el, form } = await openDetails({}, makeFullInvoice, { api: { previewFullInvoice } });
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    expect(makeFullInvoice.mock.calls[0]![1]).toMatchObject({ reopened: true });
    await expect.poll(() => invoiceMessage(form)).toBe("Someone else changed this bill.");
  });

  /** A reopened bill's receipt whose preview adds `over`; every press leaves `kind`. */
  function reopenedDetails(kind: string, over: object = {}, options: object = {}) {
    const previewFullInvoice = vi.fn().mockResolvedValue({ reopened: true, ...over });
    const row = billRow({ workingOrderId: "wo-4", partyId: "v1" });
    const getFindBill = vi.fn().mockResolvedValue(row);
    const makeFullInvoice = vi.fn().mockResolvedValue({ kind });
    const api = { previewFullInvoice, getFindBill };
    return openDetails({ ...options }, makeFullInvoice, { api });
  }
  const opensTheBill = (el: TillApp) =>
    vi.waitFor(() => {
      expect(el.shadowRoot!.querySelector("till-ticket-view")).toBeNull();
      const order = el.shadowRoot!.querySelector("till-table-order-screen")!;
      expect(order.hasAttribute("hidden")).toBe(false);
      expect((el as unknown as { activeTabId?: string }).activeTabId).toBe("wo-4");
    });

  it("on a reopened bill only uses a full invoice, then opens the bill", async () => {
    const { el, form } = await reopenedDetails("waiting");
    expect(form.shadowRoot!.querySelector("[data-invoice-save]")!.textContent!.trim()).toBe(
      "Use full invoice",
    );
    expect(form.shadowRoot!.querySelector("[data-invoice-simplified]")).toBeNull();
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    await opensTheBill(el);
  });

  it("opens with who waits and how staff chose to send it, and takes it back with the receipt", async () => {
    const waiting = { customer: recipient, delivery: { medium: "a4", pagePrinterId: OFFICE.id } };
    const options = { printers: [OFFICE] };
    const { api, el, form } = await reopenedDetails("changed_back", { waiting }, options);
    expect(form.savedRecipient).toEqual(recipient);
    expect(form.savedDelivery).toEqual(waiting.delivery);
    await receiptInstead(el, form);
    expect(vi.mocked(api.makeFullInvoice).mock.calls[0]!.slice(0, 2)).toEqual([
      "receipt-1",
      { recipient: null, reopened: true },
    ]);
    await opensTheBill(el);
  });

  it.each([
    ["the address typed for who waits", { files: "new" }, true],
    ["no address once only the receipt's correction is due, to the last guest", {}, false],
  ])("opens on a reopened bill with %s", async (_name, due, fills) => {
    const emailedTo = "guest@example.com";
    const correctionDue = { fullInvoice: false, emailedTo, ...due };
    const over = { waiting: { customer: recipient } };
    const options = { emailAvailable: true, correctionDue };
    const { api, el, form } = await reopenedDetails("waiting", over, options);
    await fill(form, { legalName: "Lighthouse Supplies" });
    await useFullInvoice(el, form);
    expect(vi.mocked(api.makeFullInvoice).mock.calls[0]![1]).toMatchObject({
      delivery: fills ? { medium: "email", recipient: emailedTo } : { medium: "receipt" },
    });
  });

  it("opens the full invoice it made, with no working order, and Back goes to Find a bill", async () => {
    const makeFullInvoice = vi.fn().mockResolvedValue(made(attempt({})));
    const { api, el, form } = await openDetails({}, makeFullInvoice);
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    await vi.waitFor(() =>
      expect(api.getTransactionReceipt).toHaveBeenLastCalledWith("invoice-9", expect.anything()),
    );
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-ticket-view")!.saleId).toBe("invoice-9");
    expect(vi.mocked(api.getReceiptPrintStatus).mock.calls).toEqual([["wo-4"], ["invoice-9"]]);
    expect(invoiceScreen(el)).toBeNull();
    emit(el.shadowRoot!.querySelector("till-ticket-view")!, "back-to-find-bill");
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-find-bill-screen")).not.toBeNull();
  });

  it("hands focus to the line on the full invoice it opens, not to a tab", async () => {
    const makeFullInvoice = vi.fn().mockResolvedValue(made(attempt({})));
    const { el, form, ticket } = await openDetails({}, makeFullInvoice);
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    await vi.waitFor(() =>
      expect(deepActive()).toBe(ticket().shadowRoot!.querySelector("[data-full-invoice-line]")),
    );
  });

  it("lands on the line as a whole panel below the bar, with no focus ring though the press was a key", async () => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    await page.viewport(390, 844);
    try {
      const makeFullInvoice = vi.fn().mockResolvedValue(made(attempt({})));
      const { el, form, ticket } = await openDetails({}, makeFullInvoice);
      await fill(form, SPANISH_CUSTOMER);
      form
        .shadowRoot!.querySelector("[data-invoice-save]")!
        .shadowRoot!.querySelector("button")!
        .focus();
      await userEvent.keyboard("{Enter}");
      await flush(el);
      const answer = () =>
        ticket().shadowRoot!.querySelector<HTMLElement>("[data-full-invoice-line]");
      await vi.waitFor(() => expect(deepActive()).toBe(answer()));
      expect(getComputedStyle(answer()!).outlineStyle).toBe("none");
      const underBar = shell(el).shadowRoot!.querySelector("main.body")!.getBoundingClientRect();
      const space = tokenLength(ticket().shadowRoot!, "--wt-space-3");
      const box = answer()!.getBoundingClientRect();
      expect(space).toBeGreaterThan(0);
      expect(box.top - underBar.top).toBeGreaterThanOrEqual(space);
    } finally {
      await page.viewport(width, height);
    }
  });

  it("hands focus back to Make it a full invoice when Back closes the details", async () => {
    const { el, form, ticket } = await openDetails({}, vi.fn());
    invoiceBack(form).click();
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
    const offer = ticket().shadowRoot!.querySelector("till-receipt-full-invoice")!;
    await vi.waitFor(() =>
      expect(deepActive()).toBe(
        offer.shadowRoot!.querySelector("wt-choice-tile")!.shadowRoot!.querySelector("button"),
      ),
    );
  });

  it("sends nothing on a second press while the first is out", async () => {
    let answer!: (value: unknown) => void;
    const makeFullInvoice = vi.fn().mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { el, form } = await openDetails({}, makeFullInvoice);
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    await useFullInvoice(el, form);
    expect(makeFullInvoice).toHaveBeenCalledOnce();
    answer(made(null));
    await flush(el);
  });

  const cases: {
    name: string;
    options: Record<string, unknown>;
    choose: Record<string, string>;
    delivery: unknown;
    key:
      | "full_invoice.made_printing"
      | "full_invoice.made_held"
      | "full_invoice.made_emailing"
      | "full_invoice.made";
    values: Record<string, string>;
    english: string;
  }[] = [
    {
      name: "receipt paper",
      options: {},
      choose: {},
      delivery: attempt({}),
      key: "full_invoice.made_printing",
      values: {},
      english: "Full invoice FF-0012 for Example Guest is printing.",
    },
    {
      name: "an A4 printer",
      options: { printers: [OFFICE] },
      choose: {},
      delivery: attempt({ medium: "a4" }),
      key: "full_invoice.made_held",
      values: { printer: "Office" },
      english: "Full invoice FF-0012 for Example Guest is waiting at Office.",
    },
    {
      name: "email",
      options: { emailAvailable: true },
      choose: { delivery: "email", email: "guest@example.com" },
      delivery: attempt({ medium: "email" }),
      key: "full_invoice.made_emailing",
      values: { address: "guest@example.com" },
      english: "Full invoice FF-0012 for Example Guest is being emailed to guest@example.com.",
    },
    {
      name: "a print that failed at once",
      options: {},
      choose: {},
      delivery: attempt({ status: "failed", failureCode: "print.failed" }),
      key: "full_invoice.made",
      values: {},
      english: "Full invoice FF-0012 for Example Guest has been made. Print or email it from here.",
    },
    {
      name: "no delivery recorded",
      options: {},
      choose: {},
      delivery: null,
      key: "full_invoice.made",
      values: {},
      english: "Full invoice FF-0012 for Example Guest has been made. Print or email it from here.",
    },
  ];

  for (const { name, options, choose, delivery, key, values, english } of cases) {
    it(`says how it went: ${name}`, async () => {
      const makeFullInvoice = vi.fn().mockResolvedValue(made(delivery));
      const { el, form } = await openDetails(options, makeFullInvoice);
      await fill(form, { ...SPANISH_CUSTOMER, ...choose });
      await useFullInvoice(el, form);
      await vi.waitFor(() => expect(line(el)).toBe(english));
      expect(fillText(en[key], { number: "FF-0012", name: "Example Guest", ...values })).toBe(
        english,
      );
    });

    it(`says how it went in Spanish: ${name}`, async () => {
      const makeFullInvoice = vi.fn().mockResolvedValue(made(delivery));
      const { el, form } = await openDetails(options, makeFullInvoice);
      setLocale("es-ES");
      await fill(form, { ...SPANISH_CUSTOMER, ...choose });
      await useFullInvoice(el, form);
      const spanish = fillText(es[key], { number: "FF-0012", name: "Example Guest", ...values });
      expect(spanish).not.toBe(english);
      await vi.waitFor(() => expect(line(el)).toBe(spanish));
    });
  }
});

const typedName = (form: Element) =>
  form.shadowRoot!.querySelector<HTMLElement & { value: string }>("wt-input[name=legalName]")!
    .value;

describe("Make it a full invoice refused or not answered", () => {
  it("opens the full invoice another press made, with no line", async () => {
    const makeFullInvoice = vi.fn().mockRejectedValue({
      code: "sale.reissue_not_admitted",
      status: 409,
      saleId: "receipt-1",
      reason: "already_reissued",
      invoiceSaleId: "invoice-7",
    });
    const { api, el, form, ticket } = await openDetails({}, makeFullInvoice);
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    await vi.waitFor(() => expect(ticket().saleId).toBe("invoice-7"));
    expect(api.getTransactionReceipt).toHaveBeenLastCalledWith("invoice-7", expect.anything());
    await flush(el);
    expect(invoiceScreen(el)).toBeNull();
    expect(line(el) ?? "").toBe("");
  });

  for (const [code, reason] of [
    ["sale.reissue_not_admitted", "nothing_left"],
    ["fiscal.credit_not_admitted", "unsupported"],
  ] as const) {
    it(`keeps the details and says why for ${code} ${reason}`, async () => {
      const makeFullInvoice = vi.fn().mockRejectedValue({ code, status: 409, reason });
      const { el, form, ticket } = await openDetails({}, makeFullInvoice);
      await fill(form, SPANISH_CUSTOMER);
      await useFullInvoice(el, form);
      await flush(el);
      expect(invoiceScreen(el)).toBe(form);
      expect(typedName(form)).toBe("Example Guest");
      const words = codeMessage(code, "en", { reason });
      expect(words).not.toBe(codeMessage(code, "en"));
      expect(invoiceMessage(form)).toBe(words);
      expect(ticket().saleId).toBe("receipt-1");
    });
  }

  it("puts a refused field's words under that field", async () => {
    const makeFullInvoice = vi
      .fn()
      .mockRejectedValue({ code: "invoice.recipient_invalid", status: 400, field: "address" });
    const { el, form } = await openDetails({}, makeFullInvoice);
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    await flush(el);
    expect(
      form.shadowRoot!.querySelector<HTMLElement & { error: string }>(
        "wt-address-lookup[name=address]",
      )!.error,
    ).toBe(codeMessage("invoice.recipient_invalid"));
    expect(typedName(form)).toBe("Example Guest");
    await fill(form, { address: "2 Main Street" });
    expect(
      form.shadowRoot!.querySelector<HTMLElement & { error: string }>(
        "wt-address-lookup[name=address]",
      )!.error,
    ).toBe("");
  });

  for (const locale of ["en", "es-ES"] as const) {
    it(`keeps the details and says the box did not answer (${locale})`, async () => {
      const makeFullInvoice = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const { el, form, ticket } = await openDetails({}, makeFullInvoice);
      setLocale(locale);
      await fill(form, SPANISH_CUSTOMER);
      await useFullInvoice(el, form);
      await flush(el);
      expect(invoiceScreen(el)).toBe(form);
      expect(typedName(form)).toBe("Example Guest");
      expect(invoiceMessage(form)).toBe(
        locale === "en"
          ? "The box did not answer. If the full invoice was already issued, a repeat request opens that same invoice."
          : es["full_invoice.no_answer"],
      );
      expect(ticket().saleId).toBe("receipt-1");
    });
  }

  it("opens nothing when the answer arrives after Back", async () => {
    let answer!: (value: unknown) => void;
    const makeFullInvoice = vi.fn().mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { api, el, form, ticket } = await openDetails({}, makeFullInvoice);
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    invoiceBack(form).click();
    await flush(el);
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await vi.waitFor(() => expect(question.open).toBe(true));
    question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
    answer(made(attempt({})));
    await makeFullInvoice.mock.results[0]!.value;
    await flush(el);
    await flush(el);
    expect(ticket().saleId).toBe("receipt-1");
    expect(api.getTransactionReceipt).not.toHaveBeenCalledWith("invoice-9", expect.anything());
    expect(line(el) ?? "").toBe("");
  });
});

it("a second press after no answer opens the full invoice the first one made", async () => {
  const makeFullInvoice = vi
    .fn()
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockRejectedValueOnce({
      code: "sale.reissue_not_admitted",
      status: 409,
      reason: "already_reissued",
      invoiceSaleId: "invoice-9",
    });
  const { el, form, ticket } = await openDetails({}, makeFullInvoice);
  await fill(form, SPANISH_CUSTOMER);
  await useFullInvoice(el, form);
  await vi.waitFor(() => expect(invoiceMessage(form)).toBe(en["full_invoice.no_answer"]));
  await useFullInvoice(el, form);
  await vi.waitFor(() => expect(ticket().saleId).toBe("invoice-9"));
  expect(makeFullInvoice).toHaveBeenCalledTimes(2);
});

describe("Make it a full invoice and the ticket around it", () => {
  it("an idle sign-out closes the details and what was typed in them", async () => {
    const activity = {
      configure: vi.fn(),
      noteInteraction: vi.fn(),
      reacquire: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    const { el, form } = await openDetails({}, vi.fn(), { props: { sessionActivity: activity } });
    await fill(form, SPANISH_CUSTOMER);
    expect(typedName(form)).toBe("Example Guest");
    (activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void }).onIdle();
    await flush(el);
    expect(lock(el)).not.toBeNull();
    expect(invoiceScreen(el)).toBeNull();
    expect(form.isConnected).toBe(false);
  });

  it("opens no details over another receipt when the options arrive after it opened", async () => {
    let answer!: (value: unknown) => void;
    const getInvoiceDeliveryOptions = vi
      .fn()
      .mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const makeFullInvoice = vi.fn();
    const { el, findOpen, press, ticket } = await openReceipt({}, makeFullInvoice, {
      api: { getInvoiceDeliveryOptions },
    });
    await press();
    expect(getInvoiceDeliveryOptions).toHaveBeenCalledOnce();
    emit(ticket(), "back-to-find-bill");
    await expect.poll(ticket).toBeNull();
    await findOpen("receipt-2", "wo-5");
    answer({ printers: [], emailAvailable: false, emailNeedsReceiptContact: false });
    await getInvoiceDeliveryOptions.mock.results[0]!.value;
    await flush(el);
    await flush(el);
    expect(ticket().saleId).toBe("receipt-2");
    expect(invoiceScreen(el)).toBeNull();
    expect(makeFullInvoice).not.toHaveBeenCalled();
  });

  it("says how it went only on the visit the write opened", async () => {
    const makeFullInvoice = vi.fn().mockResolvedValue(made(attempt({})));
    const { el, form, findOpen, ticket } = await openDetails({}, makeFullInvoice);
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    await vi.waitFor(() =>
      expect(line(el)).toBe("Full invoice FF-0012 for Example Guest is printing."),
    );
    const unbroken = [
      ...ticket()!.shadowRoot!.querySelectorAll("[data-full-invoice-line] *"),
    ].filter((part) => getComputedStyle(part).whiteSpace === "nowrap");
    expect(unbroken.map((part) => part.textContent)).toEqual(["FF-0012"]);
    emit(ticket(), "back-to-find-bill");
    await expect.poll(ticket).toBeNull();
    await findOpen("invoice-9", "wo-4");
    await flush(el);
    expect(line(el) ?? "").toBe("");
  });
});

describe("Make it a full invoice when the full invoice cannot be opened", () => {
  for (const [name, answer] of [
    ["made", (fn: ReturnType<typeof vi.fn>) => fn.mockResolvedValue(made(attempt({})))],
    [
      "already made",
      (fn: ReturnType<typeof vi.fn>) =>
        fn.mockRejectedValue({
          code: "sale.reissue_not_admitted",
          status: 409,
          reason: "already_reissued",
          invoiceSaleId: "invoice-9",
        }),
    ],
  ] as const) {
    it(`offers Open the full invoice on the receipt, not Make it a full invoice (${name})`, async () => {
      const makeFullInvoice = answer(vi.fn());
      const { api, el, form, ticket } = await openDetails({}, makeFullInvoice);
      const reads = api.getTransactionReceipt as ReturnType<typeof vi.fn>;
      reads.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      await fill(form, SPANISH_CUSTOMER);
      await useFullInvoice(el, form);
      await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
      await vi.waitFor(() =>
        expect(reads).toHaveBeenLastCalledWith("invoice-9", expect.anything()),
      );
      await flush(el);
      expect(ticket().saleId).toBe("receipt-1");
      const offer = ticket().shadowRoot!.querySelector("till-receipt-full-invoice")!;
      await vi.waitFor(() =>
        expect(offer.shadowRoot!.querySelector("[data-full-invoice-show]")).not.toBeNull(),
      );
      expect(offer.shadowRoot!.querySelector("[data-full-invoice-make]")).toBeNull();
      await vi.waitFor(() =>
        expect(deepActive()).toBe(
          offer.shadowRoot!.querySelector("wt-choice-tile")!.shadowRoot!.querySelector("button"),
        ),
      );
      offer.shadowRoot!.querySelector<HTMLElement>("[data-full-invoice-show]")!.click();
      await vi.waitFor(() => expect(ticket().saleId).toBe("invoice-9"));
      expect(makeFullInvoice).toHaveBeenCalledOnce();
    });
  }
});

it("says the box did not answer once a write goes unanswered past the limit, and a press sends again", async () => {
  const makeFullInvoice = vi
    .fn()
    .mockImplementationOnce(
      (_saleId: string, _choice: unknown, options: { signal?: AbortSignal } = {}) =>
        new Promise((_resolve, reject) =>
          options.signal?.addEventListener("abort", () => reject(options.signal!.reason)),
        ),
    )
    .mockResolvedValueOnce(made(attempt({})));
  const { el, form, ticket } = await openDetails({}, makeFullInvoice);
  await fill(form, SPANISH_CUSTOMER);
  const timers = vi.spyOn(window, "setTimeout");
  await useFullInvoice(el, form);
  const limits = timers.mock.calls.filter(([, delay]) => delay === TABLE_REQUEST_LIMIT_MS);
  timers.mockRestore();
  await flush(el);
  expect(invoiceMessage(form)).toBe("");
  expect(limits).toHaveLength(1);
  (limits[0]![0] as () => void)();
  await vi.waitFor(() => expect(invoiceMessage(form)).toBe(en["full_invoice.no_answer"]));
  expect(invoiceScreen(el)).toBe(form);
  await useFullInvoice(el, form);
  expect(makeFullInvoice).toHaveBeenCalledTimes(2);
  await vi.waitFor(() => expect(ticket().saleId).toBe("invoice-9"));
});

describe("Make it a full invoice answered after Back", () => {
  const deferred = () => {
    let resolve!: (value: unknown) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise((yes, no) => ([resolve, reject] = [yes, no]));
    return { promise, resolve, reject };
  };
  const offerOn = (ticket: () => HTMLElement) => {
    const offer = ticket().shadowRoot!.querySelector("till-receipt-full-invoice")!;
    return {
      make: () => offer.shadowRoot!.querySelector("[data-full-invoice-make]"),
      show: () => offer.shadowRoot!.querySelector("[data-full-invoice-show]"),
    };
  };
  const already = {
    code: "sale.reissue_not_admitted",
    status: 409,
    reason: "already_reissued",
    invoiceSaleId: "invoice-9",
  };

  for (const [name, settle] of [
    ["made", (answer: { resolve(value: unknown): void }) => answer.resolve(made(attempt({})))],
    ["already made", (answer: { reject(error: unknown): void }) => answer.reject(already)],
  ] as const) {
    it(`opens nothing, and the receipt offers Open the full invoice (${name})`, async () => {
      const answer = deferred();
      const makeFullInvoice = vi.fn().mockReturnValue(answer.promise);
      const { api, el, form, ticket } = await openDetails({}, makeFullInvoice);
      await fill(form, SPANISH_CUSTOMER);
      await useFullInvoice(el, form);
      invoiceBack(form).click();
      await flush(el);
      const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
      await vi.waitFor(() => expect(question.open).toBe(true));
      question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
      await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
      const offer = offerOn(ticket);
      await vi.waitFor(() => expect(offer.make()).not.toBeNull());
      settle(answer);
      await answer.promise.catch(() => undefined);
      await flush(el);
      await vi.waitFor(() => expect(offer.show()).not.toBeNull());
      expect(offer.make()).toBeNull();
      expect(ticket().saleId).toBe("receipt-1");
      expect(api.getTransactionReceipt).not.toHaveBeenCalledWith("invoice-9", expect.anything());
    });
  }

  it("keeps nothing from an answer that arrives after a sign-out", async () => {
    const activity = {
      configure: vi.fn(),
      noteInteraction: vi.fn(),
      reacquire: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    const answer = deferred();
    const makeFullInvoice = vi.fn().mockReturnValue(answer.promise);
    const { el, findOpen, form, ticket } = await openDetails({}, makeFullInvoice, {
      props: { sessionActivity: activity },
    });
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    (activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void }).onIdle();
    await flush(el);
    expect(lock(el)).not.toBeNull();
    answer.resolve(made(attempt({})));
    await answer.promise;
    await flush(el);
    await openTable(el);
    emit(shell(el), "find-bill");
    await flush(el);
    await findOpen("receipt-1", "wo-4");
    const offer = offerOn(ticket);
    await vi.waitFor(() => expect(offer.make()).not.toBeNull());
    expect(offer.show()).toBeNull();
  });
});
