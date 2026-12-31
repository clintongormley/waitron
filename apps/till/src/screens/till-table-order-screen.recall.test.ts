// Layer: the table screen's side of Change… taking a sent dish back to New order, before the app.
import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { actionSheetPart } from "@waitron/ui/src/test-helpers.js";
import type { WtAnswerRow, WtDialog, WtMenuRow, WtRowActions } from "@waitron/ui";
import type { PartyBill } from "../api/floor-api.js";
import type { CurrentOrders, TabLine } from "../api/kitchen-api.js";
import { DraftStore } from "../state/draft-sync.js";
import type { RecallLineDetail, RecallResult } from "../state/recall-command.js";
import { es } from "../i18n/strings.js";
import { setLocale } from "../i18n/t.js";
import type { TillBasket } from "../widgets/basket.js";
import type { TillModifierPicker } from "../widgets/modifier-picker.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import { cleanupWidgets, resizeTestWindow } from "../widgets/test-helpers.js";
import { flan, mount, resized, showView } from "./till-table-order-screen.test-helpers.js";
import {
  current,
  currentGroup,
  fired,
  groups,
  now,
  orderGroup,
  row,
} from "./till-table-order-screen.current-orders.test-helpers.js";
import "./till-table-order-screen.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { openSentDetails } from "../../test/open-sent-row.js";
import { enterCount } from "../widgets/count-row.test-helpers.js";

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

const bill: PartyBill = {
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
  total: "10.00",
  outstanding: "10.00",
  hasPayments: false,
  receiptAvailable: false,
};

/** The bill line behind the held Flan row, or the fired one when `sentAt` is given. */
function flanLine(over: Partial<TabLine> = {}): TabLine {
  return {
    changesAfterSending: "held-or-waiting",
    id: "l-flan",
    name: "Flan",
    customerName: "Flan",
    lineNo: 1,
    groupId: "g3",
    productId: flan.id,
    quantity: "2.000",
    unitPrecision: 0,
    unitPriceGross: "2.00",
    servedAt: null,
    courseId: null,
    sentAt: null,
    firedAt: null,
    state: "queued",
    note: "warm",
    listId: null,
    menuItemId: flan.menuItemId!,
    parentProductId: null,
    stationId: "cold",
    movable: true,
    ...over,
  };
}

const cream: TabLine = {
  ...flanLine(),
  id: "l-cream",
  name: "Cream",
  lineNo: 2,
  parentLineNo: 1,
  productId: "cream",
  menuItemId: null,
  listId: "list-extras",
  quantity: "2.000",
  priceQuantity: "1.000",
  unitPriceGross: "1.00",
  note: null,
};

/** Group 3's Flan fired, the kitchen's state `state`. */
function firedFlan(state: "queued" | "preparing" = "queued"): Partial<TillTableOrderScreen> {
  const orders: CurrentOrders = current();
  orders.groups[2] = currentGroup("g3", 3, "fired", [
    row("l-flan", "Flan", "2.000", {
      kitchen: { stationId: null, movable: false, state, firedAt: fired },
    }),
  ]);
  return {
    currentOrders: orders,
    groups: groups.map((group) => (group.id === "g3" ? orderGroup("g3", 3, "fired") : group)),
    lines: [flanLine({ sentAt: fired, firedAt: fired, state })],
  };
}

async function openFlan(over: Partial<TillTableOrderScreen> = {}) {
  const { el } = await mount({
    currentOrders: current(),
    groups,
    now,
    bills: [bill],
    lines: [flanLine(), cream],
    ...over,
  });
  await resizeTestWindow(1280);
  el.style.width = "1280px";
  await resized(el);
  const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  await panel.updateComplete;
  await openSentDetails(panel, "l-flan");
  await el.updateComplete;
  const recalls: RecallLineDetail[] = [];
  el.addEventListener("recall-line", (event) =>
    recalls.push((event as CustomEvent<RecallLineDetail>).detail),
  );
  return { el, panel, recalls };
}

const inSheet = <T extends HTMLElement = HTMLElement>(panel: TillSentOrders, selector: string) =>
  panel.shadowRoot!.querySelector<T>(`li[data-open] ${selector}`);

async function tap(el: TillTableOrderScreen, panel: TillSentOrders, selector: string) {
  const target = inSheet(panel, selector);
  expect(target, `${selector} is drawn`).not.toBeNull();
  await userEvent.click(target!);
  await el.updateComplete;
  await panel.updateComplete;
}

async function answer(
  el: TillTableOrderScreen,
  panel: TillSentOrders,
  detail: RecallLineDetail,
  result: RecallResult | undefined,
) {
  detail.settled(result);
  await el.updateComplete;
  await panel.updateComplete;
}

const windowOpen = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<WtDialog>("[data-sent-line-dialog]")!.open;

it("takes a held dish straight back to New order, naming it as it was sent", async () => {
  const { el, panel, recalls } = await openFlan();
  await tap(el, panel, "[data-sent-line-change]");
  expect(inSheet(panel, "[data-sent-change-question]")).toBeNull();
  expect(recalls.map(({ lineIds, line, dish }) => ({ lineIds, line, dish }))).toEqual([
    {
      lineIds: ["l-flan"],
      line: {
        menuItemId: "offer-flan",
        variantId: null,
        options: [],
        extras: [{ listId: "list-extras", picks: [{ productId: "cream", quantity: 1 }] }],
        note: "warm",
      },
      dish: "Flan",
    },
  ]);
  expect(windowOpen(el)).toBe(false);
});

it("names the dish's stored choices the till's menu no longer offers", async () => {
  const answer = (listId: string, labelName: string) => ({
    listId,
    listName: { en: listId },
    listCustomerName: null,
    listKitchenName: null,
    labelName: { en: labelName },
    labelCustomerName: null,
    labelKitchenName: null,
  });
  const { el, panel, recalls } = await openFlan({
    lines: [
      flanLine({ optionSnapshots: [answer("list-a", "Rare"), answer("list-b", "Hot")] }),
      cream,
    ],
  });
  await tap(el, panel, "[data-sent-line-change]");
  expect(recalls.map(({ line, goneChoices }) => ({ options: line.options, goneChoices }))).toEqual([
    { options: [], goneChoices: ["Rare", "Hot"] },
  ]);
});

it("takes a held row of two back as one recall naming both dishes", async () => {
  const portion = (lineId: string, lineNo: number) =>
    row(lineId, "Flan", "1.000", {
      lineNo,
      released: false,
      firedAt: null,
      kitchen: { stationId: null, movable: false, state: "queued", firedAt: null },
    });
  const orders = current();
  orders.groups[2] = currentGroup("g3", 3, "held", [portion("l-flan", 1), portion("l-flan-2", 2)]);
  const { el, panel, recalls } = await openFlan({
    currentOrders: orders,
    lines: [
      flanLine({ quantity: "1.000", portion: true }),
      flanLine({ id: "l-flan-2", lineNo: 2, quantity: "1.000", portion: true }),
    ],
  });
  await tap(el, panel, "[data-sent-line-change]");
  expect(recalls.map(({ lineIds, line }) => ({ lineIds, line }))).toEqual([
    {
      lineIds: ["l-flan", "l-flan-2"],
      line: { menuItemId: "offer-flan", variantId: null, options: [], extras: [], note: "warm" },
    },
  ]);
});

