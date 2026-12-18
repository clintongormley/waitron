import { composedContains } from "@waitron/ui/src/tabbable.js";
import { appRefusals } from "../test/order-refusal.js";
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
import { invoiceBack, invoiceScreen, refusalFullInvoice } from "../test/invoice-screen.js";
import {
  chooseCounterInvoice,
  cleanupWidgets,
  mountWidget,
  servedMenus,
  startCounterBasket,
} from "./widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { TABLE_REQUEST_LIMIT_MS } from "./state/draft-sync.js";
import type { TillApp } from "./till-app.js";
import type { TillApi } from "./api/client.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import "./till-app.js";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";

usePressClock();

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
  /** The order's kitchen note and its own revision; none and 0 when absent. */
  note?: { note: string | null; revision: number };
  /** What a discount held on the order's Lunch takes off its lines' sum, as a fixed amount; none
   * when absent. Taking the Lunch off ends it, as the box deletes a held discount with its dish. */
  takes?: number;
}

const priceOf = (menuItemId: string) =>
  menuItemId === `offer-${small.id}` ? Number(small.price) : Number(product.price);
const totalOf = (lines: readonly { menuItemId: string; quantity: string }[]) =>
  lines.reduce((sum, each) => sum + priceOf(each.menuItemId) * Number(each.quantity), 0);
const over = { code: "sale.total_exceeds_simplified_limit", limit: LIMIT, status: 409 };
/** What the box totals `lines` of `order` at: their sum less what its held discounts take off. */
const boxTotalOf = (order: Pick<Stored, "takes">, lines: Stored["lines"]) =>
  totalOf(lines) -
  (lines.some(({ menuItemId }) => menuItemId === `offer-${product.id}`) ? (order.takes ?? 0) : 0);

/** The box's side: a park, an update and a choice save each refused as the box refuses them (an
 * update of a simplified order over the limit only when it raises the total). A park of an order
 * it already holds answers that order as a replay and ignores the new body. The kitchen note keeps
 * its own revision, which a note save checks with the order's revision and leaves the order's
 * alone (`setOrderKitchenNote`, `apps/server/src/order-kitchen-note.ts`). */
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
  const noteOf = (id: string) => {
    const order = orders.get(id)!;
    const { note, revision } = order.note ?? { note: null, revision: 0 };
    return { scope: { workingOrderId: id }, note, revision, ownerRevision: order.revision };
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
          kitchenNote?: string;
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
              ...(request.kitchenNote === undefined
                ? {}
                : { note: { note: request.kitchenNote, revision: 1 } }),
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
          if (
            boxTotalOf(order, request.lines) > Number(LIMIT) &&
            boxTotalOf(order, request.lines) > boxTotalOf(order, order.lines) &&
            order.recipient === null
          )
            throw over;
          if (boxTotalOf(order, request.lines) === totalOf(request.lines)) delete order.takes;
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
          kitchenNote: noteOf(id),
          discounts: [],
          lines: order.lines.map(dishOf),
          ...(order.takes === undefined
            ? {}
            : { total: boxTotalOf(order, order.lines).toFixed(2) }),
        };
      }),
      getKitchenNote: vi.fn(async ({ workingOrderId }: { workingOrderId: string }) =>
        noteOf(workingOrderId),
      ),
      setKitchenNote: vi.fn(
        async (
          { workingOrderId }: { workingOrderId: string },
          request: {
            expectedNoteRevision: number;
            expectedOrderRevision: number;
            note: string | null;
          },
        ) => {
          const order = orders.get(workingOrderId)!;
          if (request.expectedOrderRevision !== order.revision) throw outOfDate;
          const current = noteOf(workingOrderId);
          if (request.expectedNoteRevision !== current.revision)
            throw { code: "kitchen_note.out_of_date", status: 409 };
          if (request.note !== current.note)
            order.note = { note: request.note, revision: current.revision + 1 };
          return noteOf(workingOrderId);
        },
      ),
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
const banner = (el: TillApp) =>
  appRefusals(el).find((refusal) => refusal.matches("[role=alert]")) ?? null;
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
  pastEarlyPress();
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

/** The refusal Pay, Send and Hold show for a Counter basket over the limit, in the current
 * language. */
const refusalText = () =>
  t("sale.order_over_simplified_limit").replace("{amount}", () =>
    formatMoney(LIMIT, currentLocale()),
  );

