import { clockTime } from "../i18n/t.js";
import { deriveOptionSelections } from "../state/held-options.js";
import {
  current,
  currentGroup,
  row as currentRow,
} from "./till-table-order-screen.current-orders.test-helpers.js";
import { WorkingOrderStore, type OrderLine } from "../state/working-order.js";
import { DraftStore } from "../state/draft-sync.js";
import { toDraftLineInput } from "../state/draft-lines.js";
import { heldViews, placeFor } from "../state/draft-place.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtCombobox, WtRowActions } from "@waitron/ui";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import { openSentDish, sentPanelFor } from "./till-table-order-screen.sent.test-helpers.js";
import { sentFacts } from "../../test/open-sent-row.js";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { moveChoiceText, moveSheetShown } from "./draft-move.test-helpers.js";
import {
  decimal,
  divideDecimal,
  multiplyDecimal,
  formatMoney,
  grossOf,
  UNDECLARED_DIET,
} from "@waitron/shared";
import {
  choiceSelected,
  cleanupWidgets,
  expectNoA11yViolations,
  extraCount,
  extraStepButton,
  mountWidget,
  pageAt,
  pickerCancel,
  resetPage,
  servedMenus,
  tokenColour,
  pressTick,
  focusTick,
  resizeTestWindow,
} from "../widgets/test-helpers.js";
import {
  orderBackButton,
  draftRow,
  draftRowLabel,
  draftRows,
  leaveMenuSheet,
  openDraftLine,
  resized,
  showView,
} from "./till-table-order-screen.test-helpers.js";
import { TillTableOrderScreen, type TableRelocationOpenDetail } from "./till-table-order-screen.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import { catalanOrderEntry } from "../i18n/strings/order.js";
import { codeMessage } from "../i18n/codes.js";
import type { OfferedModifier } from "../api/client.js";
import type { FloorZone, PartyBill, TableParty, TableState } from "../api/floor-api.js";
import type { CurrentOrderRow, OrderGroup, PrintProblem, TabLine } from "../api/kitchen-api.js";
import type { TillProduct, TillZoneMenu } from "../api/menu-api.js";
import type { TillMenuBrowser } from "../widgets/menu-browser.js";
import {
  menuBox,
  menuBoxName,
  menuBoxRows,
  menuBoxTrigger,
  openMenuBox,
} from "../widgets/menu-switcher.test-helpers.js";
import type { TillBasket } from "../widgets/basket.js";
import type { TillModifierPicker } from "../widgets/modifier-picker.js";
import type { TillTenderPay } from "../widgets/tender-pay.js";
import {
  openPartyMenu,
  openTableMenu,
} from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { openSentRow, sentServeButton } from "../../test/open-sent-row.js";
import { stepCountTo } from "../widgets/count-row.test-helpers.js";
import { payUnsent } from "../widgets/refusal-box.test-helpers.js";

const coffee: TillProduct = {
  id: "cafe",
  menuItemId: "menu-item-cafe",
  menuId: "menu-table",
  name: "Café",
  customerName: { es: "Café para el cliente" },
  pricingUnit: "each",
  unitPrice: "1.50",
  category: null,
  allergens: null,
  // Default course = Postres, so the round-course picker pre-selects it for a café line.
  courseId: "postres",
};

const ham: TillProduct = {
  ...coffee,
  id: "jamon",
  menuItemId: "menu-item-jamon",
  name: "Jamón",
  customerName: { es: "Jamón para el cliente" },
  pricingUnit: "weight",
  unitPrice: "20.00",
};

const products: TillProduct[] = [coffee, ham];

const courses = [
  { id: "entrantes", name: "Entrantes", displayOrder: 0, fireNowZoneIds: [] },
  { id: "postres", name: "Postres", displayOrder: 1, fireNowZoneIds: [] },
];

// Two café lines locked at add-time (1.50 each): line 1 still to serve, line 2 already served. Both have
// a null course fired immediately, so they surface no waiter-fire action by default.
const pendingLine: TabLine = {
  customerName: "Customer name",
  changesAfterSending: "held-or-waiting",
  stationId: null,
  movable: false,
  id: "line-1",
  groupId: null,
  lineNo: 1,
  productId: "cafe",
  quantity: "2.000",
  unitPrecision: 0,
  unitPriceGross: "1.50",
  servedAt: null,
  courseId: null,
  sentAt: "2026-08-20T09:59:00.000Z",
  firedAt: "2026-08-20T09:59:00.000Z",
  state: "queued",
  note: null,
  listId: null,
  menuItemId: null,
  parentProductId: null,
};
const servedLine: TabLine = {
  customerName: "Customer name",
  changesAfterSending: "held-or-waiting",
  stationId: null,
  movable: false,
  id: "line-2",
  groupId: null,
  lineNo: 2,
  productId: "cafe",
  quantity: "1.000",
  unitPrecision: 0,
  unitPriceGross: "1.50",
  servedAt: "2026-08-20T10:00:00.000Z",
  courseId: null,
  sentAt: "2026-08-20T09:59:00.000Z",
  firedAt: "2026-08-20T09:59:00.000Z",
  state: "queued",
  note: null,
  listId: null,
  menuItemId: null,
  parentProductId: null,
};

/** A menu listing `offered` in order, with a default layout holding no shortcuts, so the browser's
 * first tiles are these products. */
function servedMenu(
  id: string,
  name: string,
  isDefault: boolean,
  offered: TillProduct[],
): TillZoneMenu {
  const offers = offered.map((product) => ({
    id: product.menuItemId!,
    menuId: id,
    productId: product.productId ?? product.id,
  }));
  return servedMenus([{ id, name, isDefault, versionId: `${id}-v1` }], offers)[0]!;
}

const mount = async (over: Partial<TillTableOrderScreen> & {} = {}) => {
  const draftStore = new DraftStore();
  const mounted = await mountWidget<TillTableOrderScreen>("till-table-order-screen", {
    products,
    menus: [servedMenu("menu-table", "Carta", true, over.products ?? products)],
    lines: [],
    draftStore,
    ...over,
  });
  // These screen tests start from held groups already arranged in the draft.
  const earlier = { id: "earlier", name: "Earlier course", displayOrder: -1, fireNowZoneIds: [] };
  draftStore.placer = (courseId, exceptIndex) =>
    placeFor(courseId, {
      courses: [earlier, ...mounted.el.courses],
      held: heldViews(mounted.el.currentOrders, mounted.el.groups),
      sent: [],
      placed: [
        ...(mounted.el.currentOrders?.hasGroups !== true && mounted.el.groups.length === 0
          ? [{ courseId: earlier.id, place: { kind: "fire" as const } }]
          : []),
        ...draftStore.lines.flatMap((line, index) =>
          index === exceptIndex
            ? []
            : [
                {
                  courseId: line.courseId ?? line.product.courseId ?? null,
                  place: line.place ?? { kind: "fire" as const },
                },
              ],
        ),
      ],
    });
  return mounted;
};

const grid = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!;
const tender = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<TillTenderPay>("till-tender-pay")!;
/** Whether the ⋮'s list is open. */
const tableMenuOpen = (el: TillTableOrderScreen) =>
  el
    .shadowRoot!.querySelector("[data-table-menu]")!
    .shadowRoot!.querySelector("[popover]")!
    .matches(":popover-open");
/** One unit of the same dish as {@link servedLine}; neither is a portion, so Sent keeps two rows. */
const onePortionUnserved: TabLine = { ...pendingLine, quantity: "1.000" };
/** The service read listing `lines` ungrouped, so Sent draws them. */
const sentRows = (lines: TabLine[]) =>
  current({
    groups: [],
    reminder: null,
    ungrouped: lines.map((line) =>
      currentRow(line.id, "Café", line.quantity, {
        lineNo: line.lineNo,
        servedAt: line.servedAt,
        servedQuantity: line.servedAt === null ? "0.000" : line.quantity,
        netAmount: grossOf(line.unitPriceGross, line.quantity),
      }),
    ),
  });
/** Each sent row as staff read it: which line it serves, which it shows as served, its words. */
async function sentRowsShown(el: TillTableOrderScreen) {
  const panel = await sentPanelFor(el);
  return [...panel.shadowRoot!.querySelectorAll<HTMLElement>(".sent-row")].map((row) => ({
    fired: row.dataset.firedLine ?? null,
    served: row.dataset.servedLine ?? null,
    words: [".row-qty", ".row-name", ".row-more", ".row-price"]
      .map((part) => row.querySelector(part)?.textContent!.replace(/\s+/g, " ").trim())
      .filter((part) => part !== undefined)
      .join(" "),
  }));
}

async function sentFallbackFor(el: TillTableOrderScreen): Promise<HTMLElement> {
  await resizeTestWindow(960);
  el.style.width = "960px";
  await resized(el);
  const fallback = el.shadowRoot!.querySelector<HTMLElement>("[data-sent-fallback]")!;
  expect(fallback.checkVisibility()).toBe(true);
  return fallback;
}

const recallFixtures = new WeakSet<TillTableOrderScreen>();

async function recallControl(el: TillTableOrderScreen, lineNo: number) {
  const line = el.lines.find((line) => line.lineNo === lineNo)!;
  if (line.parentLineNo != null) {
    expect(el.shadowRoot!.querySelector(`[data-recall-line="${lineNo}"]`)).toBeNull();
    return null;
  }
  if (sentIn(el, "[data-sent-more][data-open]") !== null) await userEvent.keyboard("{Escape}");
  el.orderId ??= "wo-4";
  if (el.currentOrders === null || recallFixtures.has(el)) {
    recallFixtures.add(el);
    const group = el.groups.find((group) => group.id === line.groupId);
    const held = group?.state === "held";
    const row = currentRow(line.id, line.name ?? "Café", line.quantity, {
      lineNo,
      workingOrderId: el.orderId,
      billStatus: el.bills.find((bill) => bill.workingOrderId === el.orderId)?.status ?? "open",
      courseId: line.courseId,
      unitPrecision: line.unitPrecision ?? null,
      netAmount: grossOf(line.unitPriceGross, line.quantity),
      firedAt: line.firedAt,
      released: !held,
      servedAt: line.servedAt,
      servedQuantity: line.servedAt === null ? "0.000" : line.quantity,
      kitchen:
        line.state === null
          ? null
          : {
              stationId: line.stationId,
              movable: line.movable,
              state: line.state,
              firedAt: line.firedAt,
            },
      note: line.note,
    });
    el.currentOrders = current({
      groups:
        group === undefined ? [] : [currentGroup(group.id, group.position, group.state, [row])],
      ungrouped: group === undefined ? [row] : [],
      reminder: null,
    });
  }
  await el.updateComplete;
  const held = el.currentOrders.groups.find((group) =>
    group.rows.some((row) => row.lineId === line.id),
  );
  await openSentDish(
    el,
    line.id,
    line.servedAt !== null ? "served" : held?.state === "held" ? "held" : "fired",
  );
  return sentIn(el, "[data-sent-line-recall]");
}

/** In the sent rows' open row, where its ⋮ sheet holds the dish's actions. */
const sentIn = (el: TillTableOrderScreen, selector: string) =>
  el
    .shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")
    ?.shadowRoot!.querySelector<HTMLElement>(`li[data-open] ${selector}`) ?? null;

async function voidControl(el: TillTableOrderScreen, lineNo: number) {
  await recallControl(el, lineNo);
  return sentIn(el, "[data-sent-line-void]");
}

afterEach(cleanupWidgets);

