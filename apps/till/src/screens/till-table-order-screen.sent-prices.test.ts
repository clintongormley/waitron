import { afterEach, beforeEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { decimal, formatMoney } from "@waitron/shared";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { mount } from "./till-table-order-screen.test-helpers.js";
import {
  current,
  currentGroup,
  orderGroup,
} from "./till-table-order-screen.current-orders.test-helpers.js";
import { dish, extra, recorded } from "./till-table-order-screen.sent-prices.test-helpers.js";
import { openSentDish, sentPanelFor } from "./till-table-order-screen.sent.test-helpers.js";
import { openedSentRowPrice, sentFacts } from "../../test/open-sent-row.js";
import { openPartyMenu } from "./till-table-order-screen.bill-switcher.test-helpers.js";

const money = (value: string) => formatMoney(decimal(value), currentLocale());
const text = (element: Element) => element.textContent!.replace(/\s+/g, " ").trim();
/** The open row's ⋮ sheet facts, after `openSentDish`. */
const facts = async (el: Parameters<typeof sentPanelFor>[0]) => sentFacts(await sentPanelFor(el));
beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

it.each(["fired", "held", "served"] as const)(
  "shows a %s given-away dish at its row's amount, with no original price",
  async (kind) => {
    const service = {
      ...recorded,
      released: kind !== "held",
      ...(kind === "served" ? { servedAt: "2026-09-28T20:05:00Z", servedQuantity: "2.000" } : {}),
    };
    const { el } = await mount({
      lines: [dish, extra],
      groups: [orderGroup("group", 1, kind === "held" ? "held" : "fired")],
      currentOrders: current({
        groups: [currentGroup("group", 1, kind === "held" ? "held" : "fired", [service])],
        ungrouped: [],
        reminder: null,
      }),
    });
    await openSentDish(el, "dish", kind);
    const sheet = await facts(el);
    expect(openedSentRowPrice(sheet)).toBe(money("0.00"));
    expect(sheet.subtitle).toContain(`${money("0.00")} each`);
    expect(text(sheet)).not.toContain(t("table.price_was"));
  },
);

it("keeps current service amounts when the bill read has older adjusted prices", async () => {
  const { el } = await mount({
    lines: [{ ...dish, unitPriceGross: "1.00" }, extra],
    currentOrders: current({
      groups: [],
      reminder: null,
      ungrouped: [
        {
          ...recorded,
          netAmount: "14.00",
          extras: [{ ...recorded.extras[0]!, netAmount: "2.00" }],
        },
      ],
    }),
  });
  await openSentDish(el, "dish");
  const sheet = await facts(el);
  expect(openedSentRowPrice(sheet)).toBe(money("14.00"));
  expect(sheet.subtitle).toContain(`${money("7.00")} each`);
});

it.each(["absent", "different-id", "different-parent", "unadjusted"] as const)(
  "does not invent an original price from a %s bill row",
  async (mismatch) => {
    const lines =
      mismatch === "absent"
        ? []
        : mismatch === "different-id"
          ? [
              { ...dish, id: "other-dish" },
              { ...extra, id: "other-extra" },
            ]
          : mismatch === "different-parent"
            ? [
                { ...dish, lineNo: 4 },
                { ...extra, parentLineNo: 4 },
              ]
            : [
                { ...dish, listUnitPriceGross: undefined },
                { ...extra, listUnitPriceGross: undefined },
              ];
    const { el } = await mount({
      lines,
      currentOrders: current({ groups: [], ungrouped: [recorded], reminder: null }),
    });
    await openSentDish(el, "dish");
    const sheet = await facts(el);
    expect(openedSentRowPrice(sheet)).toBe(money("0.00"));
    expect(sheet.querySelector("s")).toBeNull();
  },
);

it.each([
  ["no price cut", "7.49"],
  ["a price cut", "8.00"],
] as const)(
  "prices a weighed dish's to-serve half, the rest cancelled but charged, with %s on its line",
  async (_case, listUnitPriceGross) => {
    const weighed = { ...dish, quantity: "1.000", unitPrecision: 3, unitPriceGross: "7.49" };
    const { el } = await mount({
      lines: [{ ...weighed, listUnitPriceGross }],
      currentOrders: current({
        groups: [],
        reminder: null,
        ungrouped: [
          {
            ...recorded,
            quantity: "1.000",
            unitPrecision: 3,
            cancelledQuantity: "0.500",
            netAmount: "7.49",
            extras: [],
          },
        ],
      }),
    });
    await openSentDish(el, "dish");
    expect(openedSentRowPrice(await facts(el))).toBe(money("3.74"));
  },
);

it("keeps served dishes in Sent without a duplicate Served list in the table menu", async () => {
  const { el } = await mount({
    lines: [{ ...dish, servedAt: "2026-09-28T20:05:00Z" }],
    currentOrders: current({
      groups: [],
      reminder: null,
      ungrouped: [
        { ...recorded, servedAt: "2026-09-28T20:05:00Z", servedQuantity: "2.000", extras: [] },
      ],
    }),
  });
  await openSentDish(el, "dish", "served");
  expect((await facts(el)).getAttribute("heading")).toContain("Recorded pizza");
  await userEvent.keyboard("{Escape}");
  await el.updateComplete;
  await openPartyMenu(el);
  expect(el.shadowRoot!.querySelector(".served, .served-line")).toBeNull();
});
