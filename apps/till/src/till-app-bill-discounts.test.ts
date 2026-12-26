import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { appRefusal } from "../test/order-refusal.js";
import type { PendingDiscountView } from "@waitron/shared";
import { TillApp } from "./till-app.js";
import { frames } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, mountWidget, pageAt, resetPage } from "./widgets/test-helpers.js";
import { setLocale } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { TillBillDiscountRow } from "./widgets/bill-discount-row.js";
import {
  invoiceOf,
  bill120,
  billOf,
  emit,
  flush,
  line,
  lock,
  openTable,
  orderTakingTill,
  resetBillPayDrafts,
  stubApi,
} from "../test/bill-pay-app.js";
import { menu } from "../test/allergy-app-fixture.js";
import { retrievedCounterOrder } from "../test/invoice-choice-requests-app.js";

import { expectPinInMiddle } from "./till-app-discounts.test-helpers.js";

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);
afterEach(resetPage);

const tenPercent: PendingDiscountView = {
  id: "d-10",
  lines: [],
  target: { kind: "bill" },
  action: "discount_percent",
  percentBp: 1000,
  amount: null,
  takes: "12.00",
  holds: "yes",
  origin: "given",
  reasonName: "Regular",
};

const footRows = (root: ParentNode) => [
  ...root.querySelectorAll<TillBillDiscountRow>("[data-bill-discounts] till-bill-discount-row"),
];
const removeOf = (row: TillBillDiscountRow) =>
  row.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-discount-remove]")!;

