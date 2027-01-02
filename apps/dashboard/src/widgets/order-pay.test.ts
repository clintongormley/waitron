import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { paidOrder } from "./order-detail-dialog.test-fixture.js";
import { answered, OWES, shown } from "./order-reopen.test-fixture.js";
import { cleanupWidgets } from "./test-helpers.js";

const receivedLocale = currentLocale();
beforeEach(() => forgetDrawer());
afterEach(() => {
  cleanupWidgets();
  setLocale(receivedLocale);
});
const DRAWER_KEY = "waitron-dashboard-document-printer:drawer";
const forgetDrawer = () => localStorage.removeItem(DRAWER_KEY);

const EDIT = {
  billId: "bill-1",
  editorId: null,
  editorName: null,
  editorVersion: 3,
  draftId: null,
  draftRevision: null,
};
const BAR = { id: "bar", name: "Bar" };
const DINING = { id: "dining", name: "Dining room" };
const TIPPED = { ...OWES, edit: EDIT, tips: "2.00", tipToUse: "2.00", drawers: [BAR, DINING] };
const UNTIPPED = { ...TIPPED, tips: "0.00", tipToUse: undefined };
const PAID = { ...TIPPED, outstanding: "0.00", tipToUse: undefined };
const ID = expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown as string;
const LEFT_OPEN = { open: true };

/** The Pay window of a reopened bill. */
async function paying(money: object = TIPPED, options: { may?: string[] } = {}) {
  const page = await shown(money, { open: true, ...options });
  const pay = page.buttons().find((words) => words.startsWith("Pay "))!;
  await page.press(pay);
  const host = () => page.root.querySelector("dashboard-order-pay");
  await expect.poll(() => host()?.shadowRoot?.querySelector("wt-dialog")).toBeTruthy();
  const inside = <K extends keyof HTMLElementTagNameMap>(selector: K | string) =>
    host()!.shadowRoot!.querySelector<HTMLElementTagNameMap[K]>(selector);
  const settle = async () => {
    await page.el.updateComplete;
    await host()?.updateComplete;
  };
  const main = () => inside<"wt-button">('wt-button[variant="primary"]')!;
  return {
    ...page,
    pay,
    host,
    inside,
    main,
    settle,
    ways: () =>
      [...host()!.shadowRoot!.querySelectorAll("wt-choice-tile")].map((tile) => [
        tile.label,
        tile.hint,
        tile.selected,
      ]),
    red: () => inside<"wt-form-actions">("wt-form-actions")!.error,
    left: () => inside<"p">("[data-left-room]")!.textContent!.trim(),
    choose: async (way: string) => {
      inside<"wt-choice-tile">(`wt-choice-tile[data-way="${way}"]`)!.click();
      await settle();
    },
    type: async (value: string) => {
      inside("wt-price-input")!.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
      await settle();
    },
    drawer: async (value: string) => {
      inside("wt-combobox")!.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
      await settle();
    },
    send: async () => {
      main().click();
      await settle();
    },
  };
}

const NOT_PERMITTED = {
  code: "authorization.not_permitted",
  params: { permission: "payment.take" },
};

it("offers Pay for what a reopened bill owes, above Close bill", async () => {
  const page = await shown(TIPPED, LEFT_OPEN);
  expect(page.buttons()).toEqual(["Pay €2.00", "Close bill"]);
});

it.each([
  ["a closed bill that owes", TIPPED, { open: false }, ["Reopen bill"]],
  ["a reopened bill that owes nothing", PAID, LEFT_OPEN, ["Close bill"]],
  [
    "a bill whose answer does not say who is writing on it",
    { ...TIPPED, edit: undefined },
    LEFT_OPEN,
    ["Close bill"],
  ],
])("offers no Pay on %s", async (_, money, options, buttons) => {
  const page = await shown(money, options);
  expect(page.buttons()).toEqual(buttons);
});

it("offers Pay again once the bill is read after an answer that does not say who is writing", async () => {
  const page = await shown({ edit: EDIT }, LEFT_OPEN);
  const { balance } = paidOrder();
  const refund = { id: "r", state: "completed" };
  Object.assign(page.el.api, {
    refundOrderOverpayment: async () => {
      page.box.money = TIPPED;
      return { refund, balance: { ...balance, ...TIPPED, edit: undefined } };
    },
  });
  await page.press("Refund €5.00");
  page.root.querySelector<HTMLElement>("[data-send-card]")!.click();
  await expect.poll(page.buttons).toEqual(["Pay €2.00", "Close bill"]);
  await page.press("Pay €2.00");
  const pay = page.root.querySelector("dashboard-order-pay")!;
  await pay.updateComplete;
  pay.shadowRoot!.querySelector<HTMLElement>('[data-way="tip"]')!.click();
  await pay.updateComplete;
  pay.shadowRoot!.querySelector<HTMLElement>('wt-button[variant="primary"]')!.click();
  expect(page.sent).toEqual([["tip", "bill-1", expect.objectContaining({ expectedEdit: EDIT })]]);
});