it("names a row of two's extra once per dish, from the first dish's own extras rows", async () => {
  const portion = (lineId: string, lineNo: number) =>
    row(lineId, "Flan", "1.000", {
      lineNo,
      released: false,
      firedAt: null,
      kitchen: { stationId: null, movable: false, state: "queued", firedAt: null },
    });
  const orders = current();
  orders.groups[2] = currentGroup("g3", 3, "held", [portion("l-flan", 1), portion("l-flan-2", 2)]);
  const creamOf = (id: string, lineNo: number, parentLineNo: number) => ({
    ...cream,
    id,
    lineNo,
    parentLineNo,
    quantity: "1.000",
  });
  const { el, panel, recalls } = await openFlan({
    currentOrders: orders,
    lines: [
      flanLine({ quantity: "1.000", portion: true }),
      flanLine({ id: "l-flan-2", lineNo: 2, quantity: "1.000", portion: true }),
      creamOf("l-cream", 3, 1),
      creamOf("l-cream-2", 4, 2),
    ],
  });
  await tap(el, panel, "[data-sent-line-change]");
  expect(recalls.map(({ lineIds, line }) => ({ lineIds, line }))).toEqual([
    {
      lineIds: ["l-flan", "l-flan-2"],
      line: {
        menuItemId: "offer-flan",
        variantId: null,
        options: [],
        extras: [{ listId: "list-extras", picks: [{ productId: "cream", quantity: 1 }] }],
        note: "warm",
      },
    },
  ]);
});

it("keeps the held dish's Change… busy and every other action waiting while the recall runs", async () => {
  const { el, panel, recalls } = await openFlan();
  await tap(el, panel, "[data-sent-line-change]");
  // The app saves New order first, which hides a sent dish's Change… while it sends.
  el.draftStore!.sending = true;
  el.requestUpdate();
  await el.updateComplete;
  await panel.updateComplete;
  const change = inSheet(panel, "[data-sent-line-change]");
  expect(change?.getAttribute("aria-busy")).toBe("true");
  const actions = [...panel.shadowRoot!.querySelectorAll("li[data-open] [data-sent-action]")];
  expect(actions.length).toBeGreaterThan(1);
  // Change… takes no press but keeps focus, as a busy control does; the others are disabled.
  expect(change?.getAttribute("aria-disabled")).toBe("true");
  expect(change?.hasAttribute("disabled")).toBe(false);
  const others = actions.filter((action) => action !== change);
  expect(others.length).toBeGreaterThan(0);
  expect(others.every((action) => action.hasAttribute("disabled"))).toBe(true);
  const taps = recalls.length;
  await userEvent.click(change!, { force: true });
  expect(recalls).toHaveLength(taps);
  expect(recalls).toHaveLength(1);
});

it("keeps every action of the held dish's sheet drawn, and spins on Change…, while the recall runs", async () => {
  const { el, panel } = await openFlan();
  const drawn = () =>
    [...panel.shadowRoot!.querySelectorAll("li[data-open] [data-sent-action]")].map((action) =>
      action.getAttributeNames().find((name) => name.startsWith("data-sent-line-")),
    );
  const before = drawn();
  expect(before).toContain("data-sent-line-comp");
  el.addEventListener("recall-line", () => (el.groupCommandBusy = true));
  await tap(el, panel, "[data-sent-line-change]");
  // The app saves New order first, as its command starts.
  el.draftStore!.sending = true;
  el.requestUpdate();
  await el.updateComplete;
  await panel.updateComplete;
  expect(drawn()).toEqual(before);
  const marks = async (action: string) => {
    const row = inSheet<WtMenuRow>(panel, `[data-sent-line-${action}] wt-menu-row`)!;
    await row.updateComplete;
    return [...row.shadowRoot!.querySelectorAll('[part~="trailing"] > :not(.value)')].map((mark) =>
      mark.getAttribute("part"),
    );
  };
  expect(await marks("change")).toEqual(["spinner"]);
  expect(await marks("comp")).toEqual(["chevron"]);
});

it("asks about a fired dish, and Not started yet takes it back to New order", async () => {
  const { el, panel, recalls } = await openFlan(firedFlan());
  await tap(el, panel, "[data-sent-line-change]");
  expect(inSheet(panel, "[data-sent-change-question]")?.textContent?.trim()).toBe(
    "Has the kitchen started it?",
  );
  expect(inSheet(panel, "[data-sent-action]")).toBeNull();
  expect(recalls).toHaveLength(0);
  await tap(el, panel, '[data-sent-change-answer="not-started"]');
  expect(recalls.map(({ lineIds }) => lineIds)).toEqual([["l-flan"]]);
  expect(inSheet(panel, '[data-sent-change-answer="not-started"]')!.hasAttribute("busy")).toBe(
    true,
  );
  expect(inSheet(panel, '[data-sent-change-answer="started"]')!.hasAttribute("disabled")).toBe(
    true,
  );
  expect(windowOpen(el)).toBe(false);
});

/** Expects the sheet to show the started step for the Flan, and no window or recall yet. */
function expectKitchenStep(el: TillTableOrderScreen, panel: TillSentOrders, recalls: unknown[]) {
  expect(inSheet(panel, "[data-sent-change-kitchen-started]")?.textContent?.trim()).toBe(
    "The kitchen has started Flan.",
  );
  expect(inSheet(panel, '[data-sent-change-kitchen="can"]')?.getAttribute("label")).toBe(
    "The kitchen can change it",
  );
  expect(inSheet(panel, '[data-sent-change-kitchen="cancel"]')?.getAttribute("label")).toBe(
    "Cancel dish",
  );
  expect(inSheet(panel, "[data-sent-change-question]")).toBeNull();
  expect(inSheet(panel, "[data-sent-action]")).toBeNull();
  expect(windowOpen(el)).toBe(false);
  expect(recalls).toHaveLength(0);
}

it("says the kitchen has started the dish when staff answer Started", async () => {
  const { el, panel, recalls } = await openFlan(firedFlan());
  await tap(el, panel, "[data-sent-line-change]");
  await tap(el, panel, '[data-sent-change-answer="started"]');
  expectKitchenStep(el, panel, recalls);
});

it("says the kitchen has started a dish it is preparing straight from Change…", async () => {
  const { el, panel, recalls } = await openFlan(firedFlan("preparing"));
  await tap(el, panel, "[data-sent-line-change]");
  expectKitchenStep(el, panel, recalls);
});

