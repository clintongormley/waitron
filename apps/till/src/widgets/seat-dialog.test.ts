import { deferred } from "../../test/clock-app.js";
import { sentCurrent, sentDish, sentGroup } from "../../test/sent-row-fixtures.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, partyBillOf, mountWidget, panelBackButton } from "./test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import "./seat-dialog.js";
import type { SeatConfirmDetail, TillSeatDialog } from "./seat-dialog.js";

const locale = currentLocale();
beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

async function mountDialog() {
  const { el } = await mountWidget<TillSeatDialog>("till-seat-dialog", { tableLabel: "2" });
  return el;
}

const field = (el: TillSeatDialog) => el.renderRoot.querySelector("wt-input")!;
const count = (el: TillSeatDialog, value: string) =>
  el.renderRoot
    .querySelector(`wt-choice-tile[data-count="${value}"]`)!
    .shadowRoot!.querySelector("button")!;
const seat = (el: TillSeatDialog) =>
  el.renderRoot.querySelector<HTMLElement & { disabled: boolean }>("[data-seat-confirm]")!;
const bar = (el: TillSeatDialog) => el.renderRoot.querySelector("wt-top-bar")!;
const pad = (el: TillSeatDialog) => el.renderRoot.querySelector("till-numeric-pad")!;
const details = (el: TillSeatDialog) => {
  const seen: SeatConfirmDetail[] = [];
  el.addEventListener("seat-confirm", (event) => {
    expect(event.bubbles && event.composed).toBe(true);
    seen.push((event as CustomEvent<SeatConfirmDetail>).detail);
  });
  return seen;
};

async function name(el: TillSeatDialog, value: string) {
  const input = field(el).shadowRoot!.querySelector("input")!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
  return input;
}

it("starts with Seat disabled, then keeps the chosen tile pressed and seats with an optional name", async () => {
  const el = await mountDialog();
  const seen = details(el);
  expect(bar(el)?.heading).toBe("Seat at 2");
  expect(bar(el).backLabel).toBe("Tables");
  expect(el.renderRoot.querySelector("wt-dialog")?.hasAttribute("full-screen")).toBe(true);
  expect(seat(el).disabled).toBe(true);
  const input = await name(el, "  Ana  ");
  expect(input.name).toBe("partyName");
  expect(input.autocomplete).toBe("off");
  expect(field(el).required).toBe(false);

  await userEvent.click(count(el, "3"));
  expect(count(el, "3").getAttribute("aria-pressed")).toBe("true");
  expect(count(el, "2").getAttribute("aria-pressed")).toBe("false");
  expect(seat(el).textContent?.trim()).toBe("Seat 3 guests");
  await userEvent.click(seat(el));
  expect(seen).toEqual([{ guestCount: 3, name: "Ana" }]);
});

it.each(["ca-ES", "ca-ES-valencia"])("labels the optional party name in %s", async (language) => {
  setLocale(language);
  const el = await mountDialog();
  const input = field(el).shadowRoot!.querySelector("input")!;
  expect(input.getAttribute("aria-label")).toBe("Nom (opcional)");
});

it("keeps the saved table name in Spanish warnings", async () => {
  setLocale("es");
  const el = await mountDialog();
  el.warnings = ["6", "Table 6", "Window"].map((tableLabel) => ({
    guestName: "Smith",
    tableLabel,
    time: "22:00",
  }));
  await el.updateComplete;
  const lines = [...el.renderRoot.querySelectorAll("[data-table-warning-band]")].map((band) =>
    band.textContent?.trim(),
  );
  expect(lines[0]).toContain("en 6");
  expect(lines[1]).toContain("en Table 6");
  expect(lines[2]).toContain("en Window");
});

it.each([
  ["en", "Window", "Seat at Window"],
  ["es", "Window", "Sentar en Window"],
  ["en", "4", "Seat at 4"],
  ["en", "B1", "Seat at B1"],
  ["es", "4", "Sentar en 4"],
])("names a table by its own name alone in %s: %s", async (language, tableLabel, heading) => {
  setLocale(language);
  const { el } = await mountWidget<TillSeatDialog>("till-seat-dialog", { tableLabel });
  expect(bar(el)?.heading).toBe(heading);
});