it("keeps Pay, without Close bill, for what a waiting card payment does not cover", async () => {
  const [card] = paidOrder().balance.payments;
  const waiting = { ...card!, id: "w", state: "pending", receivedAt: null };
  const page = await shown(
    {
      ...TIPPED,
      tipToUse: undefined,
      reserved: "1.00",
      outstanding: "1.00",
      payments: [card, waiting],
    },
    LEFT_OPEN,
  );
  expect(page.buttons()).toEqual(["Pay €1.00"]);
});

it("offers no Pay while a refund has no answer", async () => {
  const [card] = paidOrder().balance.payments;
  const refund = { id: "r", state: "pending", appliedAmount: "5.00", tipAmount: "0.00" };
  const refunds = [{ ...refund, createdAt: "2026-09-30T12:00:00Z" }];
  const page = await shown({ ...TIPPED, payments: [{ ...card!, refunds }] }, LEFT_OPEN);
  expect(page.buttons()).toEqual([]);
});

it("opens on what is owed with neither way chosen", async () => {
  const page = await paying();
  expect(page.inside("wt-dialog")!.heading).toBe("Pay €2.00 on Bill 2");
  const field = page.inside("wt-price-input")!;
  expect(field).toMatchObject({ label: "Amount", value: "2.00", required: true, error: "" });
  expect(page.ways()).toEqual([
    ["Cash", "up to €2.00", false],
    ["From tip", "up to €2.00", false],
  ]);
  expect(page.inside("fieldset")!.getAttribute("aria-label")).toBe("Payment method");
  expect(page.inside("fieldset")!.getAttribute("aria-invalid")).toBeNull();
  expect(page.inside("wt-combobox")).toBeNull();
  expect(page.main().textContent!.trim()).toBe("Pay €2.00");
  expect(page.main().disabled).toBe(false);
  expect(page.left()).toBe("");
});

it("spins only Close bill while the bill is being closed, and greys Pay", async () => {
  const page = await shown(TIPPED, LEFT_OPEN);
  await page.press("Close bill");
  expect(page.button("Close bill")).toMatchObject({ loading: true, disabled: false });
  expect(page.button("Pay €2.00")).toMatchObject({ loading: false, disabled: true });
});

