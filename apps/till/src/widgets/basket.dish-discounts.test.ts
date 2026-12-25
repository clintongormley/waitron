import { afterEach, beforeEach, expect, it } from "vitest";
import type { PendingDiscountView } from "@waitron/shared";
import { type OrderLine, WorkingOrderStore } from "../state/working-order.js";
import { setLocale } from "../i18n/t.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { TillProduct } from "../api/menu-api.js";
import { cleanupWidgets, mountWidget, openCounterDish } from "./test-helpers.js";
import { burgerLine } from "../../test/sent-row-fixtures.js";
import "./basket.js";
import type { StoredLines, TillBasket } from "./basket.js";
import type { RemoveDiscountDetail, TillBillDiscountRow } from "./bill-discount-row.js";
import type { AdjustDetail } from "../screens/till-table-order-screen.js";

// A retrieved counter order's row of two identical burgers, each with bacon (A1208's folded row).

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

const burger: TillProduct = {
  id: "burger",
  name: "Burger",
  customerName: { es: "Hamburguesa" },
  pricingUnit: "each",
  unitPrice: "9.50",
  category: null,
  allergens: null,
};
const bacon = (id: string, parentLineNo: number, lineNo: number): TabLine => ({
  ...burgerLine(id, lineNo),
  name: "Bacon",
  productId: "bacon",
  listId: "extras",
  parentLineNo,
  menuItemId: null,
  portion: undefined,
  unitPriceGross: "1.50",
});
const listed: TabLine[] = [
  burgerLine("burger-1", 1),
  bacon("bacon-1", 1, 2),
  burgerLine("burger-2", 3),
  bacon("bacon-2", 3, 4),
];
const stored: StoredLines = { orderId: "wo-9", revision: 4, lines: listed };

const onLine = (id: string, lineId: string, over: Partial<PendingDiscountView> = {}) =>
  ({
    id,
    lines: [{ lineId, takes: "2.00" }],
    target: { kind: "line", lineId },
    action: "discount_amount",
    percentBp: null,
    amount: "2.00",
    takes: "2.00",
    holds: "yes",
    origin: "given",
    reasonName: "Regular",
    ...over,
  }) satisfies PendingDiscountView;

const baconPick = {
  listId: "extras",
  productId: "bacon",
  name: "Bacon",
  price: "1.50",
  quantity: 1,
};

function basketProps(
  discounts: PendingDiscountView[],
  picks: Pick<OrderLine, "extras" | "notOfferedExtras"> = { extras: [baconPick] },
  shape: { props?: Partial<TillBasket>; lines?: StoredLines } = {},
) {
  const store = new WorkingOrderStore();
  store.loadFrom(
    "wo-9",
    [
      {
        workingOrderLineId: "burger-1",
        portionLineIds: ["burger-1", "burger-2"],
        product: burger,
        quantity: "2",
        ...picks,
      },
    ],
    undefined,
    4,
  );
  const names = new Map(listed.map((line) => [line.id, line.name!]));
  return {
    store,
    storedLines: shape.lines ?? stored,
    discounts: { discounts, nameOf: (id: string) => names.get(id), removing: null, counter: true },
    ...shape.props,
  } satisfies Partial<TillBasket>;
}

