import { afterEach, expect, it } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { WorkingOrderStore } from "../state/working-order.js";
import type { OrderLine } from "../state/working-order.js";
import type { TillProduct } from "../api/menu-api.js";
import type { HeldOrder } from "../api/orders-api.js";
import { fromDraftLine, toDraftLineInput } from "../state/draft-lines.js";
import { basketLinesOf } from "../state/held-order.js";
import { TillLastAdded } from "./last-added.js";
import { allergenLabel } from "@waitron/shared";
import { currentLocale, setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget, touchContextMenu } from "./test-helpers.js";
import {
  lastAddedCount,
  lastAddedStep,
  lastAddedStepper,
} from "../screens/till-table-order-screen.test-helpers.js";

const dish: TillProduct = {
  id: "soup",
  menuItemId: "offer-soup",
  name: "Staff soup",
  customerName: { en: "Customer soup" },
  kitchenName: "Kitchen soup",
  unitPrice: "5.00",
  pricingUnit: "each",
  category: null,
  allergens: null,
};
afterEach(async () => {
  await commands.parkTouch();
  cleanupWidgets();
});
async function mount(quantity = "2", product = dish) {
  const store = new WorkingOrderStore();
  store.addProduct(product, quantity);
  const { el } = await mountWidget<TillLastAdded>("till-last-added", { store });
  return { el, store };
}
const step = async (el: TillLastAdded, by: -1 | 1) => {
  await el.updateComplete;
  return lastAddedStep(el.shadowRoot!, by);
};
const detail = (el: TillLastAdded) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-last-added-detail]")!;

it("keeps the browser menu off the last-added dish during a touch hold", async () => {
  const { el } = await mount();
  expect(touchContextMenu(detail(el))).toBe(true);
});

it("A738 last-added steps exactly its line and hands removal of that line to its host", async () => {
  const { el, store } = await mount();
  const first = store.lines[0]!;
  store.addProduct(dish, "1");
  const latest = store.lines[1]!;
  await el.updateComplete;
  await userEvent.click(await step(el, 1));
  await el.updateComplete;
  expect(first.quantity).toBe("2");
  expect(latest.quantity).toBe("2");
  await userEvent.click(await step(el, -1));
  await el.updateComplete;
  expect(latest.quantity).toBe("1");
  expect((await step(el, -1)).getAttribute("aria-label")).toBe("Remove Staff soup");
  const removal = new Promise<CustomEvent>((resolve) =>
    el.parentElement!.addEventListener(
      "remove-last-added",
      (event) => resolve(event as CustomEvent),
      { once: true },
    ),
  );
  await userEvent.click(await step(el, -1));
  expect((await removal).detail.line).toBe(latest);
  expect(store.lines).toEqual([first, latest]);
});
it.each(["weight", "fractional"])(
  "A738 last-added never offers whole steps for %s",
  async (kind) => {
    const product =
      kind === "weight"
        ? { ...dish, pricingUnit: "weight" as const }
        : {
            ...dish,
            unit: {
              id: "ml",
              staffName: "Staff unit",
              staffAbbreviation: "su",
              name: { en: "Millilitre" },
              abbreviation: { en: "ml" },
              precision: 3,
              hardwareUnit: null,
            },
          };
    const { el, store } = await mount("0.375", product);
    expect(el.shadowRoot!.textContent).toContain(
      kind === "weight" ? "Staff soup\u00a0375\u00a0g" : "Staff soup\u00a00.375\u00a0ml",
    );
    expect(lastAddedStepper(el.shadowRoot!)).toBeNull();
    expect(store.lines[0]!.quantity).toBe("0.375");
  },
);
const nameText = (el: TillLastAdded) => {
  const name = el.shadowRoot!.querySelector(".last-added-name")!.cloneNode(true) as HTMLElement;
  for (const child of [...name.children]) child.remove();
  return name.textContent!.trim();
};
/** The dish just added, saved to the draft, then read back from it once the menu no longer offers
 * it: the draft rebuilds it with no name and an unknown unit. */