it("opens without the reason Close bill was refused", async () => {
  const page = await shown(TIPPED, LEFT_OPEN);
  await page.press("Close bill");
  page.answers[0]!.reject({ code: "bill.changed_since_last_close" });
  await expect.poll(page.line).not.toBe("");
  await page.press("Pay €2.00");
  const pay = page.root.querySelector("dashboard-order-pay")!;
  await pay.updateComplete;
  expect(pay.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
});

it("draws the window in Spanish", async () => {
  const page = await paying();
  await page.choose("cash");
  await page.type("1,00");
  setLocale("es-ES");
  page.el.api.liveData.invalidate([{ type: "bill_payments" }]);
  await expect.poll(() => page.inside("wt-dialog")!.heading).toBe("Cobrar 2,00\u00a0€ en Cuenta 2");
  expect(page.inside("wt-price-input")!.label).toBe(t("sales.amount", "es-ES"));
  expect(page.inside("wt-combobox")!.label).toBe("Destino del efectivo");
  expect(page.main().textContent!.trim()).toBe("Cobrar 1,00\u00a0€");
  expect(page.left()).toBe("Quedan 1,00\u00a0€ por pagar.");
  await page.choose("tip");
  expect(page.main().textContent!.trim()).toBe("Usar 1,00\u00a0€ de la propina");
});

it("turns red and greys the button when neither way is chosen, until one is", async () => {
  const page = await paying();
  await page.send();
  expect(page.sent).toEqual([]);
  expect(page.inside("fieldset")!.getAttribute("aria-invalid")).toBe("true");
  expect(page.inside("fieldset")!.getAttribute("aria-description")).toBeNull();
  expect(page.main().disabled).toBe(true);
  expect(page.host()!.shadowRoot!.activeElement).toBe(page.inside('[data-way="cash"]'));
  await page.choose("tip");
  expect(page.inside("fieldset")!.getAttribute("aria-invalid")).toBeNull();
  expect(page.main().disabled).toBe(false);
});

it.each(["0", "2.01", "x"])("refuses the amount %s beside its field", async (amount) => {
  const page = await paying();
  await page.choose("tip");
  await page.type(amount);
  expect(page.inside("wt-price-input")!.error).toBe("");
  expect(page.main().textContent!.trim()).toBe("Use the tip");
  await page.send();
  expect(page.sent).toEqual([]);
  expect(page.inside("wt-price-input")!.error).toBe("The amount must be over 0 and up to €2.00.");
  expect(page.main().disabled).toBe(true);
  expect(page.host()!.shadowRoot!.activeElement).toBe(page.inside("wt-price-input"));
  await page.type("2");
  expect(page.inside("wt-price-input")!.error).toBe("");
  expect(page.main().disabled).toBe(false);
});

it("turns an empty amount red without a sentence", async () => {
  const page = await paying(UNTIPPED);
  await page.type("");
  expect(page.main().textContent!.trim()).toBe("Pay");
  await page.send();
  const field = page.inside("wt-price-input")!;
  await field.updateComplete;
  expect(field.error).not.toBe("");
  expect(field.shadowRoot!.querySelector("input")!.getAttribute("aria-invalid")).toBe("true");
  expect(field.shadowRoot!.textContent).not.toContain("The amount must be");
});

it("uses the tip, closes the window and shows the closed bill with its heading focused", async () => {
  const page = await paying();
  const heading = vi.spyOn(page.root.querySelector("wt-dialog")!, "focusHeading");
  await page.choose("tip");
  expect(page.main().textContent!.trim()).toBe("Use €2.00 of the tip");
  await page.send();
  expect(page.sent).toEqual([
    [
      "tip",
      "bill-1",
      { submissionId: ID, amount: "2.00", outstanding: "2.00", expectedEdit: EDIT },
    ],
  ]);
  const at = "2026-09-30T13:00:00Z";
  const [card] = paidOrder().balance.payments;
  const used = { ...card!, id: "u", method: "cash", fromTip: true, applied: "2.00", by: "Marta" };
  page.box.open = false;
  page.box.money = {
    ...PAID,
    tips: "0.00",
    payments: [card, used],
    tipsUsed: [{ id: "u", at, by: "Marta", amount: "2.00" }],
  };
  page.answers[0]!.resolve();
  await expect.poll(page.host).toBeNull();
  expect(page.buttons()).toEqual(["Reopen bill"]);
  const rows = [...page.root.querySelectorAll("[data-history]")] as unknown as { label: string }[];
  expect(rows.map((row) => row.label)).toContain("€2.00 of the tip used for the bill");
  await expect.poll(() => heading.mock.calls.length).toBeGreaterThan(0);
  expect(page.root.activeElement).toBe(page.root.querySelector("wt-dialog"));
});

it("puts cash in the drawer chosen, and offers the last one used first next time", async () => {
  const page = await paying();
  await page.choose("cash");
  expect(page.inside("wt-combobox")).toMatchObject({ label: "Cash to", value: "", invalid: false });
  await page.send();
  expect(page.sent).toEqual([]);
  expect(page.inside("wt-combobox")!.invalid).toBe(true);
  expect(page.main().disabled).toBe(true);
  expect(page.host()!.shadowRoot!.activeElement).toBe(page.inside("wt-combobox"));
  await page.drawer("dining");
  await page.type("0.50");
  await page.send();
  expect(page.sent).toEqual([
    ["cash", "bill-1", { submissionId: ID, amount: "0.50", drawer: "dining", expectedEdit: EDIT }],
  ]);
  expect(localStorage.getItem(DRAWER_KEY)).toBeNull();
  page.box.money = { ...TIPPED, outstanding: "1.50", tipToUse: "1.50" };
  page.answers[0]!.resolve();
  await expect.poll(page.buttons).toEqual(["Pay €1.50", "Close bill"]);
  await expect.poll(page.host).toBeNull();
  await page.press("Pay €1.50");
  await page.settle();
  expect(page.inside("wt-price-input")!.value).toBe("1.50");
  await page.choose("cash");
  expect(page.inside("wt-combobox")!.value).toBe("dining");
});

it.each([
  ["cash", "bar"],
  ["tip", undefined],
])("offers no Pay after a part paid by %s until the bill is read again", async (way, drawer) => {
  const page = await paying();
  await page.choose(way);
  if (drawer) await page.drawer(drawer);
  await page.type("0.50");
  await page.send();
  const { getOrderMoney } = page.el.api;
  const failed = vi.fn(() => Promise.reject({ code: "connection.timed_out" }));
  Object.assign(page.el.api, { getOrderMoney: failed });
  page.answers[0]!.resolve();
  await expect.poll(page.host).toBeNull();
  await expect.poll(() => page.button("Close bill")).toMatchObject({ disabled: false });
  expect(failed).toHaveBeenCalled();
  expect(page.buttons()).toEqual(["Close bill"]);
  expect(page.root.querySelector(".first-read-notice")!.textContent).toContain("Try again");
  page.box.money = { ...TIPPED, outstanding: "1.50", tipToUse: "1.50" };
  Object.assign(page.el.api, { getOrderMoney });
  page.el.api.liveData.invalidate([{ type: "bill_payments" }]);
  await expect.poll(page.buttons).toEqual(["Pay €1.50", "Close bill"]);
  expect(page.sent).toHaveLength(1);
});

/** Answers every later read of the bill's money, or of the bill, only when the test says. */
function holdReads(page: Awaited<ReturnType<typeof paying>>, name: "getOrder" | "getOrderMoney") {
  const read = page.el.api[name] as (id: string) => Promise<unknown>;
  const held: { answer(): void; fail(): void }[] = [];
  Object.assign(page.el.api, {
    [name]: (id: string) =>
      new Promise((resolve, reject) => {
        held.push({
          answer: () => resolve(read(id)),
          fail: () => reject({ code: "connection.timed_out" }),
        });
      }),
  });
  return { held, release: () => Object.assign(page.el.api, { [name]: read }) };
}

async function payingPartInCash() {
  const page = await paying();
  await page.choose("cash");
  await page.drawer("bar");
  await page.type("0.50");
  await page.send();
  return page;
}

it("offers no Pay after a part payment when the bill changes again before its money is read", async () => {
  const page = await payingPartInCash();
  const money = holdReads(page, "getOrderMoney");
  page.answers[0]!.resolve();
  await expect.poll(() => money.held.length).toBe(2);
  page.el.api.liveData.invalidate([{ type: "print_jobs" }]);
  await expect.poll(() => money.held.length).toBe(3);
  await expect.poll(() => page.button("Close bill")).toMatchObject({ disabled: false });
  expect(page.buttons()).toEqual(["Close bill"]);
  expect(page.host()).toBeNull();
  for (const read of money.held) read.fail();
  await expect.poll(() => page.root.querySelector(".first-read-notice")).not.toBeNull();
  expect(page.buttons()).toEqual(["Close bill"]);
  page.box.money = { ...TIPPED, outstanding: "1.50", tipToUse: "1.50" };
  money.release();
  page.el.api.liveData.invalidate([{ type: "bill_payments" }]);
  await expect.poll(page.buttons).toEqual(["Pay €1.50", "Close bill"]);
  expect(page.sent).toHaveLength(1);
});

it("offers no Pay after a part payment when a read from before it lands and the next one fails", async () => {
  const page = await payingPartInCash();
  const money = holdReads(page, "getOrderMoney");
  const order = holdReads(page, "getOrder");
  page.el.api.liveData.invalidate([{ type: "devices" }]);
  await expect.poll(() => money.held.length).toBe(1);
  page.answers[0]!.resolve();
  await expect.poll(() => order.held.length).toBe(1);
  money.held[0]!.answer();
  await expect.poll(() => money.held.length).toBe(2);
  order.held[0]!.answer();
  await expect.poll(() => money.held.length).toBe(3);
  money.held[2]!.fail();
  await expect.poll(() => page.button("Close bill")).toMatchObject({ disabled: false });
  expect(page.buttons()).toEqual(["Close bill"]);
});

it("takes a part and then the rest", async () => {
  const edit = { ...EDIT, editorVersion: 4 };
  const page = await paying();
  await page.choose("cash");
  await page.drawer("bar");
  await page.type("1");
  expect(page.left()).toBe("€1.00 left to pay.");
  expect(page.ways()).toEqual([
    ["Cash", "up to €2.00", true],
    ["From tip", "up to €2.00", false],
  ]);
  expect(page.main().textContent!.trim()).toBe("Pay €1.00");
  await page.send();
  page.box.money = { ...TIPPED, outstanding: "1.00", tipToUse: "1.00", edit };
  page.answers[0]!.resolve();
  await expect.poll(page.buttons).toEqual(["Pay €1.00", "Close bill"]);
  await expect.poll(() => page.root.activeElement?.textContent?.trim()).toBe("Pay €1.00");
  await page.press("Pay €1.00");
  await page.settle();
  expect(page.left()).toBe("");
  await page.choose("tip");
  await page.send();
  expect(page.sent[1]![2]).toEqual({
    submissionId: ID,
    amount: "1.00",
    outstanding: "1.00",
    expectedEdit: edit,
  });
  const first = page.sent[0]![2] as { submissionId: string };
  expect(page.sent[1]![2]).not.toMatchObject({ submissionId: first.submissionId });
});

it("uses a tip smaller than what is owed, leaving the amount as typed", async () => {
  const page = await paying({ ...TIPPED, tips: "1.00", tipToUse: "1.00" });
  expect(page.ways().map(([, hint]) => hint)).toEqual(["up to €2.00", "up to €1.00"]);
  await page.choose("tip");
  expect(page.inside("wt-price-input")!.value).toBe("2.00");
  expect(page.main().textContent!.trim()).toBe("Use €1.00 of the tip");
  expect(page.left()).toBe("€1.00 left to pay.");
  await page.type("0.25");
  expect(page.main().textContent!.trim()).toBe("Use €0.25 of the tip");
  await page.type("2");
  await page.choose("cash");
  expect(page.main().textContent!.trim()).toBe("Pay €2.00");
  await page.choose("tip");
  await page.send();
  expect(page.sent[0]![2]).toMatchObject({ amount: "1.00", outstanding: "2.00" });
});

it("offers a tip larger than what is owed only up to what is owed", async () => {
  const page = await paying({ ...TIPPED, tips: "5.00" });
  expect(page.ways()[1]).toEqual(["From tip", "up to €2.00", false]);
});

it.each([
  ["a card payment waits", { reserved: "1.00", outstanding: "1.00" }, "Pay €1.00"],
  ["the box would refuse it", {}, "Pay €2.00"],
])("offers no From tip while %s, though the bill holds one", async (_, more, button) => {
  const page = await paying({ ...TIPPED, ...more, tipToUse: undefined });
  expect(page.ways()).toEqual([]);
  expect(page.inside("p[data-way]")!.textContent!.trim()).toBe("Cash");
  expect(page.main().textContent!.trim()).toBe(button);
});

it("offers no more of the tip than the box says may be used", async () => {
  const page = await paying({ ...TIPPED, tips: "5.00", tipToUse: "0.75" });
  expect(page.ways()[1]).toEqual(["From tip", "up to €0.75", false]);
  await page.choose("tip");
  expect(page.main().textContent!.trim()).toBe("Use €0.75 of the tip");
  expect(page.left()).toBe("€1.25 left to pay.");
});

it("shows Cash as plain text with its only drawer when the bill holds no tip", async () => {
  const page = await paying({ ...UNTIPPED, drawers: [BAR] });
  expect(page.ways()).toEqual([]);
  expect(page.inside("p[data-way]")!.textContent!.trim()).toBe("Cash");
  expect(page.inside("wt-combobox")!.value).toBe("bar");
  await page.send();
  expect(page.sent[0]).toEqual([
    "cash",
    "bill-1",
    { submissionId: ID, amount: "2.00", drawer: "bar", expectedEdit: EDIT },
  ]);
});

it("stands Cash to 8 px under Cash when that is the only way", async () => {
  const page = await paying({ ...UNTIPPED, drawers: [BAR] });
  const field = page.inside("wt-combobox")!;
  await field.updateComplete;
  const way = page.inside("p[data-way]")!.getBoundingClientRect();
  expect(field.getBoundingClientRect().top - way.bottom).toBeCloseTo(8, 0);
});

it.each([
  ["no drawers", []],
  ["no answer about them", undefined],
])("leaves out Cash to, and the drawer in the request, with %s", async (_, drawers) => {
  const page = await paying({ ...TIPPED, drawers });
  await page.send();
  await page.choose("cash");
  expect(page.inside("wt-combobox")).toBeNull();
  expect(page.main().disabled).toBe(false);
  await page.send();
  expect(page.sent[0]![2]).toStrictEqual({
    submissionId: ID,
    amount: "2.00",
    expectedEdit: EDIT,
  });
  page.answers[0]!.resolve();
  await expect.poll(page.host).toBeNull();
  expect(localStorage.getItem(DRAWER_KEY)).toBeNull();
});

it.each([
  ["drawers", [BAR, DINING]],
  ["no drawers", []],
])("keeps its height when a way is chosen or a part is typed, with %s", async (_, drawers) => {
  const page = await paying({ ...TIPPED, drawers });
  const height = () =>
    page.inside("wt-dialog")!.shadowRoot!.querySelector("dialog")!.getBoundingClientRect().height;
  await page.inside("wt-price-input")!.updateComplete;
  const before = height();
  for (const way of ["cash", "tip"]) {
    await page.choose(way);
    await page.inside("wt-combobox")?.updateComplete;
    expect(height(), way).toBeCloseTo(before, 0);
  }
  await page.type("1");
  expect(height()).toBeCloseTo(before, 0);
});

it("spins the pressed button, greys the others and takes no second press", async () => {
  const page = await paying();
  await page.choose("cash");
  await page.drawer("bar");
  await page.send();
  await page.send();
  expect(page.sent).toHaveLength(1);
  expect(page.main().loading).toBe(true);
  expect(page.inside("wt-price-input")!.disabled).toBe(true);
  expect(page.inside("wt-combobox")!.disabled).toBe(true);
  expect(page.inside<"wt-button">('wt-button[slot="cancel"]')!.disabled).toBe(true);
  expect(await page.inside("wt-dialog")!.requestClose("escape")).toBe(false);
  expect(page.button("Close bill")).toMatchObject({ loading: false, disabled: true });
});

it("stays open until the closed bill has been read", async () => {
  const page = await paying();
  const { getOrderMoney } = page.el.api;
  let read: (() => void) | undefined;
  Object.assign(page.el.api, {
    getOrderMoney: (id: string) =>
      new Promise<void>((done) => (read = done)).then(() => getOrderMoney(id)),
  });
  await page.choose("tip");
  await page.send();
  page.box.open = false;
  page.box.money = PAID;
  page.answers[0]!.resolve();
  await expect.poll(() => page.root.querySelector("wt-dialog")!.description).not.toContain("Reop");
  expect(page.main().loading).toBe(true);
  await expect.poll(() => read).toBeDefined();
  read!();
  await expect.poll(page.host).toBeNull();
});

it.each([
  "bill.changed",
  "bill.changed_since_last_close",
  "draft.taken_over",
  "draft.out_of_date",
  "bill.unsent_dishes",
  "bill.not_reopened",
  "authorization.not_permitted",
])("says why above its own buttons when the box refuses with %s", async (code) => {
  const page = await paying();
  await page.choose("tip");
  await page.type("1");
  await page.send();
  page.answers[0]!.reject({ code });
  const why = codeMessage(code);
  expect(why).not.toBe(codeMessage("unknown.code"));
  await expect.poll(page.red).toBe(why);
  expect(page.line()).toBe("");
  expect(page.signIn).not.toHaveBeenCalled();
  expect(page.inside("wt-price-input")!.value).toBe("1");
  expect(page.ways()[1]![2]).toBe(true);
  expect(page.main()).toMatchObject({ loading: false, disabled: false });
  await page.choose("cash");
  expect(page.red()).toBe("");
});

it("says under Cash to that the drawer chosen is unavailable, and asks for another", async () => {
  const page = await paying();
  await page.choose("cash");
  await page.drawer("bar");
  await page.send();
  page.box.money = { ...TIPPED, drawers: [DINING, { id: "office", name: "Office" }] };
  page.answers[0]!.reject({ code: "drawer.assignment_changed" });
  await expect.poll(() => page.main().loading).toBe(false);
  expect(page.inside("wt-combobox")).toMatchObject({
    value: "",
    error: "That drawer is unavailable.",
  });
  expect(page.red()).toBe("");
  expect(page.main().disabled).toBe(true);
  await expect.poll(() => page.host()!.shadowRoot!.activeElement).toBe(page.inside("wt-combobox"));
  await page.drawer("dining");
  expect(page.inside("wt-combobox")!.error).toBe("");
  await page.send();
  expect(page.sent[1]![2]).toMatchObject({ drawer: "dining" });
});

it("leaves the focus where it was when the box refuses cash for another reason", async () => {
  const page = await paying();
  await page.choose("cash");
  await page.drawer("bar");
  page.main().focus();
  await page.send();
  page.answers[0]!.reject({ code: "bill.changed" });
  await expect.poll(page.red).toBe(codeMessage("bill.changed"));
  await page.settle();
  await new Promise((done) => setTimeout(done));
  expect(page.host()!.shadowRoot!.activeElement).not.toBe(page.inside("wt-combobox"));
  expect(page.inside("wt-combobox")!.error).toBe("");
});

it.each([
  ["the last one used", [BAR, DINING]],
  ["the only one", [BAR]],
])("does not take the drawer left when %s has gone", async (_, drawers) => {
  localStorage.setItem(DRAWER_KEY, "bar");
  const page = await paying({ ...TIPPED, drawers });
  await page.choose("cash");
  expect(page.inside("wt-combobox")!.value).toBe("bar");
  page.box.money = { ...TIPPED, drawers: [DINING] };
  page.el.api.liveData.invalidate([{ type: "bill_payments" }]);
  await expect.poll(() => page.inside("wt-combobox")!.value).toBe("");
  await page.send();
  expect(page.sent).toEqual([]);
  expect(page.inside("wt-combobox")!.error).toBe("That drawer is unavailable.");
});

it("sends the drawer chosen when the last one goes, and says above the buttons that it is unavailable", async () => {
  const page = await paying();
  await page.choose("cash");
  await page.drawer("bar");
  page.box.money = { ...TIPPED, drawers: [] };
  page.el.api.liveData.invalidate([{ type: "printers" }]);
  await expect.poll(() => page.inside("wt-combobox")).toBeNull();
  for (const press of [0, 1]) {
    await page.send();
    expect(page.sent[press]).toEqual([
      "cash",
      "bill-1",
      { submissionId: ID, amount: "2.00", drawer: "bar", expectedEdit: EDIT },
    ]);
    page.answers[press]!.reject({ code: "drawer.assignment_changed" });
    await expect.poll(page.red).toBe("That drawer is unavailable.");
    await expect.poll(() => page.main().loading).toBe(false);
  }
});

it("says above the buttons that the drawer is unavailable when none is left", async () => {
  const page = await paying();
  await page.choose("cash");
  await page.drawer("bar");
  await page.send();
  page.box.money = { ...TIPPED, drawers: [] };
  page.answers[0]!.reject({ code: "drawer.assignment_changed" });
  await expect.poll(page.red).toBe("That drawer is unavailable.");
  expect(page.inside("wt-combobox")).toBeNull();
});

it("takes no cash for From tip chosen once it is no longer offered, until Cash is chosen", async () => {
  localStorage.setItem(DRAWER_KEY, "bar");
  const page = await paying();
  await page.choose("tip");
  page.box.money = { ...TIPPED, tipToUse: undefined };
  page.el.api.liveData.invalidate([{ type: "bill_payments" }]);
  await expect.poll(page.ways).toEqual([
    ["Cash", "up to €2.00", false],
    ["From tip", "", false],
  ]);
  expect(page.inside("[data-way-reason]")!.textContent).toBe("Someone else changed this bill.");
  await page.send();
  expect(page.sent).toEqual([]);
  expect(page.inside("fieldset")!.getAttribute("aria-invalid")).toBe("true");
  await page.choose("cash");
  await page.send();
  expect(page.sent).toEqual([
    ["cash", "bill-1", { submissionId: ID, amount: "2.00", drawer: "bar", expectedEdit: EDIT }],
  ]);
});

it("keeps From tip chosen, with nothing red, when the bill is read before the payment's answer", async () => {
  const page = await paying();
  await page.choose("tip");
  await page.send();
  page.box.money = PAID;
  page.el.api.liveData.invalidate([{ type: "bill_payments" }]);
  await expect.poll(() => page.inside("wt-dialog")!.heading).toBe("Pay €0.00 on Bill 2");
  expect(page.ways()[1]![2]).toBe(true);
  expect(page.inside("[data-way-reason]")).toBeNull();
  expect(page.inside("wt-price-input")!.error).toBe("");
});

it("follows what the bill owes while nothing was typed", async () => {
  const page = await paying();
  page.box.money = { ...TIPPED, outstanding: "1.50", tipToUse: "1.50" };
  page.el.api.liveData.invalidate([{ type: "bill_payments" }]);
  await expect.poll(() => page.inside("wt-price-input")!.value).toBe("1.50");
  expect(page.inside("wt-dialog")!.heading).toBe("Pay €1.50 on Bill 2");
});

it("closes when the bill stops owing, and keeps the box's refusal on the bill", async () => {
  const page = await paying();
  await page.choose("tip");
  await page.send();
  page.box.open = false;
  page.box.money = PAID;
  page.answers[0]!.reject({ code: "bill.not_reopened" });
  await expect.poll(page.host).toBeNull();
  expect(page.line()).toBe(codeMessage("bill.not_reopened"));
  await expect.poll(() => page.root.activeElement).toBe(page.root.querySelector("wt-dialog"));
  page.box.open = true;
  page.box.money = TIPPED;
  page.el.api.liveData.invalidate([{ type: "working_orders" }]);
  await expect.poll(page.buttons).toEqual(["Pay €2.00", "Close bill"]);
  expect(page.host()).toBeNull();
});

it.each(["connection.timed_out", "server.internal"])(
  "sends the first request again after no answer (%s), whatever the bill owes by then",
  async (code) => {
    const page = await paying();
    await page.choose("cash");
    await page.drawer("bar");
    await page.type("1");
    await page.send();
    const body = structuredClone(page.sent[0]);
    await page.type("2");
    await page.choose("tip");
    page.box.money = {
      ...TIPPED,
      outstanding: "1.00",
      tipToUse: "1.00",
      edit: { ...EDIT, editorVersion: 9 },
    };
    page.answers[0]!.reject({ code });
    await expect.poll(page.line).toBe("The box did not answer.");
    await expect.poll(page.host).toBeNull();
    expect(page.buttons()).toEqual([]);
    await page.press("Check again");
    expect(page.button("Check again")!.loading).toBe(true);
    expect(page.sent[1]).toEqual(body);
    page.answers[1]!.resolve();
    await expect.poll(page.buttons).toEqual(["Pay €1.00", "Close bill"]);
    expect(page.line()).toBe("");
    expect(page.button("Check again")).toBeUndefined();
    expect(localStorage.getItem(DRAWER_KEY)).toBe("bar");
  },
);

it("moves the focus to the heading with no answer", async () => {
  const page = await paying();
  await page.choose("tip");
  await page.send();
  page.answers[0]!.reject({ code: "connection.timed_out" });
  await expect.poll(page.host).toBeNull();
  await expect.poll(() => page.root.activeElement).toBe(page.root.querySelector("wt-dialog"));
});

it("drops Check again once the bill shows as closed, with its heading focused", async () => {
  const page = await paying();
  await page.choose("tip");
  await page.send();
  page.answers[0]!.reject({ code: "connection.timed_out" });
  await expect.poll(() => page.button("Check again")).toBeDefined();
  page.button("Close")!.focus();
  page.box.open = false;
  page.box.money = PAID;
  page.el.api.liveData.invalidate([{ type: "working_orders" }]);
  await expect.poll(page.buttons).toEqual(["Reopen bill"]);
  expect(page.line()).toBe("");
  await expect.poll(() => page.root.activeElement).toBe(page.root.querySelector("wt-dialog"));
});

it("signs in on the spot and sends the same payment again", async () => {
  const page = await paying(TIPPED, { may: [] });
  await page.choose("cash");
  await page.drawer("bar");
  await page.send();
  const asking = page.host();
  page.answers[0]!.reject(NOT_PERMITTED);
  await answered(page.answers, 2);
  expect(page.signIn).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      permission: "payment.take",
      title: "permission_sign_in.take_payment",
      handOver: expect.objectContaining({ draft: asking }),
    }),
  );
  expect(page.sent[1]).toEqual(page.sent[0]);
});

