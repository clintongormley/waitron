import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { formatMoney } from "@waitron/shared";
import {
  emit,
  flush,
  lock,
  offers,
  resetBillPayDrafts,
  stubApi,
  till,
} from "../test/bill-pay-app.js";
import { SPANISH_CUSTOMER, fill, useFullInvoice } from "../test/invoice-choice-requests-app.js";
import { invoiceBack, invoiceScreen } from "../test/invoice-screen.js";
import {
  cleanupWidgets,
  mountWidget,
  servedMenus,
  startCounterBasket,
} from "./widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import type { TillApp } from "./till-app.js";
import type { TillApi } from "./api/client.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import "./till-app.js";

/** A walk-up over the simplified-invoice limit at the Counter (A1716): a €30 Lunch over a €20
 * limit, against a fake box that refuses what the real one refuses. */

beforeEach(async () => {
  await page.viewport(1280, 800);
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(async () => {
  cleanupWidgets();
  await page.viewport(414, 896);
});

const LIMIT = "20.00";
const menuId = "cat-default";
const product = { id: "meal", name: "Lunch", price: "30.00" };
const small = { id: "tea", name: "Tea", price: "5.00" };

const offerOf = (dish: typeof product) => ({
  id: `offer-${dish.id}`,
  menuId,
  productId: dish.id,
  grossPrice: dish.price,
  unitPrice: dish.price,
  available: true,
  menuName: "Carta",
  placements: [[]],
  name: dish.name,
  customerName: null,
  pricingUnit: "each",
  category: "Other",
  allergens: null,
  diet: null,
  dietOverride: null,
  courseId: null,
  offeredModifiers: [],
  variants: [],
});

const zoneOffers = {
  ...offers,
  defaultMenuId: menuId,
  menus: servedMenus(
    [{ id: menuId, name: "Carta", isDefault: true, versionId: "v1" }],
    [product, small].map((dish) => ({ id: `offer-${dish.id}`, menuId, productId: dish.id })),
  ),
  offers: [offerOf(product), offerOf(small)],
};

interface Stored {
  id: string;
  revision: number;
  lines: { menuItemId: string; quantity: string }[];
  recipient: { legalName: string; taxId: string; address: string; countryCode: string } | null;
}

const priceOf = (menuItemId: string) =>
  menuItemId === `offer-${small.id}` ? Number(small.price) : Number(product.price);
const totalOf = (lines: readonly { menuItemId: string; quantity: string }[]) =>
  lines.reduce((sum, each) => sum + priceOf(each.menuItemId) * Number(each.quantity), 0);
const over = { code: "sale.total_exceeds_simplified_limit", limit: LIMIT, status: 409 };

/** The box's side: a park, an update and a choice save each refused as the box refuses them. A
 * park of an order it already holds answers that order as a replay and ignores the new body. */
function fakeBox(held?: Stored) {
  const orders = new Map<string, Stored>(held === undefined ? [] : [[held.id, held]]);
  let lostAnswers = 0;
  let lostChoiceAnswers = 0;
  let readsFail = false;
  const outOfDate = { code: "working_order.out_of_date", status: 409 };
  const dishOf = (line: { menuItemId: string; quantity: string }, index: number) => {
    const dish = line.menuItemId === `offer-${small.id}` ? small : product;
    return {
      workingOrderLineId: `dish-${index + 1}`,
      menuItemId: line.menuItemId,
      quantity: line.quantity,
      product: {
        id: dish.id,
        menuItemId: line.menuItemId,
        menuId,
        name: dish.name,
        pricingUnit: "each",
        unitPrice: dish.price,
        category: null,
        allergens: null,
      },
    };
  };
  const box = {
    orders,
    loseNextAnswer: () => lostAnswers++,
    loseNextChoiceAnswer: () => lostChoiceAnswers++,
    failReads: (fail: boolean) => (readsFail = fail),
    api: {
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, fullInvoices: true, simplifiedInvoiceLimit: LIMIT }),
      listDefaultZoneOffers: vi.fn().mockResolvedValue(zoneOffers),
      listZoneOffers: vi.fn().mockResolvedValue(zoneOffers),
      getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({
        printers: [],
        emailAvailable: false,
        emailNeedsReceiptContact: false,
      }),
      parkOrder: vi.fn(
        async (request: {
          id: string;
          lines: { menuItemId: string; quantity: string }[];
          invoiceChoice?: { recipient: NonNullable<Stored["recipient"]> };
        }) => {
          const replayed = orders.has(request.id);
          if (!replayed) {
            if (totalOf(request.lines) > Number(LIMIT) && request.invoiceChoice === undefined)
              throw over;
            orders.set(request.id, {
              id: request.id,
              revision: 0,
              lines: request.lines.map(({ menuItemId, quantity }) => ({ menuItemId, quantity })),
              recipient: request.invoiceChoice?.recipient ?? null,
            });
          }
          if (lostAnswers > 0) {
            lostAnswers--;
            throw new TypeError("Failed to fetch");
          }
          return {
            id: request.id,
            orderNumber: 7,
            serviceMode: "prepay",
            ...(replayed ? { replayed: true } : {}),
          };
        },
      ),
      updateWorkingOrder: vi.fn(
        async (
          id: string,
          request: { revision: number; lines: { menuItemId: string; quantity: string }[] },
        ) => {
          const order = orders.get(id)!;
          if (request.revision !== order.revision) throw outOfDate;
          if (totalOf(request.lines) > Number(LIMIT) && order.recipient === null) throw over;
          order.lines = request.lines.map(({ menuItemId, quantity }) => ({ menuItemId, quantity }));
          order.revision++;
          return { revision: order.revision };
        },
      ),
      setOrderInvoiceChoice: vi.fn(
        async (id: string, request: { revision: number; recipient: Stored["recipient"] }) => {
          const order = orders.get(id)!;
          if (request.revision !== order.revision) throw outOfDate;
          order.recipient = request.recipient;
          order.revision++;
          if (lostChoiceAnswers > 0) {
            lostChoiceAnswers--;
            throw new TypeError("Failed to fetch");
          }
          return { revision: order.revision };
        },
      ),
      retrieveWorkingOrder: vi.fn(async (id: string) => {
        if (readsFail) throw new TypeError("Failed to fetch");
        const order = orders.get(id)!;
        return {
          invoiceType: order.recipient === null ? "F2" : "F1",
          ...(order.recipient === null ? {} : { recipient: order.recipient }),
          zoneId: null,
          serviceMode: "prepay",
          id,
          orderNumber: 7,
          revision: order.revision,
          label: null,
          expectedEdit: null,
          kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
          lines: order.lines.map(dishOf),
        };
      }),
      getTabLines: vi.fn(async (id: string) => {
        const order = orders.get(id)!;
        return {
          revision: order.revision,
          lines: order.lines.map((line, index) => ({
            id: `dish-${index + 1}`,
            lineNo: index + 1,
            name: dishOf(line, index).product.name,
            quantity: line.quantity,
            unitPriceGross: dishOf(line, index).product.unitPrice,
            lineGross: (priceOf(line.menuItemId) * Number(line.quantity)).toFixed(2),
            firedAt: null,
          })),
        };
      }),
      getBillBalance: vi.fn(async (id: string) => {
        const total = totalOf(orders.get(id)!.lines).toFixed(2);
        return {
          workingOrderId: id,
          status: "open",
          total,
          received: "0.00",
          outstanding: total,
          payments: [],
        };
      }),
    },
  };
  return box;
}

