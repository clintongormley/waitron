import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PendingDiscountView } from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import type { DraftPreview } from "../api/drafts-api.js";
import type { PartyBill } from "../api/floor-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import { balanceOf } from "../../test/bill-pay-app.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, partyBillOf } from "../widgets/test-helpers.js";
import type { RemoveDiscountDetail, TillBillDiscountRow } from "../widgets/bill-discount-row.js";
import { switcherParty } from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { beer, leaveMenuSheet, mount, showView } from "./till-table-order-screen.test-helpers.js";
import {
  current,
  currentGroup,
  now,
  orderGroup,
  row,
} from "./till-table-order-screen.current-orders.test-helpers.js";
import { storedServed } from "./till-table-order-screen.sent-fallback.test-helpers.js";
import { DRAFT_PREVIEW_RETRY_MS } from "../state/table-draft-preview.js";
import { payUnsent } from "../widgets/refusal-box.test-helpers.js";
import { pastEarlyPress, usePressClock } from "../widgets/early-press.test-helpers.js";

usePressClock();

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

const dishes = [
  ["l-estrella", "Estrella", "6.40"],
  ["l-agua", "Agua con gas", "2.50"],
  ["l-burger", "Burger", "14.50"],
  ["l-hake", "Hake", "15.00"],
  ["l-flan", "Flan", "6.60"],
] as const;
const lines: TabLine[] = dishes.map(([id, name, price], at) => ({
  ...storedServed,
  id,
  name,
  lineNo: at + 1,
  unitPriceGross: price,
  servedAt: null,
}));
const sent = current({
  groups: [
    currentGroup(
      "g1",
      1,
      "fired",
      dishes.map(([id, name, price], at) =>
        row(id, name, "1.000", { lineNo: at + 1, netAmount: price }),
      ),
    ),
  ],
  ungrouped: [],
  reminder: null,
});

const tenPercent: PendingDiscountView = {
  id: "d-10",
  lines: [],
  target: { kind: "bill" },
  action: "discount_percent",
  percentBp: 1000,
  amount: null,
  takes: "4.50",
  holds: "yes",
  origin: "given",
  reasonName: "Regular",
};
const tenEuros: PendingDiscountView = {
  ...tenPercent,
  id: "d-eur",
  action: "discount_amount",
  percentBp: null,
  amount: "10.00",
  takes: "10.00",
};
const burgerShare: PendingDiscountView = {
  ...tenEuros,
  id: "d-share",
  target: { kind: "line", lineId: "l-burger" },
  lines: [{ lineId: "l-burger", takes: "1.20" }],
  amount: "1.20",
  takes: "1.20",
  origin: "bill_share",
};

async function screenWith(discounts: PendingDiscountView[], total: string) {
  const { el } = await mount({
    lines,
    revision: 4,
    bills: [partyBillOf("v1", "wo-4", 1, { revision: 4, total, outstanding: total, discounts })],
    groups: [orderGroup("g1", 1, "fired")],
    currentOrders: sent,
    now,
  });
  await el.updateComplete;
  const sentOrders = el.shadowRoot!.querySelector("till-sent-orders")!;
  await sentOrders.updateComplete;
  const rows = [
    ...el.shadowRoot!.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row"),
    ...sentOrders.shadowRoot!.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row"),
  ];
  await Promise.all(rows.map((each) => each.updateComplete));
  return { el, sentOrders };
}

const inRow = (row: Element, selector: string) =>
  row.shadowRoot!.querySelector(selector)?.textContent?.trim();
const payAmount = (el: HTMLElement) =>
  el.shadowRoot!.querySelector("[data-pay-sheet] .foot-amount")!.textContent!.trim();
const cents = (money: string) => Math.round(Number(money.replace(/[^\d.]/g, "")) * 100);