it.each([
  ["0008", "Enter", 8],
  ["9999", "button", 999],
])("seats a keypad count typed as %s using %s", async (digits, action, guests) => {
  const el = await mountDialog();
  const seen = details(el);
  await userEvent.click(count(el, "more"));
  expect(seat(el).disabled).toBe(true);
  await userEvent.keyboard("7{Enter}");
  expect(seat(el).disabled).toBe(true);
  expect(seen).toEqual([]);

  await userEvent.keyboard(`{Backspace}${digits}`);
  expect(pad(el).value).toBe(String(guests));
  expect(seat(el).textContent?.trim()).toBe(`Seat ${guests} guests`);
  if (action === "Enter") await userEvent.keyboard("{Enter}");
  else await userEvent.click(seat(el));
  expect(seen).toEqual([{ guestCount: guests }]);
});

it("can name a party after entering its keypad count and seat it with Enter", async () => {
  const el = await mountDialog();
  const seen = details(el);
  await userEvent.click(count(el, "more"));
  expect(el.shadowRoot!.activeElement?.localName).toBe("output");
  await userEvent.keyboard("12");
  const input = field(el)?.shadowRoot?.querySelector("input");
  expect(input?.checkVisibility()).toBe(true);
  await userEvent.fill(input!, "Ana");
  await userEvent.keyboard("{Enter}");
  expect(seen).toEqual([{ guestCount: 12, name: "Ana" }]);
});

it.each(["Back", "Escape"])(
  "returns from the keypad with %s and keeps the previous choice",
  async (action) => {
    const el = await mountDialog();
    const seen = details(el);
    await userEvent.click(count(el, "1"));
    await userEvent.click(count(el, "more"));
    await userEvent.keyboard("12");
    if (action === "Escape") await userEvent.keyboard("{Escape}");
    else await userEvent.click(panelBackButton(bar(el)));
    await expect.poll(() => count(el, "more").matches(":focus")).toBe(true);
    expect(count(el, "1").getAttribute("aria-pressed")).toBe("true");
    expect(seat(el).textContent?.trim()).toBe("Seat 1 guest");
    expect(seen).toEqual([]);
  },
);

it.each([3, 12])(
  "refuses a long name when seating %i guests and seats after correction",
  async (guests) => {
    const el = await mountDialog();
    const seen = details(el);
    if (guests === 12) {
      await userEvent.click(count(el, "more"));
      await userEvent.keyboard("12");
    } else await userEvent.click(count(el, "3"));
    const input = await name(el, "a".repeat(41));
    expect(input.maxLength).toBe(40);
    expect(seat(el).disabled).toBe(false);
    await userEvent.click(seat(el));
    await expect.poll(() => field(el).shadowRoot!.activeElement).toBe(input);
    expect(field(el).error).toBe(t("table.name_too_long"));
    expect(el.renderRoot.querySelector(".form-message")).toBeNull();
    expect(seat(el).disabled).toBe(true);
    expect(seen).toEqual([]);
    expect(el.renderRoot.querySelector("till-numeric-pad")?.value).toBe(
      guests === 12 ? "12" : undefined,
    );

    await name(el, " ");
    expect(field(el).error).toBe("");
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }),
    );
    expect(seen).toEqual([{ guestCount: guests }]);
  },
);

it("keeps the name field and Seat lined up with the choices at tablet width", async () => {
  const previous = { width: innerWidth, height: innerHeight };
  await page.viewport(840, 720);
  try {
    const el = await mountDialog();
    const choices = el.renderRoot.querySelector(".choices")!.getBoundingClientRect();
    for (const control of [field(el), seat(el)]) {
      const box = control.getBoundingClientRect();
      expect(box.left).toBeCloseTo(choices.left);
      expect(box.right).toBeCloseTo(choices.right);
    }
    expect(field(el).variant).toBe("outlined");
  } finally {
    await page.viewport(previous.width, previous.height);
  }
});