it("opens the Change dish window from The kitchen can change it, its save saying the kitchen agreed", async () => {
  const { el, panel } = await openFlan(firedFlan("preparing"));
  const changes: { patch: { kitchenAgreed?: true } }[] = [];
  el.addEventListener("change-line", (event) => changes.push((event as CustomEvent).detail));
  await tap(el, panel, "[data-sent-line-change]");
  await tap(el, panel, '[data-sent-change-kitchen="can"]');
  expect(windowOpen(el)).toBe(true);
  const dialog = el.shadowRoot!.querySelector<WtDialog>("[data-sent-line-dialog]")!;
  const picker = dialog.querySelector<TillModifierPicker>("till-modifier-picker")!;
  await picker.updateComplete;
  await enterCount(picker.shadowRoot!.querySelector("wt-count-row")!, "3");
  await picker.updateComplete;
  await el.updateComplete;
  await userEvent.click(el.shadowRoot!.querySelector("[data-sent-change]")!);
  expect(changes.map(({ patch }) => patch.kitchenAgreed)).toEqual([true]);
});

it("cancels the dish from Cancel dish, passing on that the kitchen has started it", async () => {
  const { el, panel } = await openFlan(firedFlan());
  const cancels: unknown[] = [];
  el.addEventListener("cancel-item", (event) => cancels.push((event as CustomEvent).detail));
  await tap(el, panel, "[data-sent-line-change]");
  await tap(el, panel, '[data-sent-change-answer="started"]');
  await tap(el, panel, '[data-sent-change-kitchen="cancel"]');
  expect(cancels).toEqual([
    {
      lineId: "l-flan",
      preparationStarted: true,
    },
  ]);
});

it("goes back from the started step to the dish's actions, the sheet staying open", async () => {
  const { el, panel } = await openFlan(firedFlan("preparing"));
  await tap(el, panel, "[data-sent-line-change]");
  expect(inSheet(panel, "[data-sent-change-back]")?.textContent?.trim()).toBe("Change…");
  await tap(el, panel, "[data-sent-change-back]");
  expect(inSheet(panel, "[data-sent-change-kitchen]")).toBeNull();
  expect(inSheet(panel, "[data-sent-line-change]")).not.toBeNull();
  expect(inSheet(panel, "[data-sent-more]")?.hasAttribute("data-open")).toBe(true);
});

it("takes the started step away when the dish can no longer be changed while it is open", async () => {
  const { el, panel, recalls } = await openFlan(firedFlan("preparing"));
  await tap(el, panel, "[data-sent-line-change]");
  expectKitchenStep(el, panel, recalls);
  // A live update: the dish's station now takes no change once a dish is fired.
  Object.assign(el, {
    ...firedFlan("preparing"),
    lines: [
      flanLine({ sentAt: fired, firedAt: fired, state: "preparing", changesAfterSending: "held" }),
    ],
  });
  await el.updateComplete;
  await panel.updateComplete;
  expect(inSheet(panel, "[data-sent-change-kitchen-started]")).toBeNull();
  expect(inSheet(panel, "[data-sent-change-kitchen]")).toBeNull();
  expect(inSheet(panel, "[data-sent-more]")?.hasAttribute("data-open")).toBe(true);
  expect(inSheet(panel, "[data-sent-action]")).not.toBeNull();
  expect(inSheet(panel, "[data-sent-line-change]")).toBeNull();
  expect(inSheet(panel, "[data-sent-line-void]:not([disabled])")).not.toBeNull();
});

it("offers no Change… on a bill holding money", async () => {
  const { panel } = await openFlan({ bills: [{ ...bill, hasPayments: true, holdsMoney: true }] });
  expect(inSheet(panel, "[data-sent-action]")).not.toBeNull();
  expect(inSheet(panel, "[data-sent-line-change]")).toBeNull();
});

it.each(["locked", "sending"] as const)(
  "offers no Change… while New order is %s",
  async (change) => {
    const draftStore = new DraftStore();
    if (change === "locked") draftStore.lockEdits();
    else draftStore.sending = true;
    const { panel } = await openFlan({ draftStore });
    expect(inSheet(panel, "[data-sent-facts]")).not.toBeNull();
    expect(inSheet(panel, "[data-sent-line-change]")).toBeNull();
  },
);

it("replaces the Cancel failure with the latest Change refusal", async () => {
  const { el, panel, recalls } = await openFlan(firedFlan());
  el.addEventListener("cancel-item", (event) => {
    const detail = (event as CustomEvent).detail;
    Object.assign(detail, { reading: Promise.resolve(), dishError: "Cancel failed." });
  });
  await tap(el, panel, "[data-sent-line-void]");
  const message = () => inSheet(panel, '[role="alert"]')?.textContent?.trim();
  await expect.poll(message).toBe("Cancel failed.");
  const served: unknown[] = [];
  el.addEventListener("serve-lines", (event) => served.push((event as CustomEvent).detail.items));
  await tap(el, panel, "[data-sent-serve=one]");
  expect(served).toEqual([[{ lineId: "l-flan", quantity: "1" }]]);
  expect(message()).toBeUndefined();
  await tap(el, panel, "[data-sent-line-void]");
  await tap(el, panel, "[data-sent-line-change]");
  await tap(el, panel, '[data-sent-change-answer="not-started"]');
  await answer(el, panel, recalls[0]!, {
    refused: "bill.payments_received",
    text: "Payment taken.",
  });
  expect(message()).toBe("Payment taken.");
});

it("says in the sheet why the dish did not go back, and offers it again", async () => {
  const { el, panel, recalls } = await openFlan(firedFlan());
  await tap(el, panel, "[data-sent-line-change]");
  await tap(el, panel, '[data-sent-change-answer="not-started"]');
  await answer(el, panel, recalls[0]!, {
    refused: "bill.payments_received",
    text: "This bill has taken a payment.",
  });
  expect(inSheet(panel, '[role="alert"]')?.textContent?.trim()).toBe(
    "This bill has taken a payment.",
  );
  const notStarted = inSheet(panel, '[data-sent-change-answer="not-started"]')!;
  expect(notStarted.hasAttribute("busy")).toBe(false);
  expect(notStarted.hasAttribute("disabled")).toBe(false);
  expect(windowOpen(el)).toBe(false);
});

/** Where the text in `element` starts and ends on screen. */
function textEdges(element: Element): { left: number; right: number } {
  const range = document.createRange();
  range.selectNodeContents(element);
  const { left, right } = range.getBoundingClientRect();
  return { left, right };
}