it("dt-a 1: the order draws the 10% as Discount with what it takes, then Pay with the bill's amount", async () => {
  const { el } = await screenWith([tenPercent], "40.50");

  const foot = el.shadowRoot!.querySelector("[data-bill-discounts]")!;
  expect(foot.querySelector("wt-course-heading")!.textContent!.trim()).toBe("Discounts");
  const [ten] = foot.querySelectorAll("till-bill-discount-row");
  expect(inRow(ten!, "[data-discount-label]")).toBe("Discount");
  expect(inRow(ten!, "[data-discount-amount]")).toBe("−\u2060€4.50");
  const pay = el.shadowRoot!.querySelector("[data-pay-sheet]")!;
  expect(foot.compareDocumentPosition(pay) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(payAmount(el)).toBe("€40.50");
});

it("dt-a 2: a moved dish's share sits under the Burger, the bill's own discount at the foot, and they come to Pay's amount", async () => {
  const { el, sentOrders } = await screenWith([burgerShare, tenEuros], "33.80");

  const foot = [...el.shadowRoot!.querySelectorAll("[data-bill-discounts] till-bill-discount-row")];
  expect(foot.map((each) => inRow(each, "[data-discount-label]"))).toEqual(["Discount"]);
  expect(foot.map((each) => inRow(each, "[data-discount-amount]"))).toEqual(["−\u2060€10.00"]);
  const burger = sentOrders.shadowRoot!.querySelector('[data-fired-line="l-burger"]')!;
  const under = burger.querySelector("till-bill-discount-row")!;
  expect(inRow(under, "[data-discount-label]")).toBe("Discount");
  expect(inRow(under, "[data-discount-amount]")).toBe("−\u2060€1.20");
  expect(sentOrders.shadowRoot!.querySelectorAll("till-bill-discount-row")).toHaveLength(1);

  const dishCents = [...sentOrders.shadowRoot!.querySelectorAll(".row-price")].map((price) =>
    cents(price.textContent!),
  );
  const discountCents = [under, ...foot].map((each) =>
    cents(inRow(each, "[data-discount-amount]")!),
  );
  const totalCents = cents(payAmount(el));
  expect(dishCents.reduce((a, b) => a + b, 0)).toBe(4500);
  expect(totalCents).toBe(3380);
  expect(dishCents.reduce((a, b) => a + b, 0) - discountCents.reduce((a, b) => a + b, 0)).toBe(
    totalCents,
  );

  const heard = vi.fn();
  el.addEventListener("remove-discount", (event) =>
    heard((event as CustomEvent<RemoveDiscountDetail>).detail),
  );
  under.shadowRoot!.querySelector<HTMLElement>("[data-discount-remove]")!.click();
  expect(heard).toHaveBeenCalledExactlyOnceWith({
    discountId: "d-share",
    counter: false,
  });
});

it("while a Remove is out, every Remove on the bill waits, the one under a dish included", async () => {
  const { el, sentOrders } = await screenWith([burgerShare, tenEuros], "33.80");

  el.discountRemoving = "d-eur";
  await el.updateComplete;
  await sentOrders.updateComplete;
  const under =
    sentOrders.shadowRoot!.querySelector<TillBillDiscountRow>("till-bill-discount-row")!;
  await under.updateComplete;

  const remove =
    under.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-discount-remove]")!;
  expect(remove.disabled).toBe(true);
});

it("a bill with no discounts draws no Discounts heading and nothing under its dishes", async () => {
  const { el, sentOrders } = await screenWith([], "45.00");

  expect(el.shadowRoot!.querySelector("[data-bill-discounts]")).toBeNull();
  expect(el.shadowRoot!.querySelector("till-bill-discount-row")).toBeNull();
  expect(sentOrders.shadowRoot!.querySelector("till-bill-discount-row")).toBeNull();
  expect(payAmount(el)).toBe("€45.00");
});

/** The bill with one €3.00 Beer added: `total` is the bill as saved; `quoted` is the box's quote,
 * answered once `answered` settles (the nth read waits for `answers[n]`, the last one repeating);
 * `others` are the table's other bills. */
async function screenWithNewBeer(
  discounts: PendingDiscountView[],
  total: string,
  quoted: string,
  {
    answered = Promise.resolve(),
    answers = [answered],
    others = [],
    canSettle = true,
    quotedDiscounts = [],
  }: {
    answered?: Promise<void>;
    answers?: readonly Promise<void>[];
    others?: PartyBill[];
    canSettle?: boolean;
    quotedDiscounts?: DraftPreview["discounts"];
  } = {},
) {
  let reads = 0;
  const getDraftPreview = vi.fn(async (): Promise<DraftPreview> => {
    await answers[Math.min(reads++, answers.length - 1)];
    return {
      billId: "wo-4",
      billRevision: 4,
      draftId: "draft-1",
      draftRevision: 2,
      exact: true,
      total: quoted,
      discounts: quotedDiscounts,
      menus: [],
      copies: [],
      lines: [],
    };
  });
  const previewDraftLines = vi.fn(async () => {
    throw new Error("no held removal to price");
  });
  const { el } = await mount({
    lines,
    revision: 4,
    party: { ...switcherParty, openingBillId: "wo-4" },
    bills: [
      partyBillOf("v1", "wo-4", 1, { revision: 4, total, outstanding: total, discounts }),
      ...others,
    ],
    groups: [orderGroup("g1", 1, "fired")],
    currentOrders: sent,
    now,
    api: { getDraftPreview, previewDraftLines } as unknown as TillApi,
    billEdit: { billId: "wo-4", editorVersion: 0, draftId: "draft-1", draftRevision: 2 },
    routingRevision: 2,
    canSettle,
  });
  await leaveMenuSheet(el);
  el.draftStore!.addProduct(beer, "1");
  await el.updateComplete;
  return { el, getDraftPreview };
}