async function mount(box: { api: object }) {
  const api = stubApi(box.api as Record<string, unknown>);
  const { el } = await mountWidget<TillApp>("till-app", { api: api as unknown as TillApi });
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
  await flush(el);
  await startCounterBasket(el);
  await flush(el);
  return el;
}

const counter = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
const banner = (el: TillApp) => el.shadowRoot!.querySelector<HTMLElement>("p.error[role=alert]");
const bannerButton = (el: TillApp) =>
  banner(el)?.querySelector<HTMLElement>("[data-over-limit-full-invoice]") ?? null;
const tender = (el: TillApp) => counter(el).shadowRoot!.querySelector("till-tender-pay")!;
const payDialog = (el: TillApp) => el.shadowRoot!.querySelector("till-bill-pay-dialog");

/** Taps the dish's tile on the Counter's menu. */
async function tap(el: TillApp, dish: { name: string } = product): Promise<void> {
  const menu = counter(el).shadowRoot!.querySelector<HTMLElement>("till-menu-browser")!;
  const tile = [
    ...menu.shadowRoot!.querySelectorAll<HTMLElement>('wt-button[data-kind="product"]'),
  ].find((each) => each.querySelector(".name")?.textContent === dish.name)!;
  await userEvent.click(tile);
  await flush(el);
}