async function basketWith(...args: Parameters<typeof basketProps>) {
  const { el } = await mountWidget<TillBasket>("till-basket", basketProps(...args));
  const rows = [...el.shadowRoot!.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row")];
  await Promise.all(rows.map((row) => row.updateComplete));
  return { el, rows };
}

const label = (row: TillBillDiscountRow) =>
  row.shadowRoot!.querySelector("[data-discount-label]")!.textContent!.trim();
/** The name of the nearest dish or extra row drawn before `row`. */
function drawnUnder(row: Element): string {
  for (let node = row.previousElementSibling; node !== null; node = node.previousElementSibling) {
    if (node.matches(".option")) return node.querySelector(".name")!.textContent!.trim();
    if (node.matches(".line, .entry")) return "the dish";
  }
  return "nothing";
}

it("draws the counter basket's dish discount under the dish as Discount, and Remove sends it", async () => {
  const { el, rows } = await basketWith([onLine("d-burger", "burger-2")]);
  const heard: RemoveDiscountDetail[] = [];
  el.addEventListener("remove-discount", (event) =>
    heard.push((event as CustomEvent<RemoveDiscountDetail>).detail),
  );

  expect(rows.map((row) => [label(row), drawnUnder(row)])).toEqual([["Discount", "the dish"]]);
  rows[0]!.shadowRoot!.querySelector<HTMLElement>("[data-discount-remove]")!.click();
  expect(heard).toEqual([{ discountId: "d-burger", counter: true }]);
});

it("draws a discount on either burger's bacon under the Bacon row", async () => {
  const { rows } = await basketWith([
    onLine("d-bacon", "bacon-2", { action: "discount_percent", percentBp: 5000, amount: null }),
  ]);

  expect(rows.map((row) => [label(row), drawnUnder(row)])).toEqual([["Discount", "Bacon"]]);
  expect(
    rows[0]!.shadowRoot!.querySelector("[data-discount-remove]")!.getAttribute("aria-label"),
  ).toBe("Remove 50% off the Bacon");
});

it("draws each discount straight under its own row: the dish's before its extras, the extra's under the extra", async () => {
  const { el } = await basketWith([
    onLine("d-bacon", "bacon-2", { action: "discount_percent", percentBp: 5000, amount: null }),
    onLine("d-burger", "burger-2"),
  ]);

  const order = [
    ...el.shadowRoot!.querySelectorAll<HTMLElement>(
      ".entry .line, .entry .option, .entry .line-actions, till-bill-discount-row",
    ),
  ].map((node) =>
    node.matches("till-bill-discount-row")
      ? (node as TillBillDiscountRow).discount.id
      : node.matches(".option")
        ? `extra ${node.querySelector(".name")!.textContent!.trim()}`
        : node.matches(".line")
          ? "dish"
          : "dish actions",
  );
  expect(order.filter((step) => step !== "dish actions")).toEqual([
    "dish",
    "d-burger",
    "extra Bacon",
    "d-bacon",
  ]);
  expect(order.indexOf("d-burger")).toBe(1);
});

it("starts a discount's words where its row's name starts, for the dish and for an extra", async () => {
  const { el, rows } = await basketWith([
    onLine("d-burger", "burger-2"),
    onLine("d-bacon", "bacon-2", { action: "discount_percent", percentBp: 5000, amount: null }),
  ]);
  const left = (node: Element) => Math.round(node.getBoundingClientRect().left);
  const byId = (id: string) => rows.find((row) => row.discount.id === id)!;
  const words = (row: TillBillDiscountRow) =>
    row.shadowRoot!.querySelector("[data-discount-label]")!;

  expect(left(words(byId("d-burger")))).toBe(
    left(el.shadowRoot!.querySelector(".line .product-name")!),
  );
  expect(left(words(byId("d-bacon")))).toBe(left(el.shadowRoot!.querySelector(".option .name")!));
});

it("draws a set menu's discount once, at the foot, since the basket draws no set-menu row", async () => {
  const { rows } = await basketWith([
    onLine("d-menu", "menu-1", {
      target: { kind: "set_menu", lineId: "menu-1" },
      action: "discount_percent",
      percentBp: 1000,
      amount: null,
    }),
  ]);

  expect(rows.map((row) => row.discount.id)).toEqual(["d-menu"]);
  expect(rows[0]!.closest("[data-bill-discounts]")).not.toBeNull();
  expect(label(rows[0]!)).toBe("Discount · Set menu");
});

it("draws a discount on an extra the menu no longer offers under that extra's row, not the dish's", async () => {
  const { rows } = await basketWith(
    [onLine("d-bacon", "bacon-2", { action: "discount_percent", percentBp: 1000, amount: null })],
    { notOfferedExtras: [{ ...baconPick, name: "Smoked bacon" }] },
  );

  expect(rows.map((row) => [label(row), drawnUnder(row).startsWith("Smoked bacon")])).toEqual([
    ["Discount", true],
  ]);
});

it("names the extra on a discount drawn under the dish when the basket draws no row for that extra", async () => {
  const { rows } = await basketWith(
    [onLine("d-bacon", "bacon-2", { action: "discount_percent", percentBp: 1000, amount: null })],
    {},
  );

  expect(rows.map((row) => [label(row), drawnUnder(row)])).toEqual([
    ["Discount · Bacon", "the dish"],
  ]);
});

const unsent: StoredLines = {
  ...stored,
  lines: listed.map((line) => ({ ...line, sentAt: null, firedAt: null })),
};

it.each([
  ["a Counter order's sent row, read only", { props: { counterTicket: true, readOnly: true } }],
  ["an unsent compact row", { props: { compactRows: true }, lines: unsent }],
])(
  "names the extra on a discount drawn under the dish in %s, where extras are words",
  async (_case, shape) => {
    const { el, rows } = await basketWith(
      [onLine("d-bacon", "bacon-2", { action: "discount_percent", percentBp: 1000, amount: null })],
      { extras: [baconPick] },
      shape,
    );

    expect(el.shadowRoot!.querySelector("[data-draft-extra]")?.textContent).toContain("Bacon");
    expect(rows.map((row) => label(row))).toEqual(["Discount · Bacon"]);
  },
);

it("keeps a dish discount's Remove under a closed saved row of the Counter's basket, which offers no Discount…", async () => {
  const { el, rows } = await basketWith(
    [onLine("d-burger", "burger-2")],
    {},
    {
      props: { counterTicket: true, compactRows: true },
      lines: unsent,
    },
  );
  const row = el.shadowRoot!.querySelector<HTMLElement>(".order-lines > .draft-row")!;
  expect(row.hasAttribute("data-open")).toBe(false);
  expect(row.querySelector("[data-comp-line]")).toBeNull();
  expect(rows.map((each) => [label(each), each.closest(".draft-row") === row])).toEqual([
    ["Discount", true],
  ]);
  expect(rows[0]!.shadowRoot!.querySelector("[data-discount-remove]")).not.toBeNull();
});

const partlyCancelled: StoredLines = {
  ...stored,
  lines: listed.map((line) =>
    line.id === "burger-2" || line.id === "bacon-2"
      ? { ...line, quantity: "2.000", cancelledQuantity: "1.000" }
      : line,
  ),
};

it.each([
  ["a Counter order's sent row", {}],
  ["a Counter order's sent row, read only", { counterTicket: true, readOnly: true }],
  ["a compact row", { compactRows: true }],
])(
  "draws a partly cancelled dish's and extra's discounts once each in %s",
  async (_case, props) => {
    const { rows } = await basketWith(
      [
        onLine("d-burger", "burger-2"),
        onLine("d-bacon", "bacon-2", { action: "discount_percent", percentBp: 1000, amount: null }),
      ],
      { extras: [baconPick] },
      { props, lines: partlyCancelled },
    );

    expect(rows.map((row) => row.discount.id)).toEqual(["d-burger", "d-bacon"]);
  },
);

it.each([
  ["read only", { props: { counterTicket: true, readOnly: true } }],
  ["in a round", { props: { counterTicket: true, counterRound: true, compactRows: true } }],
  ["with its Discount…", { props: { counterTicket: true, compactRows: true }, lines: unsent }],
])(
  "draws a Counter row's discount inside that row, above its divider, %s",
  async (_case, shape) => {
    const { rows } = await basketWith([onLine("d-burger", "burger-2")], { extras: [] }, shape);

    expect(rows.map((row) => row.discount.id)).toEqual(["d-burger"]);
    const entry = rows[0]!.closest(".entry");
    expect(entry?.querySelector(".product-name")?.textContent).toBe("Burger");
    expect(entry?.querySelector("[data-draft-row]")).not.toBeNull();
    const left = (node: Element) => Math.round(node.getBoundingClientRect().left);
    expect(left(rows[0]!.shadowRoot!.querySelector("[data-discount-label]")!)).toBe(
      left(entry!.querySelector(".product-name")!),
    );
  },
);

/** Where a discount's amount ends and its × stands, against its dish's price and ×. */
const columns = (row: TillBillDiscountRow, dish: ParentNode) => {
  const box = (node: Element) => {
    const { left, right } = node.getBoundingClientRect();
    return [Math.round(left), Math.round(right)];
  };
  return {
    amountEnds: box(row.shadowRoot!.querySelector("[data-discount-amount]")!)[1],
    x: box(row.shadowRoot!.querySelector("[data-discount-remove]")!),
    dish: {
      amountEnds: box(dish.querySelector(".row-price, .line-total")!)[1],
      x: box(dish.querySelector(".remove, .remove-gap, .draft-row-end")!),
    },
  };
};

it.each([
  ["a sent row in a round", { compactRows: true, counterRound: true }, 390, stored],
  ["an unsent row", { compactRows: true, gripBoxes: true }, 390, unsent],
  ["a full row", {}, 390, stored],
  ["a full row narrower than 360 px", {}, 340, stored],
])(
  "ends a Counter dish's and bill's discount amounts where the dish's price ends, with their × in the dish's × column, on %s",
  async (_case, props, width, lines) => {
    const onBill = onLine("d-bill", "", { target: { kind: "bill" }, lines: [] });
    const { el } = await basketWith(
      [onLine("d-burger", "burger-2"), onBill],
      { extras: [baconPick] },
      {
        props: { counterTicket: true, lineDetails: true, ...props },
        lines,
      },
    );
    el.toggleAttribute("stacked", true);
    el.parentElement!.style.width = `${width}px`;
    await el.updateComplete;

    const rows = [
      ...el.shadowRoot!.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row"),
    ];
    expect(rows.map((row) => row.discount.id)).toEqual(["d-burger", "d-bill"]);
    const placed = () => rows.map((row) => columns(row, el.shadowRoot!.querySelector(".entry")!));
    const idle = placed();
    for (const { dish, ...discount } of idle) expect(discount).toEqual(dish);

    el.discounts = { ...el.discounts!, removing: "d-burger" };
    await el.updateComplete;
    await Promise.all(rows.map((row) => row.updateComplete));
    expect(rows[0]!.shadowRoot!.querySelector("[loading]")).not.toBeNull();
    expect(placed()).toEqual(idle);
  },
);

it("offers no Discount… on a Counter row its own discounts make free, and still offers it on a row only part free", async () => {
  const comp = (id: string, lineId: string, takes: string) =>
    onLine(id, lineId, { action: "comp", amount: null, lines: [{ lineId, takes }], takes });
  const offered = async (discounts: PendingDiscountView[]) => {
    cleanupWidgets();
    const dish = basketProps(discounts, { extras: [baconPick] }, { lines: unsent });
    const { basket, controls } = await openCounterDish(dish);
    expect(basket.shadowRoot!.querySelectorAll(".order-lines > .draft-row")).toHaveLength(1);
    return controls.querySelectorAll("[data-comp-line]").length;
  };

  const whole = [
    comp("d-1", "burger-1", "9.50"),
    comp("d-2", "burger-2", "9.50"),
    comp("d-3", "bacon-1", "1.50"),
    comp("d-4", "bacon-2", "1.50"),
  ];
  expect(await offered(whole)).toBe(0);
  expect(await offered(whole.slice(0, 3))).toBe(1);
});

it("offers no Counter row's extra its own discounts make free on every portion in the row's Discount…", async () => {
  const comp = (id: string, lineId: string) =>
    onLine(id, lineId, {
      action: "comp",
      amount: null,
      lines: [{ lineId, takes: "1.50" }],
      takes: "1.50",
    });
  const offered = async (discounts: PendingDiscountView[]) => {
    cleanupWidgets();
    const dish = basketProps(discounts, { extras: [baconPick] }, { lines: unsent });
    const { screen, basket, controls } = await openCounterDish(dish);
    const root = basket.shadowRoot!;
    const heard: AdjustDetail[] = [];
    screen.addEventListener("adjust", (event) =>
      heard.push((event as CustomEvent<AdjustDetail>).detail),
    );
    controls.querySelector<HTMLElement>("[data-comp-line]")!.click();
    return [
      controls.querySelectorAll("[data-comp-line]").length,
      root.querySelectorAll('[data-comp-dish~="bacon-1"]').length,
      heard.map(({ target }) => target.extras!.map((extra) => extra.lineIds)),
    ];
  };

  expect(await offered([comp("d-1", "bacon-1"), comp("d-2", "bacon-2")])).toEqual([1, 0, [[]]]);
  expect(await offered([comp("d-1", "bacon-1")])).toEqual([1, 0, [[["bacon-1", "bacon-2"]]]]);
});

it("finds, for a Counter row whose Discount… is gone, the Remove of the last discount given on it, else the row's own button", async () => {
  const props = { counterTicket: true, compactRows: true };
  const comp = (id: string, lineId: string) =>
    onLine(id, lineId, { action: "comp", amount: null, lines: [{ lineId, takes: "1.50" }] });
  const share = onLine("d-share", "burger-1", { origin: "bill_share" });
  const given = [comp("d-1", "burger-1"), comp("d-2", "burger-2"), comp("d-3", "bacon-2"), share];
  const { el } = await basketWith(given, undefined, { props, lines: unsent });
  const removeOf = (control: HTMLElement | null) => control?.getAttribute("data-discount-remove");

  expect(
    removeOf(await el.discountedControl(["burger-1", "burger-2"], ["burger-1", "burger-2"])),
  ).toBe("d-2");
  expect(removeOf(await el.discountedControl(["burger-1"], ["burger-1"]))).toBe("d-1");
  expect(await el.discountedControl(["nothing"], ["nothing"])).toBeNull();

  const { el: plain } = await basketWith([share], undefined, { props, lines: unsent });
  expect(await plain.discountedControl(["burger-2"], ["burger-2"])).toBe(
    plain.shadowRoot!.querySelector('[data-draft-row="0"]'),
  );

  el.discounts = { ...el.discounts!, readOnly: true };
  await el.updateComplete;
  expect(await el.discountedControl(["burger-1"], ["burger-1"])).toBe(
    el.shadowRoot!.querySelector('[data-draft-row="0"]'),
  );
});

it("finds, for a Counter discount given on an extra, its Remove, else the dish's row's own button", async () => {
  const props = { counterTicket: true, compactRows: true };
  const { el } = await basketWith([onLine("d-bacon", "bacon-2")], undefined, {
    props,
    lines: unsent,
  });
  const dish = ["burger-1", "burger-2"];

  expect(
    (await el.discountedControl(["bacon-2"], dish))?.getAttribute("data-discount-remove"),
  ).toBe("d-bacon");
  el.discounts = { ...el.discounts!, readOnly: true };
  await el.updateComplete;
  expect(await el.discountedControl(["bacon-2"], dish)).toBe(
    el.shadowRoot!.querySelector('[data-draft-row="0"]'),
  );
});

it("finds, for a full sent Counter row with no Remove, the row's details button", async () => {
  const { el, rows } = await basketWith([onLine("d-sent", "burger-1")], undefined, {
    props: { counterTicket: true, lineDetails: true, compactRows: true },
  });
  el.discounts = { ...el.discounts!, readOnly: true };
  await el.updateComplete;
  await rows[0]!.updateComplete;
  expect(rows[0]!.shadowRoot!.querySelector("[data-discount-remove]")).toBeNull();

  expect(await el.discountedControl(["burger-1"], ["burger-1"])).toBe(
    el.shadowRoot!.querySelector('[data-line-detail="0"]'),
  );
});

it("passes over a Remove disabled while a discount is being removed for the row's own button", async () => {
  const { el, rows } = await basketWith([onLine("d-existing", "burger-1")], undefined, {
    props: { counterTicket: true, compactRows: true },
    lines: unsent,
  });
  el.discounts = { ...el.discounts!, removing: "d-other" };
  await el.updateComplete;
  await rows[0]!.updateComplete;
  const remove = rows[0]!.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
    "[data-discount-remove]",
  )!;
  expect(remove.disabled).toBe(true);

  expect(await el.discountedControl(["burger-1"], ["burger-1"])).toBe(
    el.shadowRoot!.querySelector('[data-draft-row="0"]'),
  );
});