const switcherAmount = (el: HTMLElement) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-menu-row"]>(
    '[data-bill-switcher] [aria-checked="true"] wt-menu-row',
  )?.value ?? "";
const billActionsHeading = (el: HTMLElement) =>
  el.shadowRoot!.querySelector("[data-table-menu]")!.getAttribute("sheet-heading");

it("counts a whole-bill 10% on a dish not sent yet, as the box will once it is sent, in Pay and the bill menu heading", async () => {
  const { el, getDraftPreview } = await screenWithNewBeer([tenPercent], "40.50", "43.20");

  await vi.waitFor(() => expect(payAmount(el)).toBe("€43.20"), { timeout: 2000 });
  expect(getDraftPreview).toHaveBeenCalledWith("v1", "wo-4", expect.anything());
  expect(billActionsHeading(el)).toBe("Bill 1 · €43.20");
  await showView(el, "menu", { scripted: true });
  expect(
    el.shadowRoot!.querySelector("[data-menu-foot]")!.textContent!.replace(/\s+/g, " ").trim(),
  ).toBe("Order 1 new · +€2.70");
});

it("shows what the box's quote takes off for each discount beside the quote's total, not the saved bill's figure", async () => {
  const { el } = await screenWithNewBeer([tenPercent], "40.50", "43.20", {
    quotedDiscounts: [{ id: "d-10", deduction: "4.80", holds: "yes" }],
  });

  await vi.waitFor(() => expect(payAmount(el)).toBe("€43.20"), { timeout: 2000 });
  const row = el.shadowRoot!.querySelector<TillBillDiscountRow>("till-bill-discount-row")!;
  await row.updateComplete;
  expect(inRow(row, "[data-discount-amount]")).toBe("−\u2060€4.80");
});

it("shows no figure in Pay, the switcher, the ⋮ heading or Still to pay while the box's quote for a discounted bill's new dish is out, then the box's", async () => {
  let answer!: () => void;
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const second = partyBillOf("v1", "wo-5", 2, { total: "10.00", outstanding: "10.00" });
  const { el, getDraftPreview } = await screenWithNewBeer([tenPercent], "40.50", "43.20", {
    answered,
    others: [second],
  });
  const root = el.shadowRoot!;
  const stillToPay = () => root.querySelector("[data-party-outstanding]")?.textContent?.trim();
  try {
    await vi.waitFor(() => expect(getDraftPreview).toHaveBeenCalledOnce());
    await el.updateComplete;

    const pay = root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-pay-sheet]")!;
    expect(pay.querySelector(".foot-amount")).toBeNull();
    expect(
      pay.querySelector(".foot-amount-held")!.checkVisibility({ visibilityProperty: true }),
    ).toBe(false);
    expect(pay.disabled).toBe(false);
    expect(switcherAmount(el)).toBe("");
    expect(billActionsHeading(el)).toBe("Bill 1");
    expect(root.querySelector("[data-party-outstanding-row]")).not.toBeNull();
    expect(stillToPay()).toBe("");
  } finally {
    answer();
  }

  await vi.waitFor(() => expect(payAmount(el)).toBe("€43.20"), { timeout: 2000 });
  expect(switcherAmount(el)).toBe("€43.20");
  expect(billActionsHeading(el)).toBe("Bill 1 · €43.20");
  expect(stillToPay()).toBe("€53.20");
});