const draftAction = (el: TillTableOrderScreen, kind: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-draft-action="${kind}"]`);

/** The draft line's selection toggle whose name names `name`. */
const draftToggle = (el: TillTableOrderScreen, name: string) =>
  [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-draft-select]")].find((toggle) =>
    toggle.getAttribute("aria-label")!.includes(name),
  )!;

async function saveDraftLine(el: TillTableOrderScreen): Promise<void> {
  for (const basket of el.shadowRoot!.querySelectorAll("till-basket")) {
    await basket.updateComplete;
    const form = basket.shadowRoot!.querySelector<TillModifierPicker>("till-modifier-picker");
    if (form === null) continue;
    const save = form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(".confirm")!;
    await save.updateComplete;
    await userEvent.click(save.disabled ? pickerCancel(form) : save);
    await basket.updateComplete;
  }
  await el.updateComplete;
}

async function submitDraft(
  el: TillTableOrderScreen,
  kind: string,
): Promise<CustomEvent | undefined> {
  await saveDraftLine(el);
  if (kind === "fire-all") {
    await showView(el, "order", { ifShown: true, scripted: true });
    for (const row of el.shadowRoot!.querySelectorAll<HTMLElement>(
      '[data-draft-select][aria-checked="false"]',
    ))
      row.click();
    await el.updateComplete;
    kind = "fire-selected";
  }
  let captured: CustomEvent | undefined;
  el.addEventListener("submit-draft", (event) => (captured = event as CustomEvent), { once: true });
  draftAction(el, kind)!.click();
  await el.updateComplete;
  return captured;
}

/** Each of `controls` whose tap target — a `wt-button`'s inner button, else the control itself —
 * renders under 44 px on either axis, named by its data attributes and measured size. */
function underTapSize(controls: Iterable<Element>): string[] {
  return [...controls].flatMap((control) => {
    const { width, height } = (
      control.shadowRoot?.querySelector("button") ?? control
    ).getBoundingClientRect();
    if (width >= 44 && height >= 44) return [];
    const name = [...control.attributes]
      .filter((attribute) => attribute.name.startsWith("data-"))
      .map((attribute) => `${attribute.name}=${attribute.value}`)
      .join(" ");
    return [`${name} ${width}×${height}`];
  });
}

function orderGroup(id: string, state: OrderGroup["state"]): OrderGroup {
  return {
    courseIds: [],
    id,
    position: 1,
    displayNumber: 1,
    numberPartyId: "v1",
    state,
    firedAt: state === "fired" ? "2026-08-20T09:59:00.000Z" : null,
    remindAt: null,
    lineIds: [],
    summary: "",
  };
}

const anaParty: TableParty = {
  kitchenNote: { scope: { partyId: "v1" }, note: null, revision: 0, ownerRevision: 3 },
  id: "v1",
  revision: 3,
  guestCount: 3,
  state: "open",
  name: "Ana",
  displayName: "Ana",
  openingBillId: "wo-4",
  outstanding: "44.00",
  billCount: 5,
  tableIds: ["t4"],
  unsentDrafts: [],
  reminder: null,
};
const bill = (over: Partial<PartyBill>): PartyBill => ({
  dining: "eat_in",
  diningChoice: "none",
  discounts: [],
  workingOrderId: "wo-4",
  revision: 0,
  invoiceType: "F2",
  recipient: null,
  partyId: "v1",
  label: null,
  billNumber: 1,
  billName: null,
  status: "open",
  total: "14.00",
  outstanding: "14.00",
  hasPayments: false,
  receiptAvailable: false,
  ...over,
});
/** The bill made at seating, and a bill split off it, both untouched. */
const tabBill = bill({});
const checkBill = bill({
  workingOrderId: "wo-check",
  billNumber: 2,
  total: "30.00",
  outstanding: "30.00",
});
const paidBill = bill({
  workingOrderId: "wo-paid",
  billNumber: 3,
  status: "settled",
  outstanding: "0.00",
});
const placedBill = bill({ workingOrderId: "wo-placed", billNumber: 4, status: "placed" });
/** Open, with money already received against it. */
const partlyPaidBill = bill({
  workingOrderId: "wo-part",
  billNumber: 5,
  outstanding: "4.00",
  hasPayments: true,
});
/** Open, but recorded on a party merged into this one. */
const mergedPartyBill = bill({ workingOrderId: "wo-merged", billNumber: 6, partyId: "v0" });
const partyBills = () => ({
  party: anaParty,
  bills: [tabBill, checkBill, paidBill, placedBill, partlyPaidBill, mergedPartyBill],
});

describe("till-table-order-screen", () => {
  it("registers as a custom element", () => {
    expect(customElements.get("till-table-order-screen")).toBe(TillTableOrderScreen);
  });

  it("lays out a full-width product grid and a round-scoped basket over ONE round store", async () => {
    const { el } = await mount();
    const productGrid = grid(el);
    const basket = el.shadowRoot!.querySelector("till-basket")!;
    expect(productGrid).not.toBeNull();
    expect(basket).not.toBeNull();
    // The grid gets the menu, and the grid + the round basket share the SAME store (the current
    // round) — never the tab's lines.
    expect(productGrid.products).toEqual(products);
    expect(productGrid.store).toBe(basket.store);
  });

  it("offers Filter without a published diet so allergen exclusions stay reachable", async () => {
    const { el } = await mount();
    expect(el.shadowRoot!.querySelector("till-diet-filter")).not.toBeNull();
  });

  it("shows the diet filter and narrows the round grid to the picked lens", async () => {
    const veganDish: TillProduct = {
      ...coffee,
      id: "vegan",
      menuItemId: "menu-item-vegan",
      name: "Ensalada",
      customerName: { es: "Ensalada para el cliente" },
      diet: UNDECLARED_DIET,
      dietaryDeclarations: ["vegan"],
    };
    const meatDish: TillProduct = {
      ...coffee,
      id: "meat",
      menuItemId: "menu-item-meat",
      name: "Chuleta",
      customerName: { es: "Chuleta para el cliente" },
      diet: UNDECLARED_DIET,
      dietaryDeclarations: ["no_fish"],
    };
    const { el } = await mount({ products: [veganDish, meatDish] });
    const filter = el.shadowRoot!.querySelector("till-diet-filter")!;
    expect(filter).not.toBeNull();
    expect(
      grid(el)
        .products.map((p) => p.id)
        .sort(),
    ).toEqual(["meat", "vegan"]);
    await userEvent.click(filter.shadowRoot!.querySelector<HTMLElement>("[data-filter-open]")!);
    await filter.updateComplete;
    await userEvent.click(
      filter.shadowRoot!.querySelector<HTMLElement>('[data-test="diet-filter-vegan"]')!,
    );
    await el.updateComplete;
    expect(grid(el).products.map((p) => p.id)).toEqual(["vegan"]);
  });

  it("accumulates a round and emits submit-draft with the picked lines once the preview is confirmed, keeping the round for the app to empty once sent", async () => {
    const { el } = await mount();
    // Pick a café into the current round (the grid rings an `each` tile straight into its store).
    grid(el).shadowRoot!.querySelector<HTMLElement>("wt-button.tile")!.click();
    await el.updateComplete;

    const captured = await submitDraft(el, "fire-all");

    expect(captured).toBeInstanceOf(CustomEvent);
    expect(captured!.composed).toBe(true);
    expect(captured!.bubbles).toBe(true);
    expect(captured!.detail.lines).toEqual([{ menuItemId: "menu-item-cafe", quantity: "1" }]);
    expect(captured!.detail.groups).toEqual([{ release: "fire", lineIndexes: [0] }]);
    // The round stays until the app has the server's answer: a refused round must not be lost.
    expect(captured!.detail.store).toBe(grid(el).store);
    expect(captured!.detail.sent).toEqual(grid(el).store.lines);
    expect(grid(el).store.lineCount).toBe(1);
  });

  it("says a round is being sent, and shuts its controls, until the app has the answer", async () => {
    const { el } = await mount();
    grid(el).shadowRoot!.querySelector<HTMLElement>("wt-button.tile")!.click();
    await el.updateComplete;
    grid(el).store.sending = true;
    await el.updateComplete;

    const status = el.shadowRoot!.querySelector<HTMLElement>("[data-round-sending]");
    expect(status?.getAttribute("role")).toBe("status");
    expect(status!.textContent).toContain(t("table.round_sending"));
    expect(el.shadowRoot!.querySelector("[data-round-controls]")!.hasAttribute("inert")).toBe(true);
    for (const action of el.shadowRoot!.querySelectorAll("[data-draft-action]"))
      expect(action.hasAttribute("disabled")).toBe(true);

    grid(el).store.sending = false;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-round-sending]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-round-controls]")!.hasAttribute("inert")).toBe(
      false,
    );
  });

  it("sends a zone offer by menu-item identity", async () => {
    const offer = { ...coffee, menuItemId: "offer-cafe", productId: coffee.id };
    const { el } = await mount({ products: [offer] });
    grid(el).shadowRoot!.querySelector<HTMLElement>("wt-button.tile")!.click();
    await el.updateComplete;

    const captured = await submitDraft(el, "fire-all");

    expect(captured!.detail.lines).toEqual([{ menuItemId: "offer-cafe", quantity: "1" }]);
  });

  it("while the current round is empty offers only Send, disabled", async () => {
    const { el } = await mount();
    const actions = [...el.shadowRoot!.querySelectorAll("[data-draft-action]")];
    expect(actions.map((action) => action.getAttribute("data-draft-action"))).toEqual(["send-all"]);
    expect(actions[0]!.hasAttribute("disabled")).toBe(true);
    grid(el).shadowRoot!.querySelector<HTMLElement>("wt-button.tile")!.click();
    await el.updateComplete;
    expect(
      [...el.shadowRoot!.querySelectorAll("[data-draft-action]")].map((action) =>
        action.getAttribute("data-draft-action"),
      ),
    ).toEqual(["send-all"]);
    expect(draftAction(el, "send-all")!.hasAttribute("disabled")).toBe(false);
    expect(draftAction(el, "fire-selected")).toBeNull();
    draftToggle(el, "Café").click();
    await el.updateComplete;
    for (const action of el.shadowRoot!.querySelectorAll("[data-draft-action]"))
      expect(action.hasAttribute("disabled")).toBe(false);
  });

  it("A803 to serve: Sent's row says how much is still to serve, with no Tab badge", async () => {
    const unserved = onePortionUnserved;
    const { el } = await mount({
      orderId: "wo-4",
      lines: [unserved, servedLine],
      currentOrders: sentRows([unserved, servedLine]),
    });
    expect(el.shadowRoot!.querySelector(".head-actions .badge, .drawer-handle")).toBeNull();
    expect(await sentRowsShown(el)).toEqual([
      { fired: "line-1", served: null, words: "1 Café €1.50" },
      { fired: null, served: "line-2", words: "1 Café €1.50" },
    ]);

    const sentRoot = el.shadowRoot!.querySelector("till-sent-orders")!.shadowRoot!;
    const servedButton = sentRoot.querySelector('[data-served-line="line-2"] [data-sent-row]');
    expect(servedButton).toHaveAccessibleName(/Served/);
    expect(servedButton!.querySelector(".served-mark")).not.toBeNull();

    const servedNow = { ...unserved, servedAt: servedLine.servedAt };
    el.lines = [servedNow, servedLine];
    el.currentOrders = sentRows([servedNow, servedLine]);
    await el.updateComplete;
    expect(await sentRowsShown(el)).toEqual([
      { fired: null, served: "line-1", words: "1 Café €1.50" },
      { fired: null, served: "line-2", words: "1 Café €1.50" },
    ]);
  });

  it("draws no Tab drawer or handle", async () => {
    const { el } = await mount({ lines: [pendingLine] });
    expect(el.shadowRoot!.querySelector("[data-drawer]")).toBeNull();
    expect(el.shadowRoot!.querySelector(".drawer-handle")).toBeNull();
  });

  it("offers to serve only what is still to serve in Sent, under a heading named Sent", async () => {
    const { el } = await mount({
      orderId: "wo-4",
      lines: [onePortionUnserved, servedLine],
      currentOrders: sentRows([onePortionUnserved, servedLine]),
    });
    const panel = await sentPanelFor(el);
    expect(panel.shadowRoot!.querySelectorAll("[data-sent-row]")).toHaveLength(2);
    const served = await openSentRow(panel, "line-2", "served");
    expect(served.querySelector("[data-sent-serve]")).toBeNull();
    const serve = await sentServeButton(panel, "line-1", "one");
    expect(serve.disabled).toBe(false);
    expect(panel.shadowRoot!.querySelectorAll("[data-sent-serve]")).toHaveLength(1);
    const serves: unknown[] = [];
    el.addEventListener("serve-lines", (event) => serves.push((event as CustomEvent).detail));
    await userEvent.click(serve);
    // The served line's portion is not served again.
    expect(serves).toEqual([{ items: [{ lineId: "line-1", quantity: "1" }] }]);
    await expect
      .element(page.elementLocator(panel.shadowRoot!.querySelector("[data-sent-panel] > h2")!))
      .toHaveAccessibleName(t("table.sent_title"));
  });

  it("keeps a pending dish in Sent alone, before and after it is served", async () => {
    const { el } = await mount({ lines: [pendingLine, servedLine] });
    await openPartyMenu(el);
    expect(el.shadowRoot!.querySelector(".pending-line")).toBeNull();
    expect((await sentFallbackFor(el)).querySelectorAll("[data-sent-fallback-line]")).toHaveLength(
      2,
    );
    el.lines = [{ ...pendingLine, servedAt: servedLine.servedAt }, servedLine];
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".pending")).toBeNull();
    const fallback = await sentFallbackFor(el);
    expect(fallback.querySelectorAll("[data-sent-fallback-line]")).toHaveLength(2);
  });

  it("keeps serving in Sent, with no duplicate Served list anywhere on the screen", async () => {
    const { el } = await mount({
      orderId: "wo-4",
      lines: [pendingLine, servedLine],
      currentOrders: current({
        groups: [],
        reminder: null,
        ungrouped: [pendingLine, servedLine].map((line) =>
          currentRow(line.id, "Café", line.quantity, {
            lineNo: line.lineNo,
            servedAt: line.servedAt,
            servedQuantity: line.servedAt === null ? "0.000" : line.quantity,
            netAmount: grossOf(line.unitPriceGross, line.quantity),
          }),
        ),
      }),
    });
    await openSentDish(el, servedLine.id, "served");
    const panel = await sentPanelFor(el);
    expect(panel.shadowRoot!.querySelectorAll("[data-fired-line]")).toHaveLength(1);
    expect(panel.shadowRoot!.querySelectorAll("[data-served-line]")).toHaveLength(1);
    expect(panel.shadowRoot!.textContent).toContain(t("table.row_served"));
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => sentIn(el, "[data-sent-more][data-open]")).toBeNull();
    expect(el.shadowRoot!.querySelectorAll(".pending-line")).toHaveLength(0);
    expect(el.shadowRoot!.querySelector(".served-line, [data-serve]")).toBeNull();
  });

  it("keeps an extras row's figures in its dish's columns", async () => {
    const extra = { ...pendingLine, lineNo: 2, parentLineNo: 1, quantity: "2.000" };
    const { el } = await mount({ lines: [pendingLine, extra] });
    const fallback = await sentFallbackFor(el);
    const pending = [...fallback.querySelectorAll(".sent-fallback-row")];
    expect(pending).toHaveLength(2);
    const totalRight = (row: Element) =>
      Math.round(row.querySelector(".line-total")!.getBoundingClientRect().right);
    expect(totalRight(pending[1]!)).toBe(totalRight(pending[0]!));
    for (const row of pending)
      expect(totalRight(row)).toBe(Math.round(row.getBoundingClientRect().right));
  });

  it("shows the tab total from the LOCKED add-time prices (never a menu recompute)", async () => {
    const { el } = await mount({ lines: [pendingLine, servedLine] });
    await openPartyMenu(el);
    // 2 × 1.50 + 1 × 1.50 = 4.50, summed at money scale from the locked unit prices.
    expect(el.shadowRoot!.querySelector("[data-pay-sheet] .foot-amount")!.textContent).toContain(
      formatMoney("4.50", currentLocale()),
    );
  });

  it("resolves product names from the menu, falling back to the id for an unknown product", async () => {
    const ghost: TabLine = { ...pendingLine, lineNo: 3, productId: "ghost" };
    const { el } = await mount({ lines: [pendingLine, ghost] });
    const text = (await sentFallbackFor(el)).textContent ?? "";
    expect(text).toContain("Café"); // resolved from the menu
    expect(text).toContain("ghost"); // deactivated/unknown product → the raw id
  });

  it("emits pay-tab from a retained whole confirmation without leaking confirm-payment", async () => {
    const { el } = await mount({
      lines: [pendingLine],
      paymentConfirmation: {
        tender: { method: "cash", amount: "10.00" },
        outstanding: "3.00",
      },
    });
    let payTab: CustomEvent | undefined;
    let leaked = false;
    el.addEventListener("pay-tab", (e) => (payTab = e as CustomEvent));
    el.addEventListener("confirm-payment", () => (leaked = true));
    tender(el).dispatchEvent(
      new CustomEvent("confirm-payment", {
        detail: { method: "cash", amount: "10.00" },
        bubbles: true,
        composed: true,
      }),
    );
    expect(payTab).toBeInstanceOf(CustomEvent);
    expect(payTab!.detail).toEqual({ method: "cash", amount: "10.00" });
    expect(leaked).toBe(false);
  });

  it("hides the pay section when settlement is disabled (an order-only handheld)", async () => {
    const { el } = await mount({ lines: [pendingLine], canSettle: false });
    await openPartyMenu(el);
    expect(el.shadowRoot!.querySelector("section.pay")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-pay-sheet]")).toBeNull();
  });

  it("offers Pay by default when canSettle is unset", async () => {
    const { el } = await mount({ lines: [pendingLine] });
    expect(el.shadowRoot!.querySelector("[data-pay-sheet]")).not.toBeNull();
  });

  it("keeps the Card button on the zero-total whole-sale path", async () => {
    const { el } = await mount({
      orderId: "wo-4",
      bills: [bill({ total: "0.00", outstanding: "0.00" })],
      lines: [{ ...pendingLine, unitPriceGross: "0.00" }],
      canSettle: true,
    });
    const widget = tender(el);
    await widget.updateComplete;
    expect(widget.shadowRoot!.querySelector(".pay-card")).not.toBeNull();
  });

  it.each([
    { bill: "no lines", lines: [], variant: "primary" },
    { bill: "a line", lines: [pendingLine], variant: "primary" },
  ])("draws Pay $variant on a bill with $bill", async ({ lines, variant }) => {
    const { el } = await mount({ lines });
    expect(el.shadowRoot!.querySelector("[data-pay-sheet]")!.getAttribute("variant")).toBe(variant);
  });

  it("draws no Hold on the zero-total whole-sale path — a tab cannot be parked", async () => {
    const { el } = await mount({
      orderId: "wo-4",
      bills: [bill({ total: "0.00", outstanding: "0.00" })],
      lines: [{ ...pendingLine, unitPriceGross: "0.00" }],
    });
    const widget = tender(el);
    await widget.updateComplete;
    expect(widget.shadowRoot!.querySelector(".pay")).not.toBeNull();
    expect(widget.shadowRoot!.querySelector(".hold")).toBeNull();
    expect(widget.shadowRoot!.textContent).not.toContain(t("action.hold"));
  });

  it("has no Status section", async () => {
    const { el } = await mount({ lines: [pendingLine] });
    await openPartyMenu(el);
    expect(el.shadowRoot!.querySelector("section.status")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-status-clear]")).toBeNull();
  });

  it("renders an ENABLED Table actions trigger that opens the action menu", async () => {
    const { el } = await mount({ lines: [pendingLine] });
    const trigger = el.shadowRoot!.querySelector("[data-move-split]")!;
    const button = trigger.shadowRoot!.querySelector("button")!;
    expect(trigger.getAttribute("label")).toContain(t("table.actions_title"));
    expect(trigger.hasAttribute("disabled")).toBe(false);
    expect(button.disabled).toBe(false);
    expect(button.getAttribute("aria-disabled")).not.toBe("true");
    expect(trigger.closest("[inert]")).toBeNull();
    const popup = trigger.shadowRoot!.querySelector("[popover]")!;
    expect(popup.matches(":popover-open")).toBe(false);
    button.click();
    await el.updateComplete;
    expect(popup.matches(":popover-open")).toBe(true);
  });

  it("emits a composed, bubbling back-to-floor event from the back control", async () => {
    const { el } = await mount();
    let captured: CustomEvent | undefined;
    el.addEventListener("back-to-floor", (e) => (captured = e as CustomEvent));
    orderBackButton(el).click();
    expect(captured).toBeInstanceOf(CustomEvent);
    expect(captured!.composed).toBe(true);
    expect(captured!.bubbles).toBe(true);
  });

  it("handles an empty tab: no Sent counts or pending-dishes card, zero total", async () => {
    const { el } = await mount({ orderId: "wo-4", lines: [], currentOrders: sentRows([]) });
    await openPartyMenu(el);
    expect(await sentRowsShown(el)).toEqual([]);
    expect(el.shadowRoot!.querySelector(".pending")).toBeNull();
    expect(el.shadowRoot!.querySelector(".served")).toBeNull();
    const panel = await sentPanelFor(el);
    expect(panel.shadowRoot!.querySelector("[data-sent-panel]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-pay-sheet] .foot-amount")!.textContent).toContain(
      formatMoney("0.00", currentLocale()),
    );
  });

  async function coursePicker(el: TillTableOrderScreen, index: number): Promise<WtCombobox | null> {
    const form = await openDraftLine(el, index);
    return form.shadowRoot!.querySelector<WtCombobox>('[name="course"]');
  }
  async function ringAndPickers(el: TillTableOrderScreen): Promise<WtCombobox[]> {
    grid(el).shadowRoot!.querySelector<HTMLElement>("wt-button.tile")!.click();
    await el.updateComplete;
    const picker = await coursePicker(el, 0);
    return picker === null ? [] : [picker];
  }

  it.each([[courses], [[]]])(
    "shows retained draft course wording and rank without offering it for new selection (%j)",
    async (activeCourses) => {
      const course = {
        id: "retired",
        name: "Recorded dessert",
        displayOrder: 3,
        fireNowZoneIds: [],
      };
      const draftStore = new WorkingOrderStore();
      draftStore.loadFrom("draft", [
        { product: coffee, quantity: "1", courseId: course.id, course },
      ]);
      const { el } = await mount({ courses: activeCourses, draftStore });
      const picker = (await coursePicker(el, 0))!;
      await picker.updateComplete;
      expect(el.shadowRoot!.querySelector("[data-draft-group-name]")?.textContent?.trim()).toBe(
        course.name,
      );
      expect(picker.options.map((option) => option.value)).toEqual([
        "",
        ...activeCourses.map((choice) => choice.id),
      ]);
      expect(picker.shadowRoot!.querySelector("button .value")!.textContent).toBe(course.name);
      const sent = await submitDraft(el, "send-all");
      expect(sent!.detail.lines).toEqual([
        { menuItemId: "menu-item-cafe", quantity: "1", courseId: course.id },
      ]);
    },
  );

  it("opens the course picker on Inherit for a round line without an override", async () => {
    const { el } = await mount({ courses });
    // No round yet ⇒ no picker.
    expect(el.shadowRoot!.querySelector("[data-draft-sections]")).toBeNull();
    const [picker] = await ringAndPickers(el);
    expect(picker).not.toBeUndefined();
    expect(picker!.value).toBe("");
    const optionValues = picker!.options.map((o) => o.value);
    expect(optionValues).toEqual(["", "entrantes", "postres"]);
  });

  it("picks a draft line's course from the row's panel, labelled Course", async () => {
    const { el } = await mount({ courses });
    grid(el).shadowRoot!.querySelector<HTMLElement>("wt-button.tile")!.click();
    await el.updateComplete;
    const picker = await coursePicker(el, 0);
    expect(picker).not.toBeNull();
    expect(picker!.name).toBe("course");
    expect(picker!.hideLabel).toBe(false);
    expect(picker!.label).toBe(t("table.course_label"));
    expect(picker!.getAttribute("search")).toBe("auto");
    expect(picker!.searchPlaceholder).toBe(t("form.combobox_search"));
    expect(picker!.noResultsLabel).toBe(t("form.combobox_no_results"));
    expect(picker!.placeholder).toBe(t("equipment.none"));
    expect(picker!.value).toBe("");

    await chooseOption(picker!, "postres");
    await el.updateComplete;
    const captured = await submitDraft(el, "fire-all");
    expect(captured!.detail.lines).toEqual([
      { menuItemId: "menu-item-cafe", quantity: "1", courseId: "postres" },
    ]);
  });

  it("keeps a draft line's course box a whole tap target tall on the till's screen", async () => {
    await page.viewport(1024, 768);
    try {
      const { el, host } = await mount({ courses });
      await resized(el);
      host.style.setProperty("--wt-tap-min", "60px");
      grid(el).shadowRoot!.querySelector<HTMLElement>("wt-button.tile")!.click();
      await el.updateComplete;
      const picker = (await coursePicker(el, 0))!;
      await picker.updateComplete;
      const box = picker.shadowRoot!.querySelector<HTMLElement>("[part=field]")!;
      expect(box.getBoundingClientRect().height).toBeGreaterThanOrEqual(60);
      expect(
        picker.shadowRoot!.querySelector("button")!.getBoundingClientRect().height,
      ).toBeGreaterThanOrEqual(60);
    } finally {
      await page.viewport(414, 896);
    }
  });

  it("keeps a draft line's course box within the row's panel when the chosen course has a long name", async () => {
    await page.viewport(1024, 768);
    try {
      const long = {
        id: "long",
        name: "Platos para compartir al centro de la mesa".padEnd(60, "x"),
        displayOrder: 2,
        fireNowZoneIds: [],
      };
      const { el } = await mount({ courses: [...courses, long] });
      await resized(el);
      grid(el).shadowRoot!.querySelector<HTMLElement>("wt-button.tile")!.click();
      await el.updateComplete;
      const picker = (await coursePicker(el, 0))!;
      await chooseOption(picker, "long");
      await el.updateComplete;
      await picker.updateComplete;
      expect(picker.value).toBe("long");
      const box = picker
        .shadowRoot!.querySelector<HTMLElement>("[part=field]")!
        .getBoundingClientRect();
      const line = (picker.getRootNode() as ShadowRoot)
        .querySelector("wt-dialog")!
        .shadowRoot!.querySelector("dialog")!
        .getBoundingClientRect();
      expect(box.left).toBeGreaterThanOrEqual(line.left - 0.5);
      expect(box.right).toBeLessThanOrEqual(line.right + 0.5);
    } finally {
      await page.viewport(414, 896);
    }
  });

  it("hides the course picker when the venue has no courses to pick", async () => {
    const { el } = await mount({ courses: [] });
    const pickers = await ringAndPickers(el);
    expect(pickers).toEqual([]);
  });

  it("OMITS courseId for an unoverridden line (the server applies the product default)", async () => {
    const { el } = await mount({ courses });
    await ringAndPickers(el);
    const captured = await submitDraft(el, "fire-all");
    // No override picked ⇒ the line carries only menuItemId + quantity; the server resolves the product's
    // default course from `<override> ?? product.course_id`.
    expect(captured!.detail.lines).toEqual([{ menuItemId: "menu-item-cafe", quantity: "1" }]);
  });

  it("threads the picked course OVERRIDE for a line the waiter re-pointed", async () => {
    const { el } = await mount({ courses });
    const [picker] = await ringAndPickers(el);
    // Override the café line from its default (Postres) to Entrantes.
    await chooseOption(picker!, "entrantes");
    await el.updateComplete;
    const captured = await submitDraft(el, "fire-all");
    expect(captured!.detail.lines).toEqual([
      { menuItemId: "menu-item-cafe", quantity: "1", courseId: "entrantes" },
    ]);
  });

  it("threads a line's picks as one entry per list, naming products and counts alone", async () => {
    const { el } = await mount();
    // Seed the round store with a line carrying a pick (through the UI the picker produces these);
    // only the list, the product and the count reach the wire — never the display name or price.
    grid(el).store.addProduct(coffee, "1", {
      extras: [
        {
          listId: "list-milk",
          productId: "p-oat",
          name: "Leche de avena",
          price: "0.50",
          quantity: 1,
        },
      ],
    });
    await el.updateComplete;
    const captured = await submitDraft(el, "fire-all");
    expect(captured!.detail.lines).toEqual([
      {
        menuItemId: "menu-item-cafe",
        quantity: "1",
        extras: [{ listId: "list-milk", picks: [{ productId: "p-oat", quantity: 1 }] }],
      },
    ]);
  });

  it("carries each pick's own per-dish count, and groups two lists separately", async () => {
    const { el } = await mount();
    grid(el).store.addProduct(coffee, "1", {
      extras: [
        {
          listId: "list-extras",
          productId: "p-shot",
          name: "Extra chupito",
          price: "0.50",
          quantity: 2,
        },
        {
          listId: "list-milk",
          productId: "p-oat",
          name: "Leche de avena",
          price: "0.50",
          quantity: 1,
        },
      ],
      options: [{ listId: "list-cooked", labelId: "label-medium" }],
    });
    await el.updateComplete;
    const captured = await submitDraft(el, "fire-all");
    expect(captured!.detail.lines).toEqual([
      {
        menuItemId: "menu-item-cafe",
        quantity: "1",
        extras: [
          { listId: "list-extras", picks: [{ productId: "p-shot", quantity: 2 }] },
          { listId: "list-milk", picks: [{ productId: "p-oat", quantity: 1 }] },
        ],
        options: [{ listId: "list-cooked", labelId: "label-medium" }],
      },
    ]);
  });

  it("shows a new dish's note below its extras", async () => {
    const { el } = await mount();
    grid(el).store.addProduct(coffee, "1", {
      extras: [{ listId: "milk", productId: "oat", name: "Oat milk", price: "0.50", quantity: 1 }],
      note: "Extra hot",
    });
    await el.updateComplete;
    await leaveMenuSheet(el);
    const row = draftRow(el, 0)!;
    expect(row.checkVisibility()).toBe(true);
    const extras = row.querySelector(".row-more")!;
    const note = row.querySelector(".row-note");
    expect(extras.textContent?.trim()).toBe("Oat milk");
    await expect
      .element(page.elementLocator(row), { timeout: 2000 })
      .toHaveAccessibleName(/Note for the kitchen: Extra hot/);
    expect(note?.textContent?.trim()).toBe("Note for the kitchen: Extra hot");
    expect(getComputedStyle(note!).color).toBe(tokenColour(el.shadowRoot!, "--wt-color-text"));
    expect(note!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      extras.getBoundingClientRect().bottom,
    );
  });

  it("forwards a per-line note saved in the row's panel on submission (parity)", async () => {
    const { el } = await mount();
    grid(el).shadowRoot!.querySelector<HTMLElement>("wt-button.tile")!.click();
    await el.updateComplete;

    const form = await openDraftLine(el, 0);
    const note = form.shadowRoot!.querySelector('[data-test="line-note"]')!;
    note.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "table 4 — no ice" } }));
    await form.updateComplete;

    const captured = await submitDraft(el, "fire-all");
    expect(captured!.detail.lines).toEqual([
      { menuItemId: "menu-item-cafe", quantity: "1", note: "table 4 — no ice" },
    ]);
  });

  it("picking Inherit clears the override and omits it from the order", async () => {
    const { el } = await mount({ courses });
    const [picker] = await ringAndPickers(el);
    await chooseOption(picker!, "entrantes");
    await el.updateComplete;
    await chooseOption(picker!, "");
    await el.updateComplete;
    const captured = await submitDraft(el, "fire-all");
    expect(captured!.detail.lines).toEqual([{ menuItemId: "menu-item-cafe", quantity: "1" }]);
  });

  it("offers no hold switch: Send sends the line held, and Fire all now sends it released now", async () => {
    const { el } = await mount({ courses });
    grid(el).shadowRoot!.querySelector<HTMLElement>("wt-button.tile")!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-round-hold]")).toBeNull();
    // The group, not the line, carries the hold.
    const held = await submitDraft(el, "send-all");
    expect(held!.detail.lines).toEqual([{ menuItemId: "menu-item-cafe", quantity: "1" }]);
    expect(held!.detail.groups).toEqual([{ release: "hold", lineIndexes: [0] }]);
    const fired = await submitDraft(el, "fire-all");
    expect(fired!.detail.lines).toEqual([{ menuItemId: "menu-item-cafe", quantity: "1" }]);
    expect(fired!.detail.groups).toEqual([{ release: "fire", lineIndexes: [0] }]);
  });

  describe("a round of two courses", () => {
    const breadProduct: TillProduct = {
      ...coffee,
      id: "pan",
      menuItemId: "menu-item-pan",
      courseId: "entrantes",
    };

    async function ringTwoCourses(el: TillTableOrderScreen): Promise<void> {
      // Rung dessert first, so a grouping that follows the ringing order rather than the courses fails.
      grid(el).store.addProduct(coffee, "1");
      grid(el).store.addProduct(breadProduct, "2");
      await el.updateComplete;
    }

    it("Send holds one group per course, in the venue's order", async () => {
      const { el } = await mount({ courses, products: [coffee, breadProduct] });
      await ringTwoCourses(el);
      const sent = await submitDraft(el, "send-all");
      expect(sent!.detail.lines).toEqual([
        { menuItemId: "menu-item-pan", quantity: "2" },
        { menuItemId: "menu-item-cafe", quantity: "1" },
      ]);
      expect(sent!.detail.groups).toEqual([
        { release: "hold", lineIndexes: [0] },
        { release: "hold", lineIndexes: [1] },
      ]);
    });

    it("Fire all now fires both courses as one group, in the venue's order", async () => {
      const { el } = await mount({ courses, products: [coffee, breadProduct] });
      await ringTwoCourses(el);
      const sent = await submitDraft(el, "fire-all");
      expect(sent!.detail.lines).toEqual([
        { menuItemId: "menu-item-pan", quantity: "2" },
        { menuItemId: "menu-item-cafe", quantity: "1" },
      ]);
      expect(sent!.detail.groups).toEqual([{ release: "fire", lineIndexes: [0, 1] }]);
    });

    it("groups a line by the course the waiter picked over its product's", async () => {
      const { el } = await mount({ courses, products: [coffee, breadProduct] });
      await ringTwoCourses(el);
      const picker = (await coursePicker(el, 0))!;
      await chooseOption(picker, "entrantes");
      await el.updateComplete;
      const sent = await submitDraft(el, "send-all");
      expect(sent!.detail.groups).toEqual([{ release: "hold", lineIndexes: [0, 1] }]);
    });
  });

  describe("the draft in sections, and its actions", () => {
    const serviceCourses = [
      // Listed out of display order, so a screen that keeps the list's order fails.
      { id: "mains", name: "Mains", displayOrder: 2, fireNowZoneIds: [] },
      { id: "drinks", name: "Drinks", displayOrder: 0, fireNowZoneIds: [] },
      { id: "starters", name: "Starters", displayOrder: 1, fireNowZoneIds: [] },
    ];
    const dish = (id: string, name: string, courseId: string | null): TillProduct => ({
      ...coffee,
      id,
      menuItemId: `offer-${id}`,
      name,
      customerName: { es: `${name} para el cliente` },
      courseId,
    });
    const beer = dish("beer", "Beer", "drinks");
    const croquettes = dish("croquetas", "Croquetas", "starters");
    const steak = dish("steak", "Steak", "mains");
    const bread = dish("bread", "Bread", null);
    const menu = [beer, croquettes, steak, bread];

    function heldGroup(id: string, position: number, summary: string): OrderGroup {
      return {
        ...orderGroup(id, "held"),
        position,
        displayNumber: position,
        summary,
        courseIds: id === "g-mains" ? ["mains"] : id === "g-desserts" ? ["desserts"] : [],
      };
    }
    function firedGroup(id: string, position: number, summary: string): OrderGroup {
      return { ...orderGroup(id, "fired"), position, displayNumber: position, summary };
    }

    async function ring(el: TillTableOrderScreen, ...rung: [TillProduct, string][]) {
      for (const [product, quantity] of rung) grid(el).store.addProduct(product, quantity);
      await el.updateComplete;
    }

    const sectionNames = (el: TillTableOrderScreen) =>
      [...el.shadowRoot!.querySelectorAll("[data-draft-section]")].map((section) => ({
        heading:
          section.querySelector(":scope > :is(h3, h4, wt-course-heading)")?.textContent?.trim() ??
          null,
        lines: draftRows(section).map(draftRowLabel),
      }));

    const actionKinds = (el: TillTableOrderScreen) =>
      [...el.shadowRoot!.querySelectorAll("[data-draft-action]")].map((action) =>
        action.getAttribute("data-draft-action"),
      );

    async function toggle(el: TillTableOrderScreen, name: string): Promise<void> {
      await showView(el, "order", { ifShown: true, scripted: true });
      draftToggle(el, name).click();
      await el.updateComplete;
    }

    it("keeps a short new-order selection button from stretching across the basket", async () => {
      const before = { width: window.innerWidth, height: window.innerHeight };
      await page.viewport(1280, 844);
      try {
        const { el } = await mount({ courses: serviceCourses, products: menu });
        await ring(el, [beer, "2"]);
        await showView(el, "order", { ifShown: true });
        const select = el.shadowRoot!.querySelector<HTMLElement>("[data-draft-select]")!;
        const box = select.getBoundingClientRect();
        const basket = select.parentElement!.getBoundingClientRect();
        expect(box.width).toBeGreaterThan(0);
        expect(box.width).toBeLessThan(basket.width / 2);
      } finally {
        await page.viewport(before.width, before.height);
      }
    });

    it("shows Fire now before new held groups, with no redundant course headings", async () => {
      const { el } = await mount({ courses: serviceCourses, products: menu });
      await ring(el, [steak, "1"], [beer, "1"], [bread, "1"], [croquettes, "1"]);
      expect(sectionNames(el)).toEqual([
        { heading: null, lines: ["Bread ×1"] },
        { heading: null, lines: ["Beer ×1"] },
        { heading: null, lines: ["Croquetas ×1"] },
        { heading: null, lines: ["Steak ×1"] },
      ]);
    });

    it("moves a line to the section of the course the waiter picks", async () => {
      const { el } = await mount({ courses: serviceCourses, products: menu });
      await ring(el, [steak, "1"], [beer, "1"]);
      const picker = (await coursePicker(el, 0))!;
      await chooseOption(picker, "drinks");
      await saveDraftLine(el);
      expect(sectionNames(el)).toEqual([{ heading: null, lines: ["Beer ×1", "Steak ×1"] }]);
    });

    it("shows one section with no heading when the venue has no courses, and still lets a line be picked", async () => {
      const { el } = await mount({ courses: [], products: menu });
      await ring(el, [steak, "1"], [beer, "1"]);
      expect(sectionNames(el)).toEqual([{ heading: null, lines: ["Beer ×1", "Steak ×1"] }]);
      await toggle(el, "Beer");
      expect(actionKinds(el)).toEqual(["fire-selected"]);
    });

    describe("direct actions keep their scope", () => {
      it.each(["ca-ES", "ca-ES-valencia"])("offers to send three dishes in %s", async (locale) => {
        const previous = currentLocale();
        setLocale(locale);
        try {
          const { el } = await mount({ courses: serviceCourses, products: menu });
          await ring(el, [beer, "2"], [steak, "1"]);
          expect(draftAction(el, "send-all")!.textContent!.trim()).toBe(
            catalanOrderEntry["table.foot_send"].replace("{n}", "3"),
          );
        } finally {
          setLocale(previous);
        }
      });

      it("offers Send N and hides Fire until a line is checked", async () => {
        const { el } = await mount({ courses: serviceCourses, products: menu });
        await ring(el, [beer, "2"], [steak, "1"]);
        expect(actionKinds(el)).toEqual(["send-all"]);
        expect(draftAction(el, "send-all")!.textContent!.trim()).toBe("Send 3");
        expect(draftAction(el, "send-all")!.hasAttribute("disabled")).toBe(false);
        expect(draftAction(el, "fire-selected")).toBeNull();
      });

      it("a tick starts selecting: Send these, for the two checked lines, takes Send's place, with native pressed states", async () => {
        const { el } = await mount({ courses: serviceCourses, products: menu });
        await ring(el, [beer, "2"], [croquettes, "1"], [steak, "1"]);
        expect(draftAction(el, "send-all")!.textContent!.trim()).toBe("Send 4");
        await toggle(el, "Beer");
        await toggle(el, "Steak");
        const pressed = (name: string) => {
          const button = draftToggle(el, name);
          expect(button).toBeInstanceOf(HTMLButtonElement);
          return button.getAttribute("aria-checked");
        };
        expect(pressed("Beer")).toBe("true");
        expect(pressed("Croquetas")).toBe("false");
        expect(pressed("Steak")).toBe("true");
        expect(actionKinds(el)).toEqual(["fire-selected"]);
        expect(draftAction(el, "fire-selected")!.textContent!.trim()).toBe("Send these 3 now");
        expect(draftAction(el, "fire-selected")!.hasAttribute("disabled")).toBe(false);
        await toggle(el, "Beer");
        await toggle(el, "Steak");
        expect(actionKinds(el)).toEqual(["send-all"]);
        expect(draftAction(el, "fire-selected")).toBeNull();
      });

      it("sends each arranged held group directly, and fires only the selected rows", async () => {
        const { el } = await mount({ courses: serviceCourses, products: menu });
        await ring(el, [beer, "2"], [croquettes, "1"], [steak, "1"]);
        expect((await submitDraft(el, "send-all"))!.detail.groups).toEqual([
          { release: "hold", lineIndexes: [0] },
          { release: "hold", lineIndexes: [1] },
          { release: "hold", lineIndexes: [2] },
        ]);
        expect((await submitDraft(el, "fire-all"))!.detail.groups).toEqual([
          { release: "fire", lineIndexes: [0, 1, 2] },
        ]);
        await toggle(el, "Steak");
        const selected = (await submitDraft(el, "fire-selected"))!;
        expect(selected.detail.lines).toEqual([
          { menuItemId: "offer-beer", quantity: "2" },
          { menuItemId: "offer-croquetas", quantity: "1" },
        ]);
        expect(selected.detail.groups).toEqual([{ release: "fire", lineIndexes: [0, 1] }]);
      });

      it("keeps the selection foot's bin, Move and Send these inside a phone-width screen", async () => {
        const { el, host } = await mount({ courses: serviceCourses, products: menu });
        host.style.width = "390px";
        await ring(el, [beer, "1"], [steak, "1"]);
        await toggle(el, "Beer");
        await showView(el, "order", { scripted: true });
        const edge = el.getBoundingClientRect().right;
        const actions = [...el.shadowRoot!.querySelectorAll("[data-selection-foot] wt-button")];
        expect(actions.length).toBe(3);
        expect(
          actions.filter((action) => action.getBoundingClientRect().right > edge + 0.5),
        ).toEqual([]);
      });

      it("fires a weighed line without changing its fractional quantity", async () => {
        const { el } = await mount({ courses: serviceCourses, products: [...menu, ham] });
        await ring(el, [ham, "0.250"], [beer, "2"]);
        const sent = (await submitDraft(el, "fire-all"))!;
        expect(sent.detail.lines).toEqual([
          { menuItemId: "menu-item-jamon", quantity: "0.250" },
          { menuItemId: "offer-beer", quantity: "2" },
        ]);
        expect(sent.detail.groups).toEqual([{ release: "fire", lineIndexes: [0, 1] }]);
        expect(grid(el).store.lines.map((line) => line.quantity)).toEqual(["0.250", "2"]);
      });

      it("closing Move to without choosing a place sends nothing and keeps the arrangement", async () => {
        const { el } = await mount({ courses: serviceCourses, products: menu });
        await ring(el, [beer, "1"]);
        await toggle(el, "Beer");
        await showView(el, "order", { scripted: true });
        let sent = false;
        el.addEventListener("submit-draft", () => (sent = true));
        const places = grid(el).store.lines.map((line) => line.place);
        await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-draft-move]")!);
        const dialog = el.shadowRoot!.querySelector<HTMLElement & { open: boolean }>(
          "[data-draft-move-sheet]",
        )!;
        expect(dialog.open).toBe(true);
        await moveSheetShown(el.shadowRoot!);
        const closed = new Promise((resolve) =>
          dialog.addEventListener("wt-step-sheet-dismiss", resolve, { once: true }),
        );
        await userEvent.keyboard("{Escape}");
        await closed;
        await el.updateComplete;
        expect(dialog.open).toBe(false);
        await moveSheetShown(el.shadowRoot!, false);
        expect(sent).toBe(false);
        expect(grid(el).store.lines.map((line) => line.place)).toEqual(places);
      });

      it("dispatches the exact visible line objects and groups with no confirmation step", async () => {
        const { el } = await mount({ courses: serviceCourses, products: menu });
        await ring(el, [steak, "1"], [beer, "2"], [croquettes, "1"]);
        const all = (await submitDraft(el, "send-all"))!;
        expect(all.detail.lines).toEqual([
          { menuItemId: "offer-beer", quantity: "2" },
          { menuItemId: "offer-croquetas", quantity: "1" },
          { menuItemId: "offer-steak", quantity: "1" },
        ]);
        expect(all.detail.groups).toEqual([
          { release: "hold", lineIndexes: [0] },
          { release: "hold", lineIndexes: [1] },
          { release: "hold", lineIndexes: [2] },
        ]);
        expect(all.detail.sent).toEqual([
          grid(el).store.lines[1],
          grid(el).store.lines[2],
          grid(el).store.lines[0],
        ]);
        expect(el.shadowRoot!.querySelector("[data-draft-preview]")).toBeNull();
        await toggle(el, "Beer");
        await toggle(el, "Steak");
        const selected = (await submitDraft(el, "fire-selected"))!;
        expect(selected.detail.lines).toEqual([
          { menuItemId: "offer-beer", quantity: "2" },
          { menuItemId: "offer-steak", quantity: "1" },
        ]);
        expect(selected.detail.groups).toEqual([{ release: "fire", lineIndexes: [0, 1] }]);
        expect(selected.detail.sent).toEqual([grid(el).store.lines[1], grid(el).store.lines[0]]);
        expect(selected.detail.joinGroupId).toBeUndefined();
      });
    });

    describe("who may fire the draft now", () => {
      it("offers direct selected Fire", async () => {
        const { el } = await mount({ courses: serviceCourses, products: menu });
        await ring(el, [beer, "1"], [steak, "1"]);
        expect(draftAction(el, "fire-selected")).toBeNull();
        await toggle(el, "Beer");
        expect(draftAction(el, "fire-selected")).not.toBeNull();
        expect(draftAction(el, "fire-selected")!.hasAttribute("disabled")).toBe(false);
        expect((await submitDraft(el, "fire-selected"))!.detail.lines).toEqual([
          { menuItemId: "offer-beer", quantity: "1" },
        ]);
      });
    });

    describe("later additions", () => {
      const held = [
        firedGroup("g-drinks", 1, "1 × Beer"),
        heldGroup("g-mains", 2, "2 × Steak, 1 × Fish"),
        heldGroup("g-desserts", 3, "1 × Flan"),
      ];
      const moveDialog = (el: TillTableOrderScreen) =>
        el.shadowRoot!.querySelector<HTMLElement & { open: boolean }>("[data-draft-move-sheet]")!;
      const heldChoices = (el: TillTableOrderScreen) =>
        [...moveDialog(el).querySelectorAll<HTMLElement>('[data-draft-move-to^="join:"]')].map(
          (option) => ({
            id: option.getAttribute("data-draft-move-to"),
            text: moveChoiceText(option),
          }),
        );
      async function openMove(el: TillTableOrderScreen, name: string): Promise<void> {
        await toggle(el, name);
        await showView(el, "order", { scripted: true });
        await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-draft-move]")!);
        expect(moveDialog(el).open).toBe(true);
      }
      async function move(el: TillTableOrderScreen, target: string): Promise<void> {
        const dialog = moveDialog(el);
        await moveSheetShown(el.shadowRoot!);
        await userEvent.click(
          dialog.querySelector<HTMLElement>(`[data-draft-move-to="${target}"]`)!,
        );
        await moveSheetShown(el.shadowRoot!, false);
        await el.updateComplete;
      }

      it("places an earlier course in Fire now and sends directly without a destination question", async () => {
        const { el } = await mount({ courses: serviceCourses, products: menu, groups: held });
        await ring(el, [croquettes, "2"]);
        expect(el.shadowRoot!.querySelector("[data-destination]")).toBeNull();
        expect(actionKinds(el)).toEqual(["send-all"]);
        expect(grid(el).store.lines[0]!.place).toEqual({ kind: "fire" });
        const sent = (await submitDraft(el, "send-all"))!;
        expect(sent.detail.groups).toEqual([{ release: "fire", lineIndexes: [0] }]);
        expect(sent.detail.joinGroupId).toBeUndefined();
      });

      it("lists only held Move to targets in firing order, named by their courses, or by their stable number where no course is known", async () => {
        const { el } = await mount({
          courses: serviceCourses,
          products: menu,
          groups: [held[2]!, held[0]!, { ...held[1]!, displayNumber: 8 }],
        });
        await ring(el, [croquettes, "1"]);
        expect(moveDialog(el).open).toBe(false);
        await openMove(el, "Croquetas");
        expect(heldChoices(el)).toEqual([
          { id: "join:g-mains", text: "Joins Mains" },
          { id: "join:g-desserts", text: "Joins Group 3" },
        ]);
      });

      it("saves the selected held destination on the line and sends its per-group join", async () => {
        const { el } = await mount({ courses: serviceCourses, products: menu, groups: held });
        await ring(el, [croquettes, "2"]);
        await openMove(el, "Croquetas");
        await move(el, "join:g-desserts");
        expect(grid(el).store.lines[0]!.place).toEqual({ kind: "join", groupId: "g-desserts" });
        const sent = (await submitDraft(el, "send-all"))!;
        expect(sent.detail.groups).toEqual([
          { release: "hold", lineIndexes: [0], joinGroupId: "g-desserts" },
        ]);
        expect(sent.detail.joinGroupId).toBeUndefined();
        expect(sent.detail.lines).toEqual([{ menuItemId: "offer-croquetas", quantity: "2" }]);
      });

      it("keeps dollar replacement characters literal in a joined group's course heading", async () => {
        const odd = "Tapa $& $'";
        const { el } = await mount({
          courses: [
            { ...serviceCourses[2]!, name: odd },
            { ...serviceCourses[0]!, name: `Mains ${odd}` },
          ],
          products: menu,
          groups: [{ ...held[1]!, courseIds: ["mains"] }],
        });
        await ring(el, [croquettes, "1"]);
        await openMove(el, "Croquetas");
        await move(el, "join:g-mains");
        expect(
          el
            .shadowRoot!.querySelector("[data-draft-group-name]")!
            .textContent!.replace(/\s+/g, " ")
            .trim(),
        ).toBe(`${odd} · Joins Mains ${odd}`);
        expect((await submitDraft(el, "send-all"))!.detail.groups).toEqual([
          { release: "hold", lineIndexes: [0], joinGroupId: "g-mains" },
        ]);
      });

      it("uses the same course names in Move to and the joined group heading", async () => {
        const { el } = await mount({ courses: serviceCourses, products: menu, groups: held });
        await ring(el, [croquettes, "1"]);
        await openMove(el, "Croquetas");
        expect(heldChoices(el)[0]).toEqual({ id: "join:g-mains", text: "Joins Mains" });
        await move(el, "join:g-mains");
        expect(
          el
            .shadowRoot!.querySelector("[data-draft-group-name]")!
            .textContent!.replace(/\s+/g, " ")
            .trim(),
        ).toBe("Starters · Joins Mains");
        expect((await submitDraft(el, "send-all"))!.detail.groups).toEqual([
          { release: "hold", lineIndexes: [0], joinGroupId: "g-mains" },
        ]);
      });

      it("Move to New course changes only the selection and keeps other rows' destinations", async () => {
        const { el } = await mount({ courses: serviceCourses, products: menu, groups: held });
        await ring(el, [croquettes, "1"], [steak, "1"]);
        await openMove(el, "Steak");
        await move(el, "new");
        expect(grid(el).store.lines.map((line) => line.place)).toEqual([
          { kind: "fire" },
          { kind: "new", slot: 1, afterGroupId: "g-mains" },
        ]);
        const sent = (await submitDraft(el, "send-all"))!;
        expect(sent.detail.lines).toEqual([
          { menuItemId: "offer-croquetas", quantity: "1" },
          { menuItemId: "offer-steak", quantity: "1" },
        ]);
        expect(sent.detail.groups).toEqual([
          { release: "fire", lineIndexes: [0] },
          { release: "hold", lineIndexes: [1], afterGroupId: "g-mains" },
        ]);
        expect(sent.detail.joinGroupId).toBeUndefined();
      });

      it("keeps all Move to targets and actions inside a phone-width screen", async () => {
        const before = { width: window.innerWidth, height: window.innerHeight };
        await page.viewport(390, 844);
        try {
          const { el, host } = await mount({
            courses: serviceCourses,
            products: menu,
            groups: held,
          });
          host.style.width = "390px";
          await ring(el, [croquettes, "1"]);
          await showView(el, "order", { scripted: true });
          await openMove(el, "Croquetas");
          await moveSheetShown(el.shadowRoot!);
          const edge = el.getBoundingClientRect().right;
          const controls = [...moveDialog(el).querySelectorAll("[data-draft-move-to]")];
          expect(controls.length).toBe(4);
          expect(
            controls.filter((control) => control.getBoundingClientRect().right > edge + 0.5),
          ).toEqual([]);
        } finally {
          await page.viewport(before.width, before.height);
        }
      });

      it("gives draft rows' boxes, Send, the selection foot's bin, Move and Send these, destinations and Back 44 px tap targets", async () => {
        const { el } = await mount({ courses: serviceCourses, products: menu, groups: held });
        await ring(el, [croquettes, "1"], [steak, "1"]);
        await showView(el, "order", { scripted: true });
        const atRest = el.shadowRoot!.querySelectorAll("[data-draft-select], [data-draft-action]");
        expect(atRest.length).toBe(3);
        const undersized: string[] = [];
        for (const control of atRest as NodeListOf<HTMLElement>) {
          if (control.hasAttribute("data-draft-select")) await focusTick(control);
          undersized.push(...underTapSize([control]));
          control.blur();
        }
        expect(undersized).toEqual([]);
        await toggle(el, "Croquetas");
        const controls = el.shadowRoot!.querySelectorAll(
          "[data-selection-foot] [data-draft-remove], [data-draft-move], [data-draft-action]",
        );
        expect(controls.length).toBe(3);
        expect(underTapSize(controls)).toEqual([]);
        // While selecting a tap anywhere on a row ticks it: each whole row is the tap target.
        const rowsWhileSelecting = draftRows(el.shadowRoot!);
        expect(rowsWhileSelecting.length).toBe(2);
        expect(underTapSize(rowsWhileSelecting)).toEqual([]);
        expect(
          rowsWhileSelecting.filter((row) => {
            const box = row.getBoundingClientRect();
            return (
              box.left < 0 ||
              box.top < 0 ||
              box.right > window.innerWidth ||
              box.bottom > window.innerHeight
            );
          }),
        ).toEqual([]);
        await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-draft-move]")!);
        await moveSheetShown(el.shadowRoot!);
        const options = moveDialog(el).querySelectorAll("[data-draft-move-to]");
        expect(options.length).toBe(4);
        expect(underTapSize(options)).toEqual([]);
      });

      it("offers only Fire now and New course when every sent group has fired", async () => {
        const { el } = await mount({
          courses: serviceCourses,
          products: menu,
          groups: [firedGroup("g-drinks", 1, "1 × Beer")],
        });
        await ring(el, [croquettes, "1"]);
        await openMove(el, "Croquetas");
        expect(
          [...moveDialog(el).querySelectorAll("[data-draft-move-to]")].map((option) =>
            option.getAttribute("data-draft-move-to"),
          ),
        ).toEqual(["fire", "new"]);
        expect(heldChoices(el)).toEqual([]);
      });

      it("retains arranged rows through partial submissions and uses direct actions for the next outbox", async () => {
        const { el } = await mount({ courses: serviceCourses, products: menu });
        await ring(el, [beer, "1"], [steak, "1"]);
        const places = grid(el).store.lines.map((line) => line.place);
        el.groups = [firedGroup("g-drinks", 1, "1 × Beer")];
        await el.updateComplete;
        expect(el.shadowRoot!.querySelector("[data-destination]")).toBeNull();
        expect(actionKinds(el)).toEqual(["send-all"]);
        expect(grid(el).store.lines.map((line) => line.place)).toEqual(places);
        await toggle(el, "Beer");
        const sent = (await submitDraft(el, "fire-selected"))!;
        expect(sent.detail.lines).toEqual([{ menuItemId: "offer-beer", quantity: "1" }]);
        grid(el).store.removeLines(sent.detail.sent);
        await el.updateComplete;
        expect(grid(el).store.lines.map((line) => line.place)).toEqual([places[1]]);
        grid(el).store.removeLines(grid(el).store.lines);
        await el.updateComplete;
        await ring(el, [croquettes, "1"]);
        expect(actionKinds(el)).toEqual(["send-all"]);
        expect((await submitDraft(el, "send-all"))!.detail.groups).toEqual([
          { release: "fire", lineIndexes: [0] },
        ]);
      });
    });
  });

  // A held (fired_at null) line of a named course — the tab's food waiting for the waiter to fire it.
  // Held still means the round-send already inserted its ticket item (fireLines does this for every
  // parent line, fired or held), so `state` is the fresh-insert "queued", not null.
  const heldLine: TabLine = {
    customerName: "Customer name",
    changesAfterSending: "held-or-waiting",
    stationId: null,
    movable: false,
    id: "line-3",
    groupId: null,
    lineNo: 3,
    productId: "cafe",
    quantity: "1.000",
    unitPriceGross: "1.50",
    servedAt: null,
    courseId: "postres",
    sentAt: null,
    firedAt: null,
    state: "queued",
    note: null,
    listId: null,
    menuItemId: null,
    parentProductId: null,
  };

  describe("the party's groups in the sent rows", () => {
    const at = "2026-09-27T10:00:00.000Z";
    /** A dish line of this bill in group `groupId`, held (never sent) unless `fired`. */
    function dishLine(
      id: string,
      lineNo: number,
      name: string,
      quantity: string,
      groupId: string,
      over: Partial<TabLine> = {},
    ): TabLine {
      return {
        customerName: "Customer name",
        changesAfterSending: "held-or-waiting",
        stationId: null,
        movable: false,
        id,
        groupId,
        lineNo,
        name,
        productId: "cafe",
        quantity,
        unitPrecision: 0,
        unitPriceGross: "10.00",
        servedAt: null,
        courseId: null,
        sentAt: null,
        firedAt: null,
        state: "queued",
        note: null,
        listId: null,
        menuItemId: null,
        parentProductId: null,
        ...over,
      };
    }
    function group(
      id: string,
      position: number,
      state: OrderGroup["state"],
      lineIds: string[],
      summary: string,
    ): OrderGroup {
      return {
        ...orderGroup(id, state),
        position,
        displayNumber: position,
        numberPartyId: "v1",
        lineIds,
        summary,
      };
    }
    const fired = { sentAt: at, firedAt: at };
    const beer = dishLine("l-beer", 1, "Beer", "1.000", "g1", fired);
    const salad = dishLine("l-salad", 2, "Salad", "1.000", "g2", fired);
    const croquettes = dishLine("l-croq", 3, "Croquetas", "1.000", "g3");
    const steak = dishLine("l-steak", 4, "Steak", "2.000", "g4");
    const fish = dishLine("l-fish", 5, "Fish", "1.000", "g4");
    const flan = dishLine("l-flan", 6, "Flan", "1.000", "g5");
    const tabLines = [beer, salad, croquettes, steak, fish, flan];
    // Listed out of position order; g4 also holds a Wine on another bill of the party.
    const groups = [
      group(
        "g4",
        4,
        "held",
        ["l-steak", "l-fish", "l-wine-elsewhere"],
        "2 × Steak, 1 × Fish, 1 × Wine",
      ),
      group("g1", 1, "fired", ["l-beer"], "1 × Beer"),
      group("g5", 5, "held", ["l-flan"], "1 × Flan"),
      group("g2", 2, "fired", ["l-salad"], "1 × Salad"),
      group("g3", 3, "held", ["l-croq"], "1 × Croquetas"),
    ];

    async function mountGroups(over: Partial<TillTableOrderScreen> = {}) {
      const mounted = await mount({ lines: tabLines, groups, orderId: "wo-4", ...over });
      return mounted;
    }

    async function mountFreshGroups(chosen: TabLine[], over: Partial<TillTableOrderScreen> = {}) {
      const draft = new DraftStore();
      draft.loadFrom(
        "fresh",
        chosen.map((line) => ({
          product: {
            ...products[0]!,
            id: line.productId!,
            name: line.name!,
            unitPrice: line.unitPriceGross,
            pricingUnit: "each" as const,
          },
          quantity: line.quantity,
          draftLineId: line.id,
          place: { kind: "fire" as const },
        })),
      );
      const mounted = await mount({
        lines: tabLines,
        groups,
        orderId: "wo-4",
        ...over,
        draftStore: draft,
      });
      await resizeTestWindow(1280);
      mounted.el.style.width = "1280px";
      await resized(mounted.el);
      return { ...mounted, draft };
    }
    const freshMoveDialog = (el: TillTableOrderScreen) =>
      el.shadowRoot!.querySelector<HTMLElement & { open: boolean }>("[data-draft-move-sheet]")!;
    async function openFreshMove(el: TillTableOrderScreen, index = 0) {
      for (const selected of el.shadowRoot!.querySelectorAll<HTMLElement>(
        '[data-draft-select][aria-checked="true"]',
      )) {
        await userEvent.click(selected);
      }
      await pressTick(control(el, `[data-draft-select="${index}"]`)!);
      await el.updateComplete;
      await userEvent.click(control(el, "[data-draft-move]")!);
      await el.updateComplete;
    }

    async function mountSentGroups(over: Partial<TillTableOrderScreen> & {} = {}) {
      const lines = over.lines ?? tabLines;
      const known = over.groups ?? groups;
      const mounted = await mount({
        lines,
        groups: known,
        orderId: "wo-4",
        currentOrders: current({
          reminder: null,
          groups: known.map((group) => ({
            ...currentGroup(
              group.id,
              group.position,
              group.state,
              lines
                .filter((line) => group.lineIds.includes(line.id))
                .map((line) =>
                  currentRow(line.id, line.name ?? "", line.quantity, {
                    lineNo: line.lineNo,
                    courseId: line.courseId,
                    unitPrecision: line.unitPrecision ?? null,
                    netAmount: grossOf(line.unitPriceGross, line.quantity),
                    firedAt: line.firedAt,
                    servedAt: line.servedAt,
                    servedQuantity: line.servedAt === null ? "0.000" : line.quantity,
                    released: group.state === "fired",
                    kitchen:
                      line.state === null
                        ? null
                        : {
                            stationId: line.stationId,
                            state: line.state,
                            movable: line.movable,
                            firedAt: line.firedAt,
                          },
                  }),
                ),
            ),
            displayNumber: group.displayNumber,
            numberPartyId: group.numberPartyId,
            ...(group.numberPartyLabel === undefined
              ? {}
              : { numberPartyLabel: group.numberPartyLabel }),
          })),
          ungrouped: [],
        }),
        ...over,
      });
      if (over.currentOrders === undefined) {
        mounted.el.currentOrders = {
          ...mounted.el.currentOrders!,
          groups: mounted.el.currentOrders!.groups.map((group) =>
            known.find((known) => known.id === group.id)?.lineIds.includes("l-wine-elsewhere")
              ? {
                  ...group,
                  rows: [
                    ...group.rows,
                    currentRow("l-wine-elsewhere", "Wine", "1.000", {
                      workingOrderId: "wo-other",
                      released: false,
                      kitchen: null,
                    }),
                  ],
                }
              : group,
          ),
        };
        await mounted.el.updateComplete;
      }
      const panel = await sentPanelFor(mounted.el);
      return { ...mounted, panel };
    }

    async function heldMore(panel: TillSentOrders, id: string) {
      const menu = panel.shadowRoot!.querySelector<WtRowActions>(`[data-group-more="${id}"]`)!;
      await menu.updateComplete;
      await userEvent.click(menu.shadowRoot!.querySelector<HTMLButtonElement>("button")!);
      return menu;
    }

    const text = (node: Element) => node.textContent!.replace(/\s+/g, " ").trim();
    /** Like `text`, but keeps the non-breaking spaces a time phrase holds. */
    const words = (node: Element) => node.textContent!.replace(/[ \t\n\r]+/g, " ").trim();
    /** A sent row's quantity, then its name, as the row draws them in two cells. */
    const qtyName = (row: Element) =>
      `${text(row.querySelector(".row-qty")!)} ${text(row.querySelector(".row-name")!)}`;
    /** The group a held heading's Fire names, since the heading itself reads "Held". */
    const fireLabel = (row: Element) =>
      row.querySelector("[data-group-fire]")!.getAttribute("aria-label");
    const control = (el: TillTableOrderScreen, selector: string) =>
      el.shadowRoot!.querySelector<HTMLElement & { disabled?: boolean }>(selector);

    it("keeps permanent heading numbers when firing positions change", async () => {
      const { panel } = await mountSentGroups({
        groups: groups.map((g) => ({
          ...g,
          displayNumber: g.position,
          numberPartyId: "p-4",
          ...(g.id === "g5" ? { numberPartyLabel: "Terrace 7" } : {}),
          position: g.id === "g5" ? 3 : g.id === "g3" ? 5 : g.position,
        })),
      });
      const rows = [...panel.shadowRoot!.querySelectorAll<HTMLElement>("[data-held-group]")];
      expect(rows.map((row) => row.dataset.heldGroup)).toEqual(["g5", "g4", "g3"]);
      expect(rows.map(fireLabel)).toEqual(
        [5, 4, 3].map(
          (n) =>
            `${t("table.group_fire")} · ${t("table.group_n").replace("{n}", String(n))}` +
            (n === 5 ? " · Terrace 7" : ""),
        ),
      );
      for (const row of rows)
        expect(text(row.querySelector("[data-group-drag]")!)).toContain(t("table.group_held"));
      expect(
        [...panel.shadowRoot!.querySelectorAll<HTMLElement>("[data-fired-line]")].map(
          (row) => row.dataset.firedLine,
        ),
      ).toEqual(["l-beer", "l-salad"]);
    });

    function capture(el: TillTableOrderScreen, type: string): CustomEvent[] {
      const events: CustomEvent[] = [];
      el.addEventListener(type, (event) => events.push(event as CustomEvent));
      return events;
    }

    it("lists held groups in position order and consolidates fired dishes without held controls", async () => {
      const { panel } = await mountSentGroups();
      const rows = [...panel.shadowRoot!.querySelectorAll<HTMLElement>("[data-held-group]")];
      expect(rows.map((row) => row.dataset.heldGroup)).toEqual(["g3", "g4", "g5"]);
      expect(rows.map(fireLabel)).toEqual(
        [3, 4, 5].map(
          (n) => `${t("table.group_fire")} · ${t("table.group_n").replace("{n}", String(n))}`,
        ),
      );
      const fired = [...panel.shadowRoot!.querySelectorAll<HTMLElement>("[data-fired-line]")];
      expect(fired.map((row) => row.dataset.firedLine)).toEqual(["l-beer", "l-salad"]);
      for (const row of fired) {
        expect(row.querySelector("[data-group-fire], [data-group-more]")).toBeNull();
      }
      for (const row of rows)
        expect(text(row.querySelector("[data-section-title]")!)).toContain(t("table.group_held"));
      const firedHeadings = [
        ...panel.shadowRoot!.querySelectorAll("[data-sent-section]:not([data-held-group])"),
      ];
      expect(firedHeadings.length).toBeGreaterThan(0);
      for (const section of firedHeadings)
        expect(text(section.querySelector("[data-section-title]")!)).toContain(
          t("table.group_fired"),
        );
    });

    it("sits above Pay and its amount and hides empty sent rows", async () => {
      const { el, panel } = await mountSentGroups();
      const list = el.shadowRoot!.querySelector("[data-sent-orders]")!;
      const total = el.shadowRoot!.querySelector("[data-pay-sheet] .foot-amount");
      expect(total, "the order shows Pay with the bill's amount").not.toBeNull();
      expect(list.compareDocumentPosition(total!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(panel.shadowRoot!.querySelector("[data-sent-panel]")).not.toBeNull();
      el.groups = [];
      el.currentOrders = current({ groups: [], ungrouped: [], reminder: null });
      await el.updateComplete;
      await panel.updateComplete;
      expect(panel.shadowRoot!.querySelector("[data-sent-panel]")).toBeNull();
    });

    it("shows each group's stored dishes, with another bill's companion labelled without its price", async () => {
      const { panel } = await mountSentGroups();
      const mains = panel.shadowRoot!.querySelector('[data-held-group="g4"]')!;
      expect(
        [...mains.querySelectorAll("[data-held-line]")].map((row) => [
          (row as HTMLElement).dataset.heldLine,
          qtyName(row),
        ]),
      ).toEqual([
        ["l-steak", "2 Steak"],
        ["l-fish", "1 Fish"],
      ]);
      const companion = mains.querySelector('[data-companion="l-wine-elsewhere"]')!;
      expect(qtyName(companion)).toBe("1 Wine");
      expect(text(companion.querySelector(".row-more")!)).toBe(t("table.sent_other_bill"));
      expect(companion.querySelector(".row-price, button, wt-button, input")).toBeNull();
      expect(qtyName(panel.shadowRoot!.querySelector('[data-fired-line="l-beer"]')!)).toBe(
        "1 Beer",
      );
    });

    it("moves a held group up or down among the held groups, sending the whole held order", async () => {
      const { el, panel } = await mountSentGroups();
      const reorders = capture(el, "reorder-groups");
      expect(
        panel.shadowRoot!.querySelector('[data-group-more="g3"] [data-group-earlier]'),
      ).toBeNull();
      expect(
        panel.shadowRoot!.querySelector('[data-group-more="g5"] [data-group-later]'),
      ).toBeNull();
      expect(panel.shadowRoot!.querySelector('[data-group-more="g1"]')).toBeNull();
      const first = await heldMore(panel, "g3");
      await userEvent.click(first.querySelector<HTMLElement>("[data-group-later]")!);
      const last = await heldMore(panel, "g5");
      await userEvent.click(last.querySelector<HTMLElement>("[data-group-earlier]")!);
      expect(reorders.map((event) => event.detail)).toEqual([
        { heldGroupIds: ["g4", "g3", "g5"] },
        { heldGroupIds: ["g3", "g5", "g4"] },
      ]);
      expect(reorders[0]!.bubbles && reorders[0]!.composed).toBe(true);
    });

    it("moves fresh whole lines in New order to held groups or a new course at the end without a direct sent-line command", async () => {
      const { el, draft } = await mountFreshGroups([steak, fish]);
      const moves = capture(el, "move-group-line");
      const sources = draft.lines.map((line) => line.draftLineId);
      const dialog = freshMoveDialog(el);
      expect(dialog.open).toBe(false);
      await openFreshMove(el);
      expect(dialog.open).toBe(true);
      expect(draftRowLabel(draftRow(el, 0)!)).toBe("Steak ×2");
      const targets = [...dialog.querySelectorAll<HTMLElement>("[data-draft-move-to]")];
      expect(targets.map((target) => target.dataset.draftMoveTo)).toEqual([
        "fire",
        "join:g3",
        "join:g4",
        "join:g5",
        "new",
      ]);
      expect(moveChoiceText(targets[1]!)).toBe("Joins Group 3");
      expect(moveChoiceText(targets[3]!)).toBe("Joins Group 5");
      expect(moveChoiceText(targets[4]!)).toBe(t("table.new_course"));
      await userEvent.click(targets[3]!);
      await el.updateComplete;
      expect(dialog.open).toBe(false);
      await openFreshMove(el, 1);
      await userEvent.click(dialog.querySelector<HTMLElement>('[data-draft-move-to="new"]')!);
      await el.updateComplete;
      expect(draft.lines.map((line) => line.place)).toEqual([
        { kind: "join", groupId: "g5" },
        { kind: "new", slot: 1, afterGroupId: "g5" },
      ]);
      expect(draft.lines.map((line) => line.quantity)).toEqual(["2.000", "1.000"]);
      expect(draft.lines.every((line, index) => line.draftLineId === sources[index])).toBe(true);
      expect(moves).toEqual([]);
    });

    it("keeps a fresh dish's literal name while Move targets use stable group numbers", async () => {
      const odd = "1 × Tapa $& $'";
      const { el } = await mountFreshGroups([{ ...steak, name: odd }], {
        groups: groups.map((row) => (row.id === "g5" ? { ...row, summary: odd } : row)),
      });
      await openFreshMove(el);
      expect(draftRowLabel(draftRow(el, 0)!)).toBe(`${odd} ×2`);
      expect(moveChoiceText(control(el, '[data-draft-move-to="join:g5"]')!)).toBe("Joins Group 5");
    });

    it("dismisses New order Move without changing fresh saved rows or placement", async () => {
      const { el, draft } = await mountFreshGroups([flan]);
      const moves = capture(el, "move-group-line");
      const before = structuredClone(draft.lines);
      await openFreshMove(el);
      await moveSheetShown(el.shadowRoot!);
      await userEvent.keyboard("{Escape}");
      await el.updateComplete;
      expect(freshMoveDialog(el).open).toBe(false);
      await moveSheetShown(el.shadowRoot!, false);
      expect(moves).toEqual([]);
      expect(draft.lines).toEqual(before);
    });

    it("a held top-level line without a recorded unit precision has no Split quantity action", async () => {
      const unknown = dishLine("l-unknown", 12, "Unknown unit", "2.000", "g4", {
        unitPrecision: null,
      });
      const { el } = await mountGroups({
        lines: [unknown],
        groups: groups.map((group) =>
          group.id === "g4" ? { ...group, lineIds: [unknown.id] } : group,
        ),
      });
      expect(
        el.shadowRoot!.querySelector('[data-sent-fallback-line="l-unknown"]')!.textContent,
      ).toContain("2 × Unknown unit");
      expect(el.shadowRoot!.querySelector('[data-split-group-line="l-unknown"]')).toBeNull();
    });

    it("keeps sent dishes unsplit and asks for local splitting in fresh New order", async () => {
      const weighed = dishLine("l-ham", 7, "Ham", "1.500", "g5", { unitPrecision: 3 });
      const burger = dishLine("l-burger", 8, "Burger", "2.000", "g5");
      const cheese: TabLine = {
        ...dishLine("l-cheese", 9, "Cheese", "2.000", "g5"),
        parentLineNo: 8,
        unitPrecision: null,
        state: null,
      };
      const firedPair = dishLine("l-wine", 10, "Wine", "2.000", "g1", fired);
      const { el } = await mountGroups({
        lines: [...tabLines, weighed, burger, cheese, firedPair],
        groups: groups.map((each) =>
          each.id === "g5"
            ? { ...each, lineIds: ["l-flan", "l-ham", "l-burger"] }
            : each.id === "g1"
              ? { ...each, lineIds: ["l-beer", "l-wine"] }
              : each,
        ),
      });
      expect(el.shadowRoot!.querySelectorAll("[data-split-group-line]")).toHaveLength(0);
      const fresh = await mountFreshGroups([steak]);
      const offered = [
        ...fresh.el.shadowRoot!.querySelectorAll<HTMLElement>("[data-split-draft-line]"),
      ];
      expect(offered.map((button) => button.dataset.splitDraftLine)).toEqual(["0"]);
      await userEvent.click(offered[0]!);
      expect(fresh.draft.lines.map((line) => line.quantity)).toEqual(["1", "1"]);
      expect(fresh.draft.total).toBe(grossOf(steak.unitPriceGross, steak.quantity));
    });

    it("disables every held group's controls while a group command is running, and enables them after", async () => {
      const { el, panel } = await mountSentGroups({
        groupCommandBusy: true,
      });
      const controls = [
        '[data-group-more="g3"] [data-group-later]',
        '[data-group-more="g4"] [data-group-earlier]',
        '[data-group-more="g4"] [data-group-later]',
        '[data-group-more="g5"] [data-group-earlier]',
        '[data-group-fire="g4"]',
      ];
      const disabled = () =>
        controls.map(
          (selector) =>
            panel.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(selector)!
              .disabled,
        );
      expect(disabled()).toEqual(controls.map(() => true));
      expect(
        panel.shadowRoot!.querySelector("[data-move-line], [data-split-group-line]"),
      ).toBeNull();
      el.groupCommandBusy = false;
      await el.updateComplete;
      await panel.updateComplete;
      expect(disabled()).toEqual(controls.map(() => false));
    });

    it("Fire on a held group asks first, naming its contents, and fires it once confirmed", async () => {
      const { el, panel } = await mountSentGroups({});
      const fires = capture(el, "fire-group");
      const dialog = el.shadowRoot!.querySelector<HTMLElement & { open: boolean }>(
        "[data-fire-dialog]",
      )!;
      expect(
        [...panel.shadowRoot!.querySelectorAll<HTMLElement>("[data-group-fire]")].map(
          (button) => button.dataset.groupFire,
        ),
      ).toEqual(["g3", "g4", "g5"]);

      await userEvent.click(
        panel.shadowRoot!.querySelector<HTMLElement>('[data-group-fire="g4"]')!,
      );
      await el.updateComplete;
      expect(fires).toEqual([]);
      expect(dialog.open).toBe(true);
      expect(text(dialog.querySelector("[data-fire-summary]")!)).toBe(
        t("table.fire_group_body").replace("{summary}", "2 × Steak, 1 × Fish, 1 × Wine"),
      );

      dialog.querySelector<HTMLElement>("[data-fire-confirm]")!.click();
      await el.updateComplete;

      expect(fires.map((event) => event.detail)).toEqual([{ groupId: "g4" }]);
      expect(fires[0]!.bubbles && fires[0]!.composed).toBe(true);
      expect(dialog.open).toBe(false);
    });

    /** The messages of errors thrown out of event handlers while `act` runs. */
    function errorsDuring(act: () => void): string[] {
      const errors: string[] = [];
      const trap = (event: ErrorEvent) => {
        errors.push(event.message);
        event.preventDefault();
      };
      window.addEventListener("error", trap);
      try {
        act();
      } finally {
        window.removeEventListener("error", trap);
      }
      return errors;
    }

    it("fires once, and throws nothing, when Fire's confirmation is pressed twice in one turn", async () => {
      const { el, panel } = await mountSentGroups({});
      const fires = capture(el, "fire-group");
      await userEvent.click(
        panel.shadowRoot!.querySelector<HTMLElement>('[data-group-fire="g3"]')!,
      );
      await el.updateComplete;
      const confirm = control(el, "[data-fire-confirm]")!;

      const errors = errorsDuring(() => {
        confirm.click();
        confirm.click();
      });

      expect(errors).toEqual([]);
      expect(fires.map((event) => event.detail)).toEqual([{ groupId: "g3" }]);
    });

    it("moves a fresh line once without throwing when a New order Move target is pressed twice", async () => {
      const { el, draft } = await mountFreshGroups([flan]);
      const moves = capture(el, "move-group-line");
      await openFreshMove(el);
      const target = control(el, '[data-draft-move-to="new"]')!;
      const errors = errorsDuring(() => {
        target.click();
        target.click();
      });
      expect(errors).toEqual([]);
      expect(moves.map((event) => event.detail)).toEqual([]);
      expect(draft.lines).toHaveLength(1);
      expect(draft.lines[0]!.place).toEqual({ kind: "new", slot: 1 });
      expect(draft.lines[0]!.draftLineId).toBe("l-flan");
    });

    it("fires nothing when the Fire confirmation is dismissed", async () => {
      const { el, panel } = await mountSentGroups({});
      const fires = capture(el, "fire-group");
      await userEvent.click(
        panel.shadowRoot!.querySelector<HTMLElement>('[data-group-fire="g3"]')!,
      );
      await el.updateComplete;
      el.shadowRoot!.querySelector<HTMLElement>("[data-fire-dismiss]")!.click();
      await el.updateComplete;
      expect(
        el.shadowRoot!.querySelector<HTMLElement & { open: boolean }>("[data-fire-dialog]")!.open,
      ).toBe(false);
      expect(fires).toEqual([]);
    });

    it("offers Fire and group rearrangement without sent-line Move or Split", async () => {
      const { panel } = await mountSentGroups({});
      expect(
        [...panel.shadowRoot!.querySelectorAll<HTMLElement>("[data-group-fire]")].map(
          (button) => button.dataset.groupFire,
        ),
      ).toEqual(["g3", "g4", "g5"]);
      expect(
        panel.shadowRoot!.querySelector('[data-group-more="g3"] [data-group-later]'),
      ).not.toBeNull();
      expect(panel.shadowRoot!.querySelector('[data-move-line="l-steak"]')).toBeNull();
      expect(panel.shadowRoot!.querySelector('[data-split-group-line="l-steak"]')).toBeNull();
    });

    it("offers Fire on a held group of a no-route line with no course, and not once it has fired", async () => {
      const noRoute = dishLine("l-water", 1, "Water", "1.000", "g-held", { state: null });
      const { el, panel } = await mountSentGroups({
        lines: [noRoute],
        groups: [group("g-held", 1, "held", ["l-water"], "1 × Water")],
      });
      expect(panel.shadowRoot!.querySelector('[data-group-fire="g-held"]')).not.toBeNull();

      el.groups = [group("g-held", 1, "fired", ["l-water"], "1 × Water")];
      el.currentOrders = {
        ...el.currentOrders!,
        groups: el.currentOrders!.groups.map((group) => ({
          ...group,
          state: "fired",
          rows: group.rows.map((row) => ({ ...row, released: true })),
        })),
      };
      await el.updateComplete;
      await panel.updateComplete;
      expect(panel.shadowRoot!.querySelector("[data-group-fire]")).toBeNull();
    });

    it("offers no Fire course section and no tab-level Send", async () => {
      const { el } = await mountSentGroups({ courses });
      expect(el.shadowRoot!.querySelector("[data-fire-section]")).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-fire-course]")).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-send-all]")).toBeNull();
    });

    it("closes Fire confirmation and New order Move when another order is shown", async () => {
      const fresh = await mountFreshGroups([flan]);
      await openFreshMove(fresh.el);
      const move = freshMoveDialog(fresh.el);
      expect(move.open).toBe(true);
      fresh.el.orderId = "wo-7";
      await fresh.el.updateComplete;
      expect(move.open).toBe(false);
      expect(fresh.draft.lines[0]!.draftLineId).toBe("l-flan");
      const { el, panel } = await mountSentGroups({});
      panel.shadowRoot!.querySelector<HTMLElement>('[data-group-fire="g3"]')!.click();
      await el.updateComplete;
      const fire = el.shadowRoot!.querySelector<HTMLElement & { open: boolean }>(
        "[data-fire-dialog]",
      )!;
      expect(fire.open).toBe(true);
      el.orderId = "wo-7";
      await el.updateComplete;
      expect([fire.open, move.open]).toEqual([false, false]);
    });

    it("gives every held group's control, and its dialogs' buttons, a tap target of 44 px each way", async () => {
      const { el, panel } = await mountSentGroups({});
      const listed = panel.shadowRoot!.querySelectorAll("[data-group-fire], [data-group-more]");
      expect(listed.length).toBe(6);
      expect(underTapSize(listed)).toEqual([]);
      await userEvent.click(
        panel.shadowRoot!.querySelector<HTMLElement>('[data-group-fire="g4"]')!,
      );
      await el.updateComplete;
      expect(
        underTapSize(el.shadowRoot!.querySelectorAll("[data-fire-confirm], [data-fire-dismiss]")),
      ).toEqual([]);
      const dialog = el.shadowRoot!.querySelector("[data-fire-dialog]")!;
      const closed = new Promise<void>((resolve) =>
        dialog.addEventListener("wt-close", () => resolve(), { once: true }),
      );
      await userEvent.click(control(el, "[data-fire-dismiss]")!);
      await closed;
      const menu = await heldMore(panel, "g4");
      const choices = menu.querySelectorAll("[data-group-earlier], [data-group-later]");
      expect(choices).toHaveLength(2);
      expect(underTapSize(choices)).toEqual([]);
    });
    describe("the kitchen's progress in Sent", () => {
      const firedAt = "2026-09-27T10:00:00.000Z";
      const minutesLater = (n: number) => Date.parse(firedAt) + n * 60_000;
      /** What a row's state reads: its own second line, or its heading's when the row does not
       * repeat it. */
      const state = (panel: TillSentOrders, lineId: string) => {
        const row = panel.shadowRoot!.querySelector(
          `[data-${lineId === "l-croq" ? "held" : "fired"}-line="${lineId}"]`,
        )!;
        const own = row.querySelector(".row-more");
        return words(
          own ?? row.closest("[data-sent-section]")!.querySelector("[data-section-title]")!,
        );
      };

      async function mountProgress(
        over: Partial<CurrentOrderRow> = {},
        screen: Partial<TillTableOrderScreen> = {},
      ) {
        return mountSentGroups({
          currentOrders: current({
            reminder: null,
            ungrouped: [],
            groups: [
              // A fired group's heading reads its own fired time, which its dishes share.
              {
                ...currentGroup("g1", 1, "fired", [
                  currentRow("l-beer", "Beer", "1.000", {
                    firedAt,
                    netAmount: "10.00",
                    kitchen: {
                      stationId: null,
                      movable: false,
                      state: "queued",
                      firedAt,
                    },
                    ...over,
                  }),
                ]),
                firedAt: over.firedAt === undefined ? firedAt : over.firedAt,
              },
              currentGroup("g3", 3, "held", [
                currentRow("l-croq", "Croquetas", "1.000", { released: false, netAmount: "10.00" }),
              ]),
            ],
          }),
          ...screen,
        });
      }

      it("reads how long ago a fired dish went, from when it was fired", async () => {
        const { panel } = await mountProgress({}, { now: minutesLater(20) });
        expect(state(panel, "l-beer")).toBe("Fired\u00a020\u00a0min\u00a0ago");
        expect(state(panel, "l-croq")).toBe(`Group 3\u00a0· ${t("table.group_held")}`);
      });

      it("never reads Ready while nobody marked it ready, however long ago it was fired (a station on paper)", async () => {
        const { panel } = await mountProgress({}, { now: minutesLater(180) });
        expect(state(panel, "l-beer")).toBe("Fired\u00a03\u00a0h\u00a0ago");
        expect(text(panel.shadowRoot!.querySelector('[data-fired-line="l-beer"]')!)).not.toContain(
          t("table.group_ready"),
        );
      });

      it("reads how long ago the kitchen marked the dish ready", async () => {
        const { panel } = await mountProgress(
          { readyAt: "2026-09-27T10:14:00.000Z" },
          { now: minutesLater(20) },
        );
        expect(state(panel, "l-beer")).toBe("Ready 6 min ago");
      });

      it.each([false, true])(
        "shows a sent dish's note below its extras and status (ready: %s)",
        async (ready) => {
          const { panel } = await mountProgress(
            {
              extras: [
                {
                  lineId: "l-lemon",
                  name: "Lemon",
                  quantity: "1",
                  netAmount: "0.50",
                  unitPriceGross: "0.50",
                  priceQuantity: "1",
                },
              ],
              note: "On the side",
              readyAt: ready ? "2026-09-27T10:17:00.000Z" : null,
            },
            { now: minutesLater(20) },
          );
          const row = panel.shadowRoot!.querySelector('[data-fired-line="l-beer"]')!;
          const details = row.querySelector(".row-more")!;
          const note = row.querySelector(".row-note");
          const readyText = "Ready 3 min ago";
          expect(words(details)).toBe(ready ? `Lemon · ${readyText}` : "Lemon");
          expect(note?.textContent?.trim()).toBe(`${t("line.note.kitchen")}: On the side`);
          expect(getComputedStyle(note!).color).toBe(
            tokenColour(panel.shadowRoot!, "--wt-color-text-muted"),
          );
          expect(note!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
            details.getBoundingClientRect().bottom,
          );
        },
      );

      it("keeps the dish ready in its ⋮ sheet and retains its ready age", async () => {
        const { el, panel } = await mountProgress(
          {
            readyAt: "2026-09-27T10:14:00.000Z",
            kitchen: {
              stationId: null,
              movable: false,
              state: "ready",
              phase: "ready",
              requestedAt: firedAt,
              firedAt,
            },
          },
          { now: minutesLater(20) },
        );
        expect(state(panel, "l-beer")).toBe("Ready 6 min ago");
        await openSentDish(el, "l-beer");
        expect(text(sentFacts(panel))).toContain(t("table.group_ready"));
      });

      it("a fired dish with no fired time reads Fired", async () => {
        const { panel } = await mountProgress({ firedAt: null, requestedAt: null });
        expect(state(panel, "l-beer")).toBe(t("table.group_fired"));
      });

      it("never counts a dish fired after the clock's reading as fired in the future", async () => {
        const { panel } = await mountProgress({}, { now: minutesLater(-2) });
        expect(state(panel, "l-beer")).toBe("Fired\u00a00\u00a0min\u00a0ago");
      });

      it("runs its clocks only while a fired dish's age is on screen", async () => {
        vi.useFakeTimers({
          toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"],
        });
        try {
          const { el, panel } = await mountProgress();
          await vi.advanceTimersByTimeAsync(300);
          const ages = panel.shadowRoot!.querySelectorAll("till-fired-ago").length;
          expect(ages).toBeGreaterThan(0);
          // Each fired age keeps its own clock; the list redraws itself only while a Ready shows.
          expect(vi.getTimerCount()).toBe(ages);
          // With only a held group left, no fired dish's age is on screen.
          el.currentOrders = current({
            reminder: null,
            ungrouped: [],
            groups: [
              currentGroup("g3", 3, "held", [
                currentRow("l-croq", "Croquetas", "1.000", { released: false, netAmount: "10.00" }),
              ]),
            ],
          });
          await el.updateComplete;
          await panel.updateComplete;
          await vi.advanceTimersByTimeAsync(300);
          expect(panel.shadowRoot!.querySelector("[data-held-line]")).not.toBeNull();
          expect(panel.shadowRoot!.querySelectorAll("till-fired-ago")).toHaveLength(0);
          expect(vi.getTimerCount()).toBe(0);
        } finally {
          vi.useRealTimers();
        }
      });

      it("the age on screen moves on with the clock", async () => {
        vi.useFakeTimers({
          toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"],
        });
        try {
          vi.setSystemTime(minutesLater(20));
          const { panel } = await mountProgress();
          expect(state(panel, "l-beer")).toBe("Fired\u00a020\u00a0min\u00a0ago");
          await vi.advanceTimersByTimeAsync(60_000);
          await panel.updateComplete;
          await panel.shadowRoot!.querySelector("till-fired-ago")!.updateComplete;
          expect(state(panel, "l-beer")).toBe("Fired\u00a021\u00a0min\u00a0ago");
        } finally {
          vi.useRealTimers();
        }
      });
    });
  });

  async function freshCourse(over: Partial<TillTableOrderScreen> = {}) {
    const mounted = await mount({ lines: [heldLine], courses, ...over });
    const draft = grid(mounted.el).store;
    draft.appendLines([
      {
        product: coffee,
        quantity: heldLine.quantity,
        courseId: heldLine.courseId!,
        draftLineId: "fresh-cafe",
        place: { kind: "fire" },
      },
    ]);
    await mounted.el.updateComplete;
    const form = await openDraftLine(mounted.el, 0);
    const picker = form.shadowRoot!.querySelector<WtCombobox>('[name="course"]')!;
    return { ...mounted, draft, form, picker };
  }

  it("shows a saved dish's course read-only, with editing available only in fresh New order", async () => {
    const { el } = await mount({ lines: [heldLine], courses });
    expect(el.shadowRoot!.querySelector('[data-line-course="3"]')).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-sent-course]")!.textContent!.trim()).toBe("Postres");
    const fresh = await freshCourse();
    expect(fresh.picker.value).toBe("postres");
    expect(fresh.picker.options.map((o) => o.value)).toEqual(["", "entrantes", "postres"]);
  });

  it("picks a fresh dish's course in its named New order window, saving only after confirmation", async () => {
    const { el, host, draft, form, picker } = await freshCourse();
    host.style.setProperty("--wt-tap-min", "60px");
    expect(picker).not.toBeNull();
    expect(picker.name).toBe("course");
    expect(picker.hideLabel).toBe(false);
    expect(picker.label).toBe(t("table.course_label"));
    expect(picker.getAttribute("search")).toBe("auto");
    expect(picker.searchPlaceholder).toBe(t("form.combobox_search"));
    expect(picker.noResultsLabel).toBe(t("form.combobox_no_results"));
    expect(picker.placeholder).toBe("Postres");
    expect(picker.options).toEqual([
      { value: "", label: "Inherit: Postres", valueLabel: "Postres", inherited: true },
      { value: "entrantes", label: "Entrantes" },
      { value: "postres", label: "Postres" },
    ]);
    expect(picker.value).toBe("postres");
    await picker.updateComplete;
    expect(
      picker.shadowRoot!.querySelector<HTMLElement>("[part=field]")!.getBoundingClientRect().height,
    ).toBeGreaterThanOrEqual(60);
    const changed: CustomEvent[] = [];
    el.addEventListener("set-line-course", (e) => changed.push(e as CustomEvent));
    await chooseOption(picker, "entrantes");
    expect(draft.lines[0]!.courseId).toBe("postres");
    form.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
    await el.updateComplete;
    expect(draft.lines[0]!.courseId).toBe("entrantes");
    expect(changed).toEqual([]);
  });

  it("keeps a staged fresh course while a passive server read repeats its recorded course", async () => {
    const { el, draft, form, picker } = await freshCourse();
    await chooseOption(picker, "entrantes");
    el.lines = [{ ...heldLine }];
    await el.updateComplete;
    expect(picker.value).toBe("entrantes");
    expect(draft.lines[0]!.courseId).toBe("postres");
    const closed = new Promise<void>((resolve) =>
      form.addEventListener("wt-modifier-cancel", () => resolve(), { once: true }),
    );
    await userEvent.click(pickerCancel(form));
    await closed;
    expect((await coursePicker(el, 0))!.value).toBe("postres");
  });

  it("saves a fresh course in the outbox without mutating the stored dish", async () => {
    const { el, draft, form, picker } = await freshCourse({ orderId: "wo-9" });
    await chooseOption(picker, "entrantes");
    const captured: CustomEvent[] = [];
    el.addEventListener("set-line-course", (event) => captured.push(event as CustomEvent));
    form.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
    await el.updateComplete;
    expect(draft.lines[0]!.courseId).toBe("entrantes");
    expect(el.lines[0]!.courseId).toBe("postres");
    const submitted = await submitDraft(el, "send-all");
    expect(submitted!.composed).toBe(true);
    expect(submitted!.bubbles).toBe(true);
    expect(submitted!.detail.lines).toEqual([
      { menuItemId: "menu-item-cafe", quantity: "1.000", courseId: "entrantes" },
    ]);
    expect(
      submitted!.detail.sent.map((line: OrderLine) => ({
        draftLineId: line.draftLineId,
        quantity: line.quantity,
        courseId: line.courseId,
      })),
    ).toEqual([
      {
        draftLineId: "fresh-cafe",
        quantity: "1.000",
        courseId: "entrantes",
      },
    ]);
    expect(captured).toEqual([]);
  });

  it("clears a fresh course override in the saved draft only after confirming the row's panel", async () => {
    const { el, draft, form, picker } = await freshCourse();
    await chooseOption(picker, "");
    expect(draft.lines[0]!.courseId).toBe("postres");
    form.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
    await el.updateComplete;
    expect(draft.lines[0]!.courseId).toBeUndefined();
    expect(el.lines[0]!.courseId).toBe("postres");
    expect(toDraftLineInput(draft.lines[0]!)).toEqual({
      id: "fresh-cafe",
      menuItemId: coffee.menuItemId,
      variantId: null,
      menuVersionId: null,
      options: [],
      extras: [],
      noMerge: false,
      quantity: "1.000",
      courseId: null,
      note: null,
      slot: 0,
      joinGroupId: null,
      afterGroupId: null,
    });
    const submitted = (await submitDraft(el, "send-all"))!;
    expect(submitted.detail.lines).toEqual([{ menuItemId: "menu-item-cafe", quantity: "1.000" }]);
    expect(
      submitted.detail.sent.map((line: OrderLine) => ({
        draftLineId: line.draftLineId,
        quantity: line.quantity,
        courseId: line.courseId,
      })),
    ).toEqual([
      {
        draftLineId: "fresh-cafe",
        quantity: "1.000",
        courseId: undefined,
      },
    ]);
  });

  it("keeps recorded courses read-only without offering the legacy Send command", async () => {
    const expectedEdit = { billId: "wo-4", editorVersion: 7, draftId: "draft-4", draftRevision: 3 };
    const { el } = await mount({
      lines: [heldLine],
      courses,
      orderId: "wo-4",
      billEdit: expectedEdit,
    });
    const changed: CustomEvent[] = [];
    const sent: CustomEvent[] = [];
    el.addEventListener("set-line-course", (e) => changed.push(e as CustomEvent));
    el.addEventListener("send-lines", (e) => sent.push(e as CustomEvent));
    expect(el.shadowRoot!.querySelector('[data-line-course="3"]')).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-sent-course]")!.textContent!.trim()).toBe("Postres");
    expect(el.shadowRoot!.querySelector('[data-send-line="3"]')).toBeNull();
    expect(sent).toEqual([]);
    expect(changed).toEqual([]);
  });

  it("renders no course control at all when the venue has no courses", async () => {
    const { el } = await mount({ lines: [heldLine], courses: [] });
    expect(el.shadowRoot!.querySelector('[data-line-course="3"]')).toBeNull();
    expect(el.shadowRoot!.querySelector('[data-line-course-static="3"]')).toBeNull();
  });

  describe("send / cancel line actions", () => {
    // A line the kitchen has already STARTED (fired + preparing/ready) — the cancel-only case.
    const preparingLine: TabLine = { ...pendingLine, lineNo: 1, state: "preparing" };
    const readyLine: TabLine = { ...pendingLine, lineNo: 1, state: "ready" };
    // A CHILD EXTRAS line, in the shape the tab wire really sends one: it carries the PICKED product
    // and names its parent dish by line number, which is the ONLY field telling the two
    // apart. This following extra has no ticket item, so firedAt AND state are both null — the shape whose
    // null firedAt would wrongly fall into the HELD/Send branch, and whose held shape would paint an
    // editable course picker, if the child guard were absent. A fixture with `productId: null` would
    // pass against a screen that still read a null product as "child", so it carries one on purpose.
    const childLine: TabLine = {
      customerName: "Customer name",
      changesAfterSending: null,
      stationId: null,
      movable: false,
      id: "line-2",
      groupId: null,
      lineNo: 2,
      productId: "cafe",
      parentLineNo: 1,
      quantity: "1.000",
      unitPriceGross: "0.50",
      servedAt: null,
      courseId: null,
      sentAt: null,
      firedAt: null,
      state: null,
      note: null,
      listId: null,
      menuItemId: null,
      parentProductId: null,
    };

    it("keeps extras without separate actions and offers Cancel on their dish in Sent", async () => {
      const { el } = await mount({ lines: [pendingLine, childLine], courses });
      expect(await recallControl(el, 1)).toBeNull();
      expect(el.shadowRoot!.querySelector('[data-send-line="2"]')).toBeNull();
      expect(await recallControl(el, 2)).toBeNull();
      expect(await voidControl(el, 1)).not.toBeNull();
      expect(el.shadowRoot!.querySelector('[data-cancel-line="2"]')).toBeNull();
      expect(el.shadowRoot!.querySelector('[data-line-course="2"]')).toBeNull();
      expect(el.shadowRoot!.querySelector('[data-line-course-static="2"]')).toBeNull();
    });

    it("offers Cancel on the no-preparation dish rather than a separate action on its queued extra", async () => {
      const dish: TabLine = {
        ...pendingLine,
        sentAt: pendingLine.sentAt,
        firedAt: null,
        state: null,
      };
      const chips: TabLine = {
        ...childLine,
        sentAt: pendingLine.sentAt,
        firedAt: pendingLine.firedAt,
        state: "queued",
      };
      const { el } = await mount({ lines: [dish, chips], courses });
      expect(el.shadowRoot!.querySelector('[data-cancel-line="1"]')).toBeNull();
      expect(await voidControl(el, 1)).not.toBeNull();
      expect(el.shadowRoot!.querySelector('[data-cancel-line="2"]')).toBeNull();
    });

    it("paints a child extras row as belonging to its dish, never as a dish of its own", async () => {
      const { el } = await mount({ lines: [pendingLine, childLine], courses });
      const fallback = await sentFallbackFor(el);
      const rows = [...fallback.querySelectorAll<HTMLElement>(".sent-fallback-row")];
      expect(rows).toHaveLength(2);
      const dish = getComputedStyle(rows[0]!);
      const child = getComputedStyle(rows[1]!);
      expect(rows[1]!.getBoundingClientRect().left).toBeGreaterThan(
        rows[0]!.getBoundingClientRect().left,
      );
      expect(child.color).not.toBe(dish.color);
      expect(parseFloat(child.fontSize)).toBeLessThan(parseFloat(dish.fontSize));
    });

    it("fires a held dish through Sent More, with no direct Send anywhere on the screen", async () => {
      const { el } = await mount({ lines: [heldLine], courses });
      expect(el.shadowRoot!.querySelector('[data-send-line="3"]')).toBeNull();
      expect(await recallControl(el, 3)).toBeNull();
      expect(el.shadowRoot!.querySelector('[data-cancel-line="3"]')).toBeNull();
      cleanupWidgets();

      const grouped = { ...heldLine, groupId: "g-held" };
      const native = await mount({
        orderId: "wo-4",
        lines: [grouped],
        courses,
        groups: [orderGroup("g-held", "held")],
        currentOrders: current({
          groups: [
            currentGroup("g-held", 1, "held", [
              currentRow(grouped.id, "Café", grouped.quantity, {
                lineNo: 3,
                courseId: "postres",
                firedAt: null,
                released: false,
                netAmount: "1.50",
                kitchen: {
                  stationId: null,
                  movable: false,
                  state: "queued",
                  firedAt: null,
                },
              }),
            ]),
          ],
          ungrouped: [],
          reminder: null,
        }),
      });
      let captured: CustomEvent | undefined;
      const legacy: CustomEvent[] = [];
      native.el.addEventListener("fire-held-line", (e) => (captured = e as CustomEvent));
      native.el.addEventListener("send-lines", (e) => legacy.push(e as CustomEvent));
      await openSentDish(native.el, grouped.id, "held");
      await userEvent.click(sentIn(native.el, "[data-sent-line-fire]")!);
      expect(captured).toBeInstanceOf(CustomEvent);
      expect(captured!.composed).toBe(true);
      expect(captured!.bubbles).toBe(true);
      expect(captured!.detail).toEqual({ lineId: "line-3" });
      expect(legacy).toEqual([]);
    });

    it("renders NO Send on a PARENT line with no ticket item (firedAt null, state null)", async () => {
      const ticketlessParent: TabLine = { ...heldLine, lineNo: 4, state: null };
      const { el } = await mount({ lines: [ticketlessParent], courses });
      expect(el.shadowRoot!.querySelector('[data-send-line="4"]')).toBeNull();
      expect(await recallControl(el, 4)).toBeNull();
      expect(el.shadowRoot!.querySelector('[data-cancel-line="4"]')).toBeNull();
    });

    it("offers no Send on a line in a HELD group, which is released by firing its group", async () => {
      const inHeldGroup: TabLine = { ...heldLine, groupId: "g-held" };
      const { el } = await mount({
        orderId: "wo-4",
        lines: [inHeldGroup],
        currentOrders: current({
          groups: [
            currentGroup("g-held", 1, "held", [
              currentRow(inHeldGroup.id, "Café", inHeldGroup.quantity, {
                lineNo: inHeldGroup.lineNo,
                courseId: inHeldGroup.courseId,
                unitPrecision: inHeldGroup.unitPrecision ?? null,
                netAmount: grossOf(inHeldGroup.unitPriceGross, inHeldGroup.quantity),
                firedAt: null,
                released: false,
                kitchen: {
                  stationId: null,
                  movable: false,
                  state: "queued",
                  firedAt: null,
                },
              }),
            ]),
          ],
          ungrouped: [],
          reminder: null,
        }),
        groups: [orderGroup("g-held", "held")],
        courses,
      });
      const panel = await sentPanelFor(el);
      await openPartyMenu(el);
      expect(el.shadowRoot!.querySelector('[data-send-line="3"]')).toBeNull();
      expect(panel.shadowRoot!.querySelector('[data-group-fire="g-held"]')).not.toBeNull();
      expect(el.shadowRoot!.querySelector('[data-group-fire="g-held"]')).toBeNull();
    });

    it("offers Cancel rather than Recall in Sent for a started line", async () => {
      const { el } = await mount({ lines: [preparingLine], courses });
      const cancel = await voidControl(el, 1);
      expect(cancel).not.toBeNull();
      expect(el.shadowRoot!.querySelector('[data-send-line="1"]')).toBeNull();
      expect(await recallControl(el, 1)).toBeNull();
    });

    it("offers Cancel rather than Recall in Sent for a ready line", async () => {
      const { el } = await mount({ lines: [readyLine], courses });
      expect(await voidControl(el, 1)).not.toBeNull();
      expect(await recallControl(el, 1)).toBeNull();
    });
  });

  describe("changing a sent line, and cancelling part of one", () => {
    const sent = "2026-08-20T09:59:00.000Z";
    // Three different texts for the three names, so a surface reading the wrong one fails.
    const burger: TillProduct = {
      ...coffee,
      id: "burger",
      menuItemId: "menu-item-burger",
      name: "Burger",
      customerName: { es: "Hamburguesa de la casa" },
      kitchenName: "BRG",
      unitPrice: "9.50",
      courseId: null,
    };
    const cookedList: OfferedModifier = {
      kind: "options",
      id: "list-cooked",
      name: "Punto",
      customerName: { es: "Punto carta" },
      kitchenName: "Punto KDS",
      defaultLabelId: "label-medium",
      labels: [
        {
          id: "label-rare",
          name: "Poco hecha",
          customerName: { es: "Poco hecha carta" },
          kitchenName: "Poco hecha KDS",
          available: true,
        },
        {
          id: "label-medium",
          name: "Al punto",
          customerName: { es: "Al punto carta" },
          kitchenName: "Al punto KDS",
          available: true,
        },
      ],
    };
    const extraItem = (productId: string, name: string, preselected: boolean) => ({
      presentation: {
        name: name,
        customerName: { es: `${name} carta` },
        kitchenName: `${name} KDS`,
        variantName: null,
        variantCustomerName: null,
        variantKitchenName: null,
      },
      portion: "1",
      unit: {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        name: { en: "Each", es: "Unidad", ca: "Unitat", eu: "Unitatea", gl: "Unidade" },
        hardwareUnit: null,
        id: "00000000-0000-0000-0000-000000000001",
        abbreviation: { en: "ea", es: "ud", ca: "u", eu: "u", gl: "u" },
        precision: 0,
      },
      productId,
      name,
      customerName: { es: `${name} carta` },
      kitchenName: `${name} KDS`,
      price: "1.00",
      maxQuantity: 3,
      preselected,
      addAllergens: null,
      suitableFor: [],
    });
    const extrasList: OfferedModifier = {
      kind: "extras",
      id: "list-extras",
      name: "Extras",
      customerName: { es: "Extras carta" },
      kitchenName: "Extras KDS",
      minPicks: 0,
      maxPicks: null,
      // Bacon is preselected by the offer: a Change reopens the line's own answers and must not add it.
      items: [extraItem("p-cheese", "Queso", false), extraItem("p-bacon", "Bacon", true)],
    };
    const burgerLine: TabLine = {
      customerName: "Customer name",
      changesAfterSending: "held-or-waiting",
      stationId: null,
      movable: false,
      id: "line-5",
      groupId: null,
      lineNo: 5,
      name: "Burger",
      productId: "burger",
      quantity: "1.000",
      unitPrecision: 0,
      unitPriceGross: "9.50",
      servedAt: null,
      courseId: null,
      sentAt: sent,
      firedAt: sent,
      state: "queued",
      note: null,
      listId: null,
      menuItemId: "menu-item-burger",
      parentProductId: null,
    };
    const freshLine: TabLine = { ...burgerLine, lineNo: 6, firedAt: null };
    const noRouteLine: TabLine = { ...burgerLine, lineNo: 7, firedAt: null, state: null };
    const unreleasedNoRouteLine: TabLine = { ...noRouteLine, lineNo: 8, sentAt: null };
    const preparingBurger: TabLine = { ...burgerLine, lineNo: 9, state: "preparing" };
    const readyBurger: TabLine = { ...burgerLine, lineNo: 10, state: "ready" };
    const cheeseChild: TabLine = {
      ...burgerLine,
      lineNo: 11,
      name: "Queso",
      productId: "p-cheese",
      parentLineNo: 5,
      unitPrecision: null,
      unitPriceGross: "1.00",
      firedAt: null,
      state: null,
      listId: "list-extras",
    };

    const mountLines = (lines: TabLine[], over: Partial<TillTableOrderScreen> = {}) =>
      mount({ products: [...products, burger], lines, ...over });
    const changeDish = (el: TillTableOrderScreen) => sentIn(el, "[data-sent-line-change]");
    const editor = (el: TillTableOrderScreen) =>
      [...el.shadowRoot!.querySelectorAll<TillBasket>("till-basket")]
        .map((basket) =>
          basket.shadowRoot!.querySelector<TillModifierPicker>("till-modifier-picker"),
        )
        .find((picker) => picker !== null) ?? null;
    const noteBox = (picker: TillModifierPicker) =>
      picker
        .shadowRoot!.querySelector('[data-test="line-note"]')!
        .shadowRoot!.querySelector<HTMLInputElement>("textarea, input")!;
    async function typeNote(picker: TillModifierPicker, text: string): Promise<void> {
      await userEvent.fill(noteBox(picker), text);
      await picker.updateComplete;
    }
    const savedBefore = new WeakMap<TillTableOrderScreen, ReturnType<typeof toDraftLineInput>>();
    const frozenPrices = new WeakMap<TillTableOrderScreen, string>();
    async function openChange(el: TillTableOrderScreen, lineNo: number) {
      const line = el.lines.find((row) => row.lineNo === lineNo)!;
      const parent = el.products.find(
        (product) => product.id === (line.parentProductId ?? line.productId),
      )!;
      const variant = parent.variants?.find((candidate) => candidate.id === line.productId);
      const product = {
        ...parent,
        // The line's staff name already names its variant, as `lateExtrasDish` builds it.
        ...(variant === undefined ? {} : { variantId: variant.id }),
        name: line.name!,
        unitPrice: line.unitPriceGross,
        variants: [],
      };
      const offered = product.offeredModifiers ?? [];
      const children = el.lines.filter((row) => row.parentLineNo === lineNo);
      const selected = children.map((child) => ({
        productId: child.productId ?? "removed-product",
        listId: child.listId ?? "removed-list",
        name: child.name ?? "Extra",
        price: child.unitPriceGross,
        quantity: Number(
          divideDecimal(
            decimal(child.quantity),
            multiplyDecimal(decimal(line.quantity), decimal(child.priceQuantity ?? "1")),
            0,
          ),
        ),
      }));
      const draft: OrderLine = {
        product,
        draftLineId: "fresh-" + lineNo,
        quantity: String(Number(line.quantity)),
        place: { kind: "fire" },
        ...(line.note === null ? {} : { note: line.note }),
        options: deriveOptionSelections(offered, line.optionSnapshots).options,
        optionSnapshots: line.optionSnapshots ?? [],
        extras: selected,
      };
      el.draftStore!.loadFrom("fresh", [draft]);
      frozenPrices.set(el, product.unitPrice);
      savedBefore.set(el, structuredClone(toDraftLineInput(draft)));
      await el.updateComplete;
      const picker = await openDraftLine(el, 0);
      await picker.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<boolean> }>(
        '[data-test="line-note"]',
      )?.updateComplete;
      return picker;
    }
    const saved = (el: TillTableOrderScreen) => {
      const line = el.draftStore!.lines[0]!;
      expect(line.draftLineId).toBe(savedBefore.get(el)!.id);
      expect(line.product.unitPrice).toBe(frozenPrices.get(el));
      return toDraftLineInput(line);
    };
    const savedChanges = (el: TillTableOrderScreen) => {
      const wire = saved(el),
        before = savedBefore.get(el)!;
      return {
        note: wire.note,
        ...(JSON.stringify(wire.options) === JSON.stringify(before.options)
          ? {}
          : { options: wire.options }),
        ...(JSON.stringify(wire.extras) === JSON.stringify(before.extras)
          ? {}
          : { extras: wire.extras }),
      };
    };
    function captureChange(el: TillTableOrderScreen): { event?: CustomEvent } {
      const seen: { event?: CustomEvent } = {};
      el.addEventListener("change-line", (e) => (seen.event = e as CustomEvent));
      return seen;
    }

    it("offers Cancel in Sent beside Change dish", async () => {
      const { el } = await mountLines([burgerLine]);
      expect(await recallControl(el, 5)).toBeNull();
      expect(sentIn(el, "[data-sent-line-void]")).not.toBeNull();
      expect(changeDish(el)).not.toBeNull();
    });

    it("offers Change dish on held-again and no-route sent rows, whether or not released", async () => {
      const { el } = await mountLines([freshLine, noRouteLine, unreleasedNoRouteLine]);
      for (const lineNo of [6, 7, 8]) {
        await recallControl(el, lineNo);
        expect(changeDish(el), `line ${lineNo}`).not.toBeNull();
      }
    });

    it("offers Cancel in Sent on a held-again line", async () => {
      const { el } = await mountLines([freshLine]);
      expect(await voidControl(el, 6)).not.toBeNull();
    });

    it("closes the fresh line editor when the app switches the bill and its New order", async () => {
      const { el } = await mountLines([burgerLine], { orderId: "wo-7" });
      await openChange(el, 5);
      el.orderId = "wo-9";
      el.draftStore = new DraftStore();
      await el.updateComplete;
      expect(editor(el)).toBeNull();
    });

    it("offers Cancel and Change dish but no Recall on a line the kitchen has started", async () => {
      const { el } = await mountLines([preparingBurger, readyBurger]);
      for (const lineNo of [9, 10]) {
        expect(await voidControl(el, lineNo)).not.toBeNull();
        expect(changeDish(el), `line ${lineNo}`).not.toBeNull();
        expect(await recallControl(el, lineNo)).toBeNull();
      }
    });

    it("offers no Change dish on a line whose product the till does not have", async () => {
      const gone: TabLine = { ...burgerLine, productId: "gone", menuItemId: "menu-item-gone" };
      const unnamed: TabLine = { ...burgerLine, lineNo: 6, productId: null, menuItemId: null };
      const { el } = await mountLines([gone, unnamed]);
      expect(await recallControl(el, 5)).toBeNull();
      expect(changeDish(el)).toBeNull();
      await recallControl(el, 6);
      expect(changeDish(el), "line 6").toBeNull();
    });

    it("at a Not allowed station, Sent offers Cancel and neither Change nor Recall", async () => {
      const { el } = await mountLines(
        [burgerLine, freshLine, noRouteLine, preparingBurger].map((line) => ({
          ...line,
          changesAfterSending: "never" as const,
        })),
      );
      for (const lineNo of [5, 6, 9]) {
        expect(await recallControl(el, lineNo)).toBeNull();
        expect(changeDish(el), `line ${lineNo}`).toBeNull();
        expect(sentIn(el, "[data-sent-line-void]")).not.toBeNull();
      }
      await recallControl(el, 7);
      expect(changeDish(el), "line 7").toBeNull();
    });

    it("opens the note editor on a dish with no choices; saving updates the fresh New order", async () => {
      const { el } = await mountLines([burgerLine], { revision: 7 });
      const picker = await openChange(el, 5);
      expect(picker.shadowRoot!.querySelector("wt-top-bar")!.heading).toBe("Burger");
      expect(noteBox(picker).value).toBe("");
      const seen = captureChange(el);

      await typeNote(picker, "no onions");
      picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
      await el.updateComplete;

      expect(saved(el)).toEqual({
        id: "fresh-5",
        menuItemId: "menu-item-burger",
        variantId: null,
        menuVersionId: null,
        options: [],
        extras: [],
        noMerge: false,
        quantity: "1",
        note: "no onions",
        courseId: null,
        slot: 0,
        joinGroupId: null,
        afterGroupId: null,
      });
      expect(seen.event).toBeUndefined();
      await vi.waitFor(() => expect(editor(el)).toBeNull());
    });

    for (const locale of ["en", "es"] as const)
      for (const theme of ["light", "dark"] as const)
        it.each([360, 390, 1280])(
          `confirms the fresh New order edit without a direct sent-line command (${locale}, ${theme}, %s px)`,
          async (width) => {
            const previousLocale = currentLocale();
            const previousSize = { width: window.innerWidth, height: window.innerHeight };
            setLocale(locale);
            try {
              await page.viewport(width, 900);
              const opened = {
                billId: "wo-4",
                editorVersion: 7,
                draftId: null,
                draftRevision: null,
              };
              const { el } = await mountLines([burgerLine], { revision: 7, billEdit: opened });
              el.parentElement!.setAttribute("data-theme", theme);
              const picker = await openChange(el, 5);
              await userEvent.fill(
                page.elementLocator(noteBox(picker)),
                locale === "en" ? "no onions" : "sin cebolla",
              );
              const seen = captureChange(el);
              await expectNoA11yViolations(picker);
              const bounds = noteBox(picker).getBoundingClientRect();
              expect(bounds.left).toBeGreaterThanOrEqual(0);
              expect(bounds.right).toBeLessThanOrEqual(width);
              await page.screenshot({
                path: `__screenshots__/a773-line-edit/${locale}-${theme}-${width}.png`,
              });
              await userEvent.click(
                page.elementLocator(picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!),
              );
              await el.updateComplete;
              expect(el.billEdit).toEqual(opened);
              expect(seen.event).toBeUndefined();
              expect(saved(el).id).toBe("fresh-5");
              expect(saved(el).note).toBe(locale === "en" ? "no onions" : "sin cebolla");
            } finally {
              cleanupWidgets();
              setLocale(previousLocale);
              await page.viewport(previousSize.width, previousSize.height);
            }
          },
        );

    it("edits the fresh saved row through a passive metadata refresh without a direct command", async () => {
      const opened = { billId: "wo-4", editorVersion: 7, draftId: null, draftRevision: null };
      const { el } = await mountLines([burgerLine], { revision: 7 });
      Object.assign(el, { billEdit: opened });
      await el.updateComplete;
      const picker = await openChange(el, 5);
      Object.assign(el, { billEdit: { ...opened, editorVersion: 9 } });
      await el.updateComplete;
      const seen = captureChange(el);
      await typeNote(picker, "no onions");
      picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
      expect(seen.event).toBeUndefined();
      expect(savedChanges(el)).toEqual({ note: "no onions" });
      expect(saved(el).id).toBe("fresh-5");
      expect(el.billEdit).toEqual({ ...opened, editorVersion: 9 });
    });

    it("keeps a fresh edit attached to its saved row through a bill revision refresh", async () => {
      const { el } = await mountLines([burgerLine], { revision: 7 });
      const picker = await openChange(el, 5);
      el.revision = 8;
      await el.updateComplete;
      const seen = captureChange(el);
      await typeNote(picker, "no onions");
      picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
      expect(seen.event).toBeUndefined();
      expect(savedChanges(el)).toEqual({ note: "no onions" });
      expect(saved(el).id).toBe("fresh-5");
      expect(el.revision).toBe(8);
    });

    it("prefills the line's note, answer and extras; saving a note-only change preserves the recorded extras and answers", async () => {
      const dish: TillProduct = { ...burger, offeredModifiers: [cookedList, extrasList] };
      const line: TabLine = {
        ...burgerLine,
        quantity: "2.000",
        note: "sin sal",
        optionSnapshots: [
          {
            listId: cookedList.id,
            listName: { es: "Punto" },
            listCustomerName: { es: "Punto carta" },
            listKitchenName: "Punto KDS",
            labelName: { es: "Poco hecha" },
            labelCustomerName: { es: "Poco hecha carta" },
            labelKitchenName: "Poco hecha KDS",
          },
        ],
      };
      // Two cheeses per burger on a line of two burgers.
      const child: TabLine = { ...cheeseChild, quantity: "4.000" };
      const { el } = await mount({ products: [dish], lines: [line, child], revision: 3 });
      const picker = await openChange(el, 5);

      expect(noteBox(picker).value).toBe("sin sal");
      expect(
        choiceSelected(picker.shadowRoot!.querySelector("#label-list-cooked-label-rare")!),
      ).toBe(true);
      const count = (productId: string) =>
        String(extraCount(picker, `pick-list-extras-${productId}`));
      expect(count("p-cheese")).toBe("2");
      expect(count("p-bacon")).toBe("0");

      const seen = captureChange(el);
      await typeNote(picker, "sin cebolla");
      picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
      expect(seen.event).toBeUndefined();
      expect(savedChanges(el)).toEqual({ note: "sin cebolla" });
      expect(saved(el)).toMatchObject({
        id: "fresh-5",
        menuItemId: "menu-item-burger",
        quantity: "2",
      });
      expect(el.draftStore!.lines[0]!.optionSnapshots).toEqual(line.optionSnapshots);
      expect(el.lines).toEqual([line, child]);
    });

    it("reopens a 0.150 kg child as three 0.050 kg picks per dish", async () => {
      const weighted: OfferedModifier = {
        ...extrasList,
        items: [{ ...extraItem("p-cheese", "Jamón", false), portion: "0.050", price: "0.01" }],
      };
      const dish: TillProduct = { ...burger, offeredModifiers: [weighted] };
      const child: TabLine = {
        ...cheeseChild,
        name: "Jamón",
        quantity: "0.300",
        priceQuantity: "0.050",
        unitPriceGross: "0.01",
      };
      const { el } = await mount({
        products: [dish],
        lines: [{ ...burgerLine, quantity: "2.000" }, child],
        revision: 3,
      });
      const picker = await openChange(el, 5);
      expect(extraCount(picker, "pick-list-extras-p-cheese")).toBe(3);
      const seen = captureChange(el);
      await typeNote(picker, "sin sal");
      picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
      expect(seen.event).toBeUndefined();
      expect(picker.initialSelections?.extras?.[0]?.quantity).toBe(3);
      expect(savedChanges(el)).toEqual({ note: "sin sal" });
      expect(el.lines.filter((line) => line.parentLineNo === 5)).toEqual([child]);
    });

    describe("a line holding an answer to a list the dish no longer offers", () => {
      const snapshot = (listId: string, list: string, label: string) => ({
        listId,
        listName: { es: list },
        listCustomerName: { es: `${list} carta` },
        listKitchenName: `${list} KDS`,
        labelName: { es: label },
        labelCustomerName: { es: `${label} carta` },
        labelKitchenName: `${label} KDS`,
      });
      const line: TabLine = {
        ...burgerLine,
        optionSnapshots: [
          snapshot(cookedList.id, "Punto", "Poco hecha"),
          snapshot("list-bread", "Pan", "Sin gluten"),
        ],
      };
      const mountWithdrawn = () =>
        mount({ products: [{ ...burger, offeredModifiers: [cookedList] }], lines: [line] });
      const pickLabel = async (picker: TillModifierPicker, labelId: string) => {
        picker
          .shadowRoot!.querySelector<HTMLInputElement>(`#label-list-cooked-${labelId}`)!
          .click();
        await picker.updateComplete;
      };

      it("a note-only change leaves the line's answers out, so the server keeps both", async () => {
        const { el } = await mountWithdrawn();
        const picker = await openChange(el, 5);
        await typeNote(picker, "sin sal");
        const seen = captureChange(el);
        picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
        expect(seen.event).toBeUndefined();
        expect(savedChanges(el)).toEqual({ note: "sin sal" });
      });

      it("an answer changed and changed back is compared by value: Save is disabled and sends nothing", async () => {
        const { el } = await mountWithdrawn();
        const picker = await openChange(el, 5);
        const before = saved(el);
        await pickLabel(picker, "label-medium");
        await pickLabel(picker, "label-rare");
        const save =
          picker.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(".confirm")!;
        await save.updateComplete;
        expect(save.disabled).toBe(true);
        expect(save.shadowRoot!.querySelector("button")!.disabled).toBe(true);
        const seen = captureChange(el);
        save.click();
        await el.updateComplete;
        expect(seen.event).toBeUndefined();
        expect(saved(el)).toEqual(before);
      });

      /** The server refuses an answer naming a list the dish no longer offers (`options.invalid`), so
       * a deliberate change of answers replaces the set with the offered lists' answers alone. */
      it("a changed answer sends the offered lists' answers, which replace the set", async () => {
        const { el } = await mountWithdrawn();
        const picker = await openChange(el, 5);
        await pickLabel(picker, "label-medium");
        const seen = captureChange(el);
        picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
        expect(seen.event).toBeUndefined();
        expect(savedChanges(el)).toEqual({
          note: null,
          options: [{ listId: "list-cooked", labelId: "label-medium" }],
        });
      });
    });

    it("keeps Save shut on a pick no offered list still carries, rather than dropping it", async () => {
      const dish: TillProduct = { ...burger, offeredModifiers: [extrasList] };
      const withdrawn: TabLine = { ...cheeseChild, listId: "list-withdrawn" };
      const { el } = await mount({ products: [dish], lines: [burgerLine, withdrawn] });
      const picker = await openChange(el, 5);
      expect(picker.shadowRoot!.querySelector(".refusal")!.textContent).toContain("Queso");
      expect(
        picker.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(".confirm")!.disabled,
      ).toBe(true);
    });

    it("leaves a line's extras alone when the dish offers no extras list", async () => {
      const dish: TillProduct = { ...burger, offeredModifiers: [cookedList] };
      const { el } = await mount({
        products: [dish],
        lines: [{ ...burgerLine, optionSnapshots: [] }, cheeseChild],
        revision: 1,
      });
      await recallControl(el, 5);
      const picker = el.shadowRoot!.querySelector<TillModifierPicker>("[data-sent-change-fields]")!;
      await picker.updateComplete;
      picker
        .shadowRoot!.querySelector<HTMLInputElement>("#label-list-cooked-label-medium")!
        .click();
      await picker.updateComplete;
      const changed = captureChange(el);
      await el.updateComplete;
      el.shadowRoot!.querySelector<HTMLElement>("[data-sent-change]")!.click();
      expect(changed.event?.detail.patch).toEqual({
        note: null,
        portionLineNos: [],
        options: [{ listId: "list-cooked", labelId: "label-medium" }],
        kitchenAgreed: true,
      });
      expect(el.lines[1]).toEqual(cheeseChild);
    });

    it("keeps recorded extras on a weighed dish without inferring a replacement selection", async () => {
      const dish: TillProduct = {
        ...burger,
        offeredModifiers: [cookedList, extrasList],
        unit: {
          staffName: "Staff unit",
          staffAbbreviation: "su",
          id: "unit-l",
          name: { en: "litre" },
          abbreviation: { en: "l" },
          precision: 3,
          hardwareUnit: null,
        },
      };
      const { el } = await mount({
        products: [dish],
        lines: [{ ...burgerLine, optionSnapshots: [] }],
        revision: 1,
      });
      const picker = await openChange(el, 5);
      picker
        .shadowRoot!.querySelector<HTMLInputElement>("#label-list-cooked-label-medium")!
        .click();
      await picker.updateComplete;
      picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
      expect(savedChanges(el)).toEqual({
        note: null,
        options: [{ listId: "list-cooked", labelId: "label-medium" }],
      });
    });

    it("sends an empty extras set when every pick is taken off, so the server removes them", async () => {
      const dish: TillProduct = { ...burger, offeredModifiers: [extrasList] };
      const { el } = await mount({ products: [dish], lines: [burgerLine, cheeseChild] });
      const picker = await openChange(el, 5);
      extraStepButton(picker, "pick-list-extras-p-cheese", -1).click();
      await picker.updateComplete;
      picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
      expect(savedChanges(el)).toEqual({ note: null, extras: [] });
      expect(el.lines.filter((line) => line.parentLineNo === 5)).toEqual([cheeseChild]);
    });

    it("treats a pick recorded with no list as no longer offered", async () => {
      const dish: TillProduct = { ...burger, offeredModifiers: [extrasList] };
      const { el } = await mount({
        products: [dish],
        lines: [burgerLine, { ...cheeseChild, listId: null }],
      });
      const picker = await openChange(el, 5);
      expect(
        picker.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(".confirm")!.disabled,
      ).toBe(true);
    });

    it("sends a cleared note as null, which removes it", async () => {
      const { el } = await mountLines([{ ...burgerLine, note: "sin sal" }], { revision: 2 });
      const picker = await openChange(el, 5);
      const seen = captureChange(el);
      await typeNote(picker, "");
      picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
      expect(savedChanges(el)).toEqual({ note: null });
      expect(seen.event).toBeUndefined();
    });

    it("opens a variant line on its parent product, titled with the line's own name", async () => {
      const withVariants: TillProduct = {
        ...burger,
        variants: [
          {
            id: "burger-large",
            name: "Grande",
            customerName: { es: "Grande carta" },
            kitchenName: "GR",
            category: null,
            allergens: null,
            unitPrice: "11.00",
            available: true,
          },
        ],
      };
      const variantLine: TabLine = {
        ...burgerLine,
        name: "Grande",
        productId: "burger-large",
        parentProductId: "burger",
        menuItemId: null,
        unitPriceGross: "11.00",
      };
      const { el } = await mount({ products: [withVariants], lines: [variantLine], revision: 1 });
      const picker = await openChange(el, 5);
      expect(picker.shadowRoot!.querySelector("wt-top-bar")!.heading).toBe("Grande");
      // A change cannot move a line to another variant, so no variant has to be chosen to save.
      expect(picker.shadowRoot!.querySelector('[id^="variant-"]')).toBeNull();
      const seen = captureChange(el);
      await typeNote(picker, "sin pepinillo");
      picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
      expect(savedChanges(el)).toEqual({ note: "sin pepinillo" });
      expect(el.draftStore!.lines[0]!.product.name).toBe("Grande");
      expect(el.draftStore!.lines[0]!.product.variantId).toBe("burger-large");
      expect(el.draftStore!.lines[0]!.product.id).toBe("burger");
      expect(el.draftStore!.lines[0]!.product.unitPrice).toBe("11.00");
      expect(seen.event).toBeUndefined();
    });

    it("closing the editor changes nothing", async () => {
      const { el } = await mountLines([burgerLine]);
      const picker = await openChange(el, 5);
      const before = saved(el);
      const seen = captureChange(el);
      await typeNote(picker, "unconfirmed note");
      pickerCancel(picker).click();
      await el.updateComplete;
      expect(seen.event).toBeUndefined();
      await vi.waitFor(() => expect(editor(el)).toBeNull());
      expect(saved(el)).toEqual(before);
    });

    it("shows a line's note on the tab line, beside its locked price", async () => {
      const { el } = await mountLines([{ ...burgerLine, note: "no onions" }]);
      const row = (await sentFallbackFor(el)).querySelector(".sent-fallback-row")!;
      expect(row.querySelector(".line-note")!.textContent).toContain("no onions");
      expect(row.querySelector(".line-total")!.textContent).toBe(
        formatMoney("9.50", currentLocale()),
      );
    });
  });

  describe("direct Send stays with the bill and store on screen", () => {
    async function ringCoffee(el: TillTableOrderScreen): Promise<void> {
      grid(el).store.addProduct(coffee, "1");
      await el.updateComplete;
    }
    async function assertOwnSend(el: TillTableOrderScreen, own: WorkingOrderStore): Promise<void> {
      const sent = (await submitDraft(el, "send-all"))!;
      expect(sent.detail.store).toBe(own);
      expect(sent.detail.sent).toEqual([...own.lines]);
      expect(sent.detail.lines).toEqual([{ menuItemId: "menu-item-cafe", quantity: "1" }]);
      expect(sent.detail.groups).toEqual([{ release: "hold", lineIndexes: [0] }]);
      expect(sent.detail).not.toHaveProperty("billId");
      expect(el.shadowRoot!.querySelector("[data-send-to]")).toBeNull();
    }

    it("uses the current bill's store among open, presented, paid and merged siblings", async () => {
      const { el } = await mount({ ...partyBills(), orderId: "wo-4", courses });
      await ringCoffee(el);
      await assertOwnSend(el, grid(el).store);
    });

    it("uses the split bill's own store rather than selecting another bill at Send", async () => {
      const { el } = await mount({ ...partyBills(), orderId: "wo-check", courses });
      await ringCoffee(el);
      const own = grid(el).store;
      await assertOwnSend(el, own);
      expect(el.orderId).toBe("wo-check");
    });

    it("does not move an addition on a split bill to the bill the floor names", async () => {
      const { el } = await mount({ ...partyBills(), orderId: "wo-check", courses });
      await ringCoffee(el);
      el.party = { ...anaParty, openingBillId: "wo-part" };
      await el.updateComplete;
      await assertOwnSend(el, grid(el).store);
      expect(el.orderId).toBe("wo-check");
    });

    it("keeps the same arrangement and store through repeated direct sends", async () => {
      const { el } = await mount({ ...partyBills(), orderId: "wo-check", courses });
      await ringCoffee(el);
      const own = grid(el).store;
      await assertOwnSend(el, own);
      await assertOwnSend(el, own);
      expect(own.lines.map((line) => line.quantity)).toEqual(["1"]);
    });

    it("keeps the current store when only one bill is open", async () => {
      const { el } = await mount({
        party: anaParty,
        bills: [
          tabBill,
          { ...paidBill, billNumber: 2 },
          { ...placedBill, billNumber: 3 },
          { ...mergedPartyBill, billNumber: 4 },
        ],
        orderId: "wo-4",
        courses,
      });
      await ringCoffee(el);
      await assertOwnSend(el, grid(el).store);
    });

    it("does not invent a new bill when the floor names no bill for the party", async () => {
      const { el } = await mount({
        party: { ...anaParty, openingBillId: null },
        bills: [{ ...paidBill, billNumber: 1 }, checkBill],
        orderId: "wo-check",
        courses,
      });
      await ringCoffee(el);
      await assertOwnSend(el, grid(el).store);
      expect(el.orderId).toBe("wo-check");
    });

    it("uses the current store without a party or bill picker", async () => {
      const { el } = await mount({ orderId: "wo-4", courses });
      await ringCoffee(el);
      await assertOwnSend(el, grid(el).store);
    });

    it("refuses even an old Send control after the current bill is presented", async () => {
      const { el } = await mount({ ...partyBills(), orderId: "wo-check", courses });
      await ringCoffee(el);
      const old = draftAction(el, "send-all")!;
      (grid(el).store as DraftStore).billStatus = "placed";
      el.bills = [tabBill, { ...checkBill, status: "placed" }];
      await el.updateComplete;
      const submitted = vi.fn();
      el.addEventListener("submit-draft", submitted);
      old.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
      expect(submitted).not.toHaveBeenCalled();
      expect(grid(el).store.lines.map((line) => line.quantity)).toEqual(["1"]);
      expect(el.orderId).toBe("wo-check");
    });

    it("does not redirect an abandoned current bill into an open sibling", async () => {
      const { el } = await mount({ ...partyBills(), orderId: "wo-check", courses });
      await ringCoffee(el);
      (grid(el).store as DraftStore).billStatus = "abandoned";
      el.bills = [tabBill, { ...checkBill, billNumber: null, status: "abandoned" }];
      await el.updateComplete;
      expect(await submitDraft(el, "send-all")).toBeUndefined();
      expect(grid(el).store.lines.map((line) => line.quantity)).toEqual(["1"]);
      expect(el.orderId).toBe("wo-check");
    });

    it("keeps bill identity when the bill on screen is abandoned beside an open sibling", async () => {
      const thirdBill = bill({ workingOrderId: "wo-third", billNumber: 3 });
      const { el } = await mount({
        party: anaParty,
        bills: [tabBill, checkBill, thirdBill],
        orderId: "wo-check",
        courses,
      });
      await ringCoffee(el);
      const own = grid(el).store;
      (own as DraftStore).billStatus = "abandoned";
      el.bills = [tabBill, { ...checkBill, billNumber: null, status: "abandoned" }, thirdBill];
      await el.updateComplete;
      expect(await submitDraft(el, "send-all")).toBeUndefined();
      expect(grid(el).store).toBe(own);
      expect(el.orderId).toBe("wo-check");
    });

    it("does not follow a change of the bill the floor names away from its current store", async () => {
      const { el } = await mount({ ...partyBills(), orderId: "wo-4", courses });
      await ringCoffee(el);
      const own = grid(el).store;
      el.party = { ...anaParty, openingBillId: "wo-check" };
      el.bills = [tabBill, checkBill, partlyPaidBill];
      await el.updateComplete;
      await assertOwnSend(el, own);
      expect(el.orderId).toBe("wo-4");
    });

    it("sends to the bill the floor names through its own store without a bill override", async () => {
      const { el } = await mount({ ...partyBills(), orderId: "wo-4", courses });
      await ringCoffee(el);
      await assertOwnSend(el, grid(el).store);
      expect(el.orderId).toBe("wo-4");
    });

    it("keeps the bill on screen's store after the floor names another bill", async () => {
      const { el } = await mount({ ...partyBills(), orderId: "wo-4", courses });
      await ringCoffee(el);
      const own = grid(el).store;
      el.party = { ...anaParty, openingBillId: "wo-check" };
      await el.updateComplete;
      await assertOwnSend(el, own);
      expect(el.orderId).toBe("wo-4");
    });

    it("does not switch stores when another device makes the bill the floor names", async () => {
      const { el } = await mount({
        party: { ...anaParty, openingBillId: null },
        bills: [{ ...paidBill, billNumber: 1 }, checkBill],
        orderId: "wo-check",
        courses,
      });
      await ringCoffee(el);
      const own = grid(el).store;
      el.party = { ...anaParty, openingBillId: "wo-4" };
      el.bills = [{ ...paidBill, billNumber: 1 }, checkBill, { ...tabBill, billNumber: 3 }];
      await el.updateComplete;
      await assertOwnSend(el, own);
      expect(el.orderId).toBe("wo-check");
    });
  });

  describe("table actions", () => {
    const tableState = (over: Partial<TableState> = {}): TableState => ({
      id: "t1",
      label: "1",
      zoneId: null,
      state: "free",
      condition: "free",
      hasOpenTab: false,
      pendingDeliveries: 0,
      pendingToServe: 0,
      readyToServe: 0,
      timingBand: "fresh",
      nextReservation: null,
      today: null,
      signals: [],
      party: null,
      shortName: over.label ?? "1",
      ...over,
    });

    it("shows the table's status in its head actions", async () => {
      const p1 = { ...anaParty, id: "p1", tableIds: ["t4"] };
      const tables = [tableState({ id: "t4", state: "open-tab", condition: "held", party: p1 })];
      const { el } = await mount({ tables, party: p1 });
      const actions = el.shadowRoot!.querySelector(".head-actions")!;
      const status = actions.querySelector<
        HTMLElement & { party: TableParty | null; tables: TableState[] }
      >("till-table-status");
      expect(status!.party).toBe(p1);
      expect(status!.tables).toBe(tables);
      expect(el.shadowRoot!.querySelector("[data-order-top-bar] [slot=title]")).not.toBeNull();
    });

    it("on a phone in Spanish, a warning band leaves the head buttons on one line", async () => {
      const locale = currentLocale();
      setLocale("es");
      try {
        const p1 = { ...anaParty, id: "p1", tableIds: ["t4"] };
        const tables = [
          tableState({
            id: "t4",
            state: "open-tab",
            condition: "held",
            party: p1,
            signals: [{ kind: "bill_requested", requestedAt: "2026-10-10T12:00:00Z" }],
          }),
        ];
        await page.viewport(390, 844);
        const { el } = await mount({ tables, party: p1, lines: [pendingLine, servedLine] });
        const band = el.shadowRoot!.querySelector("till-table-warning-band")!;
        await band.updateComplete;
        const bandBox = band
          .shadowRoot!.querySelector("[data-table-warning-band]")!
          .getBoundingClientRect();
        /** The most lines any one run of an element's words is broken over. */
        const linesOf = (each: Element) => {
          const walker = document.createTreeWalker(each, NodeFilter.SHOW_TEXT);
          let most = 0;
          for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
            if (node.textContent!.trim() === "") continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            const tops = [...range.getClientRects()].map((rect) => Math.round(rect.top));
            most = Math.max(most, new Set(tops).size);
          }
          return most;
        };
        const bar = el.shadowRoot!.querySelector("[data-order-top-bar]")!;
        const title = bar.querySelector('[slot="title"]')!;
        const back = bar.shadowRoot!.querySelector('[part="back"] wt-button')!;
        const menu = bar.querySelector('[slot="action"]')!;
        expect(linesOf(title)).toBe(1);
        expect(back.querySelector('wt-icon[name="home"]')).not.toBeNull();
        expect(back.getBoundingClientRect().top).toBeCloseTo(menu.getBoundingClientRect().top, 0);
        expect(bar.getBoundingClientRect().bottom).toBeLessThanOrEqual(bandBox.top);
      } finally {
        setLocale(locale);
        await page.viewport(414, 896);
      }
    });

    async function toMenu(el: TillTableOrderScreen): Promise<void> {
      await openPartyMenu(el);
    }
    const targetHeading = (el: TillTableOrderScreen) =>
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-full-screen-panel"]>(
        "wt-full-screen-panel[data-target-picker]",
      )?.bodyLabel ?? el.shadowRoot!.querySelector("[data-target-picker] h2")!.textContent!.trim();
    const targetSubtitle = (el: TillTableOrderScreen) =>
      el.shadowRoot!.querySelector<HTMLElement & { subtitle: string }>(
        "[data-target-picker] wt-top-bar",
      )!.subtitle;
    const listLine = (el: TillTableOrderScreen) =>
      el.shadowRoot!.querySelector<HTMLElement>("[data-target-picker] .table-action-list-label");
    const click = (el: TillTableOrderScreen, selector: string) =>
      el.shadowRoot!.querySelector<HTMLElement>(selector)!.click();

    async function closePicker(el: TillTableOrderScreen) {
      const panel = el.shadowRoot!.querySelector("wt-dialog[data-action-panel]")!;
      const closed = new Promise((resolve) =>
        panel.addEventListener("wt-close", resolve, { once: true }),
      );
      await userEvent.click(
        page.elementLocator(panel).getByRole("button", { name: t("action.back") }),
      );
      await closed;
      await el.updateComplete;
    }

    /** The ids the open target picker offers, in order. */
    const targetIds = (el: TillTableOrderScreen) =>
      [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-target]")].map(
        (target) => target.dataset.target,
      );

    it("with no party shows Join and Move guests, no Merge bills, Split by item or Transfer items, and a Back control", async () => {
      const { el } = await mount({ lines: [pendingLine], tables: [] });
      await toMenu(el);
      const menu = el.shadowRoot!.querySelector<HTMLElement>("[data-party-menu]")!;
      for (const verb of ["move", "join"]) {
        expect(menu.querySelector(`[data-action="${verb}"]`)).not.toBeNull();
      }
      for (const verb of ["merge", "split", "transfer", "move-dishes"]) {
        expect(menu.querySelector(`[data-action="${verb}"]`), verb).toBeNull();
      }
      menu.shadowRoot!.querySelector<HTMLElement>("button")!.click();
      await el.updateComplete;
      expect(menu.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(false);
    });

    /** Ana at Table 4 (and Table 5 with `atTwo`), and the floor around her. */
    const partyTables = (atTwo = false) => {
      const ana: TableParty = {
        ...anaParty,
        tableIds: atTwo ? ["t4", "t5"] : ["t4"],
      };
      const luis: TableParty = {
        ...anaParty,
        kitchenNote: { scope: { partyId: "v7" }, note: null, revision: 0, ownerRevision: 9 },
        id: "v7",
        revision: 9,
        name: "Luis",
        displayName: "Luis",
        openingBillId: "wo-7",
        tableIds: ["t7"],
      };
      const held = (id: string, label: string, party: TableParty) =>
        tableState({ id, label, state: "open-tab", condition: "held", party });
      return {
        party: ana,
        tables: [
          held("t4", "Table 4", ana),
          ...(atTwo ? [held("t5", "Table 5", ana)] : []),
          held("t7", "Table 7", luis),
          tableState({ id: "t6", label: "Table 6", condition: "needs_clearing" }),
          tableState({ id: "t9", label: "Table 9" }),
        ],
      };
    };
    const target = (el: TillTableOrderScreen, id: string) =>
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(`[data-target="${id}"]`);
    const billChoice = (el: TillTableOrderScreen) =>
      [...el.shadowRoot!.querySelectorAll("*")].find((node) =>
        /^till-.+-dialog$/.test(node.localName),
      ) ?? null;
    function heard(el: TillTableOrderScreen, type: string): unknown[] {
      const details: unknown[] = [];
      el.addEventListener(type, (event) => {
        expect((event as CustomEvent).bubbles && (event as CustomEvent).composed).toBe(true);
        details.push((event as CustomEvent).detail);
      });
      return details;
    }

    describe("A803 no merge question", () => {
      const anyDialog = (el: TillTableOrderScreen) =>
        billChoice(el) ?? el.shadowRoot!.querySelector("wt-dialog[open], dialog[open]");

      it("Move guests onto a seated table dispatches at once, with no bills and no dialog", async () => {
        const { el } = await mount({ lines: [pendingLine], orderId: "wo-4", ...partyTables(true) });
        const moved = heard(el, "move-guests");
        await toMenu(el);
        click(el, '[data-action="move"]');
        await el.updateComplete;
        click(el, '[data-target="t7"]');
        await el.updateComplete;

        expect(moved).toEqual([{ toTableId: "t7", prompt: expect.any(Object) }]);
        expect(anyDialog(el)).toBeNull();
        expect(el.shadowRoot!.querySelector("[data-target-picker]")).toBeNull();
      });

      it("Join a seated table dispatches at once, with no bills and no dialog", async () => {
        const { el } = await mount({ lines: [pendingLine], orderId: "wo-4", ...partyTables() });
        const joined = heard(el, "join-tables");
        await toMenu(el);
        click(el, '[data-action="join"]');
        await el.updateComplete;
        click(el, '[data-target="t7"]');
        await el.updateComplete;

        expect(joined).toEqual([{ tableId: "t7", prompt: expect.any(Object) }]);
        expect(anyDialog(el)).toBeNull();
      });

      it("Move this bill to a seated table, a free one or the counter dispatches at once, with no bills and no dialog", async () => {
        const { el } = await mount({
          lines: [pendingLine],
          orderId: "wo-check",
          ...partyTables(),
          bills: partyBills().bills,
        });
        const moved = heard(el, "move-bill");
        for (const id of ["t7", "t9", "counter"]) {
          await openTableMenu(el);
          await el.updateComplete;
          click(el, '[data-action="move-bill"]');
          await el.updateComplete;
          target(el, id)!.click();
          await el.updateComplete;
          expect(anyDialog(el)).toBeNull();
        }

        expect(moved).toEqual([
          { to: { tableId: "t7", seated: { id: "v7", revision: 9 } }, prompt: expect.any(Object) },
          { to: { tableId: "t9", seated: null }, prompt: expect.any(Object) },
          { to: { counter: true }, prompt: expect.any(Object) },
        ]);
      });
    });

    describe("Move this bill", () => {
      /** Ana's second bill on screen, at Table 4, with the floor around her. */
      const onCheck = () => ({
        lines: [pendingLine],
        orderId: "wo-check",
        ...partyTables(),
        bills: partyBills().bills,
      });
      async function toMoveBill(el: TillTableOrderScreen): Promise<void> {
        await openTableMenu(el);
        click(el, '[data-action="move-bill"]');
        await el.updateComplete;
      }

      it("lists The counter and every other table with its condition, under the bill it moves", async () => {
        const fixture = onCheck();
        const { el } = await mount({
          ...fixture,
          tables: fixture.tables.map((table) => ({
            ...table,
            label: table.label.replace(/^Table /, ""),
          })),
        });
        await toMenu(el);
        expect(
          el
            .shadowRoot!.querySelector('[data-action="move-bill"] wt-menu-row')!
            .getAttribute("label"),
        ).toBe(t("table.action_move_bill"));
        click(el, '[data-action="move-bill"]');
        await el.updateComplete;

        const heading = "Move Bill 2 to";
        expect(targetHeading(el)).toBe(heading);
        expect(el.shadowRoot!.querySelector("[data-target-picker]")?.textContent).toContain(
          heading,
        );
        expect(target(el, "t9")!.shadowRoot!.querySelector("[part=label]")!.textContent).toBe("9");
        expect(targetIds(el)).toEqual(["counter", "t6", "t7", "t9"]);
        expect(
          target(el, "counter")!.shadowRoot!.querySelector("[part=label]")!.textContent,
        ).toContain(t("table.to_counter"));
        expect(target(el, "t9")!.shadowRoot!.querySelector("[part=hint]")!.textContent).toContain(
          t("floor.free"),
        );
        expect(target(el, "t7")!.shadowRoot!.querySelector("[part=hint]")!.textContent).toContain(
          t("table.held_by").replace("{party}", "Luis"),
        );
        expect(target(el, "t6")!.disabled).toBe(true);
        expect(target(el, "t6")!.shadowRoot!.querySelector("[part=hint]")!.textContent).toContain(
          t("floor.needs_clearing"),
        );
        expect(el.shadowRoot!.querySelector("[data-target-reason]")).toBeNull();
        expect(el.shadowRoot!.textContent).not.toContain(codeMessage("table.needs_clearing"));
      });

      it("moves the bill to the counter, or to a free table, at once", async () => {
        const { el } = await mount(onCheck());
        const moved = heard(el, "move-bill");
        await toMoveBill(el);
        target(el, "counter")!.click();
        await el.updateComplete;
        expect(el.shadowRoot!.querySelector("[data-target-picker]")).toBeNull();
        const pickAgain = async (id: string) => {
          await openTableMenu(el);
          click(el, '[data-action="move-bill"]');
          await el.updateComplete;
          target(el, id)!.click();
          await el.updateComplete;
        };
        await pickAgain("t9");
        await pickAgain("t6");
        await el.updateComplete;

        expect(moved).toEqual([
          { to: { counter: true }, prompt: expect.any(Object) },
          { to: { tableId: "t9", seated: null }, prompt: expect.any(Object) },
        ]);
        expect(billChoice(el)).toBeNull();
      });

      it("moves the bill at once to a table another party holds, asking nothing, naming who was seated there", async () => {
        const { el } = await mount(onCheck());
        const moved = heard(el, "move-bill");
        await toMoveBill(el);
        target(el, "t7")!.click();
        await el.updateComplete;

        expect(moved).toEqual([
          {
            to: { tableId: "t7", seated: { id: "v7", revision: 9 } },
            prompt: expect.any(Object),
          },
        ]);
        expect(billChoice(el)).toBeNull();
      });

      it("names a bill called after a slot as typed when asking where it goes", async () => {
        const { el } = await mount({
          ...onCheck(),
          bills: [tabBill, { ...checkBill, billName: "{into}" }, paidBill],
        });
        await toMoveBill(el);

        expect(targetHeading(el)).toBe("Move Bill 2 · {into} to");
      });

      it("sends the party the picker showed, though the floor read since seats another there", async () => {
        const { el } = await mount(onCheck());
        const moved = heard(el, "move-bill");
        let ready: (() => void) | undefined;
        el.addEventListener("table-relocation-open", (event) => {
          event.preventDefault();
          ready = (event as CustomEvent<TableRelocationOpenDetail>).detail.ready;
        });
        await toMoveBill(el);
        target(el, "t7")!.click();
        await el.updateComplete;
        expect(moved).toEqual([]);
        el.tables = el.tables.map((table) =>
          table.id === "t7"
            ? {
                ...table,
                party: {
                  ...table.party!,
                  id: "v8",
                  revision: 2,
                  name: "Pedro",
                  displayName: "Pedro",
                },
              }
            : table,
        );
        await el.updateComplete;
        ready!();
        await el.updateComplete;

        expect(moved).toEqual([
          {
            to: { tableId: "t7", seated: { id: "v7", revision: 9 } },
            prompt: expect.any(Object),
          },
        ]);
      });

      it("sends nothing when the waiter goes back before the move is ready to send", async () => {
        const { el } = await mount(onCheck());
        const moved = heard(el, "move-bill");
        let ready: (() => void) | undefined;
        el.addEventListener("table-relocation-open", (event) => {
          event.preventDefault();
          ready = (event as CustomEvent<TableRelocationOpenDetail>).detail.ready;
        });
        await toMoveBill(el);
        target(el, "t7")!.click();
        await el.updateComplete;
        await closePicker(el);
        ready!();
        await el.updateComplete;

        expect(moved).toEqual([]);
        expect(billChoice(el)).toBeNull();
      });

      it("is offered on a presented or partly paid bill, and not on a paid one", async () => {
        for (const [orderId, offered] of [
          ["wo-placed", true],
          ["wo-part", true],
          ["wo-paid", false],
        ] as const) {
          const { el } = await mount({ ...onCheck(), orderId });
          await toMenu(el);
          expect(el.shadowRoot!.querySelector('[data-action="move-bill"]') !== null).toBe(offered);
          cleanupWidgets();
        }
      });
    });

    it("offers Split the table only when the party holds two or more tables, and Name the party with a party", async () => {
      const alone = await mount({ lines: [pendingLine], orderId: "wo-4", ...partyTables() });
      await toMenu(alone.el);
      expect(
        alone.el
          .shadowRoot!.querySelector('[data-action="move"] wt-menu-row')!
          .getAttribute("label"),
      ).toContain(t("table.action_move_to_table"));
      expect(alone.el.shadowRoot!.querySelector('[data-action="split-table"]')).toBeNull();
      expect(alone.el.shadowRoot!.querySelector('[data-action="name"]')).not.toBeNull();

      alone.host.remove();
      const atTwo = await mount({ lines: [pendingLine], orderId: "wo-4", ...partyTables(true) });
      await toMenu(atTwo.el);
      expect(
        atTwo.el
          .shadowRoot!.querySelector('[data-action="split-table"] wt-menu-row')!
          .getAttribute("label"),
      ).toContain(t("table.action_split_table"));
    });

    it("Move guests lists every other table with its condition, a table needing clearing disabled, showing only its state", async () => {
      const { el } = await mount({ lines: [pendingLine], orderId: "wo-4", ...partyTables() });
      await toMenu(el);
      click(el, '[data-action="move"]');
      await el.updateComplete;

      const line = listLine(el);
      expect(line?.textContent?.trim()).toBe("Move them to");
      expect(getComputedStyle(line!).textTransform).toBe("uppercase");
      expect(targetHeading(el)).toBe("Move them to");
      expect(targetSubtitle(el)).toBe("from Ana (Table 4)");
      expect(targetIds(el)).toEqual(["t6", "t7", "t9"]);
      const freeTile = el.shadowRoot!.querySelector('wt-choice-tile[data-target="t9"]');
      expect(freeTile).not.toBeNull();
      const free = page.elementLocator(freeTile!).getByRole("button", { name: "Table 9 Free" });
      await expect.element(free).toBeVisible();
      expect(free.element().getBoundingClientRect().height).toBe(56);
      await expect
        .element(
          page.elementLocator(target(el, "t7")!).getByRole("button", {
            name: "Table 7 Seated: Luis",
          }),
        )
        .toBeVisible();
      expect(target(el, "t6")!.disabled).toBe(true);
      expect(target(el, "t6")!.shadowRoot!.querySelector("[part=hint]")!.textContent).toContain(
        t("floor.needs_clearing"),
      );
      expect(el.shadowRoot!.querySelector("[data-target-reason]")).toBeNull();
      expect(el.shadowRoot!.textContent).not.toContain(codeMessage("table.needs_clearing"));
      const moved = heard(el, "move-guests");
      target(el, "t6")!.click();
      await el.updateComplete;
      expect(moved).toEqual([]);
      expect(billChoice(el)).toBeNull();
    });

    it("Move guests heads its list with the same small-capitals line in Spanish", async () => {
      const locale = currentLocale();
      setLocale("es");
      try {
        const { el } = await mount({ lines: [pendingLine], orderId: "wo-4", ...partyTables() });
        await toMenu(el);
        click(el, '[data-action="move"]');
        await el.updateComplete;
        const words = es["table.move_guests_to"];
        expect(words).toEqual(expect.any(String));
        expect(words).not.toBe("Move them to");
        expect(listLine(el)?.textContent?.trim()).toBe(words);
        const from = es["table.move_guests_heading"];
        expect(from).toEqual(expect.stringContaining("{party}"));
        expect(from).not.toBe("from {party}");
        expect(targetSubtitle(el)).toBe(from.replace("{party}", "Ana (Table 4)"));
      } finally {
        setLocale(locale);
      }
    });

    it("says only Seated for a seated party with no name of its own", async () => {
      const floor = partyTables();
      const unnamed = floor.tables.map((table) =>
        table.id === "t7"
          ? { ...table, party: { ...table.party!, name: null, displayName: "Table 7" } }
          : table,
      );
      const { el } = await mount({
        lines: [pendingLine],
        orderId: "wo-4",
        ...floor,
        tables: unnamed,
      });
      await toMenu(el);
      click(el, '[data-action="move"]');
      await el.updateComplete;

      expect(target(el, "t7")!.shadowRoot!.querySelector("[part=hint]")!.textContent).toBe(
        t("floor.status_seated"),
      );
    });

    it("names a party's numbered tables by their numbers alone in the Move guests and Join tables headings, after a named party's name", async () => {
      const subtitle = targetSubtitle;
      const numbered = (atTwo: boolean) => {
        const floor = partyTables(atTwo);
        const party = { ...floor.party, name: null, displayName: atTwo ? "4, 5" : "4" };
        const tables = floor.tables.map((table) => {
          const label = table.label.replace("Table ", "");
          return {
            ...table,
            label,
            shortName: label,
            party: table.party?.id === party.id ? party : table.party,
          };
        });
        return { party, tables };
      };
      const one = await mount({ lines: [pendingLine], orderId: "wo-4", ...numbered(false) });
      await toMenu(one.el);
      click(one.el, '[data-action="move"]');
      await one.el.updateComplete;
      expect(subtitle(one.el)).toBe("from 4");
      expect(target(one.el, "t9")!.shadowRoot!.querySelector("[part=label]")!.textContent).toBe(
        "9",
      );

      one.host.remove();
      const two = await mount({ lines: [pendingLine], orderId: "wo-4", ...numbered(true) });
      await toMenu(two.el);
      click(two.el, '[data-action="join"]');
      await two.el.updateComplete;
      expect(targetHeading(two.el)).toBe("Join a table to 4 and 5:");
      expect(subtitle(two.el)).toBe("4 and 5");

      const floor = partyTables(true);
      const party = { ...floor.party, name: null, displayName: "Table 4, 5" };
      const tables = floor.tables.map((table) =>
        table.party?.id === party.id ? { ...table, party } : table,
      );
      two.host.remove();
      const words = await mount({ lines: [pendingLine], orderId: "wo-4", party, tables });
      await toMenu(words.el);
      click(words.el, '[data-action="move"]');
      await words.el.updateComplete;
      expect(subtitle(words.el)).toBe("from Table 4 and Table 5");

      words.host.remove();
      const named = await mount({ lines: [pendingLine], orderId: "wo-4", ...partyTables() });
      await toMenu(named.el);
      click(named.el, '[data-action="move"]');
      await named.el.updateComplete;
      expect(subtitle(named.el)).toBe("from Ana (Table 4)");

      named.host.remove();
      const namedNumbered = numbered(true);
      const ana = { ...namedNumbered.party, name: "Ana", displayName: "Ana" };
      const anaTables = namedNumbered.tables.map((table) =>
        table.party?.id === ana.id ? { ...table, party: ana } : table,
      );
      const anas = await mount({
        lines: [pendingLine],
        orderId: "wo-4",
        party: ana,
        tables: anaTables,
      });
      await toMenu(anas.el);
      click(anas.el, '[data-action="move"]');
      await anas.el.updateComplete;
      expect(subtitle(anas.el)).toBe("from Ana (4 and 5)");
    });

    it("Move guests to a free table dispatches move-guests { toTableId } at once and closes", async () => {
      const { el } = await mount({ lines: [pendingLine], orderId: "wo-4", ...partyTables() });
      const moved = heard(el, "move-guests");
      await toMenu(el);
      click(el, '[data-action="move"]');
      await el.updateComplete;

      click(el, '[data-target="t9"]');
      await el.updateComplete;

      expect(moved).toEqual([{ toTableId: "t9", prompt: expect.any(Object) }]);
      expect(billChoice(el)).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-action-panel]")).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-move-split]")).not.toBeNull();
    });

    it("Move guests to a seated table asks nothing about the bills and sends at once", async () => {
      const { el } = await mount({ lines: [pendingLine], orderId: "wo-4", ...partyTables(true) });
      const moved = heard(el, "move-guests");
      await toMenu(el);
      click(el, '[data-action="move"]');
      await el.updateComplete;

      click(el, '[data-target="t7"]');
      await el.updateComplete;

      expect(moved).toEqual([{ toTableId: "t7", prompt: expect.any(Object) }]);
      expect(billChoice(el)).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-move-split]")).not.toBeNull();
    });

    it("picking a seated table offers no bill choice and closes the table list", async () => {
      const { el } = await mount({ lines: [pendingLine], orderId: "wo-4", ...partyTables() });
      const moved = heard(el, "move-guests");
      await toMenu(el);
      click(el, '[data-action="move"]');
      await el.updateComplete;
      click(el, '[data-target="t7"]');
      await el.updateComplete;

      expect(moved).toEqual([{ toTableId: "t7", prompt: expect.any(Object) }]);
      expect(billChoice(el)).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-target-picker]")).toBeNull();
    });

    it("Join a table to a seated table asks nothing about the bills, and dispatches join-tables", async () => {
      const { el } = await mount({ lines: [pendingLine], orderId: "wo-4", ...partyTables() });
      const joined = heard(el, "join-tables");
      await toMenu(el);
      click(el, '[data-action="join"]');
      await el.updateComplete;
      expect(targetHeading(el)).toBe(t("table.join_heading").replace("{party}", "Ana (Table 4)"));

      const free = el.shadowRoot!.querySelector('wt-choice-tile[data-target="t9"]');
      expect(free).not.toBeNull();
      await userEvent.click(
        page.elementLocator(free!).getByRole("button", { name: "Table 9 Free" }),
      );
      await el.updateComplete;
      click(el, "[data-move-split]");
      await el.updateComplete;
      click(el, '[data-action="join"]');
      await el.updateComplete;
      click(el, '[data-target="t7"]');
      await el.updateComplete;
      expect(billChoice(el)).toBeNull();

      expect(joined).toEqual([
        { tableId: "t9", prompt: expect.any(Object) },
        { tableId: "t7", prompt: expect.any(Object) },
      ]);
    });

    it("Join a table leaves out the party's own tables; Move guests offers them, as these guests, only when the party holds two", async () => {
      const { el } = await mount({ lines: [pendingLine], orderId: "wo-4", ...partyTables(true) });
      await toMenu(el);
      click(el, '[data-action="join"]');
      await el.updateComplete;
      expect(targetIds(el)).toEqual(["t6", "t7", "t9"]);

      await closePicker(el);
      await toMenu(el);
      click(el, '[data-action="move"]');
      await el.updateComplete;
      expect(targetIds(el)).toEqual(["t4", "t5", "t6", "t7", "t9"]);
      expect(target(el, "t5")!.shadowRoot!.querySelector("[part=hint]")!.textContent).toBe(
        t("table.this_party"),
      );
      const moved = heard(el, "move-guests");
      click(el, '[data-target="t5"]');
      await el.updateComplete;
      expect(billChoice(el)).toBeNull();
      expect(moved).toEqual([{ toTableId: "t5", prompt: expect.any(Object) }]);
    });

    it("Join a table offers only tables in the party's service zone; Move guests still offers every zone", async () => {
      const { party, tables } = partyTables();
      const terrace = new Set(["t7", "t9"]);
      const { el } = await mount({
        lines: [pendingLine],
        orderId: "wo-4",
        party,
        tables: tables.map((table) => ({
          ...table,
          zoneId: terrace.has(table.id) ? "zone-terrace" : "zone-dining",
        })),
      });
      await toMenu(el);
      click(el, '[data-action="join"]');
      await el.updateComplete;
      expect(targetIds(el)).toEqual(["t6"]);

      await closePicker(el);
      await toMenu(el);
      click(el, '[data-action="move"]');
      await el.updateComplete;
      expect(targetIds(el)).toEqual(["t6", "t7", "t9"]);
    });

    it("Move guests lists the guests' own room first, then the other rooms in the floor's order", async () => {
      const { party } = partyTables();
      const room = (id: string, displayOrder: number): FloorZone => ({
        id,
        name: id,
        closesAt: null,
        closed: false,
        displayOrder,
        active: true,
        hasPlan: true,
        layoutSetName: null,
        layoutDue: null,
        serviceMode: "table_tab",
      });
      const at = (id: string, label: string, zoneId: string) => tableState({ id, label, zoneId });
      const { el } = await mount({
        lines: [pendingLine],
        orderId: "wo-4",
        party,
        zones: [room("zone-terrace", 0), room("zone-dining", 1), room("zone-bar", 2)],
        tables: [
          { ...at("t4", "Dining 1", "zone-dining"), condition: "held", party },
          at("b1", "Bar 1", "zone-bar"),
          at("d10", "Dining 10", "zone-dining"),
          at("d2", "Dining 2", "zone-dining"),
          at("r1", "Terrace 1", "zone-terrace"),
        ],
      });
      await toMenu(el);
      click(el, '[data-action="move"]');
      await el.updateComplete;
      expect(targetIds(el)).toEqual(["d2", "d10", "r1", "b1"]);
    });

    describe("an area that does not seat guests", () => {
      const zone = (id: string, serviceMode: FloorZone["serviceMode"]): FloorZone => ({
        id,
        name: id,
        closesAt: null,
        closed: false,
        displayOrder: 0,
        active: true,
        hasPlan: true,
        layoutSetName: null,
        layoutDue: null,
        serviceMode,
      });
      /** Ana at Table 4 in the dining room; Luis holds Table 7 at the bar, where Table 8 is free. */
      const floor = (barMode: FloorZone["serviceMode"] = "prepay") => {
        const { party, tables } = partyTables();
        const bar = new Set(["t7", "t8"]);
        return {
          lines: [pendingLine],
          orderId: "wo-check",
          party,
          bills: partyBills().bills,
          zones: [zone("zone-dining", "table_tab"), zone("zone-bar", barMode)],
          tables: [...tables, tableState({ id: "t8", label: "Table 8" })].map((table) => ({
            ...table,
            zoneId: bar.has(table.id) ? "zone-bar" : "zone-dining",
          })),
        };
      };

      it.each(["move", "move-bill"] as const)(
        "%s includes closed destination areas alongside unread and source areas",
        async (action) => {
          const setUp = floor("table_tab");
          const { el } = await mount({
            ...setUp,
            zones: setUp.zones.map((zone) => ({ ...zone, closed: true })),
            tables: [...setUp.tables, tableState({ id: "unknown", label: "10", zoneId: null })],
          });
          await toMenu(el);
          click(el, `[data-action="${action}"]`);
          await el.updateComplete;
          expect(targetIds(el)).toEqual(
            action === "move"
              ? ["t6", "t9", "t7", "t8", "unknown"]
              : ["counter", "t6", "t9", "t7", "t8", "unknown"],
          );

          el.zones = setUp.zones;
          await el.updateComplete;
          expect(targetIds(el)).toContain("t7");
          expect(targetIds(el)).toContain("t8");
          el.zones = setUp.zones.map((zone) => ({ ...zone, closed: true }));
          await el.updateComplete;
          const target = el.shadowRoot!.querySelector<HTMLElement & { hint?: string }>(
            '[data-target="t8"]',
          )!;
          expect(target.hint ?? target.textContent).toContain(t("floor.closed"));
          el.bills = [];
          await el.updateComplete;
          expect(targetIds(el)).toEqual(
            action === "move"
              ? ["t6", "t9", "t7", "t8", "unknown"]
              : ["counter", "t6", "t9", "t7", "t8", "unknown"],
          );
        },
      );

      it("keeps joining in closed areas available, including when the source table is unread", async () => {
        const setUp = floor("table_tab");
        const { el } = await mount({
          ...setUp,
          zones: setUp.zones.map((zone) => ({ ...zone, closed: true })),
        });
        await toMenu(el);
        click(el, '[data-action="join"]');
        await el.updateComplete;
        expect(targetIds(el)).toEqual(["t6", "t9"]);
        el.tables = setUp.tables.filter((table) => table.id !== "t4");
        await el.updateComplete;
        expect(targetIds(el)).toEqual(["t6", "t9", "t7", "t8"]);
      });

      it("keeps moving a presented bill into a closed area available", async () => {
        const setUp = floor("table_tab");
        const { el } = await mount({
          ...setUp,
          bills: setUp.bills.map((bill) => ({ ...bill, status: "placed" as const })),
          zones: setUp.zones.map((zone) => ({ ...zone, closed: true })),
        });
        await toMenu(el);
        click(el, '[data-action="move-bill"]');
        await el.updateComplete;
        expect(targetIds(el)).toEqual(["counter", "t6", "t9", "t7", "t8"]);
      });

      describe("Move this bill's counter", () => {
        const counter = (closed: boolean) => ({ ...zone("zone-counter", "prepay"), closed });

        it("offers the Counter and labels it closed until it reopens", async () => {
          const setUp = floor("table_tab");
          const { el } = await mount({
            ...setUp,
            counterZoneId: "zone-counter",
            zones: [...setUp.zones, counter(true)],
          });
          await toMenu(el);
          click(el, '[data-action="move-bill"]');
          await el.updateComplete;
          expect(targetIds(el)).toEqual(["counter", "t6", "t9", "t7", "t8"]);
          const counterChoice = el.shadowRoot!.querySelector('[data-target="counter"]')!;
          expect(counterChoice.shadowRoot?.textContent ?? counterChoice.textContent).toContain(
            t("floor.closed"),
          );

          el.zones = [...setUp.zones, counter(false)];
          await el.updateComplete;
          expect(targetIds(el)).toEqual(["counter", "t6", "t9", "t7", "t8"]);
          expect(counterChoice.shadowRoot?.textContent ?? counterChoice.textContent).not.toContain(
            t("floor.closed"),
          );
        });

        it("keeps the counter when its area is the bill's own closed area", async () => {
          const setUp = floor("table_tab");
          const { el } = await mount({
            ...setUp,
            counterZoneId: "zone-dining",
            zones: setUp.zones.map((zone) => ({ ...zone, closed: zone.id === "zone-dining" })),
          });
          await toMenu(el);
          click(el, '[data-action="move-bill"]');
          await el.updateComplete;
          expect(targetIds(el)).toEqual(["counter", "t6", "t9", "t7", "t8"]);
        });

        it("keeps the counter for a presented bill when its area is closed", async () => {
          const setUp = floor("table_tab");
          const { el } = await mount({
            ...setUp,
            bills: setUp.bills.map((bill) => ({ ...bill, status: "placed" as const })),
            counterZoneId: "zone-counter",
            zones: [...setUp.zones, counter(true)],
          });
          await toMenu(el);
          click(el, '[data-action="move-bill"]');
          await el.updateComplete;
          expect(targetIds(el)).toEqual(["counter", "t6", "t9", "t7", "t8"]);
        });

        it("still offers the closed Counter when no other table is available", async () => {
          const setUp = floor("table_tab");
          const { el } = await mount({
            ...setUp,
            counterZoneId: "zone-counter",
            zones: [...setUp.zones, counter(true)],
            tables: setUp.tables.filter((table) => table.id === "t4"),
          });
          await toMenu(el);
          click(el, '[data-action="move-bill"]');
          await el.updateComplete;
          expect(targetIds(el)).toEqual(["counter"]);
        });
      });

      it.each([
        ["Move guests", "move", ["t6", "t9", "t7"]],
        ["Move this bill", "move-bill", ["counter", "t6", "t9", "t7"]],
      ])(
        "%s leaves out a free table in a pay-first area, and keeps one there another party holds",
        async (_name, action, offered) => {
          const { el } = await mount(floor());
          await toMenu(el);
          click(el, `[data-action="${action}"]`);
          await el.updateComplete;
          expect(targetIds(el)).toEqual(offered);
        },
      );

      it.each([["ticket_then_pay" as const], [null]])(
        "Move guests treats an area whose service mode is %s like a pay-first one",
        async (mode) => {
          const { el } = await mount(floor(mode));
          await toMenu(el);
          click(el, '[data-action="move"]');
          await el.updateComplete;
          expect(targetIds(el)).toEqual(["t6", "t9", "t7"]);
        },
      );

      it("Move guests keeps a free table whose area the screen has not read, or that has none", async () => {
        const setUp = floor();
        const { el } = await mount({
          ...setUp,
          tables: setUp.tables.map((table) =>
            table.id === "t8"
              ? { ...table, zoneId: "zone-garden" }
              : table.id === "t9"
                ? { ...table, zoneId: null }
                : table,
          ),
        });
        await toMenu(el);
        click(el, '[data-action="move"]');
        await el.updateComplete;
        expect(targetIds(el)).toEqual(["t6", "t7", "t8", "t9"]);
      });

      it("Join a table leaves out a free table in the pay-first area the party sits in, then says no other tables", async () => {
        const setUp = floor();
        const atBar = (tables: TableState[]) =>
          tables.map((table) => (table.id === "t4" ? { ...table, zoneId: "zone-bar" } : table));
        const { el } = await mount({ ...setUp, tables: atBar(setUp.tables) });
        await toMenu(el);
        click(el, '[data-action="join"]');
        await el.updateComplete;
        expect(targetIds(el)).toEqual(["t7"]);

        el.tables = atBar(setUp.tables).filter((table) => table.id !== "t7");
        await el.updateComplete;
        expect(targetIds(el)).toEqual([]);
        expect(
          el.shadowRoot!.querySelector('[data-target-picker] [role="status"]')?.textContent?.trim(),
        ).toBe(t("table.no_other_tables"));
      });
    });

    it.each([
      ["Join a table", "join"],
      ["Move guests", "move"],
      ["Move this bill", "move-bill"],
    ])("%s lists real tables under their own ids", async (_name, action) => {
      const spare = () => ({
        placement: null,
        seats: 2,
        fixed: false,
        takenOff: false,
        joinId: null,
        joinSeats: null,
        zoneRevision: 0,
      });
      const { el } = await mount({
        lines: [pendingLine],
        orderId: "wo-check",
        party: anaParty,
        bills: partyBills().bills,
        tables: [
          tableState({
            id: "t4",
            label: "Table 4",
            state: "open-tab",
            condition: "held",
            party: anaParty,
          }),
          tableState({ id: "c3", label: "Counter 3", today: spare() }),
          tableState({ id: "c4", label: "Counter 4", today: spare() }),
          tableState({ id: "c5", label: "Counter 5", today: spare() }),
          tableState({ id: "long", label: "Long table" }),
          tableState({ id: "stool-2", label: "Stool 2", today: spare() }),
        ],
      });
      await toMenu(el);
      click(el, `[data-action="${action}"]`);
      await el.updateComplete;
      expect(targetIds(el)).toContain("long");
      expect(targetIds(el)).toContain("stool-2");
      expect(targetIds(el).filter((id) => ["c3", "c4", "c5"].includes(id!))).toEqual([
        "c3",
        "c4",
        "c5",
      ]);
    });

    it.each([
      ["Join a table", "join"],
      ["Move guests", "move"],
      ["Move this bill", "move-bill"],
    ])(
      "%s lists a table that needs moving but cannot pick it, showing only its state",
      async (_name, action) => {
        const onMap = (needsMoving: boolean) => ({
          placement: { x: 0, y: 0, width: 2, height: 2, shape: "round" as const, rotation: 0 },
          seats: 2,
          fixed: false,
          takenOff: false,
          joinId: null,
          joinSeats: null,
          zoneRevision: 0,
          needsMoving,
        });
        const { el } = await mount({
          lines: [pendingLine],
          orderId: "wo-check",
          party: anaParty,
          bills: partyBills().bills,
          tables: [
            tableState({
              id: "t4",
              label: "Table 4",
              state: "open-tab",
              condition: "held",
              party: anaParty,
            }),
            tableState({ id: "t5", label: "Table 5", today: onMap(true) }),
            tableState({ id: "t6", label: "Table 6", today: onMap(false) }),
          ],
        });
        await toMenu(el);
        click(el, `[data-action="${action}"]`);
        await el.updateComplete;
        expect(targetIds(el)).toContain("t6");
        expect(targetIds(el)).toContain("t5");
        const needsMoving = page
          .elementLocator(target(el, "t5")!)
          .getByRole("button", { name: `Table 5 ${t("floor.needs_moving")}` });
        await expect.element(needsMoving).toBeDisabled();
        await expect
          .element(page.elementLocator(target(el, "t6")!).getByRole("button"))
          .toBeEnabled();
        expect(el.shadowRoot!.querySelector("[data-target-reason]")).toBeNull();
        expect(el.shadowRoot!.textContent).not.toContain(codeMessage("table.needs_moving"));
      },
    );

    it("offers target tables in number order, a moving party's own tables first", async () => {
      const ana: TableParty = { ...anaParty, tableIds: ["t10", "t2"] };
      const held = (id: string, label: string) =>
        tableState({ id, label, state: "open-tab", condition: "held", party: ana });
      const { el } = await mount({
        lines: [pendingLine],
        orderId: "wo-4",
        party: ana,
        tables: [
          tableState({ id: "t1", label: "T1" }),
          held("t10", "T10"),
          held("t2", "T2"),
          tableState({ id: "t20", label: "T20" }),
          tableState({ id: "t3", label: "T3" }),
        ],
      });
      await toMenu(el);
      click(el, '[data-action="move"]');
      await el.updateComplete;
      expect(targetIds(el)).toEqual(["t2", "t10", "t1", "t3", "t20"]);

      await closePicker(el);
      await toMenu(el);
      click(el, '[data-action="join"]');
      await el.updateComplete;
      expect(targetIds(el)).toEqual(["t1", "t3", "t20"]);
    });

    /** `table` renamed `name` for today. */
    const renamed = (table: TableState, name: string): TableState => ({
      ...table,
      today: {
        placement: { x: 0, y: 0, width: 2, height: 2, shape: "rect", rotation: 0 },
        seats: null,
        fixed: false,
        takenOff: false,
        joinId: null,
        joinSeats: null,
        zoneRevision: 1,
        name,
      },
    });

    /** `table` in a group named "García birthday" for today, carrying `party`. */
    const inGroup = (table: TableState, party: TableParty): TableState => {
      const named = renamed(table, "");
      return {
        ...named,
        party,
        today: { ...named.today!, name: null, joinId: "j1", joinName: "García birthday" },
      };
    };

    it("Move guests names a table renamed for today by its name, among the targets and the party's tables", async () => {
      const floor = partyTables(true);
      const tables = floor.tables.map((table) =>
        table.id === "t5"
          ? renamed(table, "Terrace")
          : table.id === "t9"
            ? renamed({ ...table, label: "Counter 4", shortName: "Counter 4" }, "Window")
            : table,
      );
      const { el } = await mount({ lines: [pendingLine], orderId: "wo-4", ...floor, tables });
      await toMenu(el);
      click(el, '[data-action="move"]');
      await el.updateComplete;

      expect(targetSubtitle(el)).toBe("from Ana (Table 4 and Terrace)");
      expect(target(el, "t9")!.shadowRoot!.querySelector("[part=label]")!.textContent).toBe(
        "Window",
      );
    });

    it("Move guests lists its tables in the order of the names they show for today", async () => {
      const floor = partyTables();
      const tables = floor.tables.map((table) =>
        table.id === "t7"
          ? renamed(table, "Zinc")
          : table.id === "t9"
            ? renamed(table, "Arch")
            : table,
      );
      const { el } = await mount({ lines: [pendingLine], orderId: "wo-4", ...floor, tables });
      await toMenu(el);
      click(el, '[data-action="move"]');
      await el.updateComplete;

      expect(
        [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-target-picker] [data-target]")].map(
          (row) => [
            row.dataset.target,
            row.shadowRoot!.querySelector("[part=label]")!.textContent!.trim(),
          ],
        ),
      ).toEqual([
        ["t9", "Arch"],
        ["t6", "Table 6"],
        ["t7", "Zinc"],
      ]);
    });

    it("Move guests names an unnamed party at a group named for today by the group's name once, its targets by their own names", async () => {
      const floor = partyTables(true);
      const party = { ...floor.party, name: null, displayName: "García birthday" };
      const tables = floor.tables.map((table) =>
        table.id === "t4" || table.id === "t5" ? inGroup(table, party) : table,
      );
      const { el } = await mount({ lines: [pendingLine], orderId: "wo-4", party, tables });
      await toMenu(el);
      click(el, '[data-action="move"]');
      await el.updateComplete;

      expect(targetSubtitle(el)).toBe("from García birthday");
      expect(target(el, "t5")!.shadowRoot!.querySelector("[part=label]")!.textContent).toBe(
        "Table 5",
      );
    });

    it("Name the party shows an unnamed party at a group named for today by the group's name once, as the field's placeholder", async () => {
      const floor = partyTables(true);
      const party = { ...floor.party, name: null, displayName: "García birthday" };
      const tables = floor.tables.map((table) =>
        table.id === "t4" || table.id === "t5" ? inGroup(table, party) : table,
      );
      const { el } = await mount({ lines: [pendingLine], orderId: "wo-4", party, tables });
      await toMenu(el);
      click(el, '[data-action="name"]');
      await el.updateComplete;
      const dialog = el.shadowRoot!.querySelector<
        HTMLElement & { updateComplete: Promise<boolean> }
      >("till-party-name-dialog")!;
      await dialog.updateComplete;
      const field = dialog.shadowRoot!.querySelector<
        HTMLElement & { updateComplete: Promise<boolean> }
      >("wt-input")!;
      await field.updateComplete;

      expect(field.shadowRoot!.querySelector("input")!.placeholder).toBe("García birthday");
    });

    it("Name the party opens the name dialog with the party's name, and sends name-party { name }", async () => {
      const { el } = await mount({ lines: [pendingLine], orderId: "wo-4", ...partyTables(true) });
      const named = heard(el, "name-party");
      await toMenu(el);
      click(el, '[data-action="name"]');
      await el.updateComplete;
      const dialog = el.shadowRoot!.querySelector<
        HTMLElement & { value: string; tables: string; refusal: string }
      >("till-party-name-dialog")!;
      expect(dialog.value).toBe("Ana");
      expect(dialog.tables).toBe("Table 4, 5");
      expect(dialog.refusal).toBe("");

      dialog.dispatchEvent(
        new CustomEvent("party-name-confirm", {
          detail: { name: "Ana B" },
          bubbles: true,
          composed: true,
        }),
      );
      await el.updateComplete;

      expect(named).toEqual([{ name: "Ana B" }]);
      expect(el.shadowRoot!.querySelector("till-party-name-dialog")).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-move-split]")).not.toBeNull();
    });

    it("reopens the name dialog with the name sent and the refusal beside the field when the app hands one back", async () => {
      const { el } = await mount({ lines: [pendingLine], orderId: "wo-4", ...partyTables() });

      el.nameRefusal = { name: "Ana de la mesa del fondo", message: t("table.name_too_long") };
      await el.updateComplete;

      const dialog = el.shadowRoot!.querySelector<HTMLElement & { value: string; refusal: string }>(
        "till-party-name-dialog",
      )!;
      expect(dialog.value).toBe("Ana de la mesa del fondo");
      expect(dialog.refusal).toBe(t("table.name_too_long"));
      dialog.dispatchEvent(new CustomEvent("party-name-cancel", { bubbles: true, composed: true }));
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("till-party-name-dialog")).toBeNull();
    });

    it("closes the name dialog, sending nothing, when the screen switches to another party", async () => {
      const floor = partyTables(true);
      const { el } = await mount({ lines: [pendingLine], orderId: "wo-4", ...floor });
      const named = heard(el, "name-party");
      await toMenu(el);
      click(el, '[data-action="name"]');
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("till-party-name-dialog")).not.toBeNull();

      el.party = { ...floor.party, id: "v8", revision: 1, tableIds: ["t4", "t5", "t7"] };
      await el.updateComplete;

      expect(el.shadowRoot!.querySelector("till-party-name-dialog")).toBeNull();
      expect(named).toEqual([]);
    });

    it("keeps the name dialog open when only the same party's name changes", async () => {
      const floor = partyTables(true);
      const { el } = await mount({ lines: [pendingLine], orderId: "wo-4", ...floor });
      await toMenu(el);
      click(el, '[data-action="name"]');
      await el.updateComplete;
      const dialog = el.shadowRoot!.querySelector("till-party-name-dialog");

      el.party = { ...floor.party, revision: floor.party.revision + 1, name: "Ana B" };
      await el.updateComplete;

      expect(el.shadowRoot!.querySelector("till-party-name-dialog")).toBe(dialog);
    });

    it("moves an untouched Name window to a name stored elsewhere, so the opening name can still be saved", async () => {
      const floor = partyTables(true);
      const { el } = await mount({ lines: [pendingLine], orderId: "wo-4", ...floor });
      const named = heard(el, "name-party");
      await toMenu(el);
      click(el, '[data-action="name"]');
      await el.updateComplete;
      const dialog = el.shadowRoot!.querySelector("till-party-name-dialog")!;
      await dialog.updateComplete;

      el.party = { ...floor.party, revision: floor.party.revision + 1, name: "Luis" };
      await el.updateComplete;
      await dialog.updateComplete;

      const field = dialog.shadowRoot!.querySelector("wt-input")!;
      await field.updateComplete;
      const input = field.shadowRoot!.querySelector("input")!;
      expect(input.value).toBe("Luis");
      const save = dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
        "wt-button[data-name-save]",
      )!;
      await save.updateComplete;
      expect(save.shadowRoot!.querySelector("button")!.disabled).toBe(true);
      for (const value of ["Eva", "Ana"]) {
        input.value = value;
        input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
        await dialog.updateComplete;
      }
      await save.updateComplete;
      expect(save.shadowRoot!.querySelector("button")!.disabled).toBe(false);
      save.click();
      await el.updateComplete;
      expect(named).toEqual([{ name: "Ana" }]);
    });

    describe("A803 name bill", () => {
      type BillDialog = HTMLElement & {
        bill: string;
        value: string;
        savedValue: string | undefined;
        refusal: string;
      };
      const billDialog = (el: TillTableOrderScreen) =>
        el.shadowRoot!.querySelector<BillDialog>("till-bill-name-dialog");
      /** Ana's second bill on screen, named "Desserts", with the floor around her. */
      const onCheck = () => ({
        lines: [pendingLine],
        orderId: "wo-check",
        ...partyTables(),
        bills: [tabBill, { ...checkBill, billName: "Desserts" }, paidBill],
      });
      async function openBillNaming(el: TillTableOrderScreen): Promise<BillDialog> {
        await openTableMenu(el);
        click(el, '[data-action="name-bill"]');
        await el.updateComplete;
        return billDialog(el)!;
      }
      const confirm = (dialog: HTMLElement, name: string | null) =>
        dialog.dispatchEvent(
          new CustomEvent("bill-name-confirm", {
            detail: { name },
            bubbles: true,
            composed: true,
          }),
        );

      it("offers Name this bill in the action sheet for the bill on screen at a table", async () => {
        const { el } = await mount(onCheck());
        await openTableMenu(el);

        const action = el.shadowRoot!.querySelector('[data-action="name-bill"]')!;
        expect(action.querySelector("wt-menu-row")!.label).toBe(t("table.action_name_bill"));
        expect(action.closest("[data-table-menu-bill]")).not.toBeNull();
      });

      it("does not offer Name this bill for a counter order", async () => {
        const { el } = await mount({ ...onCheck(), party: null });
        await toMenu(el);

        expect(el.shadowRoot!.querySelector("[data-table-menu]")).toBeNull();
        expect(el.shadowRoot!.querySelector('[data-action="name-bill"]')).toBeNull();
      });

      it("does not offer Name this bill while the bill on screen is not in the party's list", async () => {
        const { el } = await mount({ ...onCheck(), bills: [tabBill, paidBill] });
        await toMenu(el);

        expect(el.shadowRoot!.querySelector('[data-action="name"]')).not.toBeNull();
        expect(el.shadowRoot!.querySelector('[data-action="name-bill"]')).toBeNull();
      });

      it("opens the window headed with the bill on screen and its stored name in the field", async () => {
        const { el } = await mount(onCheck());

        const dialog = await openBillNaming(el);

        expect(dialog.bill).toBe(
          t("table.bill_of_named")
            .replace("{party}", "Ana")
            .replace("{n}", "2")
            .replace("{name}", "Desserts"),
        );
        expect(dialog.value).toBe("Desserts");
        expect(dialog.savedValue).toBe("Desserts");
        expect(dialog.refusal).toBe("");
        expect(tableMenuOpen(el)).toBe(false);
      });

      it("opens an unnamed bill's window empty", async () => {
        const { el } = await mount({ ...onCheck(), bills: [tabBill, checkBill] });

        const dialog = await openBillNaming(el);

        expect(dialog.value).toBe("");
        expect(dialog.savedValue).toBe("");
      });

      it("sends name-bill with the bill's id and the name, and closes the window", async () => {
        const { el } = await mount(onCheck());
        const named = heard(el, "name-bill");
        const dialog = await openBillNaming(el);

        confirm(dialog, "Clint");
        await el.updateComplete;

        expect(named).toEqual([{ billId: "wo-check", name: "Clint" }]);
        expect(billDialog(el)).toBeNull();
      });

      it("closes the window on Cancel, sending nothing", async () => {
        const { el } = await mount(onCheck());
        const named = heard(el, "name-bill");
        const dialog = await openBillNaming(el);

        dialog.dispatchEvent(
          new CustomEvent("bill-name-cancel", { bubbles: true, composed: true }),
        );
        await el.updateComplete;

        expect(named).toEqual([]);
        expect(billDialog(el)).toBeNull();
      });

      it("reopens the window with the name sent and the refusal when the app hands one back for that bill", async () => {
        const { el } = await mount(onCheck());

        el.billNameRefusal = {
          billId: "wo-check",
          name: "x".repeat(41),
          message: t("table.name_too_long"),
        };
        await el.updateComplete;

        const dialog = billDialog(el)!;
        expect(dialog.value).toBe("x".repeat(41));
        expect(dialog.refusal).toBe(t("table.name_too_long"));
        expect(dialog.bill).toContain("Desserts");
      });

      it("leaves an open window for another bill as it is when a refusal for a different bill arrives", async () => {
        const { el } = await mount(onCheck());
        const dialog = await openBillNaming(el);

        el.billNameRefusal = { billId: "wo-4", name: "Clint", message: t("table.name_too_long") };
        await el.updateComplete;

        expect(billDialog(el)).toBe(dialog);
        expect(dialog.value).toBe("Desserts");
        expect(dialog.refusal).toBe("");
        expect(dialog.bill).toContain("Desserts");
      });

      it("shows the bill's name stored elsewhere as the window's stored value", async () => {
        const { el } = await mount(onCheck());
        const dialog = await openBillNaming(el);

        el.bills = [tabBill, { ...checkBill, billName: "Mains" }, paidBill];
        await el.updateComplete;

        expect(billDialog(el)).toBe(dialog);
        expect(dialog.savedValue).toBe("Mains");
      });

      it("closes the window, sending nothing, when the screen switches to another party", async () => {
        const floor = onCheck();
        const { el } = await mount(floor);
        const named = heard(el, "name-bill");
        await openBillNaming(el);

        el.party = { ...floor.party, id: "v8", revision: 1 };
        await el.updateComplete;

        expect(billDialog(el)).toBeNull();
        expect(named).toEqual([]);
      });
    });

    it("offers Guests before Name the party with the saved count", async () => {
      const { el } = await mount({ lines: [pendingLine], orderId: "wo-4", ...partyTables() });
      await toMenu(el);
      const guests = el.shadowRoot!.querySelector('[data-action="guests"]')!;
      const row = guests.querySelector("wt-menu-row")!.shadowRoot!;
      expect(row.textContent).toContain(t("table.action_guests"));
      expect(row.textContent).toContain(String(el.party!.guestCount));
      expect(guests.nextElementSibling).toBe(el.shadowRoot!.querySelector('[data-action="name"]'));
    });

    it("Guests opens the guests dialog with the party's count, and sends guests-party { guestCount }", async () => {
      const { el } = await mount({ lines: [pendingLine], orderId: "wo-4", ...partyTables(true) });
      const counted = heard(el, "guests-party");
      await toMenu(el);
      click(el, '[data-action="guests"]');
      await el.updateComplete;
      const dialog = el.shadowRoot!.querySelector<
        HTMLElement & { value: string; savedValue: string; tables: string; refusal: string }
      >("till-party-guests-dialog")!;
      expect(dialog.value).toBe("3");
      expect(dialog.savedValue).toBe("3");
      expect(dialog.tables).toBe("Table 4, 5");
      expect(dialog.refusal).toBe("");

      dialog.dispatchEvent(
        new CustomEvent("party-guests-confirm", {
          detail: { guestCount: 5 },
          bubbles: true,
          composed: true,
        }),
      );
      await el.updateComplete;

      expect(counted).toEqual([{ guestCount: 5 }]);
      expect(el.shadowRoot!.querySelector("till-party-guests-dialog")).toBeNull();
    });

    it("Guests opens with an empty field when the party has no count", async () => {
      const floor = partyTables();
      const party = { ...floor.party, guestCount: null };
      const { el } = await mount({ lines: [pendingLine], orderId: "wo-4", ...floor, party });
      await toMenu(el);
      click(el, '[data-action="guests"]');
      await el.updateComplete;
      const dialog = el.shadowRoot!.querySelector<
        HTMLElement & { value: string; savedValue: string }
      >("till-party-guests-dialog")!;
      expect(dialog.value).toBe("");
      expect(dialog.savedValue).toBe("");
    });

    it("reopens the guests dialog with the count sent and the refusal beside the field when the app hands one back", async () => {
      const { el } = await mount({ lines: [pendingLine], orderId: "wo-4", ...partyTables() });

      el.guestsRefusal = { value: "1000", message: t("seat.guest_count_invalid") };
      await el.updateComplete;

      const dialog = el.shadowRoot!.querySelector<HTMLElement & { value: string; refusal: string }>(
        "till-party-guests-dialog",
      )!;
      expect(dialog.value).toBe("1000");
      expect(dialog.refusal).toBe(t("seat.guest_count_invalid"));
      dialog.dispatchEvent(
        new CustomEvent("party-guests-cancel", { bubbles: true, composed: true }),
      );
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("till-party-guests-dialog")).toBeNull();
    });

    it("closes the guests dialog, sending nothing, when the screen switches to another party", async () => {
      const floor = partyTables(true);
      const { el } = await mount({ lines: [pendingLine], orderId: "wo-4", ...floor });
      const counted = heard(el, "guests-party");
      await toMenu(el);
      click(el, '[data-action="guests"]');
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("till-party-guests-dialog")).not.toBeNull();

      el.party = { ...floor.party, id: "v8", revision: 1, tableIds: ["t4", "t5", "t7"] };
      await el.updateComplete;

      expect(el.shadowRoot!.querySelector("till-party-guests-dialog")).toBeNull();
      expect(counted).toEqual([]);
    });

    it("keeps the guests dialog open when only the same party's count changes", async () => {
      const floor = partyTables(true);
      const { el } = await mount({ lines: [pendingLine], orderId: "wo-4", ...floor });
      await toMenu(el);
      click(el, '[data-action="guests"]');
      await el.updateComplete;
      const dialog = el.shadowRoot!.querySelector("till-party-guests-dialog");

      el.party = { ...floor.party, revision: floor.party.revision + 1, guestCount: 6 };
      await el.updateComplete;

      expect(el.shadowRoot!.querySelector("till-party-guests-dialog")).toBe(dialog);
    });

    it("moves an untouched Guests window to a count stored elsewhere, so the opening count can still be saved", async () => {
      const floor = partyTables(true);
      const { el } = await mount({ lines: [pendingLine], orderId: "wo-4", ...floor });
      const counted = heard(el, "guests-party");
      await toMenu(el);
      click(el, '[data-action="guests"]');
      await el.updateComplete;
      const dialog = el.shadowRoot!.querySelector("till-party-guests-dialog")!;
      await dialog.updateComplete;

      el.party = { ...floor.party, revision: floor.party.revision + 1, guestCount: 6 };
      await el.updateComplete;
      await dialog.updateComplete;

      const field = dialog.shadowRoot!.querySelector("wt-count-row")!;
      await field.updateComplete;
      expect(field.value).toBe(6);
      const save = dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
        "wt-button[data-guests-save]",
      )!;
      await save.updateComplete;
      expect(save.shadowRoot!.querySelector("button")!.disabled).toBe(true);
      for (const value of [4, 3]) {
        await stepCountTo(field, value);
        await dialog.updateComplete;
      }
      await save.updateComplete;
      expect(save.shadowRoot!.querySelector("button")!.disabled).toBe(false);
      save.click();
      await el.updateComplete;
      expect(counted).toEqual([{ guestCount: 3 }]);
    });

    it("merge lists the party's other untouched bills only, and dispatches merge-bills { fromBillId }", async () => {
      const { el } = await mount({ ...partyBills(), orderId: "wo-4" });
      await toMenu(el);
      click(el, '[data-action="merge"]');
      await el.updateComplete;

      expect(targetIds(el)).toEqual(["wo-check"]);
      expect(target(el, "wo-check")!.shadowRoot!.querySelector("[part=label]")!.textContent).toBe(
        "Bill 2",
      );
      expect(el.shadowRoot!.querySelector("[data-target-picker]")?.textContent).toContain(
        t("table.merge_into").replace("{bill}", "Bill 1"),
      );
      let captured: CustomEvent | undefined;
      el.addEventListener("merge-bills", (e) => (captured = e as CustomEvent));
      click(el, '[data-target="wo-check"]');
      await el.updateComplete;
      expect(captured!.composed).toBe(true);
      expect(captured!.detail).toEqual({ fromBillId: "wo-check" });
      expect(el.shadowRoot!.querySelector("[data-action-panel]")).toBeNull();
    });

    it("offers no merge of a bill holding a pending payment, though it still owes its total", async () => {
      const pendingCard = bill({
        workingOrderId: "wo-pending",
        total: "20.00",
        outstanding: "20.00",
        hasPayments: true,
        billNumber: 3,
      });
      const { el } = await mount({
        party: anaParty,
        bills: [tabBill, checkBill, pendingCard],
        lines: [pendingLine],
        orderId: "wo-4",
      });
      await toMenu(el);
      click(el, '[data-action="merge"]');
      await el.updateComplete;
      expect(targetIds(el)).toEqual(["wo-check"]);
    });

    it.each([
      ["en-GB", "Merge a bill into Bill 2"],
      ["es-ES", "Juntar una cuenta en la cuenta 2"],
    ])("names the bill that stays open after merging in %s", async (locale, heading) => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        const { el } = await mount({ ...partyBills(), orderId: "wo-check" });
        await toMenu(el);
        click(el, '[data-action="merge"]');
        await el.updateComplete;

        expect(targetHeading(el)).toBe(heading);
        expect(el.shadowRoot!.querySelector("[data-target-picker] h2")?.textContent).toBe(heading);
      } finally {
        setLocale(previous);
      }
    });

    it("offers no Move dishes, Split by item, Transfer items or Merge bills for an order that belongs to no party", async () => {
      const { el } = await mount({ lines: [pendingLine], orderId: "wo-4" });
      await toMenu(el);

      for (const verb of ["move-dishes", "split", "transfer", "merge"]) {
        expect(el.shadowRoot!.querySelector(`[data-action="${verb}"]`), verb).toBeNull();
      }
    });

    it("names the merge verb for bills", async () => {
      const { el } = await mount({ ...partyBills(), orderId: "wo-4" });
      await toMenu(el);

      expect(
        el.shadowRoot!.querySelector('[data-action="merge"] wt-menu-row')!.getAttribute("label"),
      ).toBe(t("table.action_merge_bills"));
    });

    it("merges into the bill on screen from Bill 1 when the bill on screen was split off", async () => {
      const { el } = await mount({ ...partyBills(), orderId: "wo-check" });
      await toMenu(el);
      click(el, '[data-action="merge"]');
      await el.updateComplete;

      expect(targetIds(el)).toEqual(["wo-4"]);
    });

    it("falls back to the plain heading when a bills read stops listing the bill on screen while Merge bills is open", async () => {
      const { el } = await mount({ ...partyBills(), orderId: "wo-check" });
      await toMenu(el);
      click(el, '[data-action="merge"]');
      await el.updateComplete;

      el.bills = [];
      await el.updateComplete;

      expect(targetHeading(el)).toBe(t("table.actions_title"));
    });

    it("shows an empty-state when there are no other tables to move to", async () => {
      const { el } = await mount({ lines: [pendingLine], orderId: "wo-7", tables: [] });
      await toMenu(el);
      click(el, '[data-action="move"]');
      await el.updateComplete;
      expect(
        el.shadowRoot!.querySelector('[data-target-picker] [role="status"]')?.textContent?.trim(),
      ).toBe(t("table.no_other_tables"));
    });

    it("shows an empty-state when the party's last other bill to merge goes while the picker is open", async () => {
      const others = [
        { ...paidBill, billNumber: 2 },
        { ...placedBill, billNumber: 3 },
      ];
      const { el } = await mount({
        lines: [pendingLine],
        orderId: "wo-4",
        party: anaParty,
        bills: [tabBill, ...others, { ...checkBill, billNumber: 4 }],
      });
      await toMenu(el);
      click(el, '[data-action="merge"]');
      await el.updateComplete;
      el.bills = [tabBill, ...others];
      await el.updateComplete;
      expect(
        el.shadowRoot!.querySelector('[data-target-picker] [role="status"]')?.textContent?.trim(),
      ).toBe(t("table.no_other_bills"));
      expect(el.shadowRoot!.querySelector("[data-target-picker] h2")).toBeNull();
    });

    it("Back from a picker closes it", async () => {
      const free = tableState({ id: "t9", state: "free" });
      const { el } = await mount({ lines: [pendingLine], orderId: "wo-7", tables: [free] });
      await toMenu(el);
      click(el, '[data-action="move"]');
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("[data-target-picker]")).not.toBeNull();
      await closePicker(el);
      expect(el.shadowRoot!.querySelector("[data-action-panel]")).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-move-split]")).not.toBeNull();
    });

    it("resets a half-open flow when the tab changes (the app re-points orderId)", async () => {
      const free = tableState({ id: "t9", state: "free" });
      const { el } = await mount({ lines: [pendingLine], orderId: "wo-7", tables: [free] });
      await toMenu(el);
      click(el, '[data-action="move"]');
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("[data-target-picker]")).not.toBeNull();
      // Switching tabs must not carry the old tab's picker across — it resets to the trigger.
      el.orderId = "wo-9";
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("[data-target-picker]")).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-action-panel]")).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-move-split]")).not.toBeNull();
    });
  });

  // Multi-menu: the round grid shows only the SELECTED menu's products, while a tab line's NAME still
  // resolves against the full product set (a tab may span menus). The app owns the selection.
  describe("multi-menu round grid", () => {
    const sandwich: TillProduct = {
      ...coffee,
      id: "bocadillo",
      menuItemId: "menu-item-bocadillo",
      name: "Bocadillo",
      customerName: { es: "Bocadillo para el cliente" },
      courseId: null,
      menuId: "cat-food",
      menuName: "Comida",
    };
    const beerProduct: TillProduct = {
      ...coffee,
      id: "cerveza",
      menuItemId: "menu-item-cerveza",
      name: "Cerveza",
      customerName: { es: "Cerveza para el cliente" },
      courseId: null,
      menuId: "cat-drinks",
      menuName: "Bebidas",
    };
    const foodMenu = servedMenu("cat-food", "Comida", true, [sandwich]);
    const drinksMenu = servedMenu("cat-drinks", "Bebidas", false, [beerProduct]);
    const bothMenus = { menus: [foodMenu, drinksMenu], products: [sandwich, beerProduct] };

    const gridNames = (el: TillTableOrderScreen) =>
      [...grid(el).shadowRoot!.querySelectorAll(".name")].map((n) => n.textContent);
    const picker = (el: TillTableOrderScreen) =>
      el.shadowRoot!.querySelector("till-menu-switcher")!;
    const rowNames = (el: TillTableOrderScreen) =>
      menuBoxRows(picker(el)).map((row) => [
        row.querySelector("[data-menu-row-name]")!.textContent!.trim(),
        row.getAttribute("aria-checked"),
      ]);

    it("keeps the first menu choice focused, on its own line above Search with Filter beside Search, on a restricted handheld", async () => {
      await pageAt(390, 844);
      try {
        const { el } = await mount({
          ...bothMenus,
          handheld: true,
          menuSelectionRequired: true,
          orderingAllowed: false,
        });
        const browser = grid(el);
        expect(browser).not.toBeNull();
        const field = menuBox(picker(el));
        const trigger = menuBoxTrigger(picker(el));
        el.addEventListener("menu-selected", (event) => {
          el.selectedMenuId = (event as CustomEvent<{ id: string }>).detail.id;
        });
        await openMenuBox(picker(el));
        await userEvent.click(menuBoxRows(picker(el))[1]!);
        await el.updateComplete;
        await browser.updateComplete;

        expect(field.shadowRoot!.activeElement).toBe(trigger);
        expect(gridNames(el)).toEqual(["Cerveza"]);
        const search = browser.shadowRoot!.querySelector("wt-input")!;
        const filter = browser.querySelector("till-diet-filter")!;
        const pickerBox = field.getBoundingClientRect();
        const searchBox = browser
          .shadowRoot!.querySelector("[data-region=search]")!
          .getBoundingClientRect();
        expect(pickerBox.bottom).toBeLessThanOrEqual(searchBox.top);
        expect(Math.abs(pickerBox.left - searchBox.left)).toBeLessThanOrEqual(1);
        expect(Math.abs(pickerBox.right - searchBox.right)).toBeLessThanOrEqual(1);
        const input = search.getBoundingClientRect();
        const button = filter
          .shadowRoot!.querySelector("[data-filter-open]")!
          .getBoundingClientRect();
        expect(button.width).toBe(44);
        expect(button.height).toBe(44);
        expect(Math.abs(button.top - input.top)).toBeLessThanOrEqual(1);
        expect(Math.abs(button.bottom - input.bottom)).toBeLessThanOrEqual(1);
        expect(button.left).toBeGreaterThanOrEqual(input.right);
        expect(button.right).toBeLessThanOrEqual(searchBox.right + 1);
        expect(
          browser.shadowRoot!.querySelector("[data-region=search]")?.hasAttribute("inert"),
        ).toBe(true);
        expect(
          browser.shadowRoot!.querySelector("[data-menu-content]")?.hasAttribute("inert"),
        ).toBe(true);
        expect(field.disabled).toBe(false);
      } finally {
        await resetPage();
      }
    });

    it("filters the round grid to the selected menu; removing the filter shows every menu's products", async () => {
      const { el } = await mount({ ...bothMenus, selectedMenuId: "cat-food" });
      expect(gridNames(el)).toEqual(["Bocadillo"]);
      expect(rowNames(el)).toEqual([
        ["Comida", "true"],
        ["Bebidas", "false"],
      ]);

      // Switching the selection (the app updates the prop) re-filters to the other menu.
      el.selectedMenuId = "cat-drinks";
      await el.updateComplete;
      expect(gridNames(el)).toEqual(["Cerveza"]);
    });

    it("hands the browser the selected menu, with that menu's own Device Home Page", async () => {
      const drinksBar = {
        ...drinksMenu,
        home: { ...drinksMenu.home, shortcuts: [{ kind: "product", productId: "cerveza" }] },
      } satisfies TillZoneMenu;
      const { el } = await mount({ ...bothMenus, menus: [foodMenu, drinksBar] });
      expect(grid(el).menu).toBe(foodMenu);
      expect(picker(el).selectedId).toBe("cat-food");
      expect(menuBoxName(picker(el))).toBe("Comida");
      el.selectedMenuId = "cat-drinks";
      await el.updateComplete;
      await grid(el).updateComplete;
      expect(grid(el).menu).toBe(drinksBar);
      expect(grid(el).products).toEqual([beerProduct]);
      const shortcuts = grid(el).shadowRoot!.querySelectorAll(
        '[data-region="shortcuts"] wt-button .name',
      );
      expect([...shortcuts].map((name) => name.textContent)).toEqual(["Cerveza"]);
    });

    it("A461 table-order forwards unfiltered served offers through both menu diet results", async () => {
      const veganFood: TillProduct = {
        ...sandwich,
        diet: UNDECLARED_DIET,
        dietaryDeclarations: ["vegan"],
      };
      const meatDrink: TillProduct = {
        ...beerProduct,
        diet: UNDECLARED_DIET,
        dietaryDeclarations: ["no_fish"],
      };
      const { el } = await mount({
        ...bothMenus,
        selectedFilters: { diets: ["vegan"], exclude: {} },
        products: [veganFood, meatDrink],
      });
      const source = grid(el) as TillMenuBrowser & { unfilteredServedProducts: TillProduct[] };
      expect(source.servedProducts).toEqual([veganFood]);
      expect(source.unfilteredServedProducts).toEqual([veganFood, meatDrink]);
    });

    it("hands the browser the selected menu's products before the diet lens as well as after", async () => {
      const veganBeer: TillProduct = {
        ...beerProduct,
        diet: UNDECLARED_DIET,
        dietaryDeclarations: ["vegan"],
      };
      const croquetteProduct: TillProduct = {
        ...beerProduct,
        id: "croqueta",
        menuItemId: "menu-item-croqueta",
        name: "Croqueta",
        diet: UNDECLARED_DIET,
        dietaryDeclarations: ["no_fish"],
      };
      const { el } = await mount({
        menus: [
          foodMenu,
          servedMenu("cat-drinks", "Bebidas", false, [veganBeer, croquetteProduct]),
        ],
        products: [sandwich, veganBeer, croquetteProduct],
        selectedMenuId: "cat-drinks",
        selectedFilters: { diets: ["vegan"], exclude: {} },
      });
      await grid(el).updateComplete;
      expect(grid(el).products).toEqual([veganBeer]);
      expect(grid(el).unfilteredProducts).toEqual([veganBeer, croquetteProduct]);
    });

    it("resolves a tab line's NAME from the full product set even when its menu is not the one shown", async () => {
      const beerLine: TabLine = { ...pendingLine, lineNo: 3, productId: "cerveza" };
      const { el } = await mount({
        ...bothMenus,
        selectedMenuId: "cat-food",
        lines: [beerLine],
      });
      expect(gridNames(el)).toEqual(["Bocadillo"]); // grid stays on the selected menu
      expect(
        (await sentFallbackFor(el)).querySelector(".sent-fallback-name")!.textContent,
      ).toContain("Cerveza");
    });

    describe("search across the served menus", () => {
      async function search(el: TillTableOrderScreen, text: string): Promise<void> {
        const input = grid(el)
          .shadowRoot!.querySelector("wt-input")!
          .shadowRoot!.querySelector("input")!;
        input.value = text;
        input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
        await grid(el).updateComplete;
      }

      function groups(el: TillTableOrderScreen) {
        return [
          ...grid(el).shadowRoot!.querySelectorAll<HTMLElement>(
            '[data-region="results"] section[data-menu]',
          ),
        ].map((group) => ({
          menu: group.dataset.menu,
          heading: group.querySelector("h3")!.textContent!.trim(),
          names: [...group.querySelectorAll("wt-button[data-kind] .name")].map((name) =>
            name.textContent!.trim(),
          ),
        }));
      }

      it("shows another served menu's matches in a group of their own", async () => {
        const { el } = await mount({ ...bothMenus, selectedMenuId: "cat-food" });
        await search(el, "c");
        expect(groups(el)).toEqual([
          {
            menu: "cat-food",
            heading: t("menu.results_this_menu").replace("{menu}", () => "Comida"),
            names: ["Bocadillo"],
          },
          { menu: "cat-drinks", heading: "Bebidas", names: ["Cerveza"] },
        ]);
      });

      it("leaves a product the diet lens rejects out of another menu's group", async () => {
        const veganBeer: TillProduct = {
          ...beerProduct,
          diet: UNDECLARED_DIET,
          dietaryDeclarations: ["vegan"],
        };
        const croquetteProduct: TillProduct = {
          ...beerProduct,
          id: "croqueta",
          menuItemId: "menu-item-croqueta",
          name: "Croqueta",
          diet: UNDECLARED_DIET,
          dietaryDeclarations: ["no_fish"],
        };
        const { el } = await mount({
          menus: [
            foodMenu,
            servedMenu("cat-drinks", "Bebidas", false, [veganBeer, croquetteProduct]),
          ],
          products: [sandwich, veganBeer, croquetteProduct],
          selectedMenuId: "cat-food",
        });
        await search(el, "c");
        expect(groups(el).find((group) => group.menu === "cat-drinks")?.names).toEqual([
          "Cerveza",
          "Croqueta",
        ]);
        el.selectedFilters = { diets: ["vegan"], exclude: {} };
        await el.updateComplete;
        await grid(el).updateComplete;
        expect(groups(el).find((group) => group.menu === "cat-drinks")?.names).toEqual(["Cerveza"]);
      });
    });
  });
});