it.each([
  [390, 844],
  [1280, 800],
])(
  "starts the question and the refusal where the dish's facts start, and ends them inside the facts' end (%i px)",
  async (width, height) => {
    const previous = [innerWidth, innerHeight] as const;
    try {
      await page.viewport(width, height);
      const { el } = await mount({
        currentOrders: current(),
        groups,
        now,
        bills: [bill],
        lines: [flanLine(), cream],
        ...firedFlan(),
      });
      el.style.width = "100%";
      await resized(el);
      await showView(el, "order", { ifShown: true });
      const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
      await panel.updateComplete;
      await openSentDetails(panel, "l-flan");
      const recalls: RecallLineDetail[] = [];
      el.addEventListener("recall-line", (event) =>
        recalls.push((event as CustomEvent<RecallLineDetail>).detail),
      );
      await tap(el, panel, "[data-sent-line-change]");
      await tap(el, panel, '[data-sent-change-answer="not-started"]');
      await answer(el, panel, recalls[0]!, {
        refused: "bill.payments_received",
        text: "This bill has taken a payment, so the dish stays with the kitchen as it was sent.",
      });
      const facts = inSheet(panel, "[data-sent-facts]")!;
      const title = textEdges(facts.shadowRoot!.querySelector('[part="title"]')!);
      const factsEnd = facts.shadowRoot!.querySelector(".facts")!;
      const factsBox = factsEnd.getBoundingClientRect();
      const factsPaddingEnd = parseFloat(getComputedStyle(factsEnd).paddingInlineEnd);
      for (const selector of ["[data-sent-change-question]", '[role="alert"]']) {
        const line = inSheet(panel, selector)!;
        expect(line, `${selector} is drawn`).not.toBeNull();
        const text = textEdges(line);
        expect(text.left - title.left, `${selector}'s start against the facts'`).toBeCloseTo(0, 0);
        const lineBox = line.getBoundingClientRect();
        const linePaddingEnd = parseFloat(getComputedStyle(line).paddingInlineEnd);
        expect(
          lineBox.right - linePaddingEnd,
          `${selector}'s wrapping edge against the facts'`,
        ).toBeCloseTo(factsBox.right - factsPaddingEnd, 0);
      }
    } finally {
      await page.viewport(...previous);
    }
  },
);

it("says the kitchen has started the dish when it started while the dish was on its way back", async () => {
  const { el, panel, recalls } = await openFlan(firedFlan());
  await tap(el, panel, "[data-sent-line-change]");
  await tap(el, panel, '[data-sent-change-answer="not-started"]');
  // The app is still busy with the recall when it answers.
  el.groupCommandBusy = true;
  await answer(el, panel, recalls[0]!, { refused: "ticket.already_started", text: "Started." });
  el.groupCommandBusy = false;
  await el.updateComplete;
  await panel.updateComplete;
  expectKitchenStep(el, panel, []);
  expect(inSheet(panel, '[role="alert"]')).toBeNull();
});

it("opens the dish in New order once it is back there", async () => {
  const draftStore = new DraftStore();
  const { el, panel, recalls } = await openFlan({ draftStore });
  await tap(el, panel, "[data-sent-line-change]");
  // What the app reads again before it answers: the dish, back in New order.
  draftStore.loadFrom("draft", [{ product: flan, quantity: "2", place: { kind: "fire" } }]);
  draftStore.lines[0]!.draftLineId = "d-flan";
  el.groupCommandBusy = true;
  await answer(el, panel, recalls[0]!, { recalledLineId: "d-flan" });
  el.groupCommandBusy = false;
  await el.updateComplete;
  for (const basket of el.shadowRoot!.querySelectorAll<TillBasket>("till-basket"))
    await basket.updateComplete;
  expect(el.shadowRoot!.querySelector('[data-draft-open="0"]')).not.toBeNull();
});

/** Opens the fired Flan's sheet and taps Not started yet, the app marking its command busy as it
 * takes the event, as till-app's `#onRecallLine` does; `settle` answers, and the screen draws that
 * answer before it learns the command has ended, as it does from the app's next render. */
async function recallWhileBusy() {
  const opened = await openFlan(firedFlan());
  const { el, panel } = opened;
  el.addEventListener("recall-line", () => (el.groupCommandBusy = true));
  await tap(el, panel, "[data-sent-line-change]");
  await tap(el, panel, '[data-sent-change-answer="not-started"]');
  // A closing sheet reports it a task later, so this waits past where it would have.
  await new Promise((resolve) => setTimeout(resolve, 50));
  await el.updateComplete;
  await panel.updateComplete;
  const settle = async (result: RecallResult) => {
    opened.recalls[0]!.settled(result);
    await el.updateComplete;
    await panel.updateComplete;
    el.groupCommandBusy = false;
    await el.updateComplete;
    await panel.updateComplete;
  };
  return { ...opened, settle };
}

it("keeps the sheet open while the app's command runs, and says there why the dish did not go back", async () => {
  const { el, panel, settle } = await recallWhileBusy();
  expect(inSheet(panel, "[data-sent-more]")?.hasAttribute("data-open")).toBe(true);
  await settle({ refused: "bill.payments_received", text: "This bill has taken a payment." });
  // A closing sheet reports it a task later.
  await new Promise((resolve) => setTimeout(resolve, 50));
  await el.updateComplete;
  await panel.updateComplete;
  expect(inSheet(panel, "[data-sent-more]")?.hasAttribute("data-open")).toBe(true);
  expect(inSheet(panel, '[role="alert"]')?.textContent?.trim()).toBe(
    "This bill has taken a payment.",
  );
});

/** The fired Flan as one of `count` identical one-portion dishes. */
function firedFlans(count: 1 | 2): Partial<TillTableOrderScreen> {
  const base = firedFlan("preparing");
  const ids = ["l-flan", "l-flan-2"].slice(0, count);
  const orders = base.currentOrders!;
  const [first] = orders.groups[2]!.rows;
  orders.groups[2]!.rows = ids.map((lineId, index) => ({
    ...first!,
    lineId,
    lineNo: index + 1,
    quantity: "1.000",
  }));
  const lines = ids.map((id, index) => ({
    ...base.lines![0]!,
    id,
    lineNo: index + 1,
    quantity: "1.000",
    portion: true,
  }));
  return { ...base, lines };
}

it("keeps what was typed in the Change dish window when an identical dish joins its row", async () => {
  const { el, panel } = await openFlan(firedFlans(1));
  await tap(el, panel, "[data-sent-line-change]");
  await tap(el, panel, '[data-sent-change-kitchen="can"]');
  const picker = el.shadowRoot!.querySelector<TillModifierPicker>("[data-sent-change-fields]")!;
  await picker.updateComplete;
  await enterCount(picker.shadowRoot!.querySelector("wt-count-row")!, "3");
  await el.updateComplete;
  Object.assign(el, firedFlans(2));
  await el.updateComplete;
  await panel.updateComplete;
  await el.updateComplete;
  expect(windowOpen(el)).toBe(true);
  expect(el.shadowRoot!.querySelector("[data-sent-change-fields]")).toBe(picker);
  const changes: unknown[] = [];
  el.addEventListener("change-line", (event) => changes.push((event as CustomEvent).detail));
  await userEvent.click(el.shadowRoot!.querySelector("[data-sent-change]")!);
  expect(changes).toMatchObject([{ lineNo: 1, patch: { quantity: "3", portionLineNos: [] } }]);
});

it("says why the dish did not go back in a sheet closed and opened again meanwhile", async () => {
  const { el, panel, settle } = await recallWhileBusy();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => inSheet(panel, "[data-sent-more][data-open]")).toBeNull();
  await openSentDetails(panel, "l-flan");
  await el.updateComplete;
  await settle({ refused: "bill.payments_received", text: "This bill has taken a payment." });
  expect(inSheet(panel, '[role="alert"]')?.textContent?.trim()).toBe(
    "This bill has taken a payment.",
  );
});

it("keeps another row's ⋮ disabled while the app's command runs", async () => {
  const { el, panel } = await recallWhileBusy();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => inSheet(panel, "[data-sent-more][data-open]")).toBeNull();
  expect(el.groupCommandBusy).toBe(true);
  const other = panel.renderRoot.querySelector('[data-sent-row="l-croq"]')!;
  expect(other.closest("wt-row-actions")?.disabled).toBe(true);
});