it("keeps Paid visible while the box prices the table's discounted new dishes", async () => {
  let answer!: () => void;
  const answered = new Promise<void>((resolve) => (answer = resolve));
  const { el } = await screenWithNewBeer([tenPercent], "40.50", "43.20", { answered });
  el.bills = [{ ...el.bills[0]!, outstanding: "0.00", overpaid: "2.80", hasPayments: true }];
  el.billBalance = balanceOf({
    total: "40.50",
    received: "43.30",
    overpaid: "2.80",
    outstanding: "-2.80",
    workingOrderId: "wo-4",
  });
  await el.updateComplete;
  const totals = () =>
    [...el.shadowRoot!.querySelectorAll("[data-bill-totals] dd")].map((cell) => cell.textContent);
  try {
    expect(totals()).toEqual(["€43.30"]);
    expect(el.shadowRoot!.querySelector("[data-pay-sheet], [data-give-back]")).toBeNull();
  } finally {
    answer();
  }
  await expect.poll(totals).toEqual(["€43.20", "€43.30", "€0.10"]);
  expect(el.shadowRoot!.querySelector("[data-pay-sheet], [data-give-back]")).toBeNull();
});

it("keeps the switcher, its chevron and ⋮ where they are while the box's quote is out and once its figure arrives, with more digits than the till's, drawing no amount meanwhile", async () => {
  let answer!: () => void;
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const { el, getDraftPreview } = await screenWithNewBeer([tenPercent], "40.50", "143.20", {
    answered,
    others: [partyBillOf("v1", "wo-5", 2, { total: "10.00", outstanding: "10.00" })],
  });
  const root = el.shadowRoot!;
  const switcher = root.querySelector<HTMLElement>("[data-bill-switcher]")!;
  const actions = root.querySelector<HTMLElement>("[data-table-menu]")!;
  const chevron = switcher.querySelector<HTMLElement>('[slot="trigger"] .dropdown-box-chevron')!;
  const places = () => [
    switcher.getBoundingClientRect().x,
    switcher.offsetWidth,
    chevron.getBoundingClientRect().x,
    actions.getBoundingClientRect().x,
  ];
  let pending: number[];
  try {
    await vi.waitFor(() => expect(getDraftPreview).toHaveBeenCalledOnce());
    await el.updateComplete;

    expect(switcherAmount(el)).toBe("");
    const title = switcher.getAttribute("label");
    expect(title).toMatch(/ · Bill 1$/);
    expect(
      switcher.querySelector('[slot="trigger"]')!.textContent!.replace(/\s+/g, " ").trim(),
    ).toBe(title);
    pending = places();
  } finally {
    answer();
  }

  await vi.waitFor(() => expect(switcherAmount(el)).toBe("€143.20"), { timeout: 2000 });
  expect(places()).toEqual(pending);
});

it("shows a bill with no discounts or set menus at its amount as soon as a dish is added, asking the box nothing", async () => {
  const { el, getDraftPreview } = await screenWithNewBeer([], "45.00", "48.00");

  expect(payAmount(el)).toBe("€48.00");
  expect(el.shadowRoot!.querySelector("[data-bill-switcher]")).toBeNull();
  expect(billActionsHeading(el)).toBe("Bill 1 · €48.00");
  expect(getDraftPreview).not.toHaveBeenCalled();
});

it("shows no figure on Pay or the bill menu heading when the box refuses to quote a discounted bill's new dish, as the menu's Order button shows no rise", async () => {
  const answered = Promise.reject(new Error("refused"));
  answered.catch(() => {});
  const { el, getDraftPreview } = await screenWithNewBeer([tenPercent], "40.50", "43.20", {
    answered,
  });

  await vi.waitFor(() => expect(getDraftPreview).toHaveBeenCalledOnce());
  await expect(getDraftPreview.mock.results[0]!.value).rejects.toThrow("refused");
  await el.updateComplete;
  const root = el.shadowRoot!;
  expect(root.querySelector("[data-pay-sheet] .foot-amount")).toBeNull();
  expect(billActionsHeading(el)).toBe("Bill 1");
  await showView(el, "menu", { scripted: true });
  expect(root.querySelector("[data-menu-foot]")!.textContent!.replace(/\s+/g, " ").trim()).toBe(
    "Order 1 new",
  );
});

it("shows no To pay figure for a person who may not take payment while the box's quote for a discounted bill's new dish is out, then the box's", async () => {
  let answer!: () => void;
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const { el, getDraftPreview } = await screenWithNewBeer([tenPercent], "40.50", "43.20", {
    answered,
    canSettle: false,
  });
  const toPay = () => el.shadowRoot!.querySelector("[data-order-amount]")?.textContent?.trim();
  try {
    await vi.waitFor(() => expect(getDraftPreview).toHaveBeenCalledOnce());
    await el.updateComplete;
    expect(toPay()).toBe("");
  } finally {
    answer();
  }

  await vi.waitFor(() => expect(toPay()).toBe("€43.20"), { timeout: 2000 });
});