it("shows a retained table line's recorded name and modifier answer after live names change", async () => {
  const { el } = await mount({
    products: [
      { ...coffee, name: "Nuevo nombre", customerName: { es: "Nuevo nombre para el cliente" } },
    ],
    lines: [
      {
        ...pendingLine,
        name: "Nombre guardado",
        optionSnapshots: [
          {
            listName: { es: "Cortar" },
            listCustomerName: null,
            listKitchenName: null,
            labelName: { es: "Fino" },
            labelCustomerName: null,
            labelKitchenName: null,
          },
        ],
      },
    ],
  });
  await resizeTestWindow(1280);
  el.style.width = "1280px";
  await resized(el);
  const row = el.shadowRoot!.querySelector("[data-sent-fallback-line]")!;
  expect(row.textContent).toContain("Nombre guardado");
  // The saved snapshot resolves the modifier name and the chosen label, not the live menu name.
  expect(row.textContent).toContain("Cortar");
  expect(row.textContent).not.toContain("Nuevo nombre");
});

it("shows a tab line's frozen options answers in the STAFF wording", async () => {
  // Three different texts per name, so the assertion fails if the tab reads the kitchen or the
  // customer side by mistake (CLAUDE.md §3).
  const { el } = await mount({
    lines: [
      {
        ...pendingLine,
        name: "Nombre guardado",
        optionSnapshots: [
          {
            listName: { es: "Punto personal" },
            listCustomerName: { "es-ES": "¿Cómo lo quiere?" },
            listKitchenName: "PTO",
            labelName: { es: "Poco personal" },
            labelCustomerName: { "es-ES": "Poco hecho" },
            labelKitchenName: "PH",
          },
        ],
      },
    ],
  });
  await resizeTestWindow(1280);
  el.style.width = "1280px";
  await resized(el);
  expect(
    [...el.shadowRoot!.querySelectorAll("[data-sent-fallback] .modifier-answer")].map(
      (answer) => answer.textContent,
    ),
  ).toEqual(["Punto personal: Poco personal"]);
});