it("Remove on the table's foot sends the discount's id with the bill's revision, reads the bill again without a confirmation", async () => {
  const getPartyBills = vi
    .fn()
    .mockResolvedValueOnce([billOf({ discounts: [tenPercent], total: "108.00" })])
    .mockResolvedValue([billOf()]);
  const api = stubApi({
    getPartyBills,
    getTabLines: vi.fn().mockResolvedValue({ lines: bill120, revision: 0 }),
    removeDiscount: vi.fn().mockResolvedValue({ revision: 1, party: { id: "v1", revision: 4 } }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  const order = await openTable(el);
  const [row] = footRows(order.shadowRoot!);
  await row!.updateComplete;
  expect(row!.label).toBe("Discount");
  const readsBefore = getPartyBills.mock.calls.length;

  removeOf(row!).click();
  await flush(el, 6);

  expect(api.removeDiscount).toHaveBeenCalledExactlyOnceWith(
    "wo-4",
    "d-10",
    {
      expectedRevision: 0,
      expectedEdit: expect.objectContaining({ billId: "wo-4" }),
      submissionId: expect.any(String),
    },
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  );
  expect(getPartyBills.mock.calls.length).toBeGreaterThan(readsBefore);
  expect(footRows(order.shadowRoot!)).toEqual([]);
  expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
});

it("Remove under a table's dish sends that dish's own discount, drawn as Discount", async () => {
  const onPaella: PendingDiscountView = {
    ...tenPercent,
    id: "d-paella",
    target: { kind: "line", lineId: "line-1" },
    lines: [{ lineId: "line-1", takes: "4.00" }],
    takes: "4.00",
  };
  const api = stubApi({
    getPartyBills: vi
      .fn()
      .mockResolvedValueOnce([billOf({ discounts: [onPaella], total: "116.00" })])
      .mockResolvedValue([billOf()]),
    getTabLines: vi.fn().mockResolvedValue({ lines: bill120, revision: 0 }),
    removeDiscount: vi.fn().mockResolvedValue({ revision: 1, party: { id: "v1", revision: 4 } }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  const order = await openTable(el);
  const row = order.shadowRoot!.querySelector<TillBillDiscountRow>(
    '[data-sent-fallback-line="line-1"] > till-bill-discount-row',
  )!;
  await row.updateComplete;
  expect(row.label).toBe("Discount");
  expect(footRows(order.shadowRoot!)).toEqual([]);

  removeOf(row).click();
  await flush(el, 6);

  expect(api.removeDiscount).toHaveBeenCalledExactlyOnceWith(
    "wo-4",
    "d-paella",
    expect.objectContaining({ expectedRevision: 0 }),
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  );
  expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
});

const refusals = ["bill.payment_in_flight", "authorization.not_permitted"];
it.each(refusals)("Remove keeps the discount on %s", async (code) => {
  const api = stubApi({
    getPartyBills: vi
      .fn()
      .mockResolvedValue([billOf({ discounts: [tenPercent], total: "108.00" })]),
    removeDiscount: vi.fn().mockRejectedValue({ code }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  const order = await openTable(el);

  removeOf(footRows(order.shadowRoot!)[0]!).click();
  await flush(el, 6);

  expect(appRefusal(el)!.textContent).toContain(codeMessage(code));
  expect(footRows(order.shadowRoot!).map((row) => row.label)).toEqual(["Discount"]);
  expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
});

it("a Remove the box does not answer is sent again, as the till's other bill writes are, and its answer is taken", async () => {
  const getPartyBills = vi
    .fn()
    .mockResolvedValueOnce([billOf({ discounts: [tenPercent], total: "108.00" })])
    .mockResolvedValue([billOf()]);
  const api = stubApi({
    getPartyBills,
    getTabLines: vi.fn().mockResolvedValue({ lines: bill120, revision: 0 }),
    removeDiscount: vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue({ revision: 1, party: { id: "v1", revision: 4 } }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  const order = await openTable(el);

  removeOf(footRows(order.shadowRoot!)[0]!).click();
  await vi.waitFor(() => expect(api.removeDiscount).toHaveBeenCalledTimes(2), { timeout: 3000 });
  await flush(el, 6);

  const [first, second] = vi.mocked(api.removeDiscount).mock.calls;
  expect(first![2]).toMatchObject({ submissionId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
  expect(second!.slice(0, 3)).toEqual(first!.slice(0, 3));
  expect(appRefusal(el)).toBeNull();
  expect(footRows(order.shadowRoot!)).toEqual([]);
  expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
});

async function placedDiscount(invoice?: ReturnType<typeof invoiceOf>) {
  const placed = {
    zoneId: null,
    kitchenNote: { scope: { workingOrderId: "wo-42" }, note: null, revision: 0, ownerRevision: 2 },
    id: "wo-42",
    orderNumber: 42,
    label: null,
    revision: 2,
    expectedEdit: null,
    total: "10.80",
    discounts: [{ ...tenPercent, takes: "1.20" }],
    lines: [
      {
        workingOrderLineId: "l-beer",
        menuItemId: "offer-beer",
        productId: "product-offer-beer",
        quantity: "1.000",
      },
      {
        workingOrderLineId: "l-steak",
        menuItemId: "offer-steak",
        productId: "product-offer-steak",
        quantity: "1.000",
      },
      {
        workingOrderLineId: "l-flan",
        menuItemId: "offer-flan",
        productId: "product-offer-flan",
        quantity: "1.000",
      },
    ],
  };
  const sentAt = "2026-11-29T21:38:00.000Z";
  const offered = menu("v1", { Beer: "1.80", Steak: "6.50", Flan: "3.70" });
  const retrievePlacedOrder = vi.fn().mockResolvedValue(placed);
  const api = stubApi({
    listDefaultZoneOffers: vi.fn().mockResolvedValue(offered),
    listZoneOffers: vi.fn().mockResolvedValue(offered),
    retrievePlacedOrder,
    retrieveWorkingOrder: vi.fn().mockRejectedValue({ code: "working_order.not_open" }),
    getTabLines: vi.fn().mockResolvedValue({
      revision: 2,
      lines: [
        line({
          id: "l-beer",
          lineNo: 1,
          name: "Beer",
          unitPriceGross: "1.80",
          sentAt,
          firedAt: sentAt,
        }),
        line({
          id: "l-steak",
          lineNo: 2,
          name: "Steak",
          unitPriceGross: "6.50",
          sentAt,
          firedAt: sentAt,
        }),
        line({
          id: "l-flan",
          lineNo: 3,
          name: "Flan",
          unitPriceGross: "3.70",
          sentAt,
          firedAt: sentAt,
        }),
      ],
    }),
    removeDiscount: vi.fn().mockResolvedValue({ revision: 3, party: null, invoice }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
  await flush(el);
  const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  emit(counter, "pay-waiting-order", { id: "wo-42" });
  await flush(el, 6);
  expect(counter.stage).toBe("collect");
  const basket = counter.shadowRoot!.querySelector("till-basket")!;
  await basket.updateComplete;

  const [row] = footRows(basket.shadowRoot!);
  expect(row, "the placed order's foot").toBeDefined();
  await row!.updateComplete;
  expect(row!.label).toBe("Discount");
  expect(row!.shadowRoot!.querySelector("[data-discount-amount]")!.textContent!.trim()).toBe(
    "−\u2060€1.20",
  );
  expect(removeOf(row!).disabled).toBe(false);
  const readsBefore = retrievePlacedOrder.mock.calls.length;

  return { el, api, row, readsBefore, retrievePlacedOrder, counter };
}

it("releases the Counter order when Remove settles it", async () => {
  const { el, api, row, counter, readsBefore, retrievePlacedOrder } = await placedDiscount(
    invoiceOf("12.00"),
  );
  removeOf(row!).click();
  await flush(el, 6);
  expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).not.toBeNull();
  expect(counter.stage).toBe("order");
  expect(api.retrieveWorkingOrder).not.toHaveBeenCalled();
  expect(retrievePlacedOrder).toHaveBeenCalledTimes(readsBefore);
});

it("dt-d: a placed Counter order waiting for payment keeps Remove on its foot, and Remove sends the request", async () => {
  const { el, api, row, readsBefore, retrievePlacedOrder } = await placedDiscount();
  removeOf(row!).click();
  await flush(el, 6);

  expect(api.removeDiscount).toHaveBeenCalledExactlyOnceWith(
    "wo-42",
    "d-10",
    { expectedRevision: 2, expectedEdit: null, submissionId: expect.any(String) },
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  );
  expect(retrievePlacedOrder.mock.calls.length).toBeGreaterThan(readsBefore);
  expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
});

it.each([true, false])("Remove past a limit, approved: %s", async (allowed) => {
  const complaint = { ...tenPercent, id: "d-50", reasonName: "Guest complaint" };
  const getPartyBills = vi
    .fn()
    .mockResolvedValueOnce([billOf({ discounts: [tenPercent, complaint], total: "100.00" })])
    .mockResolvedValueOnce([billOf({ discounts: [tenPercent, complaint], total: "100.00" })])
    .mockResolvedValue([billOf({ discounts: [complaint], total: "60.00" })]);
  if (!allowed)
    getPartyBills.mockResolvedValue([
      billOf({ discounts: [tenPercent, complaint], total: "100.00" }),
    ]);
  const martha = { personId: "p-m", displayName: "Martha" };
  const api = stubApi({
    getPartyBills,
    getTabLines: vi.fn().mockResolvedValue({ lines: bill120, revision: 0 }),
    listApprovers: vi.fn().mockResolvedValue([martha]),
    removeDiscount: vi
      .fn()
      .mockRejectedValueOnce({
        code: "adjustment.approval_required",
        approval: "limit",
        discounts: [{ discountId: "d-50", reasonId: "r-complaint", takes: "50.00", over: "20.00" }],
      })
      .mockImplementation(() =>
        allowed
          ? Promise.resolve({ revision: 1, party: { id: "v1", revision: 4 } })
          : Promise.reject({ code: "authorization.not_permitted", permission: "adjustment.apply" }),
      ),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  const order = await openTable(el);

  const [ten] = footRows(order.shadowRoot!);
  await ten!.updateComplete;
  expect([ten!.discount.id, ten!.label]).toEqual(["d-10", "Discount"]);
  removeOf(ten!).click();
  await flush(el, 6);

  const step = el.shadowRoot!.querySelector<
    HTMLElementTagNameMap["till-supervisor-override-dialog"]
  >("till-supervisor-override-dialog[data-discount-approval]")!;
  expect(api.listApprovers).toHaveBeenCalledWith("adjustment.approve", expect.anything());
  expect(step.authorizers).toEqual([martha]);
  await step.updateComplete;
  expect(step.shadowRoot!.querySelector("[data-override-reason]")!.textContent!.trim()).toBe(
    "Removing this makes Guest complaint discounts take €50.00, €20.00 over its limit.",
  );
  expect(appRefusal(el)).toBeNull();
  // No question stands under this one, so it is not moved to the order column.
  await pageAt(1024, 768);
  await frames(3);
  expectPinInMiddle(step);

  step.dispatchEvent(
    new CustomEvent("override-confirm", {
      detail: { personId: "p-m", pin: "7777" },
      bubbles: true,
      composed: true,
    }),
  );
  await flush(el, 6);

  expect(vi.mocked(api.removeDiscount).mock.calls[1]![2]).toEqual({
    expectedRevision: 0,
    expectedEdit: expect.objectContaining({ billId: "wo-4" }),
    submissionId: expect.any(String),
    approver: { personId: "p-m", pin: "7777" },
  });
  expect(el.shadowRoot!.querySelector("[data-discount-approval]")).toBeNull();
  if (!allowed) {
    expect(appRefusal(el)!.textContent).toContain("You don't have permission to do that.");
    expect(footRows(order.shadowRoot!)).toHaveLength(2);
    return;
  }
  expect(footRows(order.shadowRoot!)).toHaveLength(1);
  expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
});

type Asked = { expectedEdit: unknown; revision?: number; expectedRevision?: number };
async function savedOrder(held = tenPercent, placed = false) {
  const [calls, waiting]: [string[], ((reply: unknown) => void)[]] = [[], []];
  const answered = () => new Promise((reply) => waiting.push(reply));
  const dish = { workingOrderLineId: "l-steak", menuItemId: "offer-steak", quantity: "1.000" };
  const beers = { workingOrderLineId: "l-beer", menuItemId: "offer-beer", quantity: "2.000" };
  let [revision, lines] = [4, [dish, beers]];
  const edit = () => ({ billId: "wo-1", editorVersion: revision, draftId: null, draftRevision: 0 });
  const write = async (name: string, { expectedEdit, ...asked }: Asked, sent = lines) => {
    await answered();
    expect([asked.revision ?? asked.expectedRevision, expectedEdit]).toEqual([revision, edit()]);
    calls.push(name);
    lines = sent.map((one) => ({ ...{ workingOrderLineId: "l-flan" }, ...one }));
    return { revision: ++revision, party: null, id: "wo-1", status: "placed" };
  };
  const save = vi.fn((_id: string, asked: Asked & { lines: typeof lines }) =>
    write("save", asked, [...(placed ? lines : []), ...asked.lines]),
  );
  const read = vi.fn(async () => ({
    ...{ id: "wo-1", kitchenNote: { scope: { workingOrderId: "wo-1" }, note: null, revision: 0 } },
    ...{ orderNumber: 9, zoneId: null, revision, expectedEdit: edit(), canAddRound: placed, lines },
    discounts: calls.includes("remove") ? [] : [held],
  }));
  const listed = ({ workingOrderLineId: id }: typeof dish, at: number) =>
    line({ id, lineNo: at + 1, ...(placed ? {} : { sentAt: null, firedAt: null }) });
  const { el, api } = await retrievedCounterOrder(null, {
    ...{ getTill: async () => orderTakingTill, listDefaultZoneOffers: async () => menu("v1") },
    listWorkingOrders: vi.fn(async () => (calls.length > 0 && (await answered()), [])),
    ...{ retrieveWorkingOrder: read, retrievePlacedOrder: read },
    getTabLines: vi.fn(async () => ({ revision, lines: lines.map(listed) })),
    ...{ updateWorkingOrder: save, sendCounterRound: save },
    removeDiscount: vi.fn((_id: string, _d: string, asked: Asked) => write("remove", asked)),
  });
  const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  if (placed) emit(counter, "pay-waiting-order", { id: "wo-1" });
  await flush(el, 8);
  const [{ store }, basket] = [counter, counter.shadowRoot!.querySelector("till-basket")!];
  const row = () => basket.shadowRoot!.querySelector<TillBillDiscountRow>("till-bill-discount-row");
  const press = () => (removeOf(row()!).click(), flush(el, 12));
  const answer = (reply?: unknown) => (waiting.splice(0).forEach((go) => go(reply)), flush(el, 12));
  const shown = () => store.lines.map((one) => [one.product.name, +one.quantity, one.note].join());
  const flan = { id: "product-offer-flan", menuItemId: "offer-flan", name: "Flan" };
  const add = () => store.addProduct({ ...store.lines[0]!.product, ...flan }, "1");
  const drop = () => emit(basket, "remove-draft-line", { line: store.lines[1]! });
  return { el, api, calls, waiting, counter, row, press, answer, shown, store, add, drop };
}
type Saved = Awaited<ReturnType<typeof savedOrder>>;
const onBeer = { kind: "line", lineId: "l-beer" } as const;
const free = { ...tenPercent, action: "comp", percentBp: null, target: onBeer } as const;
const [steak, beer, flan] = ["Steak,1,", "Beer,2,", "Flan,1,"];
it.each([
  ["nothing", () => {}, [steak, beer]],
  ["an added dish", (o: Saved) => o.add(), [steak, beer, flan]],
  ["a dish added beside Free", (o: Saved) => o.add(), [steak, beer, flan], free],
  ["a dish added once sent", (o: Saved) => o.add(), [steak, beer, flan], tenPercent, true],
  ["a removed dish", (o: Saved) => o.drop(), [steak]],
  ["a count", (o: Saved) => o.store.setLineQuantity(1, "5"), [steak, "Beer,5,"]],
  ["a note", (o: Saved) => o.store.setLineExtras(1, { note: "ice" }), [steak, "Beer,2,ice"]],
] as const)("Remove saves %s, and takes no dish", async (what, change, after, held?, placed?) => {
  const order = await savedOrder(held, placed);
  change(order);
  await order.press();
  for (; order.waiting.length > 0 && !order.calls.includes("remove"); await order.answer()) {
    order.add();
    expect(order.shown()).toEqual(after);
  }
  expect(order.calls).toEqual(what === "nothing" ? ["remove"] : ["save", "remove"]);
  order.add();
  expect([order.shown(), order.row()]).toEqual([[...after, flan], null]);
});

it.each(["refused", "left", "left late", "sent"])("Remove sends nothing: save %s", async (how) => {
  const order = await savedOrder();
  order.add();
  if (how === "sent") emit(order.counter, "place-order");
  await order.press();
  expect(order.api.updateWorkingOrder).toHaveBeenCalledOnce();
  expect(removeOf(order.row()!).disabled).toBe(how !== "sent");
  if (how === "left late") await order.answer();
  if (how.startsWith("left")) order.store.clear();
  await order.answer(how === "refused" ? Promise.reject({ code: "sale.x" }) : undefined);
  expect(order.calls).toEqual(how === "refused" ? [] : ["save"]);
  if (how.startsWith("left")) return expect(order.api.removeDiscount).not.toHaveBeenCalled();
  expect([order.shown(), removeOf(order.row()!).disabled]).toEqual([[steak, beer, flan], false]);
  if (how === "refused")
    expect(appRefusal(order.el)).toMatchTextContent("Request unsuccessful, please try again.");
});

it("Remove keeps a dish added while the kitchen note is being saved", async () => {
  const order = await savedOrder();
  let noted!: (note: object) => void;
  order.api.setKitchenNote = vi.fn(() => new Promise<never>((go) => (noted = go as never)));
  order.store.kitchenNote = "no nuts";
  order.drop();
  await order.press();
  order.add();
  noted({ scope: { workingOrderId: "wo-1" }, note: "no nuts", revision: 1, ownerRevision: 4 });
  for (await flush(order.el, 12); order.waiting.length > 0;) await order.answer();
  expect([order.calls, order.shown()]).toEqual([
    ["save", "remove"],
    [steak, flan],
  ]);
});

it("Remove takes no dish while the managers who may approve it are read", async () => {
  const order = await savedOrder();
  let managers!: (list: never[]) => void;
  order.api.listApprovers = vi.fn(() => new Promise<never[]>((go) => (managers = go)));
  await order.press();
  await order.answer(
    Promise.reject({
      code: "adjustment.approval_required",
      approval: "limit",
      discounts: [{ discountId: "d-50", reasonId: "r", takes: "50.00", over: "20.00" }],
    }),
  );
  expect(order.api.listApprovers).toHaveBeenCalledOnce();
  order.add();
  expect(order.shown()).toEqual([steak, beer]);
  managers([]);
  await flush(order.el, 12);
  order.add();
  expect(order.shown()).toEqual([steak, beer, flan]);
});

it.each(["new", "saved"])("Leaving for a %s order mid-Remove, it takes dishes", async (how) => {
  const order = await savedOrder();
  const [first] = order.store.lines;
  order.add();
  await order.press();
  if (how === "new") order.store.clear();
  else order.store.loadFrom("wo-2", []);
  order.store.addProduct(first!.product, "1");
  expect(order.shown()).toEqual([steak]);
});

it.each(["cancelled", "agreed"])("Remove whose save asks of a late send, %s", async (how) => {
  const order = await savedOrder();
  order.add();
  await order.press();
  const menus = [{ menuId: "m-1", periodName: "Lunch" }];
  const late = { menus, menuItemIds: ["offer-flan"], timeZone: "Europe/Madrid" };
  await order.answer(Promise.reject({ code: "menu_period.ended", ...late }));
  const dialog = order.el.shadowRoot!.querySelector("till-late-send-dialog")!;
  expect(removeOf(order.row()!).disabled).toBe(false);
  dialog.dispatchEvent(new CustomEvent(`wt-late-send-${how}`, { bubbles: true, composed: true }));
  for (await flush(order.el, 12); order.waiting.length > 0;) await order.answer();
  expect(order.calls).toEqual(how === "cancelled" ? [] : ["save", "remove"]);
  expect(order.shown()).toEqual([steak, beer, flan]);
});