const refused = () => {
  const answer = Promise.reject(new Error("refused"));
  answer.catch(() => {});
  return answer;
};

it("asks the box again a few seconds after it refuses to quote a discounted bill's new dish, then shows its figure on Pay and the bill menu heading", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const { el, getDraftPreview } = await screenWithNewBeer([tenPercent], "40.50", "43.20", {
      answers: [refused(), Promise.resolve()],
    });
    await vi.waitFor(() => expect(getDraftPreview).toHaveBeenCalledOnce());
    await expect(getDraftPreview.mock.results[0]!.value).rejects.toThrow("refused");
    await el.updateComplete;
    const root = el.shadowRoot!;
    expect(root.querySelector("[data-pay-sheet] .foot-amount")).toBeNull();
    expect(billActionsHeading(el)).toBe("Bill 1");

    await vi.advanceTimersByTimeAsync(DRAFT_PREVIEW_RETRY_MS);
    await vi.waitFor(() => expect(payAmount(el)).toBe("€43.20"), { timeout: 2000 });
    expect(billActionsHeading(el)).toBe("Bill 1 · €43.20");
    expect(getDraftPreview).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it("asks the box only once more on its own when it refuses to quote a discounted bill's new dish twice, leaving Pay and the bill menu heading without a figure", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const { el, getDraftPreview } = await screenWithNewBeer([tenPercent], "40.50", "43.20", {
      answers: [refused(), refused()],
    });
    await vi.waitFor(() => expect(getDraftPreview).toHaveBeenCalledOnce());
    await vi.advanceTimersByTimeAsync(DRAFT_PREVIEW_RETRY_MS);
    await vi.waitFor(() => expect(getDraftPreview).toHaveBeenCalledTimes(2));
    await expect(getDraftPreview.mock.results[1]!.value).rejects.toThrow("refused");

    await vi.advanceTimersByTimeAsync(DRAFT_PREVIEW_RETRY_MS * 10);
    await el.updateComplete;
    expect(getDraftPreview).toHaveBeenCalledTimes(2);
    const root = el.shadowRoot!;
    expect(root.querySelector("[data-pay-sheet] .foot-amount")).toBeNull();
    expect(billActionsHeading(el)).toBe("Bill 1");
  } finally {
    vi.useRealTimers();
  }
});

it("asks the box again when Pay is pressed after it refused to quote a discounted bill's new dish, and Pay still says to send the dishes first", async () => {
  let answer!: () => void;
  const second = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const { el, getDraftPreview } = await screenWithNewBeer([tenPercent], "40.50", "43.20", {
    answers: [refused(), second],
  });
  const root = el.shadowRoot!;
  try {
    await vi.waitFor(() => expect(getDraftPreview).toHaveBeenCalledOnce());
    await expect(getDraftPreview.mock.results[0]!.value).rejects.toThrow("refused");
    await el.updateComplete;

    pastEarlyPress();
    root.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
    expect(getDraftPreview).toHaveBeenCalledTimes(2);
    await el.updateComplete;
    expect(await payUnsent()).not.toBeNull();
    expect(root.querySelector("[data-pay-sheet] .foot-amount")).toBeNull();
  } finally {
    answer();
  }

  await vi.waitFor(() => expect(payAmount(el)).toBe("€43.20"), { timeout: 2000 });
  expect(billActionsHeading(el)).toBe("Bill 1 · €43.20");
});

it("asks the box nothing for a discounted bill's new dish once the screen is removed with an update queued, and asks again when it is put back", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const { el, getDraftPreview } = await screenWithNewBeer([tenPercent], "40.50", "43.20", {
      answers: [refused()],
    });
    await vi.waitFor(() => expect(getDraftPreview).toHaveBeenCalledOnce());
    await expect(getDraftPreview.mock.results[0]!.value).rejects.toThrow("refused");
    const parent = el.parentNode!;

    el.requestUpdate();
    el.remove();
    await el.updateComplete;
    await vi.advanceTimersByTimeAsync(DRAFT_PREVIEW_RETRY_MS * 10);
    expect(getDraftPreview).toHaveBeenCalledOnce();

    parent.appendChild(el);
    await el.updateComplete;
    expect(getDraftPreview).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});