async function pressPay(el: TillApp): Promise<void> {
  await tender(el).updateComplete;
  await userEvent.click(tender(el).shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!);
  await flush(el, 6);
}

/** The customer form, filled with `name` as the customer's legal name. */
async function fillCustomer(el: TillApp, name = SPANISH_CUSTOMER.legalName) {
  await vi.waitFor(() => expect(invoiceScreen(el)).not.toBeNull());
  const form = invoiceScreen(el)!;
  await form.updateComplete;
  await fill(form, { ...SPANISH_CUSTOMER, legalName: name });
  return form;
}

describe("an over-limit walk-up on an empty basket", () => {
  it("refuses the item with a Full invoice button; after Use full invoice one tap adds one line, and Pay opens with one park carrying the customer", async () => {
    const box = fakeBox();
    const el = await mount(box);

    await tap(el);
    expect(counter(el).store.lineCount).toBe(0);
    expect(banner(el)!.textContent).toContain(
      t("sale.over_simplified_limit_empty").replace("{amount}", () =>
        formatMoney(LIMIT, currentLocale()),
      ),
    );
    await userEvent.click(bannerButton(el)!);
    await useFullInvoice(el, await fillCustomer(el));

    expect(invoiceScreen(el)).toBeNull();
    expect(banner(el)).toBeNull();
    expect(counter(el).store.lineCount).toBe(0);
    await tap(el);
    expect(counter(el).store.lines.map((line) => line.quantity)).toEqual(["1"]);

    await pressPay(el);
    await vi.waitFor(() => expect(payDialog(el)).not.toBeNull());
    expect(box.api.parkOrder).toHaveBeenCalledTimes(1);
    expect(box.api.parkOrder.mock.calls[0]![0]).toMatchObject({
      invoiceChoice: {
        invoiceType: "F1",
        recipient: { taxId: SPANISH_CUSTOMER.taxId, legalName: SPANISH_CUSTOMER.legalName },
      },
    });
    expect(box.api.setOrderInvoiceChoice).not.toHaveBeenCalled();
  });

  it("says so in Spanish, with the button in Spanish", async () => {
    const english =
      t("sale.over_simplified_limit_empty").replace("{amount}", () =>
        formatMoney(LIMIT, currentLocale()),
      ) + t("invoice.full");
    const el = await mount(fakeBox());
    setLocale("es-ES");
    el.requestUpdate();
    await flush(el);
    await startCounterBasket(el);
    await flush(el);
    await tap(el);
    const spanish =
      t("sale.over_simplified_limit_empty").replace("{amount}", () =>
        formatMoney(LIMIT, currentLocale()),
      ) + t("invoice.full");
    expect(spanish).not.toBe(english);
    expect(banner(el)!.textContent!.replace(/\s+/g, " ").trim()).toBe(spanish.replace(/\s+/g, " "));
  });

  it("adds nothing when the form is left with Back", async () => {
    const box = fakeBox();
    const el = await mount(box);
    await tap(el);
    await userEvent.click(bannerButton(el)!);
    await vi.waitFor(() => expect(invoiceScreen(el)).not.toBeNull());
    await invoiceScreen(el)!.updateComplete;
    await userEvent.click(invoiceBack(invoiceScreen(el)!));
    await flush(el);

    expect(invoiceScreen(el)).toBeNull();
    expect(counter(el).store.lineCount).toBe(0);
    await tap(el);
    expect(counter(el).store.lineCount).toBe(0);
  });

  it("keeps the old words, and no button, when the basket already holds items", async () => {
    const box = fakeBox();
    const el = await mount(box);
    await tap(el, small);
    await tap(el);
    expect(counter(el).store.lineCount).toBe(1);
    expect(banner(el)!.textContent).toContain(
      t("sale.over_simplified_limit").replace("{amount}", () =>
        formatMoney(LIMIT, currentLocale()),
      ),
    );
    expect(bannerButton(el)).toBeNull();
  });

  it("after a park whose answer was lost and a changed customer, saves the new customer", async () => {
    const box = fakeBox();
    const el = await mount(box);
    await tap(el);
    await userEvent.click(bannerButton(el)!);
    await useFullInvoice(el, await fillCustomer(el, "First Customer"));
    await tap(el);
    box.loseNextAnswer();
    await pressPay(el);
    expect(payDialog(el)).toBeNull();
    expect([...box.orders.values()][0]!.recipient).toMatchObject({ legalName: "First Customer" });

    await userEvent.click(
      tender(el).shadowRoot!.querySelector<HTMLElement>("[data-full-invoice]")!,
    );
    await useFullInvoice(el, await fillCustomer(el, "Second Customer"));
    await pressPay(el);

    await vi.waitFor(() => expect(payDialog(el)).not.toBeNull());
    expect(box.api.setOrderInvoiceChoice).toHaveBeenCalledTimes(1);
    expect(box.api.setOrderInvoiceChoice.mock.calls[0]![1]).toMatchObject({
      recipient: { legalName: "Second Customer" },
    });
    expect([...box.orders.values()][0]!.recipient).toMatchObject({ legalName: "Second Customer" });
  });

  it("after a park whose answer was lost, Pay again leaves the box holding the same customer", async () => {
    const box = fakeBox();
    const el = await mount(box);
    await tap(el);
    await userEvent.click(bannerButton(el)!);
    await useFullInvoice(el, await fillCustomer(el, "First Customer"));
    await tap(el);
    box.loseNextAnswer();
    await pressPay(el);
    expect(payDialog(el)).toBeNull();

    await pressPay(el);

    await vi.waitFor(() => expect(payDialog(el)).not.toBeNull());
    expect(box.api.parkOrder).toHaveBeenCalledTimes(2);
    expect([...box.orders.values()][0]!.recipient).toMatchObject({ legalName: "First Customer" });
    for (const [, saved] of box.api.setOrderInvoiceChoice.mock.calls)
      expect(saved).toMatchObject({ recipient: { legalName: "First Customer" } });
  });

  it("below the limit, the park carries no customer and the separate save still runs", async () => {
    const box = fakeBox();
    const el = await mount(box);
    await tap(el, small);
    await userEvent.click(
      tender(el).shadowRoot!.querySelector<HTMLElement>("[data-full-invoice]")!,
    );
    await useFullInvoice(el, await fillCustomer(el));
    await pressPay(el);

    await vi.waitFor(() => expect(payDialog(el)).not.toBeNull());
    expect(box.api.parkOrder.mock.calls[0]![0]).not.toHaveProperty("invoiceChoice");
    expect(box.api.setOrderInvoiceChoice).toHaveBeenCalledTimes(1);
  });

  it("at phone width, closes the open menu so the refusal's Full invoice is what a tap at its centre reaches", async () => {
    await page.viewport(390, 844);
    try {
      const el = await mount(fakeBox());
      await tender(el).updateComplete;
      await userEvent.click(
        tender(el).shadowRoot!.querySelector<HTMLElement>('[data-foot="menu"]')!,
      );
      await flush(el);
      await tap(el);

      await vi.waitFor(() => expect(bannerButton(el)).not.toBeNull());
      await flush(el);
      const button = bannerButton(el)!;
      const box = button.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      let hit: Element | null = document.elementFromPoint(x, y);
      while (
        hit?.shadowRoot?.elementFromPoint(x, y) &&
        hit.shadowRoot.elementFromPoint(x, y) !== hit
      )
        hit = hit.shadowRoot.elementFromPoint(x, y);
      expect(button === hit || button.contains(hit) || button.shadowRoot!.contains(hit)).toBe(true);
    } finally {
      await page.viewport(1280, 800);
    }
  });

  it("at phone width, keeps the menu open when the basket already holds items, as that refusal offers nothing to tap", async () => {
    await page.viewport(390, 844);
    try {
      const el = await mount(fakeBox());
      await tender(el).updateComplete;
      await userEvent.click(
        tender(el).shadowRoot!.querySelector<HTMLElement>('[data-foot="menu"]')!,
      );
      await flush(el);
      await tap(el, small);
      const sheet = counter(el).shadowRoot!.querySelector<HTMLElement>("[data-menu-sheet]")!;
      expect(sheet.hidden).toBe(false);
      await tap(el);
      await flush(el);

      expect(counter(el).store.lineCount).toBe(1);
      expect(banner(el)).not.toBeNull();
      expect(bannerButton(el)).toBeNull();
      expect(sheet.isConnected && !sheet.hidden).toBe(true);
      expect(sheet.getBoundingClientRect().height).toBeGreaterThan(0);
    } finally {
      await page.viewport(1280, 800);
    }
  });
});