describe("an over-limit walk-up at the Counter", () => {
  it.each([
    ["on an empty basket", []],
    ["with an item already in", [small]],
  ] as const)(
    "%s, the dish goes in; Pay shows the refusal with Full invoice and saves nothing; Full invoice, the form and Pay save the basket once, with the customer",
    async (_, before) => {
      const box = fakeBox();
      const el = await mount(box);
      for (const dish of before) await tap(el, dish);
      await tap(el);
      expect(counter(el).store.lineCount).toBe(before.length + 1);
      expect(banner(el)).toBeNull();

      await pressPay(el);
      expect(banner(el)!.textContent).toContain(refusalText());
      expect(refusalFullInvoice(el)!.textContent!.trim()).toBe(t("invoice.full"));
      expect(invoiceScreen(el)).toBeNull();
      expect(payDialog(el)).toBeNull();
      expect(box.api.parkOrder).not.toHaveBeenCalled();

      await userEvent.click(refusalFullInvoice(el)!);
      await useFullInvoice(el, await fillCustomer(el));
      expect(invoiceScreen(el)).toBeNull();
      expect(banner(el)).toBeNull();
      expect(box.api.parkOrder).not.toHaveBeenCalled();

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
      expect([...box.orders.values()]).toHaveLength(1);
      expect([...box.orders.values()][0]!.lines).toHaveLength(before.length + 1);
    },
  );

  it("says so in Spanish, with the button in Spanish", async () => {
    const english = refusalText() + t("invoice.full");
    const el = await mount(fakeBox());
    setLocale("es-ES");
    el.requestUpdate();
    await flush(el);
    await startCounterBasket(el);
    await flush(el);
    await tap(el);
    await pressPay(el);
    const spanish = refusalText() + t("invoice.full");
    expect(spanish).not.toBe(english);
    expect(banner(el)!.textContent!.replace(/\s+/g, " ").trim()).toBe(spanish.replace(/\s+/g, " "));
  });

  it("saves nothing when the form is left with Back, and Pay refuses again", async () => {
    const box = fakeBox();
    const el = await mount(box);
    await tap(el);
    await pressPay(el);
    await userEvent.click(refusalFullInvoice(el)!);
    await vi.waitFor(() => expect(invoiceScreen(el)).not.toBeNull());
    const form = invoiceScreen(el)!;
    await form.updateComplete;
    const closed = new Promise<void>((resolve) =>
      form.addEventListener("invoice-recipient-cancel", () => resolve(), { once: true }),
    );
    await userEvent.click(invoiceBack(form));
    await closed;
    await el.updateComplete;

    expect(invoiceScreen(el)).toBeNull();
    expect(counter(el).store.lineCount).toBe(1);
    await pressPay(el);
    expect(banner(el)!.textContent).toContain(refusalText());
    expect(payDialog(el)).toBeNull();
    expect(box.api.parkOrder).not.toHaveBeenCalled();
    expect(box.api.setOrderInvoiceChoice).not.toHaveBeenCalled();
  });

  it("the refusal goes at the next change to a dish, and Pay says it again only while the basket is over the limit", async () => {
    const el = await mount(fakeBox());
    await tap(el);
    await tap(el, small);
    await pressPay(el);
    expect(banner(el)!.textContent).toContain(refusalText());

    counter(el).store.removeLine(1);
    await flush(el);
    expect(counter(el).store.total).toBe("30.00");
    expect(banner(el)).toBeNull();
    await pressPay(el);
    expect(banner(el)!.textContent).toContain(refusalText());
    expect(payDialog(el)).toBeNull();

    await tap(el, small);
    counter(el).store.removeLine(0);
    await flush(el);
    expect(counter(el).store.total).toBe("5.00");
    expect(banner(el)).toBeNull();
    await pressPay(el);
    await vi.waitFor(() => expect(payDialog(el)).not.toBeNull());
    expect(banner(el)).toBeNull();
  });

  it.each([
    ["25.00", true],
    ["20.00", false],
  ])(
    "a dish the menu re-prices to €%s, which is no change of the person's, leaves the refusal: %s",
    async (unitPrice, stays) => {
      const el = await mount(fakeBox());
      await tap(el);
      await pressPay(el);
      expect(banner(el)!.textContent).toContain(refusalText());

      const { store } = counter(el);
      const line = store.lines[0]!;
      store.adoptLines(new Map([[0, { ...line, product: { ...line.product, unitPrice } }]]));
      await flush(el);

      expect(store.total).toBe(unitPrice);
      expect(banner(el) !== null).toBe(stays);
    },
  );

  it("on a phone, Pay's refusal under a long basket shows its Full invoice button where staff can tap it", async () => {
    await page.viewport(390, 844);
    const el = await mount(fakeBox());
    for (let index = 0; index < 25; index++)
      counter(el).store.addProduct(
        {
          ...product,
          id: `${product.id}-${index}`,
          name: `Lunch ${index}`,
          menuItemId: `offer-${product.id}`,
          menuId,
          pricingUnit: "each",
          unitPrice: product.price,
          category: null,
          allergens: null,
        },
        "1",
      );
    await flush(el);
    expect(counter(el).store.lineCount).toBe(25);
    tender(el).shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.scrollIntoView();

    await pressPay(el);
    await new Promise((settled) => requestAnimationFrame(() => requestAnimationFrame(settled)));

    const button = refusalFullInvoice(el)!;
    const { x, y, width, height } = button.getBoundingClientRect();
    let hit = el.shadowRoot!.elementFromPoint(x + width / 2, y + height / 2);
    while (hit?.shadowRoot) {
      const inner = hit.shadowRoot.elementFromPoint(x + width / 2, y + height / 2);
      if (inner === null || inner === hit) break;
      hit = inner;
    }
    expect(hit !== null && composedContains(button, hit)).toBe(true);
    const sentence = banner(el)!.querySelector(".error-part")!.getBoundingClientRect();
    expect(y - sentence.bottom).toBe(8);
  });

  it("on a phone with the menu up, the refusal is the same red line, its Full invoice 8 px under the sentence", async () => {
    await page.viewport(390, 844);
    const el = await mount(fakeBox());
    const openMenu = async () => {
      pastEarlyPress();
      await userEvent.click(
        tender(el).shadowRoot!.querySelector<HTMLElement>('[data-foot="menu"]')!,
      );
      await flush(el);
    };
    await openMenu();
    await tap(el);
    pastEarlyPress();
    await userEvent.click(counter(el).shadowRoot!.querySelector<HTMLElement>("[data-menu-foot]")!);
    await flush(el);
    await pressPay(el);
    const style = (line: Element) => {
      const { color, fontSize, fontWeight } = getComputedStyle(line);
      return { color, fontSize, fontWeight, sign: line.firstElementChild!.clientWidth };
    };
    const below = style(banner(el)!);
    expect(below.sign).toBe(20);

    await openMenu();
    expect(banner(el)).toBeNull();
    emit(counter(el), "park-order", {});
    await flush(el, 6);
    const line = banner(el)!;
    expect(line.closest(".menu-sheet-footer")).not.toBeNull();
    expect(style(line)).toEqual(below);
    await vi.waitFor(() =>
      expect(
        refusalFullInvoice(el)!.getBoundingClientRect().top -
          line.querySelector(".error-part")!.getBoundingClientRect().bottom,
      ).toBe(8),
    );
  });

  it.each([
    [390, 844],
    [1024, 768],
  ])(
    "at %i px wide, Full invoice under the refusal in the foot has an ordinary button's side padding and text size",
    async (width, height) => {
      await page.viewport(width, height);
      const el = await mount(fakeBox());
      counter(el).store.addProduct(
        {
          ...product,
          menuItemId: `offer-${product.id}`,
          menuId,
          pricingUnit: "each",
          unitPrice: product.price,
          category: null,
          allergens: null,
        },
        "1",
      );
      await flush(el);
      await pressPay(el);
      const button = refusalFullInvoice(el)!;
      expect(button.closest("[data-counter-order-foot]")).not.toBeNull();

      const ordinary = document.createElement("wt-button");
      ordinary.setAttribute("variant", "secondary");
      ordinary.textContent = button.textContent;
      el.shadowRoot!.append(ordinary);
      await ordinary.updateComplete;
      const look = (host: Element) => {
        const { paddingInlineStart, paddingInlineEnd, fontSize } = getComputedStyle(
          host.shadowRoot!.querySelector("button")!,
        );
        return { paddingInlineStart, paddingInlineEnd, fontSize };
      };
      expect(look(button)).toEqual(look(ordinary));
    },
  );

  it("with full invoices off, the dish goes in and Pay shows the refusal without a button, saving nothing", async () => {
    const box = fakeBox();
    box.api.getTill.mockResolvedValue({
      ...till,
      fullInvoices: false,
      simplifiedInvoiceLimit: LIMIT,
    });
    const el = await mount(box);
    await tap(el);
    expect(counter(el).store.lineCount).toBe(1);

    await pressPay(el);
    expect(banner(el)!.textContent!.trim()).toBe(refusalText());
    expect(refusalFullInvoice(el)).toBeNull();
    expect(payDialog(el)).toBeNull();
    expect(box.api.parkOrder).not.toHaveBeenCalled();
  });

  it("Leaving shows the same refusal and parks nothing", async () => {
    const box = fakeBox();
    const el = await mount(box);
    await tap(el);

    emit(counter(el), "park-order", {});
    await flush(el, 6);

    expect(banner(el)!.textContent).toContain(refusalText());
    expect(refusalFullInvoice(el)).not.toBeNull();
    expect(box.api.parkOrder).not.toHaveBeenCalled();
    expect(counter(el).store.lineCount).toBe(1);
  });

  it("Send shows the same refusal and sends nothing", async () => {
    const box = fakeBox();
    box.api.getTill.mockResolvedValue({
      ...till,
      orderFlow: "ticket_then_pay",
      fullInvoices: true,
      simplifiedInvoiceLimit: LIMIT,
    });
    const placeOrder = vi.fn().mockResolvedValue({ id: "wo-1", orderNumber: 7, revision: 1 });
    const el = await mount({ api: { ...box.api, placeOrder } });
    await tap(el);

    emit(counter(el), "place-order");
    await flush(el, 6);

    expect(banner(el)!.textContent).toContain(refusalText());
    expect(refusalFullInvoice(el)).not.toBeNull();
    expect(placeOrder).not.toHaveBeenCalled();
    expect(box.api.parkOrder).not.toHaveBeenCalled();
    expect(counter(el).store.lineCount).toBe(1);
  });

  it("after a park whose answer was lost and a changed customer, saves the new customer", async () => {
    const box = fakeBox();
    const el = await mount(box);
    await tap(el);
    await pressPay(el);
    await userEvent.click(refusalFullInvoice(el)!);
    await useFullInvoice(el, await fillCustomer(el, "First Customer"));
    box.loseNextAnswer();
    await pressPay(el);
    expect(payDialog(el)).toBeNull();
    expect([...box.orders.values()][0]!.recipient).toMatchObject({ legalName: "First Customer" });

    await chooseCounterInvoice(counter(el));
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
    await pressPay(el);
    await userEvent.click(refusalFullInvoice(el)!);
    await useFullInvoice(el, await fillCustomer(el, "First Customer"));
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
    await chooseCounterInvoice(counter(el));
    await useFullInvoice(el, await fillCustomer(el));
    await pressPay(el);

    await vi.waitFor(() => expect(payDialog(el)).not.toBeNull());
    expect(box.api.parkOrder.mock.calls[0]![0]).not.toHaveProperty("invoiceChoice");
    expect(box.api.setOrderInvoiceChoice).toHaveBeenCalledTimes(1);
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
    await chooseCounterInvoice(counter(el));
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
    await chooseCounterInvoice(counter(el));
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
    await chooseCounterInvoice(counter(el));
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

  it("recalled over the limit, held by the box as a full invoice, takes another item and holds again", async () => {
    const box = fakeBox({
      id: "wo-1",
      revision: 3,
      lines: [{ menuItemId: `offer-${product.id}`, quantity: "1.000" }],
      recipient: {
        legalName: SPANISH_CUSTOMER.legalName,
        taxId: SPANISH_CUSTOMER.taxId,
        address: "1 Main Street",
        countryCode: "ES",
      },
    });
    const el = await mount(box);
    emit(counter(el), "retrieve-order", { id: "wo-1" });
    await flush(el, 6);
    await tap(el, small);

    emit(counter(el), "park-order", {});
    await flush(el, 6);

    expect(banner(el)).toBeNull();
    expect(box.api.updateWorkingOrder).toHaveBeenCalledTimes(1);
    expect(box.orders.get("wo-1")!.lines).toHaveLength(2);
  });

  it("recalled over the limit, held by the box as a full invoice, opens Pay with no refusal", async () => {
    const box = fakeBox({
      id: "wo-1",
      revision: 3,
      lines: [{ menuItemId: `offer-${product.id}`, quantity: "1.000" }],
      recipient: {
        legalName: SPANISH_CUSTOMER.legalName,
        taxId: SPANISH_CUSTOMER.taxId,
        address: "1 Main Street",
        countryCode: "ES",
      },
    });
    const el = await mount(box);
    emit(counter(el), "retrieve-order", { id: "wo-1" });
    await flush(el, 6);
    expect(counter(el).store.total).toBe("30.00");

    await pressPay(el);

    await vi.waitFor(() => expect(payDialog(el)).not.toBeNull());
    expect(banner(el)?.textContent ?? "").not.toContain(refusalText());
    expect(invoiceScreen(el)).toBeNull();
    expect(box.api.parkOrder).not.toHaveBeenCalled();
    expect(box.orders.get("wo-1")!.recipient).toMatchObject({
      legalName: SPANISH_CUSTOMER.legalName,
    });
  });

  it("recalled over the limit with no unsaved change, holds again without a refusal", async () => {
    const box = fakeBox({
      id: "wo-1",
      revision: 3,
      lines: [
        { menuItemId: `offer-${product.id}`, quantity: "1.000" },
        { menuItemId: `offer-${small.id}`, quantity: "1.000" },
      ],
      recipient: null,
    });
    const el = await mount(box);
    emit(counter(el), "retrieve-order", { id: "wo-1" });
    await flush(el, 6);
    expect(counter(el).store.total).toBe("35.00");

    emit(counter(el), "park-order", {});
    await flush(el, 6);

    expect(banner(el)?.textContent ?? "").not.toContain(refusalText());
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
    await chooseCounterInvoice(counter(el));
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
    await chooseCounterInvoice(counter(el));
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

/** Starts a Counter basket in the ticket-then-pay flow, where Send places the order. */
function sendingBox(held?: Stored) {
  const box = fakeBox(held);
  box.api.getTill.mockResolvedValue({
    ...till,
    orderFlow: "ticket_then_pay",
    fullInvoices: true,
    simplifiedInvoiceLimit: LIMIT,
  });
  const placeOrder = vi.fn().mockResolvedValue({ id: "wo-1", orderNumber: 7, revision: 1 });
  const retrieve = box.api.retrieveWorkingOrder;
  const retrieveWorkingOrder = vi.fn(async (id: string) => ({
    ...(await retrieve(id)),
    serviceMode: "ticket_then_pay",
  }));
  return { box, placeOrder, api: { ...box.api, placeOrder, retrieveWorkingOrder } };
}

type Action = "Pay" | "Hold" | "Send";

async function press(el: TillApp, action: Action): Promise<void> {
  if (action === "Pay") return pressPay(el);
  emit(counter(el), action === "Hold" ? "park-order" : "place-order", {});
  await flush(el, 6);
}

describe("a park pressed again after its answer was lost", () => {
  it.each(["Pay", "Hold", "Send"] as const)(
    "%s saves the item added since, which the box's replay of the first park left out",
    async (action) => {
      const { box, placeOrder, api } = sendingBox();
      const el = await mount(action === "Send" ? { api } : box);
      await tap(el);
      await press(el, "Hold");
      await userEvent.click(refusalFullInvoice(el)!);
      await useFullInvoice(el, await fillCustomer(el));
      box.loseNextAnswer();
      await press(el, action);
      expect([...box.orders.values()][0]!.lines).toHaveLength(1);
      await tap(el, small);
      expect(counter(el).store.total).toBe("35.00");

      await press(el, action);

      const [order] = [...box.orders.values()];
      expect(order!.lines).toHaveLength(2);
      expect(totalOf(order!.lines)).toBe(35);
      expect(order!.recipient).toMatchObject({ legalName: SPANISH_CUSTOMER.legalName });
      if (action === "Pay") {
        await vi.waitFor(() => expect(payDialog(el)).not.toBeNull());
        expect(counter(el).store.total).toBe("35.00");
      }
      if (action !== "Pay") expect(banner(el)).toBeNull();
      if (action === "Hold") expect(counter(el).store.lineCount).toBe(0);
      if (action === "Send") expect(placeOrder).toHaveBeenCalledTimes(1);
    },
  );

  it("below the limit with no customer, Hold saves the item added since", async () => {
    const box = fakeBox();
    const el = await mount(box);
    await tap(el, small);
    box.loseNextAnswer();
    await press(el, "Hold");
    await tap(el, small);
    expect(counter(el).store.total).toBe("10.00");

    await press(el, "Hold");

    expect(totalOf([...box.orders.values()][0]!.lines)).toBe(10);
    expect(counter(el).store.lineCount).toBe(0);
    expect(banner(el)).toBeNull();
  });

  it("Hold of an unchanged basket reads and updates nothing, and holds it", async () => {
    const box = fakeBox();
    const el = await mount(box);
    await tap(el, small);
    box.loseNextAnswer();
    await press(el, "Hold");
    expect(counter(el).store.lineCount).toBe(1);

    await press(el, "Hold");

    expect(box.api.parkOrder).toHaveBeenCalledTimes(2);
    expect(box.api.retrieveWorkingOrder).not.toHaveBeenCalled();
    expect(box.api.updateWorkingOrder).not.toHaveBeenCalled();
    expect(counter(el).store.lineCount).toBe(0);
    expect(banner(el)).toBeNull();
  });

  it.each(["Pay", "Hold", "Send"] as const)(
    "%s, after another till changed the order since, saves nothing over that change, shows the box's order and says so",
    async (action) => {
      const { box, placeOrder, api } = sendingBox();
      const el = await mount(action === "Send" ? { api } : box);
      await tap(el, small);
      box.loseNextAnswer();
      await press(el, action);
      const [order] = [...box.orders.values()];
      order!.lines = [{ menuItemId: `offer-${small.id}`, quantity: "3.000" }];
      order!.revision = 1;
      await tap(el, small);
      expect(counter(el).store.total).toBe("10.00");

      await press(el, action);

      expect(box.api.updateWorkingOrder).not.toHaveBeenCalled();
      expect(order!.lines).toEqual([{ menuItemId: `offer-${small.id}`, quantity: "3.000" }]);
      expect(banner(el)!.textContent).toContain(t("held.changed_elsewhere"));
      expect(counter(el).store.id).toBe(order!.id);
      expect(counter(el).store.total).toBe("15.00");
      expect(payDialog(el)).toBeNull();
      expect(placeOrder).not.toHaveBeenCalled();
    },
  );

  it("Hold refuses edits to the basket while it reads the order the replay named", async () => {
    const box = fakeBox();
    const el = await mount(box);
    await tap(el, small);
    box.loseNextAnswer();
    await press(el, "Hold");
    await tap(el, small);
    const read = box.api.retrieveWorkingOrder.getMockImplementation()!;
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    box.api.retrieveWorkingOrder.mockImplementationOnce(async (id: string) => {
      await held;
      return read(id);
    });

    emit(counter(el), "park-order", {});
    await vi.waitFor(() => expect(box.api.retrieveWorkingOrder).toHaveBeenCalledTimes(1));
    expect(counter(el).store.editsLocked).toBe(true);
    release();
    await flush(el, 6);

    expect(totalOf([...box.orders.values()][0]!.lines)).toBe(10);
    expect(counter(el).store.lineCount).toBe(0);
    expect(counter(el).store.editsLocked).toBe(false);
  });

  /** Parks a Tea with its answer lost, then adds a Tea, so the next Hold reads the order. */
  async function lostParkThenTea() {
    const box = fakeBox();
    const el = await mount(box);
    await tap(el, small);
    box.loseNextAnswer();
    await press(el, "Hold");
    await tap(el, small);
    expect(counter(el).store.total).toBe("10.00");
    return { box, el };
  }

  /** What a Hold whose read of the replayed order failed leaves: the refusal, the basket as it
   * was and open to edits, and nothing saved. */
  function expectRereadFailed(box: ReturnType<typeof fakeBox>, el: TillApp) {
    expect(banner(el)!.textContent).toContain(t("held.reread_failed"));
    expect(counter(el).store.editsLocked).toBe(false);
    expect(counter(el).store.total).toBe("10.00");
    expect(box.api.updateWorkingOrder).not.toHaveBeenCalled();
    expect(totalOf([...box.orders.values()][0]!.lines)).toBe(5);
  }

  it("Hold whose read of the order the replay named fails says so and keeps the basket open to edits", async () => {
    const { box, el } = await lostParkThenTea();
    box.failReads(true);

    await press(el, "Hold");

    expect(box.api.retrieveWorkingOrder).toHaveBeenCalledTimes(1);
    expectRereadFailed(box, el);
  });

  it("Hold whose read of the order the replay named never answers gives up at the time limit and says so", async () => {
    const { box, el } = await lostParkThenTea();
    box.api.retrieveWorkingOrder.mockImplementationOnce(
      (_id: string, options?: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) =>
          options?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          ),
        ),
    );
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      emit(counter(el), "park-order", {});
      for (let i = 0; i < 6; i++) await vi.advanceTimersByTimeAsync(0);
      expect(box.api.retrieveWorkingOrder).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1);
      expect(counter(el).store.editsLocked).toBe(true);
      await vi.advanceTimersByTimeAsync(1);
    } finally {
      vi.useRealTimers();
    }
    await flush(el, 6);

    expectRereadFailed(box, el);
  });

  it("Hold's read of the order the replay named leaves the basket open to edits once staff sign out", async () => {
    const { box, el } = await lostParkThenTea();
    const read = box.api.retrieveWorkingOrder.getMockImplementation()!;
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    box.api.retrieveWorkingOrder.mockImplementationOnce(async (id: string) => {
      await held;
      return read(id);
    });
    emit(counter(el), "park-order", {});
    await vi.waitFor(() => expect(box.api.retrieveWorkingOrder).toHaveBeenCalledTimes(1));
    const { store } = counter(el);
    expect(store.editsLocked).toBe(true);

    emit(counter(el), "logout");
    await flush(el);

    expect(store.editsLocked).toBe(false);
    release();
    await flush(el, 6);
    expect(box.api.updateWorkingOrder).not.toHaveBeenCalled();
  });

  /** Parks a Tea with the kitchen note `first`, the answer lost, then adds a Tea. */
  async function lostParkWithNote(first: string | null) {
    const box = fakeBox();
    const el = await mount(box);
    await tap(el, small);
    counter(el).store.kitchenNote = first;
    box.loseNextAnswer();
    await press(el, "Hold");
    await tap(el, small);
    return { box, el, order: [...box.orders.values()][0]! };
  }

  it("Hold saves the basket's changed kitchen note at the box's note revision, then the item added since", async () => {
    const { box, el, order } = await lostParkWithNote("Together");
    expect(order.note).toEqual({ note: "Together", revision: 1 });
    counter(el).store.kitchenNote = "Separately";

    await press(el, "Hold");

    expect(box.api.setKitchenNote).toHaveBeenCalledTimes(1);
    expect(box.api.setKitchenNote.mock.calls[0]![1]).toMatchObject({
      expectedNoteRevision: 1,
      expectedOrderRevision: 0,
      note: "Separately",
    });
    expect(box.api.updateWorkingOrder).toHaveBeenCalledTimes(1);
    expect(box.api.setKitchenNote.mock.invocationCallOrder[0]!).toBeLessThan(
      box.api.updateWorkingOrder.mock.invocationCallOrder[0]!,
    );
    expect(order.note).toEqual({ note: "Separately", revision: 2 });
    expect(totalOf(order.lines)).toBe(10);
    expect(counter(el).store.lineCount).toBe(0);
    expect(banner(el)).toBeNull();
  });

  it("Hold with the kitchen note unchanged saves no note, only the item added since", async () => {
    const { box, el, order } = await lostParkWithNote("Together");

    await press(el, "Hold");

    expect(box.api.setKitchenNote).not.toHaveBeenCalled();
    expect(box.api.updateWorkingOrder).toHaveBeenCalledTimes(1);
    expect(order.note).toEqual({ note: "Together", revision: 1 });
    expect(totalOf(order.lines)).toBe(10);
    expect(counter(el).store.lineCount).toBe(0);
    expect(banner(el)).toBeNull();
  });

  it.each([
    ["Together", { note: "No onions", revision: 2 }],
    [null, { note: "No onions", revision: 1 }],
  ] as const)(
    "after another till changed only the kitchen note the park left as %j, Hold saves nothing over it and says so",
    async (first, theirs) => {
      const { box, el, order } = await lostParkWithNote(first);
      order.note = { ...theirs };

      await press(el, "Hold");

      expect(box.api.setKitchenNote).not.toHaveBeenCalled();
      expect(box.api.updateWorkingOrder).not.toHaveBeenCalled();
      expect(order.note).toEqual(theirs);
      expect(banner(el)!.textContent).toContain(t("held.changed_elsewhere"));
      expect(counter(el).store.kitchenNote).toBe("No onions");
      expect(counter(el).store.total).toBe("5.00");
    },
  );
});

describe("a recalled simplified order over the limit", () => {
  const held = (): Stored => ({
    id: "wo-1",
    revision: 3,
    lines: [
      { menuItemId: `offer-${product.id}`, quantity: "1.000" },
      { menuItemId: `offer-${small.id}`, quantity: "1.000" },
    ],
    recipient: null,
  });

  async function recalled(action: "Hold" | "Send") {
    const { box, placeOrder, api } = sendingBox(held());
    const el = await mount(action === "Send" ? { api } : box);
    emit(counter(el), "retrieve-order", { id: "wo-1" });
    await flush(el, 6);
    expect(counter(el).store.total).toBe("35.00");
    return { box, placeOrder, el };
  }

  it.each(["Hold", "Send"] as const)(
    "%s saves a reduction that leaves it over the limit, as the box accepts it",
    async (action) => {
      const { box, placeOrder, el } = await recalled(action);
      counter(el).store.removeLine(1);
      await flush(el);
      expect(counter(el).store.total).toBe("30.00");

      await press(el, action);

      expect(banner(el)?.textContent ?? "").not.toContain(refusalText());
      expect(box.api.updateWorkingOrder).toHaveBeenCalledTimes(1);
      expect(totalOf(box.orders.get("wo-1")!.lines)).toBe(30);
      if (action === "Send") expect(placeOrder).toHaveBeenCalledTimes(1);
    },
  );

  it.each(["Hold", "Send"] as const)(
    "%s refuses a raise with no full invoice, saving nothing",
    async (action) => {
      const { box, placeOrder, el } = await recalled(action);
      await tap(el, small);
      expect(counter(el).store.total).toBe("40.00");

      await press(el, action);

      expect(banner(el)!.textContent).toContain(refusalText());
      expect(box.api.updateWorkingOrder).not.toHaveBeenCalled();
      expect(placeOrder).not.toHaveBeenCalled();
    },
  );
});

describe("a recalled order whose held discount keeps it within the limit", () => {
  /** A €30 Lunch whose own €15 discount the box holds under it, so the box totals it at €15. */
  const held = (): Stored => ({
    id: "wo-1",
    revision: 3,
    lines: [{ menuItemId: `offer-${product.id}`, quantity: "1.000" }],
    recipient: null,
    takes: 15,
  });

  async function recalled(action: Action) {
    const { box, placeOrder, api } = sendingBox(held());
    const el = await mount(action === "Send" ? { api } : box);
    emit(counter(el), "retrieve-order", { id: "wo-1" });
    await flush(el, 6);
    expect(counter(el).store.total).toBe("15.00");
    return { box, placeOrder, el };
  }

  it.each(["Pay", "Hold", "Send"] as const)(
    "%s of an added Tea, which the box totals at the limit, saves it with no refusal",
    async (action) => {
      const { box, placeOrder, el } = await recalled(action);
      await tap(el, small);

      await press(el, action);

      expect(banner(el)?.textContent ?? "").not.toContain(refusalText());
      expect(box.api.updateWorkingOrder).toHaveBeenCalledTimes(1);
      expect(boxTotalOf(box.orders.get("wo-1")!, box.orders.get("wo-1")!.lines)).toBe(20);
      if (action === "Send") expect(placeOrder).toHaveBeenCalledTimes(1);
    },
  );

  it.each(["Pay", "Hold", "Send"] as const)(
    "%s of two added Teas, which the box totals over the limit, refuses and saves nothing",
    async (action) => {
      const { box, placeOrder, el } = await recalled(action);
      await tap(el, small);
      await tap(el, small);

      await press(el, action);

      expect(banner(el)!.textContent).toContain(refusalText());
      expect(box.api.updateWorkingOrder).not.toHaveBeenCalled();
      expect(placeOrder).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["Pay", 7],
    ["Hold", 7],
    ["Send", 7],
    ["Pay", 6],
    ["Hold", 6],
    ["Send", 6],
  ] as const)(
    "%s with the Lunch, and so its discount, taken off and %i Teas added, which the box totals over the limit and above €15, shows the refusal with Full invoice",
    async (action, teas) => {
      const { box, placeOrder, el } = await recalled(action);
      counter(el).store.removeLine(0);
      for (let tea = 0; tea < teas; tea++) await tap(el, small);

      await press(el, action);

      await vi.waitFor(() => expect(banner(el)?.textContent ?? "").toContain(refusalText()));
      expect(refusalFullInvoice(el)).not.toBeNull();
      expect(box.orders.get("wo-1")).toMatchObject({ revision: 3, takes: 15 });
      expect(placeOrder).not.toHaveBeenCalled();
      expect(payDialog(el)).toBeNull();
    },
  );

  it.each(["Pay", "Hold", "Send"] as const)(
    "%s: the box's refusal goes when, with the Lunch taken off, seven Teas become six, and is said again at the next press, as the box still totals them over the limit",
    async (action) => {
      const { el } = await recalled(action);
      counter(el).store.removeLine(0);
      for (let tea = 0; tea < 7; tea++) await tap(el, small);
      await press(el, action);
      await vi.waitFor(() => expect(refusalFullInvoice(el)).not.toBeNull());

      counter(el).store.setLineQuantity(0, "6");
      await flush(el);
      expect(banner(el)).toBeNull();

      await press(el, action);
      await vi.waitFor(() => expect(refusalFullInvoice(el)).not.toBeNull());
      expect(banner(el)!.textContent).toContain(refusalText());
    },
  );

  it("the box's refusal stays when the order is named, which leaves its total alone", async () => {
    const { el } = await recalled("Hold");
    counter(el).store.removeLine(0);
    for (let tea = 0; tea < 6; tea++) await tap(el, small);
    await press(el, "Hold");
    await vi.waitFor(() => expect(refusalFullInvoice(el)).not.toBeNull());

    counter(el).store.label = "Ana";
    await flush(el);

    expect(banner(el)?.textContent ?? "").toContain(refusalText());
    expect(refusalFullInvoice(el)).not.toBeNull();
  });

  it("the box's refusal goes once the Teas are cut to what the limit allows", async () => {
    const { el } = await recalled("Hold");
    counter(el).store.removeLine(0);
    for (let tea = 0; tea < 6; tea++) await tap(el, small);
    await press(el, "Hold");
    await vi.waitFor(() => expect(refusalFullInvoice(el)).not.toBeNull());

    counter(el).store.setLineQuantity(0, "4");
    await flush(el);

    expect(banner(el)?.textContent ?? "").not.toContain(refusalText());
  });

  it("the refusal goes once the Teas are taken off, back to what the box totals at €15", async () => {
    const { el } = await recalled("Hold");
    await tap(el, small);
    await tap(el, small);
    await press(el, "Hold");
    expect(banner(el)!.textContent).toContain(refusalText());

    counter(el).store.removeLine(1);
    await flush(el);

    expect(counter(el).store.lineCount).toBe(1);
    expect(banner(el)?.textContent ?? "").not.toContain(refusalText());
  });
});