it("shows the booking first and sends only its ID when the guest arrives", async () => {
  const booking = {
    tableLabel: "Table 8",
    id: "booking-8",
    time: "21:30",
    name: "Garcia",
    partySize: 4,
    note: "Birthday cake",
    paid: "10.00",
  };
  const { el } = await mountWidget<TillSeatDialog>("till-seat-dialog", {
    tableLabel: "8",
    booking,
    warnings: [{ guestName: "Ron", tableLabel: "Table 8", time: "21:30" }],
  });
  const warning = el.renderRoot.querySelector("[data-table-warning-band]")!;
  expect(warning.textContent).toContain("Ron");
  expect(
    el.renderRoot.querySelector(".booking wt-button")!.compareDocumentPosition(warning) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  const seen = details(el);
  const card = el.renderRoot.querySelector("wt-card");
  expect(card?.textContent ?? "").toContain("Booked for 21:30");
  expect(card?.querySelector<HTMLElement>(".caption")?.innerText).toContain("Table 8");
  expect(card?.textContent).toContain("4\u00a0guests");
  expect(card?.textContent).toContain("Birthday cake");
  expect(card?.textContent).toContain("€10.00 paid");
  expect(field(el).placeholder).toBe("Name of the party (optional)");
  expect(seat(el).textContent?.trim()).toBe("Seat walk-in");
  expect(seat(el).disabled).toBe(true);
  await userEvent.click(page.getByRole("button", { name: "Garcia has arrived · seat 4" }));
  expect(seen).toEqual([{ bookingId: "booking-8" }]);
});

it("keeps the booking note readable and the arrival label as large as the footer action", async () => {
  const { el } = await mountWidget<TillSeatDialog>("till-seat-dialog", {
    tableLabel: "8",
    booking: { id: "booking-8", time: "21:30", name: "Garcia", partySize: 4, note: "Nut allergy" },
  });
  const card = el.renderRoot.querySelector("wt-card")!;
  const note = card.querySelector("q")!;
  const arrival = card.querySelector("wt-button")!.shadowRoot!.querySelector("button")!;
  const footer = seat(el).shadowRoot!.querySelector("button")!;

  expect(getComputedStyle(card.querySelector(".caption")!).fontSize).toBe("14px");
  expect(parseFloat(getComputedStyle(note).fontSize)).toBeGreaterThanOrEqual(14);
  expect(getComputedStyle(arrival).fontSize).toBe(getComputedStyle(footer).fontSize);
  expect(
    getComputedStyle(await page.getByText("4 guests", { exact: true }).element()).fontSize,
  ).toBe(getComputedStyle(arrival).fontSize);
});

it("shows the start of the walk-in guest tiles and scrolls to the name field on a sideways phone", async () => {
  const previous = { width: innerWidth, height: innerHeight };
  await page.viewport(844, 390);
  try {
    const { el } = await mountWidget<TillSeatDialog>("till-seat-dialog", {
      tableLabel: "8",
      room: "Dining room",
      seats: 6,
      booking: {
        id: "booking-8",
        time: "21:30",
        name: "Garcia",
        partySize: 4,
        note: "Nut allergy",
      },
    });
    const body = el.renderRoot
      .querySelector("wt-full-screen-panel")!
      .shadowRoot!.querySelector<HTMLElement>('[part="body"]')!;
    const bodyBottom = body.getBoundingClientRect().bottom;
    expect.soft(bodyBottom - count(el, "1").getBoundingClientRect().top).toBeGreaterThanOrEqual(14);
    const card = el.renderRoot.querySelector("wt-card")!;
    const divider = await page.getByText("or a walk-in", { exact: true }).element();
    expect
      .soft(divider.getBoundingClientRect().top - card.getBoundingClientRect().bottom)
      .toBeGreaterThanOrEqual(6);

    body.scrollTop = body.scrollHeight;
    expect
      .soft(
        field(el).getBoundingClientRect().top - count(el, "more").getBoundingClientRect().bottom,
      )
      .toBeGreaterThanOrEqual(12);
    expect(field(el).getBoundingClientRect().bottom).toBeLessThanOrEqual(bodyBottom);
    expect(seat(el).getBoundingClientRect().top).toBeGreaterThanOrEqual(bodyBottom);
  } finally {
    await page.viewport(previous.width, previous.height);
  }
});

it("can choose a destination for a deposit without seating anyone", async () => {
  const { el } = await mountWidget<TillSeatDialog>("till-seat-dialog", {
    tableLabel: "8",
    booking: {
      id: "booking-8",
      time: "21:30",
      name: "Garcia",
      partySize: 4,
      note: null,
      paid: "10.00",
    },
  });
  const seen = details(el);
  const put = page.getByRole("button", { name: "Put €10.00 on a bill" });
  expect(put.elements()).toHaveLength(1);
  await put.click();
  await expect.element(page.getByRole("button", { name: "A table" })).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect
    .element(page.getByRole("button", { name: "Garcia has arrived · seat 4" }))
    .toBeVisible();
  expect(seen).toEqual([]);
});

it("searches only seated tables and follows changes while the payment choice stays open", async () => {
  const { table, party } = await import("../../test/draft-app-fixture.js");
  const free = table("t2", "Dining 2", null);
  const { el } = await mountWidget<TillSeatDialog>("till-seat-dialog", {
    tableLabel: "8",
    booking: {
      id: "booking-8",
      time: "21:30",
      name: "Garcia",
      partySize: 4,
      note: null,
      paid: "10.00",
    },
    floor: { tables: [free, table("t4", "Dining 4", party())], zones: [] },
  });
  await page.getByRole("button", { name: "Put €10.00 on a bill" }).click();
  await page.getByRole("button", { name: "A table" }).click();
  const search = page.getByRole("searchbox", { name: "Find a table" });
  expect(search.elements()).toHaveLength(1);
  const dining = page.getByRole("button", { name: /Dining/ });
  await expect.element(dining).toHaveAccessibleName(/Dining 4/);
  await search.fill("2");
  await expect.element(page.getByText("No results")).toBeVisible();
  el.floor = { tables: [free], zones: [] };
  await expect.element(page.getByText("There are no seated tables.")).toBeVisible();
  el.floor = { tables: [table("t2", "Dining 2", party({ tableIds: ["t2"] }))], zones: [] };
  await expect.element(dining).toHaveAccessibleName(/Dining 2/);
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect.element(page.getByRole("button", { name: "A table" })).toBeVisible();
});

async function paymentTable(search?: Partial<import("../api/find-bill-types.js").BillRow>) {
  if (search) await import("../screens/till-find-bill-screen.js");
  const { table, party } = await import("../../test/draft-app-fixture.js");
  const { foundBooking, waitingDeposit, billRow, openPage, billOptions } =
    await import("../../test/find-bill-fixtures.js");
  const booking = foundBooking({ id: "booking-8", payments: [waitingDeposit()] });
  const api = {
    findBillOptions: async () => billOptions,
    listTransactions: async () =>
      openPage([billRow({ tables: [], workingOrderId: "wo-4", revision: 7, ...search })]),
    getBooking: vi.fn(async () => ({ booking, authorizers: [] })),
    readCurrentOrders: vi.fn(async () => sentCurrent()),
    getPartyBills: vi.fn(async () => [partyBillOf("v1", "wo-4")]),
    assignBookingPayments: vi.fn(async () => ({ workingOrderId: "wo-4" })),
  };
  const floor = { tables: [table("t4", "Dining 4", party())] };
  const { el } = await mountWidget<TillSeatDialog>("till-seat-dialog", {
    tableLabel: "8",
    api,
    floor,
    booking: {
      id: booking.id,
      time: "21:30",
      name: "Garcia",
      partySize: 4,
      note: null,
      paid: "40.00",
    },
  });
  const opened: unknown[] = [];
  el.addEventListener("open-table", (event) => opened.push((event as CustomEvent).detail));
  await page.getByRole("button", { name: "Put €40.00 on a bill" }).click();
  await page.getByRole("button", { name: search ? "Find a bill" : "A table" }).click();
  return { api, booking, opened, el, dining: page.getByRole("button", { name: /Dining 4/ }) };
}

it.each([true, false])(
  "opens the returned bill after assignment (existing bill %s)",
  async (existing) => {
    const { api, booking, opened, dining } = await paymentTable();
    if (!existing) api.getPartyBills.mockResolvedValue([]);
    await dining.click();
    await expect
      .poll(() => opened, { timeout: 1500 })
      .toEqual([{ tableId: "t4", seated: true, billId: "wo-4" }]);
    expect(api.getPartyBills).toHaveBeenCalledWith("v1");
    expect(api.assignBookingPayments).toHaveBeenCalledWith(
      booking,
      {
        partyId: "v1",
        expectedPartyRevision: 3,
        ...(existing ? { workingOrderId: "wo-4", revision: 1 } : {}),
      },
      expect.any(String),
    );
  },
);

it("stops before assignment when less is left than the button showed", async () => {
  const { api, booking, dining, opened } = await paymentTable();
  const { waitingDeposit } = await import("../../test/find-bill-fixtures.js");
  api.getBooking.mockResolvedValueOnce({
    booking: { ...booking, payments: [waitingDeposit({ left: "30.00" })] },
    authorizers: [],
  });
  await dining.click();
  await expect
    .element(
      page.getByText(
        "This booking's payments changed after they were shown, so that change can't be made.",
      ),
    )
    .toBeVisible();
  expect(api.assignBookingPayments).not.toHaveBeenCalled();
  expect(opened).toEqual([]);
});

it("retries the same payment after a lost reply even if the bill has changed", async () => {
  const { api, dining, opened, booking } = await paymentTable();
  api.assignBookingPayments.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  await dining.click();
  await expect
    .element(page.getByRole("alert"), { timeout: 1500 })
    .toHaveTextContent("The box did not answer.");
  api.getPartyBills.mockResolvedValue([partyBillOf("v1", "wo-4", 1, { revision: 2 })]);
  api.getBooking.mockResolvedValue({ booking: { ...booking, payments: [] }, authorizers: [] });
  await dining.click();
  await expect
    .poll(() => opened, { timeout: 1500 })
    .toEqual([{ tableId: "t4", seated: true, billId: "wo-4" }]);
  expect(api.assignBookingPayments.mock.calls[1]).toEqual(api.assignBookingPayments.mock.calls[0]);
});

it("sends the newly chosen bill after losing the reply for another bill at the same table", async () => {
  const { api, dining, booking, opened } = await paymentTable();
  api.getPartyBills.mockResolvedValue([
    partyBillOf("v1", "first", 1),
    partyBillOf("v1", "wo-4", 2, { revision: 6 }),
  ]);
  api.assignBookingPayments.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  await dining.click();
  await page.getByText("Bill 1").click();
  await expect.element(page.getByRole("alert")).toHaveTextContent("The box did not answer.");
  await page.getByText("Bill 2").click();
  await expect.poll(() => opened).toEqual([{ tableId: "t4", seated: true, billId: "wo-4" }]);
  expect(api.assignBookingPayments).toHaveBeenLastCalledWith(
    booking,
    { partyId: "v1", expectedPartyRevision: 3, workingOrderId: "wo-4", revision: 6 },
    expect.any(String),
  );
});

it("keeps the payment sheet open on Escape while the box is answering", async () => {
  const { api, dining } = await paymentTable();
  const reply = deferred<{ workingOrderId: string }>();
  api.assignBookingPayments.mockReturnValueOnce(reply.promise);
  await dining.click();
  await expect.poll(() => api.assignBookingPayments.mock.calls.length).toBe(1);
  await userEvent.keyboard("{Escape}");
  reply.reject(new TypeError("Failed to fetch"));
  await expect.element(dining, { timeout: 1500 }).toBeVisible();
  await expect.element(page.getByRole("alert"), { timeout: 1500 }).toBeVisible();
});

it("names the bill's invoice customer when the booking payment belongs to someone else", async () => {
  const { api, dining, opened } = await paymentTable();
  api.assignBookingPayments.mockRejectedValueOnce({
    code: "advance.customer_different",
    legalName: "A & B Ltd",
  });
  await dining.click();
  const alert = page.getByRole("alert");
  await expect
    .element(alert, { timeout: 1500 })
    .toHaveTextContent(
      "This bill's invoice is in the name of A & B Ltd, but the booking's payment is not.",
    );
  expect(alert.element().matches(".form-message")).toBe(true);
  const warning = alert.element().getBoundingClientRect();
  expect(warning.right).toBeLessThanOrEqual(dining.element().getBoundingClientRect().right + 1);
  expect(opened).toEqual([]);
});

it("keeps Back and the tables after a closed bill and replaces the refusal when the party goes", async () => {
  const { api, el, dining } = await paymentTable();
  api.getPartyBills.mockResolvedValueOnce([partyBillOf("v1", "wo-4", 1, { status: "settled" })]);
  await dining.click();
  const closed = page.getByText("Dining 4's bill is closed.");
  await expect.element(closed, { timeout: 1500 }).toBeVisible();
  api.getPartyBills.mockImplementationOnce(async () => {
    el.floor = { tables: [] };
    await el.updateComplete;
    return [];
  });
  await dining.click();
  await expect.element(page.getByText("The party is no longer at this table.")).toBeVisible();
  expect(closed.elements()).toHaveLength(0);
  expect(api.assignBookingPayments).not.toHaveBeenCalled();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect.element(page.getByRole("button", { name: "A table" })).toBeVisible();
});

it("asks even with one open bill among several and applies only the chosen revision", async () => {
  const { api, dining, booking, opened } = await paymentTable();
  api.getPartyBills.mockResolvedValue([
    partyBillOf("v1", "paid", 1, { status: "settled" }),
    partyBillOf("v1", "wo-4", 2, { revision: 6, total: "14.00" }),
  ]);
  api.readCurrentOrders.mockResolvedValue(
    sentCurrent(
      [sentDish("Soup", { workingOrderId: "paid" })],
      [sentGroup("group", [sentDish("Salad", { workingOrderId: "wo-4" })])],
    ),
  );
  await dining.click();
  await expect.element(page.getByText("Dining 4 · Which bill?"), { timeout: 1500 }).toBeVisible();
  expect(page.getByText("Bill 1").elements()).toHaveLength(0);
  await expect.element(page.getByText("Salad")).toBeVisible();
  await expect.element(page.getByText("€14.00")).toBeVisible();
  expect(api.assignBookingPayments).not.toHaveBeenCalled();
  await page.getByText("Bill 2").click();
  await expect.poll(() => opened).toEqual([{ tableId: "t4", seated: true, billId: "wo-4" }]);
  expect(api.assignBookingPayments).toHaveBeenCalledWith(
    booking,
    {
      partyId: "v1",
      expectedPartyRevision: 3,
      workingOrderId: "wo-4",
      revision: 6,
    },
    expect.any(String),
  );
});

it("refreshes a changed bill and waits for another choice before applying the payment", async () => {
  const { api, dining, opened } = await paymentTable();
  const paid = partyBillOf("v1", "paid", 1, { status: "settled" });
  api.getPartyBills
    .mockResolvedValueOnce([paid, partyBillOf("v1", "wo-4", 2, { total: "14.00" })])
    .mockResolvedValue([paid, partyBillOf("v1", "wo-4", 2, { revision: 7, total: "19.00" })]);
  api.assignBookingPayments.mockRejectedValueOnce({ code: "working_order.out_of_date" });
  await dining.click();
  await page.getByText("Bill 2").click();
  await expect
    .element(page.getByRole("alert"))
    .toHaveTextContent("Someone else changed this order.");
  await expect.element(page.getByText("€19.00"), { timeout: 1500 }).toBeVisible();
  expect(api.assignBookingPayments).toHaveBeenCalledTimes(1);
  await page.getByText("Bill 2").click();
  await expect.poll(() => opened).toEqual([{ tableId: "t4", seated: true, billId: "wo-4" }]);
  expect(api.assignBookingPayments).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({ workingOrderId: "wo-4", revision: 7 }),
    expect.any(String),
  );
});