it("says the kitchen has started the dish when it started during the app's command", async () => {
  const { el, panel, settle } = await recallWhileBusy();
  await settle({ refused: "ticket.already_started", text: "Started." });
  expectKitchenStep(el, panel, []);
});

it("says the kitchen has started the dish, offering Cancel dish alone, when the bill took a payment while the dish was on its way back", async () => {
  const { el, panel, settle } = await recallWhileBusy();
  // What the app reads again before it answers: the bill now holding a payment.
  el.bills = [{ ...bill, hasPayments: true, holdsMoney: true }];
  await settle({ refused: "ticket.already_started", text: "Started." });
  expect(inSheet(panel, "[data-sent-more]")?.hasAttribute("data-open")).toBe(true);
  expect(inSheet(panel, "[data-sent-change-kitchen-started]")?.textContent?.trim()).toBe(
    "The kitchen has started Flan.",
  );
  expect(
    [...panel.shadowRoot!.querySelectorAll("li[data-open] [data-sent-change-kitchen]")].map((row) =>
      row.getAttribute("data-sent-change-kitchen"),
    ),
  ).toEqual(["cancel"]);
  expect(inSheet(panel, "[data-sent-change-back]")).not.toBeNull();
  expect(inSheet(panel, "[data-sent-action]")).toBeNull();
  expect(inSheet(panel, '[role="alert"]')).toBeNull();
  await expect
    .poll(() => deepActive())
    .toBe(
      inSheet<WtAnswerRow>(panel, '[data-sent-change-kitchen="cancel"]')?.shadowRoot?.querySelector(
        "button",
      ),
    );
});

it("opens no Change dish window when the kitchen started the dish after staff closed the sheet", async () => {
  const { el, panel, settle } = await recallWhileBusy();
  const more = inSheet<WtRowActions>(panel, "[data-sent-more]")!;
  const closed = new Promise((resolve) => more.addEventListener("wt-row-actions-toggle", resolve));
  more.hide();
  await closed;
  await settle({ refused: "ticket.already_started", text: "Started." });
  expect(windowOpen(el)).toBe(false);
});

it("keeps the sheet open, saying why, when the dish the kitchen started on its way back can no longer be changed", async () => {
  const { el, panel, settle } = await recallWhileBusy();
  // What the app reads again before it answers: the kitchen making the dish, at a station that
  // takes no change once a dish is sent.
  Object.assign(el, {
    ...firedFlan("preparing"),
    lines: [
      flanLine({ sentAt: fired, firedAt: fired, state: "preparing", changesAfterSending: "held" }),
    ],
  });
  const words = "Flan is already being made and can no longer be changed.";
  await settle({ refused: "ticket.already_started", text: words, cancelOnly: true });
  // A closing sheet reports it a task later.
  await new Promise((resolve) => setTimeout(resolve, 50));
  await el.updateComplete;
  await panel.updateComplete;
  expect(windowOpen(el)).toBe(false);
  expect(inSheet(panel, "[data-sent-more]")?.hasAttribute("data-open")).toBe(true);
  expect(inSheet(panel, '[role="alert"]')?.textContent?.trim()).toBe(words);
  expect(inSheet(panel, "[data-sent-line-change]")).toBeNull();
  const cancel = inSheet(panel, "[data-sent-line-void]:not([disabled])");
  expect(cancel).not.toBeNull();
  await expect.poll(() => deepActive()).toBe(cancel);
});

it.each([
  ["as the app's command ends", false],
  ["after the app's command has ended", true],
])("closes the sheet once the dish is back in New order, %s", async (_, ended) => {
  const { el, panel, settle } = await recallWhileBusy();
  const more = inSheet<WtRowActions>(panel, "[data-sent-more]")!;
  const closed = new Promise((resolve) => more.addEventListener("wt-row-actions-toggle", resolve));
  if (ended) {
    // Nothing busy is left to disable ⋮, so only the answer can close its sheet.
    el.groupCommandBusy = false;
    await el.updateComplete;
    await panel.updateComplete;
    expect(more.hasAttribute("disabled")).toBe(false);
  }
  await settle({ recalledLineId: "d-flan" });
  await closed;
  expect(more.hasAttribute("data-open")).toBe(false);
});

/** Takes the held Flan back with New order still empty when the app answers, as when the box
 * took it but the read after it failed. */
async function recallBeforeRead() {
  const draftStore = new DraftStore();
  const opened = await openFlan({ draftStore });
  const { el, panel, recalls } = opened;
  await tap(el, panel, "[data-sent-line-change]");
  el.groupCommandBusy = true;
  await answer(el, panel, recalls[0]!, { recalledLineId: "d-flan" });
  el.groupCommandBusy = false;
  await el.updateComplete;
  /** The read that brings the recalled dish into `store`'s New order. */
  const read = async (store: DraftStore) => {
    store.loadFrom("draft", [{ product: flan, quantity: "2", place: { kind: "fire" } }]);
    store.lines[0]!.draftLineId = "d-flan";
    store.emit("changed");
    await el.updateComplete;
    for (const basket of el.shadowRoot!.querySelectorAll<TillBasket>("till-basket"))
      await basket.updateComplete;
  };
  return { ...opened, draftStore, read };
}

it("opens the recalled dish when New order brings it on a later read", async () => {
  const { el, draftStore, read } = await recallBeforeRead();
  expect(el.shadowRoot!.querySelector('[data-draft-open="0"]')).toBeNull();
  await read(draftStore);
  expect(el.shadowRoot!.querySelector('[data-draft-open="0"]')).not.toBeNull();
});

it.each([
  ["shows another bill", { orderId: "wo-5" }, false],
  ["holds another New order for the bill, as after signing out and in", {}, true],
  ["shows another bill and its New order", { orderId: "wo-5" }, true],
] as const)(
  "does not open the recalled dish once the screen %s",
  async (_, over: Partial<TillTableOrderScreen>, newStore) => {
    const { el, draftStore, read } = await recallBeforeRead();
    const shown = newStore ? new DraftStore() : draftStore;
    Object.assign(el, { ...over, draftStore: shown });
    await el.updateComplete;
    await read(shown);
    expect(el.shadowRoot!.querySelector('[data-draft-open="0"]')).toBeNull();
  },
);