describe("a saved Counter order taken over the limit", () => {
  it("recalled, given Full invoice and taken over the limit, saves the customer before the update and opens Pay", async () => {
    const box = fakeBox({
      id: "wo-1",
      revision: 3,
      lines: [{ menuItemId: `offer-${small.id}`, quantity: "1.000" }],
      recipient: null,
    });
    const el = await mount(box);
    emit(counter(el), "retrieve-order", { id: "wo-1" });
    await flush(el, 6);
    expect(counter(el).store.id).toBe("wo-1");
    await userEvent.click(
      tender(el).shadowRoot!.querySelector<HTMLElement>("[data-full-invoice]")!,
    );
    await useFullInvoice(el, await fillCustomer(el));
    expect(box.api.setOrderInvoiceChoice).not.toHaveBeenCalled();
    await tap(el);
    expect(counter(el).store.lineCount).toBe(2);

    await pressPay(el);

    await vi.waitFor(() => expect(payDialog(el)).not.toBeNull());
    expect(box.api.setOrderInvoiceChoice).toHaveBeenCalledTimes(1);
    expect(box.api.updateWorkingOrder).toHaveBeenCalledTimes(1);
    expect(box.orders.get("wo-1")).toMatchObject({
      revision: 5,
      recipient: { legalName: SPANISH_CUSTOMER.legalName },
    });
    expect(box.orders.get("wo-1")!.lines).toHaveLength(2);
  });

  it("when the answer to the save before the update is lost, Pay still opens with both items and the customer", async () => {
    const box = fakeBox({
      id: "wo-1",
      revision: 3,
      lines: [{ menuItemId: `offer-${small.id}`, quantity: "1.000" }],
      recipient: null,
    });
    const el = await mount(box);
    emit(counter(el), "retrieve-order", { id: "wo-1" });
    await flush(el, 6);
    await userEvent.click(
      tender(el).shadowRoot!.querySelector<HTMLElement>("[data-full-invoice]")!,
    );
    await useFullInvoice(el, await fillCustomer(el));
    await tap(el);
    box.loseNextChoiceAnswer();

    await pressPay(el);

    await vi.waitFor(() => expect(payDialog(el)).not.toBeNull());
    expect(box.api.updateWorkingOrder).toHaveBeenCalledTimes(1);
    expect(box.orders.get("wo-1")!.lines).toHaveLength(2);
    expect(box.orders.get("wo-1")!.recipient).toMatchObject({
      legalName: SPANISH_CUSTOMER.legalName,
    });
    expect(banner(el)).toBeNull();
  });

  it("when that answer is lost and the box cannot be read, Pay pressed again keeps the item just added", async () => {
    const box = fakeBox({
      id: "wo-1",
      revision: 3,
      lines: [{ menuItemId: `offer-${small.id}`, quantity: "1.000" }],
      recipient: null,
    });
    const el = await mount(box);
    emit(counter(el), "retrieve-order", { id: "wo-1" });
    await flush(el, 6);
    await userEvent.click(
      tender(el).shadowRoot!.querySelector<HTMLElement>("[data-full-invoice]")!,
    );
    await useFullInvoice(el, await fillCustomer(el));
    await tap(el);
    box.loseNextChoiceAnswer();
    box.failReads(true);
    await pressPay(el);
    expect(payDialog(el)).toBeNull();
    expect(box.orders.get("wo-1")!.revision).toBe(4);
    box.failReads(false);

    await pressPay(el);

    await vi.waitFor(() => expect(payDialog(el)).not.toBeNull());
    expect(counter(el).store.lineCount).toBe(2);
    expect(box.orders.get("wo-1")!.lines).toHaveLength(2);
    expect(box.orders.get("wo-1")!.recipient).toMatchObject({
      legalName: SPANISH_CUSTOMER.legalName,
    });
    expect(banner(el)?.textContent ?? "").not.toContain(t("held.changed_elsewhere"));
  });

  it("recalled, given Full invoice and taken over the limit, holds again", async () => {
    const box = fakeBox({
      id: "wo-1",
      revision: 3,
      lines: [{ menuItemId: `offer-${small.id}`, quantity: "1.000" }],
      recipient: null,
    });
    const el = await mount(box);
    emit(counter(el), "retrieve-order", { id: "wo-1" });
    await flush(el, 6);
    await userEvent.click(
      tender(el).shadowRoot!.querySelector<HTMLElement>("[data-full-invoice]")!,
    );
    await useFullInvoice(el, await fillCustomer(el));
    await tap(el);

    emit(counter(el), "park-order", {});
    await flush(el, 6);

    expect(box.api.updateWorkingOrder).toHaveBeenCalledTimes(1);
    expect(box.api.setOrderInvoiceChoice).toHaveBeenCalledTimes(1);
    expect(box.orders.get("wo-1")!.lines).toHaveLength(2);
    expect(banner(el)).toBeNull();
  });

  it("recalled, given Full invoice and taken over the limit, sends", async () => {
    const box = fakeBox({
      id: "wo-1",
      revision: 3,
      lines: [{ menuItemId: `offer-${small.id}`, quantity: "1.000" }],
      recipient: null,
    });
    box.api.getTill.mockResolvedValue({
      ...till,
      orderFlow: "ticket_then_pay",
      fullInvoices: true,
      simplifiedInvoiceLimit: LIMIT,
    });
    const placeOrder = vi.fn().mockResolvedValue({ id: "wo-1", orderNumber: 7, revision: 5 });
    const retrieve = box.api.retrieveWorkingOrder;
    const retrieveWorkingOrder = async (id: string) => ({
      ...(await retrieve(id)),
      serviceMode: "ticket_then_pay",
    });
    const el = await mount({ api: { ...box.api, placeOrder, retrieveWorkingOrder } });
    emit(counter(el), "retrieve-order", { id: "wo-1" });
    await flush(el, 6);
    await userEvent.click(
      tender(el).shadowRoot!.querySelector<HTMLElement>("[data-full-invoice]")!,
    );
    await useFullInvoice(el, await fillCustomer(el));
    await tap(el);

    emit(counter(el), "place-order");
    await flush(el, 6);

    expect(box.api.setOrderInvoiceChoice).toHaveBeenCalledTimes(1);
    expect(box.api.updateWorkingOrder).toHaveBeenCalledTimes(1);
    expect(placeOrder).toHaveBeenCalledTimes(1);
    expect(box.orders.get("wo-1")).toMatchObject({
      revision: 5,
      recipient: { legalName: SPANISH_CUSTOMER.legalName },
    });
  });
});