it("keeps what was typed when the person does not sign in", async () => {
  const page = await paying(TIPPED, { may: [] });
  page.signIn.mockResolvedValueOnce("stopped");
  await page.choose("tip");
  await page.type("1");
  await page.send();
  page.answers[0]!.reject(NOT_PERMITTED);
  await expect.poll(() => page.main().loading).toBe(false);
  expect(page.sent).toHaveLength(1);
  expect(page.red()).toBe("");
  expect(page.inside("wt-price-input")!.value).toBe("1");
  expect(page.ways()[1]![2]).toBe(true);
});

it("sends the payment from the bill drawn again after the sign-in, with Pay spinning", async () => {
  const page = await paying(TIPPED, { may: [] });
  await page.choose("tip");
  await page.send();
  page.signIn.mockImplementationOnce(async (asked) => {
    page.el.remove();
    await page.signIn(asked);
    return "signed-in";
  });
  page.answers[0]!.reject(NOT_PERMITTED);
  await expect.poll(() => page.signIn.mock.calls.length).toBe(2);
  const el = await page.mount();
  await answered(page.answers, 2);
  expect(page.sent[1]).toEqual(page.sent[0]);
  const [pay, close] = [...el.shadowRoot!.querySelectorAll("wt-button")].filter((button) =>
    button.matches(".payments > *"),
  );
  await expect.poll(() => pay).toMatchObject({ loading: true, disabled: false });
  expect(close).toMatchObject({ loading: false, disabled: true });
});