it.each(["bill.payments_received", "ticket.already_started"])(
  "reopens a refused Change dish once a recall refused (%s) after its sheet was closed has let go of the dish",
  async (refused) => {
    const { el, panel, recalls } = await openFlan({
      ...firedFlan(),
      revision: 9,
      billEdit: { billId: "wo-4", editorVersion: 3, draftId: "draft-1", draftRevision: 2 },
    });
    el.addEventListener("recall-line", () => (el.groupCommandBusy = true));
    // A Change dish sent from the window, its answer still to come.
    await tap(el, panel, "[data-sent-line-change]");
    await tap(el, panel, '[data-sent-change-answer="started"]');
    await tap(el, panel, '[data-sent-change-kitchen="can"]');
    const dialog = el.shadowRoot!.querySelector<WtDialog>("[data-sent-line-dialog]")!;
    const picker = dialog.querySelector<TillModifierPicker>("till-modifier-picker")!;
    await picker.updateComplete;
    await enterCount(picker.shadowRoot!.querySelector("wt-count-row")!, "3");
    await picker.updateComplete;
    await el.updateComplete;
    const closed = new Promise((resolve) =>
      dialog.addEventListener("wt-close", resolve, { once: true }),
    );
    await userEvent.click(el.shadowRoot!.querySelector("[data-sent-change]")!);
    await closed;
    // Meanwhile a recall of the same dish, its sheet closed before the box refuses it.
    await openSentDetails(panel, "l-flan");
    await tap(el, panel, "[data-sent-line-change]");
    await tap(el, panel, '[data-sent-change-answer="not-started"]');
    const more = inSheet<WtRowActions>(panel, "[data-sent-more]")!;
    const hidden = new Promise((resolve) =>
      more.addEventListener("wt-row-actions-toggle", resolve),
    );
    more.hide();
    await hidden;
    recalls[0]!.settled({ refused, text: "Refused." });
    el.groupCommandBusy = false;
    await el.updateComplete;
    expect(windowOpen(el)).toBe(false);
    el.changeRefusal = { lineNo: 1, message: "Started." };
    await el.updateComplete;
    expect(windowOpen(el)).toBe(true);
  },
);

/** The ⋮ sheet's surface, for its edges. */
const sheetOf = (panel: TillSentOrders) =>
  inSheet<WtRowActions>(panel, "[data-sent-more]")!
    .shadowRoot!.querySelector("wt-step-sheet")!
    .shadowRoot!.querySelector<HTMLElement>('[part="sheet"]')!;

/** The fired Flan's question step at `width` × `height`, the recall refused with `result`. */
async function refusedOnTheQuestion(width: number, height: number, result: RecallResult) {
  await page.viewport(width, height);
  const { el } = await mount({
    currentOrders: current(),
    groups,
    now,
    bills: [bill],
    lines: [flanLine(), cream],
    ...firedFlan(),
  });
  el.style.width = "100%";
  await resized(el);
  await showView(el, "order", { ifShown: true });
  const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  await panel.updateComplete;
  await openSentDetails(panel, "l-flan");
  const recalls: RecallLineDetail[] = [];
  el.addEventListener("recall-line", (event) =>
    recalls.push((event as CustomEvent<RecallLineDetail>).detail),
  );
  await tap(el, panel, "[data-sent-line-change]");
  await tap(el, panel, '[data-sent-change-answer="not-started"]');
  await answer(el, panel, recalls[0]!, result);
  return { el, panel };
}

const changedElsewhere: RecallResult = {
  refused: "working_order.out_of_date",
  text: "This order was changed on another device.",
};

it.each([
  [390, 844],
  [1280, 800],
])(
  "puts the dish's words, the question, the refusal and the answers on the rows' edge, and the price's end level with it (%i px)",
  async (width, height) => {
    const previous = [innerWidth, innerHeight] as const;
    try {
      const { panel } = await refusedOnTheQuestion(width, height, changedElsewhere);
      const box = sheetOf(panel).getBoundingClientRect();
      const line = sheetOf(panel).clientLeft;
      const sheet = { left: box.left + line, right: box.right - line };
      const edge = parseFloat(
        getComputedStyle(sheetOf(panel)).getPropertyValue("--wt-menu-row-padding-start"),
      );
      expect(edge).toBe(20);
      const facts = inSheet(panel, "[data-sent-facts]")!.shadowRoot!;
      expect(textEdges(facts.querySelector('[part="caption"]')!).left - sheet.left).toBeCloseTo(
        edge,
        0,
      );
      expect(textEdges(facts.querySelector('[part="title"]')!).left - sheet.left).toBeCloseTo(
        edge,
        0,
      );
      expect(sheet.right - textEdges(facts.querySelector('[part="price"]')!).right).toBeCloseTo(
        edge,
        0,
      );
      const answer = inSheet(panel, '[data-sent-change-answer="not-started"]')!;
      for (const [name, line] of [
        ["question", inSheet(panel, "[data-sent-change-question]")!],
        ["refusal", inSheet(panel, '[role="alert"]')!],
        ["answer", answer.shadowRoot!.querySelector('[part~="label"]')!],
      ] as const)
        expect(textEdges(line).left - sheet.left, `${name}'s start`).toBeCloseTo(edge, 0);
    } finally {
      await page.viewport(...previous);
    }
  },
);

it("draws the refusal as the shared line below the answers, and the question as the sheet's question", async () => {
  const previous = [innerWidth, innerHeight] as const;
  try {
    const { panel } = await refusedOnTheQuestion(390, 844, changedElsewhere);
    const refusal = inSheet(panel, '[role="alert"]')!;
    const question = inSheet(panel, "[data-sent-change-question]")!;
    expect(refusal.matches(".form-message")).toBe(true);
    expect(
      refusal.querySelector("[data-danger-icon]")!.getBoundingClientRect().left -
        refusal.getBoundingClientRect().left,
    ).toBeCloseTo(20, 0);
    expect(question.hasAttribute("data-sheet-question")).toBe(true);
    expect(
      refusal.getBoundingClientRect().top -
        inSheet(panel, "[data-sent-change-answers]")!.getBoundingClientRect().bottom,
    ).toBeCloseTo(16, 0);
    const drawn = getComputedStyle(question);
    expect([drawn.fontSize, drawn.borderBottomWidth]).toEqual(["16px", "1px"]);
    const first = inSheet(panel, "[data-sent-change-answer]")!;
    expect(first.getBoundingClientRect().top).toBeCloseTo(
      question.getBoundingClientRect().bottom,
      0,
    );
  } finally {
    await page.viewport(...previous);
  }
});

it("offers Cancel dish on the question step, in place of its answers, once the box says the dish cannot go back", async () => {
  const { el, panel, recalls } = await openFlan(firedFlan());
  await tap(el, panel, "[data-sent-line-change]");
  await tap(el, panel, '[data-sent-change-answer="not-started"]');
  await answer(el, panel, recalls[0]!, {
    refused: "management.request_invalid",
    text: "A choice for Flan is no longer offered.",
    cancelOnly: true,
  });
  expect(inSheet(panel, "[data-sent-change-back]")).not.toBeNull();
  expect(inSheet(panel, '[role="alert"]')?.textContent?.trim()).toBe(
    "A choice for Flan is no longer offered.",
  );
  expect(inSheet(panel, "[data-sent-change-answer]")).toBeNull();
  expect(inSheet(panel, "[data-sent-change-question]")).toBeNull();
  const cancel = inSheet(panel, "[data-sent-line-void]");
  expect(cancel).not.toBeNull();
  expect(cancel!.hasAttribute("disabled")).toBe(false);
});