describe("till-table-order-screen — printing problems", () => {
  const problems: PrintProblem[] = [
    {
      workingOrderId: "wo-4",
      stationId: "st-1",
      stationName: "Cocina",
      printerIds: ["p-kitchen"],
      lineIds: [],
      since: "2026-09-27T10:00:00Z",
    },
    {
      workingOrderId: "wo-4",
      stationId: "st-2",
      stationName: "Barra",
      printerIds: ["p-bar"],
      lineIds: [],
      since: "2026-09-27T10:01:00Z",
    },
    {
      workingOrderId: "wo-check",
      stationId: "st-1",
      stationName: "Cocina",
      printerIds: ["p-kitchen"],
      lineIds: [],
      since: "2026-09-27T10:02:00Z",
    },
  ];
  const notice = (el: TillTableOrderScreen) =>
    el.shadowRoot!.querySelector<HTMLElement>("[data-print-problem]");

  it("shows when the oldest failed ticket was queued", async () => {
    const { el } = await mount({ orderId: "wo-4", printProblems: problems });
    const text = notice(el)!.textContent!.replace(/\s+/g, " ");
    expect(text).toContain(t("table.print_problem"));
    expect(text).toContain(
      t("table.print_problem_since").replace("{time}", clockTime(Date.parse(problems[0]!.since))),
    );
  });

  it("shows nothing while every ticket printed", async () => {
    const { el } = await mount({ orderId: "wo-4", printProblems: [] });
    expect(notice(el)).toBeNull();
  });

  it("Reprint asks for each affected bill once", async () => {
    const { el } = await mount({ orderId: "wo-4", printProblems: problems });
    const events: CustomEvent[] = [];
    el.addEventListener("reprint-kitchen-tickets", (e) => events.push(e as CustomEvent));
    const reprint = notice(el)!.querySelector<HTMLElement>("[data-print-problem-reprint]")!;
    expect(reprint.textContent).toContain(t("table.print_problem_reprint"));
    expect(underTapSize([reprint])).toEqual([]);
    reprint.click();
    expect(events.map((e) => e.detail)).toEqual([{ workingOrderIds: ["wo-4", "wo-check"] }]);
    expect(events[0]!.bubbles).toBe(true);
    expect(events[0]!.composed).toBe(true);
  });

  it("a bill whose tickets were sent to print again says so and offers no Reprint", async () => {
    const { el } = await mount({
      orderId: "wo-4",
      printProblems: problems.map((problem) => ({ ...problem, reprinting: true })),
    });
    const text = notice(el)!.textContent!.replace(/\s+/g, " ");
    expect(text).toContain(t("table.print_problem_sent"));
    expect(text).toContain(t("table.print_problem_sent_hint"));
    expect(notice(el)!.querySelector("[data-print-problem-reprint]")).toBeNull();
  });

  it("Reprint asks only for the bills not sent to print again", async () => {
    const { el } = await mount({
      orderId: "wo-4",
      printProblems: problems.map((problem) =>
        problem.workingOrderId === "wo-4" ? { ...problem, reprinting: true } : problem,
      ),
    });
    const text = notice(el)!.textContent!.replace(/\s+/g, " ");
    expect(text).toContain(
      t("table.print_problem_since").replace("{time}", clockTime(Date.parse(problems[2]!.since))),
    );
    expect(text).not.toContain(t("table.print_problem_sent"));
    const events: CustomEvent[] = [];
    el.addEventListener("reprint-kitchen-tickets", (e) => events.push(e as CustomEvent));
    notice(el)!.querySelector<HTMLElement>("[data-print-problem-reprint]")!.click();
    expect(events.map((e) => e.detail)).toEqual([{ workingOrderIds: ["wo-check"] }]);
  });

  it("never blocks ordering: a round is still sent while the problem shows", async () => {
    const { el } = await mount({ orderId: "wo-4", printProblems: problems });
    grid(el).shadowRoot!.querySelector<HTMLElement>("wt-button.tile")!.click();
    await el.updateComplete;
    const captured = await submitDraft(el, "fire-all");
    expect(captured!.detail.lines).toEqual([{ menuItemId: "menu-item-cafe", quantity: "1" }]);
    expect(notice(el)).not.toBeNull();
  });
});