it("does not turn Seat into Move when another waiter assigned the same amount", async () => {
  const { api, booking, dining } = await paymentTable();
  const payments = [{ saleId: "sale-4", left: "40.00" }];
  booking.payments = [];
  booking.move = { fromOrderId: "old", fromRevision: 1, payments };
  await dining.click();
  await expect.element(page.getByText(/This booking's payments changed/)).toBeVisible();
  expect(api.assignBookingPayments).not.toHaveBeenCalled();
});

it.each(["open", "placed"] as const)(
  "retries the %s Counter bill with its original revision and opens it after success",
  async (orderStatus) => {
    const { api, el, booking } = await paymentTable({ orderStatus });
    const opened: unknown[] = [];
    el.addEventListener("open-parked", (event) => opened.push((event as CustomEvent).detail));
    api.assignBookingPayments.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const row = page.getByRole("button", { name: /Lucy/ });
    await row.click({ timeout: 2000 });
    await expect
      .element(page.getByRole("alert"), { timeout: 1500 })
      .toHaveTextContent("The box did not answer.");
    expect(opened).toEqual([]);
    api.getBooking.mockResolvedValue({ booking: { ...booking, payments: [] }, authorizers: [] });
    await row.click({ timeout: 2000 });
    await expect
      .poll(() => opened)
      .toMatchObject([{ id: "wo-4", zoneId: "zone-1", placed: orderStatus === "placed" }]);
    expect(api.assignBookingPayments).toHaveBeenCalledWith(
      booking,
      { workingOrderId: "wo-4", revision: 7 },
      expect.any(String),
    );
    expect(api.assignBookingPayments.mock.calls[1]).toEqual(
      api.assignBookingPayments.mock.calls[0],
    );
  },
);

it("uses the searched table bill and revisions even if the table now has another bill", async () => {
  const { api, booking } = await paymentTable({
    workingOrderId: "original",
    partyId: "v1",
    expectedPartyRevision: 2,
  });
  api.assignBookingPayments.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  const row = page.getByRole("button", { name: /Lucy/ });
  await row.click({ timeout: 2000 });
  await expect.element(page.getByRole("alert")).toHaveTextContent("The box did not answer.");
  await row.click({ timeout: 2000 });
  expect(api.assignBookingPayments.mock.calls[1]).toEqual(api.assignBookingPayments.mock.calls[0]);
  expect(api.assignBookingPayments).toHaveBeenCalledWith(
    booking,
    { workingOrderId: "original", revision: 7, partyId: "v1", expectedPartyRevision: 2 },
    expect.any(String),
  );
});

it("refuses a departed printed bill from search without assigning to the remaining table", async () => {
  const { api } = await paymentTable({
    orderStatus: "placed",
    partyId: "v1",
    departedAt: "2026-10-15T13:00:00Z",
    expectedPartyRevision: 2,
  });
  await page.getByRole("button", { name: /Lucy/ }).click({ timeout: 2000 });
  await expect
    .element(page.getByRole("alert"), { timeout: 1500 })
    .toHaveTextContent("This bill is no longer open: it has been presented, paid or cancelled");
  expect(api.assignBookingPayments).not.toHaveBeenCalled();
  await expect
    .element(page.getByRole("button", { name: "Close message" }), { timeout: 1500 })
    .toBeVisible();
  await page.getByRole("searchbox").fill("Lucy", { timeout: 1500 });
  await expect.element(page.getByRole("alert")).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Back", exact: true }).click({ timeout: 2000 });
  await expect.element(page.getByRole("button", { name: "A table" })).toBeVisible();
});