it("no longer offers Change… on a held dish once the box says it cannot go back", async () => {
  const { el, panel, recalls } = await openFlan();
  await tap(el, panel, "[data-sent-line-change]");
  await answer(el, panel, recalls[0]!, {
    refused: "management.request_invalid",
    text: "A choice for Flan is no longer offered.",
    cancelOnly: true,
  });
  expect(inSheet(panel, '[role="alert"]')).not.toBeNull();
  expect(inSheet(panel, "[data-sent-line-change]")).toBeNull();
  expect(inSheet(panel, "[data-sent-line-void]")).not.toBeNull();
});

it.each([
  ["en", "Taking Flan back to New order…"],
  ["es", es["table.change_taking_back"].replace("{dish}", "Flan")],
] as const)(
  "says the dish is being taken back, not that the order is sending, while New order saves first (%s)",
  async (locale, words) => {
    setLocale(locale);
    const { el, panel } = await openFlan();
    await tap(el, panel, "[data-sent-line-change]");
    el.draftStore!.sending = true;
    el.requestUpdate();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-round-sending]")?.textContent?.trim()).toBe(words);
  },
);

/** The element holding focus, through shadow roots. */
function deepActive(): Element | null {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}

it("keeps focus on the held dish's Change… while it is taken back", async () => {
  const { el, panel } = await openFlan();
  const change = inSheet<HTMLButtonElement>(panel, "[data-sent-line-change]")!;
  change.focus();
  await userEvent.keyboard("{Enter}");
  el.draftStore!.sending = true;
  el.requestUpdate();
  await el.updateComplete;
  await panel.updateComplete;
  expect(change.getAttribute("aria-busy")).toBe("true");
  expect(deepActive()).toBe(change);
});

it("keeps focus on Not started yet while the fired dish is taken back", async () => {
  const { el, panel } = await openFlan(firedFlan());
  await tap(el, panel, "[data-sent-line-change]");
  const notStarted = inSheet<WtAnswerRow>(panel, '[data-sent-change-answer="not-started"]')!;
  notStarted.focus();
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  await panel.updateComplete;
  await notStarted.updateComplete;
  expect(notStarted.hasAttribute("busy")).toBe(true);
  expect(deepActive()).toBe(notStarted.shadowRoot!.querySelector("button"));
});

it("moves focus to the recalled dish's sheet in New order", async () => {
  const draftStore = new DraftStore();
  const { el, panel, recalls } = await openFlan({ draftStore });
  const change = inSheet<HTMLButtonElement>(panel, "[data-sent-line-change]")!;
  change.focus();
  await userEvent.keyboard("{Enter}");
  draftStore.loadFrom("draft", [{ product: flan, quantity: "2", place: { kind: "fire" } }]);
  draftStore.lines[0]!.draftLineId = "d-flan";
  el.groupCommandBusy = true;
  await answer(el, panel, recalls[0]!, { recalledLineId: "d-flan" });
  el.groupCommandBusy = false;
  await el.updateComplete;
  const basket = el.shadowRoot!.querySelector('[data-draft-open="0"]')!.closest("till-basket")!;
  await basket.updateComplete;
  const menu = basket.renderRoot.querySelector("[data-draft-dish-sheet]")!;
  await expect.poll(() => deepActive()).toBe(actionSheetPart(menu.shadowRoot!));
});

const cannotGoBack: RecallResult = {
  refused: "management.request_invalid",
  text: "A choice for Flan is no longer offered.",
  cancelOnly: true,
};

/** Takes the dish back from `control` by keyboard or mouse, the app marking its command busy as it
 * takes the event and answering `result` before the screen learns the command has ended. */
async function refusedFrom(
  opened: Awaited<ReturnType<typeof openFlan>>,
  control: HTMLElement,
  result: RecallResult,
  by: "keyboard" | "mouse" = "keyboard",
) {
  const { el, panel, recalls } = opened;
  el.addEventListener("recall-line", () => (el.groupCommandBusy = true));
  if (by === "mouse") await userEvent.click(control);
  else {
    control.focus();
    await userEvent.keyboard("{Enter}");
  }
  await el.updateComplete;
  await panel.updateComplete;
  recalls[0]!.settled(result);
  await el.updateComplete;
  await panel.updateComplete;
  el.groupCommandBusy = false;
  await el.updateComplete;
  await panel.updateComplete;
}

it.each(["keyboard", "mouse"] as const)(
  "moves focus to the held dish's Cancel dish, never Fire now, once the box says it cannot go back (%s)",
  async (by) => {
    const opened = await openFlan();
    const { panel } = opened;
    await refusedFrom(
      opened,
      inSheet<HTMLButtonElement>(panel, "[data-sent-line-change]")!,
      cannotGoBack,
      by,
    );
    expect(inSheet(panel, "[data-sent-line-change]")).toBeNull();
    expect(inSheet(panel, "[data-sent-line-fire]")).toBeNull();
    const cancel = inSheet(panel, "[data-sent-line-void]:not([disabled])");
    expect(cancel).not.toBeNull();
    await expect.poll(() => deepActive()).toBe(cancel);
  },
);

it("moves focus to Cancel dish on the question step once the box says the fired dish cannot go back", async () => {
  const opened = await openFlan(firedFlan());
  const { el, panel } = opened;
  await tap(el, panel, "[data-sent-line-change]");
  const notStarted = inSheet<WtAnswerRow>(panel, '[data-sent-change-answer="not-started"]')!;
  await refusedFrom(opened, notStarted, cannotGoBack);
  expect(inSheet(panel, "[data-sent-change-answer]")).toBeNull();
  await expect.poll(() => deepActive()).toBe(inSheet(panel, "[data-sent-line-void]"));
});

it("moves focus to Cancel dish, never the dish's first action, on Back from the question step the box refused", async () => {
  const opened = await openFlan(firedFlan());
  const { el, panel } = opened;
  await tap(el, panel, "[data-sent-line-change]");
  const notStarted = inSheet<WtAnswerRow>(panel, '[data-sent-change-answer="not-started"]')!;
  await refusedFrom(opened, notStarted, cannotGoBack);
  const back = inSheet<HTMLButtonElement>(panel, "[data-sent-change-back]")!;
  back.focus();
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  await panel.updateComplete;
  for (let frame = 0; frame < 3; frame += 1)
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  expect(inSheet(panel, "[data-sent-change-back]")).toBeNull();
  expect(inSheet(panel, "[data-sent-line-change]")).toBeNull();
  const cancel = inSheet(panel, "[data-sent-line-void]:not([disabled])");
  expect(cancel).not.toBeNull();
  expect(
    inSheet(panel, "[data-sent-action]:not([disabled])"),
    "another action comes first",
  ).not.toBe(cancel);
  expect(deepActive()).toBe(cancel);
});

it("leaves focus where it was when a refusal keeps the dish's rows", async () => {
  const opened = await openFlan();
  const { panel } = opened;
  const change = inSheet<HTMLButtonElement>(panel, "[data-sent-line-change]")!;
  await refusedFrom(opened, change, changedElsewhere);
  const refusal = inSheet(panel, ".form-message[role=alert]")!;
  expect(
    refusal.getBoundingClientRect().top -
      refusal.previousElementSibling!.getBoundingClientRect().bottom,
  ).toBeCloseTo(16, 0);
  expect(inSheet(panel, "[data-sent-line-change]")).toBe(change);
  // A refocus would land only after the screen and the panel finish drawing.
  for (let frame = 0; frame < 3; frame += 1)
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  expect(deepActive()).toBe(change);
});