describe("closed department ordering", () => {
  it("offers dishes while keeping the bill payable and movable in a closed zone", async () => {
    const previous = currentLocale();
    try {
      setLocale("en-GB");
      const draft = new WorkingOrderStore();
      draft.addProduct(coffee, "2");
      const { el } = await mount({
        draftStore: draft,
        lines: [pendingLine],
        orderId: "wo-closed-zone",
        bills: [{ ...tabBill, workingOrderId: "wo-closed-zone" }],
        zoneName: "Terrace",
        service: {
          open: true,
          zoneOpen: false,
          periodName: "Lunch",
          periodOccurrenceKey: '["department","2026-10-12","Lunch","08:00"]',
          keepOpen: null,
          closedZoneName: null,
        },
      });
      expect(el.shadowRoot!.querySelector("[data-zone-closed]")?.textContent?.trim()).toBe(
        "Terrace is closed.",
      );
      expect(grid(el)).not.toBeNull();
      expect(draft.lines.map((line) => [line.product.id, line.quantity])).toEqual([["cafe", "2"]]);
      const payment = el.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!;
      expect(payment).not.toBeNull();
      const paid = vi.fn();
      el.addEventListener("bill-pay", paid);
      payment.click();
      await el.updateComplete;
      expect(paid).not.toHaveBeenCalled();
      expect((await payUnsent())!.textContent).toContain(t("bill_pay.unsent"));
      draft.clear();
      await el.updateComplete;
      el.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
      expect(paid).toHaveBeenCalledOnce();
      el.shadowRoot!.querySelector<HTMLElement>("[data-move-split]")!.click();
      await el.updateComplete;
      el.shadowRoot!.querySelector<HTMLElement>('[data-action="move"]')!.click();
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("[data-target-picker]")).not.toBeNull();
      expect(el.lines.map((line) => line.id)).toEqual(["line-1"]);
    } finally {
      setLocale(previous);
    }
  });

  it("does not claim the department is closed while its offers are unread", async () => {
    const draft = new WorkingOrderStore();
    draft.addProduct(coffee, "2");
    const { el } = await mount({ draftStore: draft, service: null, departmentName: "Restaurant" });
    expect(el.shadowRoot!.querySelector("[data-service-closed]")).toBeNull();
    expect(el.shadowRoot!.querySelector("till-menu-browser")).toBeNull();
    expect(el.shadowRoot!.querySelector("till-menu-switcher")).toBeNull();
    expect(draft.lines.map((line) => [line.product.id, line.quantity])).toEqual([["cafe", "2"]]);
  });

  it("names the one menu on in the box above search", async () => {
    const previous = currentLocale();
    try {
      setLocale("en-GB");
      const { el } = await mount({});
      const switchers = [...grid(el).querySelectorAll("till-menu-switcher")];
      expect(switchers).toHaveLength(1);
      expect(el.shadowRoot!.querySelectorAll("till-menu-switcher")).toHaveLength(1);
      expect(switchers[0]!.slot).toBe("menu-picker");
      await switchers[0]!.updateComplete;
      expect(menuBoxName(switchers[0]!)).toBe(grid(el).menu!.name);
    } finally {
      setLocale(previous);
    }
  });

  it("draws the box for one menu on that is not chosen yet, so staff can choose it", async () => {
    const previous = currentLocale();
    try {
      setLocale("en-GB");
      const { el } = await mount({ menuSelectionRequired: true, selectedMenuId: "" });
      expect(grid(el)).not.toBeNull();
      expect(grid(el).menu).toBeUndefined();
      const switcher = grid(el).querySelector("till-menu-switcher")!;
      await switcher.updateComplete;
      expect(menuBoxName(switcher)).toBe("Menu");
      expect(menuBoxTrigger(switcher).getBoundingClientRect().height).toBeGreaterThan(0);
    } finally {
      setLocale(previous);
    }
  });

  it("keeps saved and draft lines while removing the menu and all add tiles", async () => {
    const draft = new WorkingOrderStore();
    draft.addProduct(coffee, "2");
    const { el } = await mount({
      draftStore: draft,
      lines: [pendingLine],
      service: {
        open: false,
        zoneOpen: true,
        periodName: null,
        periodOccurrenceKey: null,
        keepOpen: null,
        closedZoneName: null,
      },
      departmentName: "Restaurant",
    });
    expect(el.shadowRoot!.querySelector("till-menu-browser")).toBeNull();
    const switchers = el.shadowRoot!.querySelectorAll("till-menu-switcher");
    expect(switchers).toHaveLength(1);
    await switchers[0]!.updateComplete;
    expect(menuBoxName(switchers[0]!)).toBe("No menu on");
    expect(el.shadowRoot!.querySelector("[data-service-closed]")).toBeNull();
    expect(
      switchers[0]!.shadowRoot!.querySelector("dd")!.textContent!.replace(/\s+/g, " ").trim(),
    ).toBe("Closed no period on");
    expect(draft.lines.map((line) => [line.product.id, line.quantity])).toEqual([["cafe", "2"]]);
    expect(el.shadowRoot!.querySelector('[data-order-foot-bar] [data-foot="menu"]')).not.toBeNull();
    expect(el.lines.map((line) => line.id)).toEqual(["line-1"]);
  });
});