it.each([
  ["answers", undefined],
  ["refuses", { code: "bill.changed" }],
  ["does not answer", { code: "connection.timed_out" }],
])("says nothing on another bill when the box %s the first one's payment", async (_, error) => {
  const page = await paying();
  await page.choose("tip");
  await page.send();
  page.el.orderId = "bill-2";
  await expect.poll(() => page.button("Reopen bill")?.disabled).toBe(true);
  expect(page.host()).toBeNull();
  const close = page.button("Close")!;
  close.focus();
  if (error) page.answers[0]!.reject(error);
  else page.answers[0]!.resolve();
  await expect.poll(() => page.button("Reopen bill")?.disabled).toBe(false);
  expect(page.line()).toBe("");
  expect(page.root.activeElement).toBe(close);
});

it("opens without the Pay window after the bill was closed on screen before the answer", async () => {
  const page = await paying();
  await page.choose("tip");
  await page.send();
  page.el.orderId = null;
  await page.el.updateComplete;
  page.answers[0]!.reject({ code: "connection.timed_out" });
  await new Promise((done) => setTimeout(done));
  page.el.orderId = "bill-1";
  await expect.poll(page.line).toBe("The box did not answer.");
  expect(page.host()).toBeNull();
  await page.press("Check again");
  expect(page.sent[1]).toEqual(page.sent[0]);
});