async function mountUnofferedDraftDish(quantity: string) {
  const store = new WorkingOrderStore();
  store.addProduct(dish, quantity);
  const added = store.lines[0]!;
  added.draftLineId = "dl-soup";
  const reread = fromDraftLine(
    { ...toDraftLineInput(added), quantity: `${quantity}.000`, unavailable: false },
    new Map(),
  );
  store.loadFrom(store.id, [reread]);
  expect(store.lastAdded).toBe(reread);
  expect(reread.product.name).toBe("");
  const { el } = await mountWidget<TillLastAdded>("till-last-added", { store });
  return el;
}
it.each([
  ["2", "Not offered now\u00a0×\u00a02"],
  ["1", "Not offered now"],
])(
  "A1913 a draft dish no longer offered, its unit unknown, %s of it, reads %s in Last added",
  async (quantity, text) => {
    expect(nameText(await mountUnofferedDraftDish(quantity))).toBe(text);
  },
);
it("A1913 a weighed dish no longer offered, read back from a held order, reads its amount in kg after its name", async () => {
  const pulpo: TillProduct = {
    ...dish,
    id: "pulpo",
    menuItemId: "offer-pulpo",
    name: "Pulpo",
    pricingUnit: "weight",
  };
  const store = new WorkingOrderStore();
  store.addProduct(pulpo, "0.5");
  store.lines[0]!.workingOrderLineId = "wol-pulpo";
  const held: HeldOrder = {
    id: store.id,
    zoneId: null,
    expectedEdit: null,
    kitchenNote: { scope: { workingOrderId: store.id }, note: null, revision: 0, ownerRevision: 0 },
    orderNumber: 5,
    label: null,
    revision: 1,
    total: "9.00",
    invoiceType: "F2",
    dining: "eat_in",
    diningChoice: "none",
    discounts: [],
    lines: [
      {
        menuItemId: "offer-pulpo",
        workingOrderLineId: "wol-pulpo",
        quantity: "0.500",
        product: pulpo,
      },
    ],
  };
  const { lines } = basketLinesOf(held, null, [], () => undefined);
  store.loadFrom(store.id, lines);
  expect(store.lastAdded).toBe(lines[0]);
  expect(lines[0]!.notOffered).toBe(true);
  const { el } = await mountWidget<TillLastAdded>("till-last-added", { store });
  expect(nameText(el)).toBe("Pulpo\u00a0500\u00a0g");
});
it("A1913 a dish sold by the unit, with its stepper drawn, reads its name alone", async () => {
  const { el } = await mount("2");
  expect(nameText(el)).toBe("Staff soup");
  expect(await lastAddedCount(el.shadowRoot!)).toBe("2");
});
it("A1913 a set menu's dish sold by the unit reads by the shared form in Last added", async () => {
  const { el, store } = await mount("1");
  store.addProduct({ ...dish, name: "Set-menu soup" }, "2", { setMenu: { id: "daily" } });
  await el.updateComplete;
  expect(nameText(el)).toBe("Set-menu soup\u00a0×\u00a02");
});
it.each([
  ["en", "0.500", "Staff soup\u00a0500\u00a0g"],
  ["en", "1.375", "Staff soup\u00a01.375\u00a0kg"],
  ["es", "1.375", "Staff soup\u00a01,375\u00a0kg"],
])(
  "A1913 a weighed dish reads its amount and unit after its name in %s, for %s kg",
  async (locale, quantity, text) => {
    const previous = currentLocale();
    setLocale(locale);
    try {
      const { el } = await mount(quantity, { ...dish, pricingUnit: "weight" });
      expect(nameText(el)).toBe(text);
    } finally {
      setLocale(previous);
    }
  },
);
it("shows the number of repeated extras per dish on Last added", async () => {
  const store = new WorkingOrderStore();
  store.addProduct(dish, "2", {
    extras: [
      { listId: "toppings", productId: "cheese", name: "Cheese", price: "1.00", quantity: 2 },
    ],
  });
  const { el } = await mountWidget<TillLastAdded>("till-last-added", { store });
  expect(detail(el).querySelector(".modifier-answer")?.textContent?.trim()).toBe(
    "Cheese\u00a0×\u00a02",
  );
});