describe("A668 nutrition after table-order names", () => {
  it("shows nutrition in the last-added draft summary and the draft row on Order", async () => {
    const draft = new WorkingOrderStore();
    const dish: TillProduct = {
      ...coffee,
      allergens: { milk: {} },
      dietaryDeclarations: ["no_meat"],
    };
    draft.addProduct(dish, "1");
    const { el } = await mount({ draftStore: draft });
    expect(
      el
        .shadowRoot!.querySelector("till-last-added")!
        .shadowRoot!.querySelector(
          '[data-last-added] .last-added-name wt-icon[name="allergen-milk"]',
        ),
    ).not.toBeNull();
    expect(
      el
        .shadowRoot!.querySelector("till-last-added")!
        .shadowRoot!.querySelector(
          '[data-last-added] .last-added-name wt-icon[name="diet-no_meat"]',
        ),
    ).not.toBeNull();
    await showView(el, "order", { scripted: true });
    expect(
      draftRows(el.shadowRoot!).filter(
        (row) => row.querySelector('.row-name wt-icon[name="allergen-milk"]') !== null,
      ),
    ).toHaveLength(1);
    expect(
      draftRows(el.shadowRoot!).filter(
        (row) => row.querySelector('.row-name wt-icon[name="diet-no_meat"]') !== null,
      ),
    ).toHaveLength(1);
  });

  it("shows stored nutrition in Sent before Current orders has been read", async () => {
    const line: TabLine = {
      ...pendingLine,
      groupId: "held",
      nutrition: { allergens: { gluten: { kinds: ["rye"] } }, dietaryDeclarations: ["kosher"] },
    };
    const { el } = await mount({
      lines: [line],
      groups: [{ ...orderGroup("held", "held"), lineIds: [line.id] }],
      currentOrders: null,
    });
    await resizeTestWindow(1280);
    el.style.width = "1280px";
    await resized(el);
    const name = el.shadowRoot!.querySelector("[data-sent-fallback-line] .sent-fallback-name")!;
    const gluten = name.querySelector('wt-icon[name="allergen-gluten"]');
    expect(gluten?.getAttribute("role")).toBe("img");
    expect(gluten?.getAttribute("aria-label")).toMatch(/rye|centeno/i);
    expect(name.querySelector('wt-icon[name="diet-kosher"]')).not.toBeNull();
  });

  it("shows each persisted pending and served line's own nutrition without reading the current menu", async () => {
    const { el } = await mount({
      lines: [
        {
          ...pendingLine,
          sentAt: null,
          firedAt: null,
          state: null,
          nutrition: { allergens: { milk: {} }, dietaryDeclarations: ["no_fish"] },
        },
        { ...servedLine, nutrition: { allergens: { eggs: {} }, dietaryDeclarations: ["halal"] } },
      ],
    });
    await resizeTestWindow(1280);
    el.style.width = "1280px";
    await resized(el);
    expect(
      el.shadowRoot!.querySelector(
        '[data-sent-fallback-line="line-1"] .sent-fallback-name wt-icon[name="allergen-milk"]',
      ),
    ).not.toBeNull();
    expect(
      el.shadowRoot!.querySelector(
        '[data-sent-fallback-line="line-1"] .sent-fallback-name wt-icon[name="diet-no_fish"]',
      ),
    ).not.toBeNull();
    expect(
      el.shadowRoot!.querySelector(
        '[data-sent-fallback-line="line-2"] .sent-fallback-name wt-icon[name="allergen-eggs"]',
      ),
    ).not.toBeNull();
    expect(
      el.shadowRoot!.querySelector(
        '[data-sent-fallback-line="line-2"] .sent-fallback-name wt-icon[name="diet-halal"]',
      ),
    ).not.toBeNull();
  });
  it("shows another bill's recorded nutrition only after switching Sent to that bill", async () => {
    const { el } = await mount({
      currentOrders: {
        revision: 1,
        hasGroups: false,
        nextDisplayNumber: 1,
        retainedCourses: [],
        reminder: null,
        groups: [],
        ungrouped: [
          {
            billStatus: "open",
            netAmount: "2.00",
            readyAt: null,
            requestedAt: "2026-10-17T12:00:00.000Z",
            firedAt: "2026-10-17T12:00:00.000Z",
            lineId: "other-bill-line",
            workingOrderId: "other-bill",
            lineNo: 5,
            courseId: null,
            name: "Other bill dish",
            quantity: "1.000",
            unitPrecision: 0,
            servedQuantity: "0.000",
            servedAt: null,
            released: true,
            kitchen: null,
            note: null,
            extras: [],
            nutrition: {
              allergens: { nuts: { kinds: ["hazelnuts"] } },
              dietaryDeclarations: ["kosher"],
            },
          },
        ],
      },
    });
    let panel = await sentPanelFor(el);
    expect(panel.shadowRoot!.querySelector('[data-fired-line="other-bill-line"]')).toBeNull();
    el.orderId = "other-bill";
    await el.updateComplete;
    panel = await sentPanelFor(el);
    const row = panel.shadowRoot!.querySelector('[data-fired-line="other-bill-line"]')!;
    const nuts = row.querySelector('wt-icon[name="allergen-nuts"]');
    expect(nuts?.getAttribute("role")).toBe("img");
    expect(nuts?.getAttribute("aria-label")).toMatch(/hazelnut|avellana/i);
    expect(row.querySelector('wt-icon[name="diet-kosher"]')).not.toBeNull();
  });
});