it("returns to Pay when the window is cancelled, and leaves the bill's window open", async () => {
  const page = await paying();
  const closed = vi.fn();
  page.el.addEventListener("wt-close", closed);
  page.inside<"wt-button">('wt-button[slot="cancel"]')!.click();
  await expect.poll(page.host).toBeNull();
  await expect.poll(() => page.root.activeElement?.textContent?.trim()).toBe("Pay €2.00");
  expect(closed).not.toHaveBeenCalled();
  expect(page.sent).toEqual([]);
});

it("leaves no refusal on the bill once its window is cancelled", async () => {
  const page = await paying();
  await page.choose("tip");
  await page.send();
  page.answers[0]!.reject({ code: "bill.changed" });
  await expect.poll(page.red).toBe(codeMessage("bill.changed"));
  page.inside<"wt-button">('wt-button[slot="cancel"]')!.click();
  await expect.poll(page.host).toBeNull();
  expect(page.line()).toBe("");
});

it.each([
  ["Pay when the reopened bill owes", TIPPED, "Pay €2.00"],
  ["Close bill when it stands alone", PAID, "Close bill"],
])("moves the focus after Reopen bill to %s", async (_, money, next) => {
  const page = await shown(money);
  await page.press("Reopen bill");
  page.answers[0]!.resolve();
  await expect.poll(() => page.root.activeElement?.textContent?.trim()).toBe(next);
});

it("reads the bill again until a payment's drawer has answered", async () => {
  const [card] = paidOrder().balance.payments;
  const cash = (opening: string) => ({
    ...card!,
    id: "c",
    method: "cash",
    applied: "2.00",
    drawer: { name: "Bar", opening },
  });
  const page = await shown({ ...PAID, payments: [card, cash("done")] });
  const invalidate = vi.spyOn(page.el.api.liveData, "invalidate");
  vi.useFakeTimers();
  try {
    page.box.money = { ...PAID, payments: [card, cash("waiting")] };
    page.el.api.liveData.invalidate([{ type: "bill_payments" }]);
    invalidate.mockClear();
    await vi.advanceTimersByTimeAsync(5_100);
    expect(invalidate).toHaveBeenCalledWith([{ type: "print_jobs" }]);
    page.box.money = { ...PAID, payments: [card, cash("failed")] };
    await vi.advanceTimersByTimeAsync(5_100);
    expect(page.root.querySelector(".payments")!.textContent).toContain("Drawer didn’t open");
    invalidate.mockClear();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(invalidate).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});