/** Draws the kitchen now making the fired Flan, as a live update brings it, and lets any focus
 * move land. */
async function startedMeanwhile(el: TillTableOrderScreen, panel: TillSentOrders) {
  Object.assign(el, firedFlan("preparing"));
  await el.updateComplete;
  await panel.updateComplete;
  for (let frame = 0; frame < 3; frame += 1)
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
}

it("moves focus to Change… when a live update takes the question away from a focused answer", async () => {
  const { el, panel } = await openFlan(firedFlan());
  await tap(el, panel, "[data-sent-line-change]");
  inSheet<WtAnswerRow>(panel, '[data-sent-change-answer="not-started"]')!.focus();
  await startedMeanwhile(el, panel);
  expect(inSheet(panel, "[data-sent-more]")?.hasAttribute("data-open")).toBe(true);
  expect(inSheet(panel, "[data-sent-change-answer]")).toBeNull();
  expect(deepActive()).toBe(inSheet(panel, "[data-sent-line-change]"));
});

it("moves focus to Cancel dish when a live update takes the question and Change… away from a focused answer", async () => {
  const { el, panel } = await openFlan(firedFlan());
  await tap(el, panel, "[data-sent-line-change]");
  inSheet<WtAnswerRow>(panel, '[data-sent-change-answer="not-started"]')!.focus();
  // The bill takes a payment meanwhile, so Change… is no longer offered.
  el.bills = [{ ...bill, holdsMoney: true }];
  await el.updateComplete;
  await panel.updateComplete;
  for (let frame = 0; frame < 3; frame += 1)
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  expect(inSheet(panel, "[data-sent-more]")?.hasAttribute("data-open")).toBe(true);
  expect(inSheet(panel, "[data-sent-line-change]")).toBeNull();
  const cancel = inSheet(panel, "[data-sent-line-void]:not([disabled])");
  expect(cancel).not.toBeNull();
  expect(deepActive()).toBe(cancel);
});

it("moves focus to the sheet itself when a live update leaves it no control that keeps it open", async () => {
  const { el, panel } = await openFlan(firedFlan());
  await tap(el, panel, "[data-sent-line-change]");
  inSheet<WtAnswerRow>(panel, '[data-sent-change-answer="not-started"]')!.focus();
  // The bill takes a payment, so Change… goes, while New order saves, so Cancel dish waits.
  el.bills = [{ ...bill, holdsMoney: true }];
  el.draftStore!.sending = true;
  await el.updateComplete;
  await panel.updateComplete;
  for (let frame = 0; frame < 3; frame += 1)
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  expect(inSheet(panel, "[data-sent-more]")?.hasAttribute("data-open")).toBe(true);
  expect(inSheet(panel, "[data-sent-line-change], [data-sent-line-void]")).toBeNull();
  expect(inSheet(panel, "[data-sent-serve=one]")).toBeVisible();
  expect(deepActive()).toBe(sheetOf(panel));
});

it("moves focus to Change… when a live update takes away the focused answer under a refusal", async () => {
  const opened = await openFlan(firedFlan());
  const { el, panel } = opened;
  await tap(el, panel, "[data-sent-line-change]");
  const notStarted = inSheet<WtAnswerRow>(panel, '[data-sent-change-answer="not-started"]')!;
  await refusedFrom(opened, notStarted, changedElsewhere);
  expect(inSheet(panel, '[data-sent-change-answer="not-started"]')).toBe(notStarted);
  await startedMeanwhile(el, panel);
  expect(inSheet(panel, '[role="alert"]')?.textContent?.trim()).toBe(changedElsewhere.text);
  expect(inSheet(panel, "[data-sent-change-answer]")).toBeNull();
  expect(deepActive()).toBe(inSheet(panel, "[data-sent-line-change]"));
});

/** The kitchen step's The kitchen can change it, as focus lands inside it. */
const kitchenCanButton = (panel: TillSentOrders) =>
  inSheet<WtAnswerRow>(panel, '[data-sent-change-kitchen="can"]')?.shadowRoot?.querySelector(
    "button",
  );

it("moves focus to The kitchen can change it once the box says the kitchen started the dish on its way back", async () => {
  const opened = await openFlan(firedFlan());
  const { el, panel } = opened;
  await tap(el, panel, "[data-sent-line-change]");
  const notStarted = inSheet<WtAnswerRow>(panel, '[data-sent-change-answer="not-started"]')!;
  await refusedFrom(opened, notStarted, { refused: "ticket.already_started", text: "Started." });
  expectKitchenStep(el, panel, []);
  await expect.poll(() => deepActive()).toBe(kitchenCanButton(panel));
});

it("moves focus to The kitchen can change it when Started is pressed with Enter, and Back returns it to Change…", async () => {
  const { el, panel } = await openFlan(firedFlan());
  const change = inSheet<HTMLButtonElement>(panel, "[data-sent-line-change]")!;
  change.focus();
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  await panel.updateComplete;
  const started = inSheet<WtAnswerRow>(panel, '[data-sent-change-answer="started"]')!;
  started.focus();
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  await panel.updateComplete;
  expect(inSheet(panel, "[data-sent-change-kitchen]")).not.toBeNull();
  await expect.poll(() => deepActive()).toBe(kitchenCanButton(panel));
  inSheet<HTMLButtonElement>(panel, "[data-sent-change-back]")!.focus();
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  await panel.updateComplete;
  expect(inSheet(panel, "[data-sent-change-kitchen]")).toBeNull();
  await expect.poll(() => deepActive()).toBe(inSheet(panel, "[data-sent-line-change]"));
});

it("keeps the kitchen step without The kitchen can change it once the bill takes a payment", async () => {
  const { el, panel } = await openFlan(firedFlan("preparing"));
  await tap(el, panel, "[data-sent-line-change]");
  expect(inSheet(panel, '[data-sent-change-kitchen="can"]')).not.toBeNull();
  el.bills = [{ ...bill, hasPayments: true, holdsMoney: true }];
  await el.updateComplete;
  await panel.updateComplete;
  expect(inSheet(panel, '[data-sent-change-kitchen="can"]')).toBeNull();
  expect(inSheet(panel, '[data-sent-change-kitchen="cancel"]')).not.toBeNull();
  expect(inSheet(panel, "[data-sent-change-kitchen-started]")?.textContent?.trim()).toBe(
    "The kitchen has started Flan.",
  );
  expect(inSheet(panel, "[data-sent-more]")?.hasAttribute("data-open")).toBe(true);
  expect(inSheet(panel, "[data-sent-action]")).toBeNull();
  expect(inSheet(panel, "[data-sent-change-back]")?.textContent?.trim()).toBe("Flan");
  await tap(el, panel, "[data-sent-change-back]");
  expect(inSheet(panel, "[data-sent-change-kitchen]")).toBeNull();
  expect(inSheet(panel, "[data-sent-action]")).not.toBeNull();
  expect(inSheet(panel, "[data-sent-line-change]")).toBeNull();
});