describe("eaten here or taken away", () => {
  let previous = currentLocale();
  beforeEach(() => {
    previous = currentLocale();
    setLocale("en-GB");
  });
  afterEach(() => setLocale(previous));

  const segmented = (el: TillTableOrderScreen) =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
      "wt-segmented-control[name='dining']",
    );
  const label = (el: TillTableOrderScreen) =>
    el.shadowRoot!.querySelector("[data-dining-label]")?.textContent?.trim();

  it("offers the switch for an unsaved bill in a department that leaves the way to the till", async () => {
    const { el } = await mount({
      dining: "eat_in",
      diningChoice: null,
      diningStart: { policy: "till_choice", startsAs: "eat_in" },
    });
    const control = segmented(el)!;
    expect(control.value).toBe("eat_in");
    expect(control.options.map((option) => option.label)).toEqual(["Eat here", "Take away"]);
    expect(label(el)).toBeUndefined();
  });

  it("offers the switch for a bill the server still lets switch", async () => {
    const { el } = await mount({
      dining: "takeaway",
      diningChoice: "open",
      diningStart: { policy: "eat_in", startsAs: "eat_in" },
    });
    expect(segmented(el)?.value).toBe("takeaway");
  });

  it("labels a bill whose way is locked", async () => {
    const { el } = await mount({
      dining: "takeaway",
      diningChoice: "locked",
      diningStart: { policy: "till_choice", startsAs: "eat_in" },
    });
    expect(segmented(el)).toBeNull();
    expect(label(el)).toBe("Take away");
    const diningLabel = el.shadowRoot!.querySelector("[data-dining-label]")!;
    expect(getComputedStyle(diningLabel).overflowWrap).toBe("normal");
    expect(
      el.shadowRoot!.querySelector("[data-dining-label]")!.classList.contains("tone-primary"),
    ).toBe(true);
  });

  it("labels a takeaway bill in a takeaway department", async () => {
    const { el } = await mount({
      dining: "takeaway",
      diningChoice: "none",
      diningStart: { policy: "takeaway", startsAs: "takeaway" },
    });
    expect(label(el)).toBe("Take away");
  });

  it("shows nothing for an eat-in bill in an eat-in department, or where the region has no distinction", async () => {
    const { el } = await mount({
      dining: "eat_in",
      diningChoice: "none",
      diningStart: { policy: "eat_in", startsAs: "eat_in" },
    });
    expect(segmented(el)).toBeNull();
    expect(label(el)).toBeUndefined();
    el.diningStart = null;
    el.diningChoice = null;
    await el.updateComplete;
    expect(segmented(el)).toBeNull();
    expect(label(el)).toBeUndefined();
  });

  it("shows nothing for a saved bill whose own way has not been read", async () => {
    const { el } = await mount({
      dining: "takeaway",
      diningChoice: "unread",
      diningStart: { policy: "till_choice", startsAs: "takeaway" },
    });
    expect(segmented(el)).toBeNull();
    expect(label(el)).toBeUndefined();
  });

  it("labels a takeaway bill whose department now sells eaten here as Take away", async () => {
    const { el } = await mount({
      dining: "takeaway",
      diningChoice: "none",
      diningStart: { policy: "eat_in", startsAs: "eat_in" },
    });
    expect(label(el)).toBe("Take away");
  });

  it("labels an eat-in bill whose department now sells taken away as Eat here", async () => {
    const { el } = await mount({
      dining: "eat_in",
      diningChoice: "none",
      diningStart: { policy: "takeaway", startsAs: "takeaway" },
    });
    expect(label(el)).toBe("Eat here");
  });

  it.each(["light", "dark"] as const)(
    "the switch and the label pass an accessibility check (%s)",
    async (theme) => {
      const switching = await mountWidget<TillTableOrderScreen>(
        "till-table-order-screen",
        {
          lines: [],
          dining: "takeaway",
          diningChoice: "open",
          diningStart: { policy: "till_choice", startsAs: "eat_in" },
        },
        theme,
      );
      await segmented(switching.el)!.updateComplete;
      await expectNoA11yViolations(segmented(switching.el)!);
      const labelled = await mountWidget<TillTableOrderScreen>(
        "till-table-order-screen",
        { lines: [], dining: "takeaway", diningChoice: "locked", diningStart: null },
        theme,
      );
      await expectNoA11yViolations(labelled.el.shadowRoot!.querySelector("[data-dining-label]")!);
    },
  );

  it("asks for Take away with the screen's dining-change event", async () => {
    const { el } = await mount({
      dining: "eat_in",
      diningChoice: "open",
      diningStart: { policy: "till_choice", startsAs: "eat_in" },
    });
    const changes: unknown[] = [];
    const outer: unknown[] = [];
    el.parentElement!.addEventListener("dining-change", (event) =>
      changes.push((event as CustomEvent<{ dining: string }>).detail),
    );
    el.parentElement!.addEventListener("wt-change", (event) => outer.push(event));
    await leaveMenuSheet(el);
    const control = segmented(el)!;
    await control.updateComplete;
    await userEvent.click(
      [...control.shadowRoot!.querySelectorAll("button")].find(
        (button) => button.textContent?.trim() === "Take away",
      )!,
    );
    expect(changes).toEqual([{ dining: "takeaway" }]);
    expect(outer).toEqual([]);
  });
});