it("A738 last-added hold emits one matching detail and never changes quantity", async () => {
  const { el, store } = await mount();
  const seen: OrderLine[] = [];
  el.addEventListener("open-line-details", (event) =>
    seen.push((event as CustomEvent<{ line: OrderLine }>).detail.line),
  );
  if (navigator.maxTouchPoints > 0) {
    el.id = "last-added-gesture";
    await commands.touchGesture({
      at: "#last-added-gesture [data-last-added-detail]",
      holdMs: 650,
    });
  } else await userEvent.click(detail(el), { delay: 650 });
  expect(seen).toEqual([store.lines[0]]);
  expect(store.lines[0]!.quantity).toBe("2");
  expect(el.shadowRoot!.textContent).toContain("Staff soup");
  expect(el.shadowRoot!.textContent).not.toContain("Customer soup");
  expect(el.shadowRoot!.textContent).not.toContain("Kitchen soup");
});
it("A738 holding a step changes once without opening details", async () => {
  const { el, store } = await mount();
  const seen: unknown[] = [];
  el.addEventListener("open-line-details", (e) => seen.push(e));
  await userEvent.click(await step(el, 1), { delay: 650 });
  expect(store.lines[0]!.quantity).toBe("3");
  expect(seen).toEqual([]);
});
it("A738 retained controls cannot step or inspect a replacement line", async () => {
  const { el, store } = await mount();
  const priorStep = await step(el, 1),
    priorDetail = detail(el);
  const seen: unknown[] = [];
  el.addEventListener("open-line-details", (e) => seen.push(e));
  store.loadFrom("replacement", [{ product: dish, quantity: "7" }]);
  priorStep.click();
  priorDetail.click();
  expect(store.lines[0]!.quantity).toBe("7");
  expect(seen).toEqual([]);
});
it.each(["disabled", "sending", "locked", "readOnly"])(
  "A738 %s refuses quantity changes",
  async (mode) => {
    const { el, store } = await mount();
    const prior = await step(el, 1);
    if (mode === "disabled") el.disabled = true;
    else if (mode === "sending") store.sending = true;
    else if (mode === "locked") store.lockEdits();
    else el.readOnly = true;
    prior.click();
    await el.updateComplete;
    expect(store.lines[0]!.quantity).toBe("2");
    expect((await step(el, 1)).disabled).toBe(true);
  },
);
it("A738 last-added follows a new store and ignores later old-store changes", async () => {
  const { el, store } = await mount();
  const replacement = new WorkingOrderStore();
  replacement.addProduct({ ...dish, name: "New staff dish" }, "3");
  el.store = replacement;
  await el.updateComplete;
  replacement.addMerging({ ...dish, name: "New staff dish" }, "2");
  await el.updateComplete;
  expect(el.shadowRoot!.textContent).toContain("New staff dish");
  expect(await lastAddedCount(el.shadowRoot!)).toBe("5");
  store.addProduct(dish, "9");
  await el.updateComplete;
  expect(await lastAddedCount(el.shadowRoot!)).toBe("5");
});

it("names the last-added dish's allergens in its detail button's accessible name", async () => {
  const gluten = allergenLabel("gluten", { kinds: ["wheat"] }, currentLocale());
  const { el } = await mount("1", { ...dish, allergens: { gluten: { kinds: ["wheat"] } } });
  await expect
    .element(page.elementLocator(detail(el)))
    .toHaveAccessibleName(new RegExp(`^Staff soup\\s*${gluten.replace(/[()]/g, "\\$&")}$`));
  expect(await lastAddedCount(el.shadowRoot!)).toBe("1");
});

it("keeps a set-menu dish at a single quantity in Last added", async () => {
  const { el, store } = await mount();
  store.addProduct({ ...dish, name: "Set-menu soup" }, "1", { setMenu: { id: "daily" } });
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-last-added-detail]")?.textContent).toContain(
    "Set-menu soup",
  );
  expect(lastAddedStepper(el.shadowRoot!)).toBeNull();
});

it("disables plus when the last dish sells out", async () => {
  const { el, store } = await mount();
  store.setBlocked(["unavailable"]);
  expect((await step(el, 1)).disabled).toBe(true);
});

it("disables + where the menu refuses another of the dish, leaving − and the bin", async () => {
  const { el, store } = await mount();
  store.canSelectProduct = () => false;
  el.requestUpdate();
  expect((await step(el, 1)).disabled).toBe(true);
  await userEvent.click(await step(el, -1));
  expect(store.lines.map((line) => line.quantity)).toEqual(["1"]);
});

it("draws d 2's strip: a lifted surface, Last added in small capitals over the dish", async () => {
  const { el } = await mount();
  const strip = el.shadowRoot!.querySelector<HTMLElement>("[data-last-added]")!;
  const probe = document.createElement("div");
  probe.style.background = "var(--wt-color-surface-lifted)";
  el.after(probe);
  expect(getComputedStyle(strip).backgroundColor).toBe(getComputedStyle(probe).backgroundColor);
  probe.remove();
  const kicker = el.shadowRoot!.querySelector<HTMLElement>("[data-last-added-kicker]")!;
  expect(kicker.textContent!.trim()).toBe("Last added");
  expect(getComputedStyle(kicker).textTransform).toBe("uppercase");
  expect(kicker.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    detail(el).getBoundingClientRect().top + 1,
  );
  const stepper = lastAddedStepper(el.shadowRoot!)!.getBoundingClientRect();
  expect(stepper.left).toBeGreaterThan(detail(el).getBoundingClientRect().right - 1);
  await expect.element(page.elementLocator(strip)).toHaveAccessibleName("Last added");
});
