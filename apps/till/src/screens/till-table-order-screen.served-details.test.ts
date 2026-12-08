import { afterEach, expect, it } from "vitest";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { mount } from "./till-table-order-screen.test-helpers.js";
import { current, row } from "./till-table-order-screen.current-orders.test-helpers.js";
import { dish, extra, recorded } from "./till-table-order-screen.sent-prices.test-helpers.js";
import { openSentDish, sentPanelFor } from "./till-table-order-screen.sent.test-helpers.js";
import { sentFacts } from "../../test/open-sent-row.js";

import { partyBill } from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { bill as setMenuBill } from "../../test/set-menu-widgets.js";

const options = [
  {
    listName: { en: "Staff cut" },
    listCustomerName: { en: "Customer cut" },
    listKitchenName: "Kitchen cut",
    labelName: { en: "Staff sliced" },
    labelCustomerName: { en: "Customer sliced" },
    labelKitchenName: "Kitchen sliced",
  },
];

afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

it("keeps a served dish's option answers and note in its ⋮ sheet, read as staff read them", async () => {
  setLocale("en");
  const { el } = await mount({
    lines: [
      { ...dish, optionSnapshots: options, servedAt: "2026-09-28T20:05:00Z" },
      {
        ...extra,
        optionSnapshots: options,
        note: "Extra note",
        nutrition: { allergens: { milk: {} }, dietaryDeclarations: [] },
      },
    ],
    currentOrders: current({
      groups: [],
      reminder: null,
      ungrouped: [
        {
          ...recorded,
          sentAt: "2026-09-28T20:00:00Z",
          nutrition: { allergens: { eggs: {} }, dietaryDeclarations: ["vegetarian"] },
          note: "Dish note",
          servedAt: "2026-09-28T20:05:00Z",
          servedQuantity: "2.000",
        },
      ],
    }),
  });
  await openSentDish(el, "dish", "served");
  const panel = await sentPanelFor(el);
  const said = () => sentFacts(panel).textContent!.replace(/\s+/g, " ");
  expect(said()).toContain("Staff cut: Staff sliced");
  expect(said()).toContain("Dish note");
  expect(said()).not.toContain("Customer sliced");
  expect(said()).not.toContain("Kitchen sliced");
  el.lines = el.lines.map((line) => ({ ...line, id: `other-${line.id}` }));
  await el.updateComplete;
  await panel.updateComplete;
  expect(said()).not.toContain("Staff sliced");
  expect(said()).toContain("Dish note");
});

it.each([
  ["en", "Note: Dish note", "Note for the kitchen"],
  ["es", "Nota: Dish note", "Nota para la cocina"],
] as const)(
  "labels the dish's note in its ⋮ sheet's facts with the short word (%s)",
  async (locale, said, long) => {
    setLocale(locale);
    const { el } = await mount({
      lines: [{ ...dish, servedAt: "2026-09-28T20:05:00Z" }],
      currentOrders: current({
        groups: [],
        reminder: null,
        ungrouped: [
          {
            ...recorded,
            sentAt: "2026-09-28T20:00:00Z",
            note: "Dish note",
            servedAt: "2026-09-28T20:05:00Z",
            servedQuantity: "2.000",
          },
        ],
      }),
    });
    await openSentDish(el, "dish", "served");
    const panel = await sentPanelFor(el);
    const facts = sentFacts(panel);
    const text = facts.textContent!.replace(/\s+/g, " ");
    expect(text).toContain(said);
    expect(text).not.toContain(long);
  },
);

it.each([
  { allergens: { eggs: {} }, status: undefined, names: ["Eggs", "Milk"] },
  { allergens: null, status: "Allergens not yet reviewed", names: ["Milk"] },
  {
    allergens: undefined,
    status: "The declaration was not recorded when this dish was sent.",
    names: ["Milk"],
  },
] as const)(
  "shows each extra's recorded allergens with dish review wording $status",
  async ({ allergens, status, names }) => {
    setLocale("en");
    const { el } = await mount({
      lines: [
        { ...dish, servedAt: "2026-09-28T20:05:00Z" },
        {
          ...extra,
          note: "Extra note",
          nutrition: { allergens: { milk: {} }, dietaryDeclarations: [] },
        },
      ],
      currentOrders: current({
        groups: [],
        reminder: null,
        ungrouped: [
          {
            ...recorded,
            sentAt: "2026-09-28T20:00:00Z",
            nutrition: allergens === undefined ? undefined : { allergens, dietaryDeclarations: [] },
            servedAt: "2026-09-28T20:05:00Z",
            servedQuantity: "2.000",
          },
        ],
      }),
    });
    await openSentDish(el, "dish", "served");
    const panel = await sentPanelFor(el);
    const facts = sentFacts(panel);
    expect(facts.textContent!.replace(/\s+/g, " ")).toContain(
      "Recorded olives ×2 (Note: Extra note)",
    );
    const message = facts.querySelector('[slot="nutrition-status"]');
    expect(message?.textContent).toBe(status);
    if (status !== undefined) expect(message?.checkVisibility()).toBe(true);
    expect(
      [...facts.shadowRoot!.querySelectorAll('wt-icon[role="img"]')].map((icon) =>
        icon.getAttribute("aria-label"),
      ),
    ).toEqual(names);
  },
);

it("shows an extra's own option answers beside it, before its note, read as staff read them", async () => {
  setLocale("en");
  const { el } = await mount({
    lines: [
      { ...dish, servedAt: "2026-09-28T20:05:00Z" },
      { ...extra, optionSnapshots: options, note: "Extra note" },
    ],
    currentOrders: current({
      groups: [],
      reminder: null,
      ungrouped: [
        {
          ...recorded,
          sentAt: "2026-09-28T20:00:00Z",
          servedAt: "2026-09-28T20:05:00Z",
          servedQuantity: "2.000",
        },
      ],
    }),
  });
  await openSentDish(el, "dish", "served");
  const panel = await sentPanelFor(el);
  const said = () => sentFacts(panel).textContent!.replace(/\s+/g, " ");
  expect(said()).toContain("Recorded olives ×2 (Staff cut: Staff sliced · Note: Extra note)");
  expect(said()).not.toContain("Customer sliced");
  expect(said()).not.toContain("Kitchen sliced");
  el.lines = el.lines.map((line) => (line.id === extra.id ? { ...line, note: null } : line));
  await el.updateComplete;
  await panel.updateComplete;
  expect(said()).toContain("Recorded olives ×2 (Staff cut: Staff sliced)");
});

it("closes a grouped Sent detail when its dishes move to different types of set menu", async () => {
  const lines = [1, 2].map((lineNo) => ({
    ...dish,
    id: `soup-${lineNo}`,
    lineNo,
    name: "Soup",
    quantity: "1.000",
    portion: true,
  }));
  const placed = lines.map(({ id }) => ({
    ...setMenuBill.dishes[0]!,
    lineId: id,
    setMenuLineId: "daily-2",
    priceCents: 0,
  }));
  const bill = partyBill("wo-4", 1, "47.00", {
    setMenus: { ...setMenuBill, dishes: placed },
  });
  const { el } = await mount({
    lines,
    bills: [bill],
    currentOrders: current({
      groups: [],
      ungrouped: lines.map(({ id, lineNo }) =>
        row(id, "Soup", "1.000", { lineNo, netAmount: "0.00" }),
      ),
    }),
  });
  await openSentDish(el, "soup-1");
  const panel = await sentPanelFor(el);
  const facts = () => panel.shadowRoot!.querySelector("li[data-open] [data-sent-facts]");
  expect(facts()).not.toBeNull();
  el.bills = [
    {
      ...bill,
      setMenus: {
        ...setMenuBill,
        dishes: [placed[0]!, { ...placed[1]!, setMenuLineId: "special-1" }],
      },
    },
  ];
  await el.updateComplete;
  await panel.updateComplete;
  expect(facts()).toBeNull();
});
