import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import type { TabLine } from "../api/kitchen-api.js";
import type { TillCourse } from "../api/device-session-api.js";
import type { TillModifierPicker } from "../widgets/modifier-picker.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import {
  current,
  currentGroup,
  orderGroup,
  row,
} from "./till-table-order-screen.current-orders.test-helpers.js";
import { storedDish, storedExtra } from "./till-table-order-screen.sent-fallback.test-helpers.js";
import { openSentDish, sentAction } from "./till-table-order-screen.sent.test-helpers.js";
import { flan, mount } from "./till-table-order-screen.test-helpers.js";
import { openPartyMenu, partyBill } from "./till-table-order-screen.bill-switcher.test-helpers.js";

const course: TillCourse = {
  id: "dessert",
  name: "Dessert $& $'",
  displayOrder: 3,
  fireNowZoneIds: [],
};

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

const openBill = partyBill("wo-4", 1, "2.00");

/** The bill line behind the Sent row "dish", sold as the till's Flan, so its window can change it. */
function dishLine(kind: "held" | "fired" | "served"): TabLine {
  const sentAt = "2026-10-10T19:50:00Z";
  return {
    customerName: "Customer name",
    changesAfterSending: "held-or-waiting",
    id: "dish",
    name: "Recorded dish",
    lineNo: 1,
    groupId: "group",
    productId: flan.id,
    quantity: "1.000",
    unitPrecision: 0,
    unitPriceGross: "2.00",
    servedAt: kind === "served" ? "2026-10-10T20:00:00Z" : null,
    courseId: course.id,
    sentAt,
    firedAt: kind === "held" ? null : sentAt,
    state: "queued",
    note: null,
    listId: null,
    menuItemId: flan.menuItemId!,
    parentProductId: null,
    stationId: null,
    movable: false,
  };
}

describe("course information after sending", () => {
  it.each(["held", "fired", "served"] as const)(
    "offers no way to edit a %s dish's course from its ⋮ sheet",
    async (kind) => {
      const state = kind === "held" ? "held" : "fired";
      const { el } = await mount({
        groups: [orderGroup("group", 1, state)],
        courses: [course],
        lines: [dishLine(kind)],
        bills: [openBill],
        currentOrders: current({
          reminder: null,
          ungrouped: [],
          groups: [
            currentGroup("group", 1, state, [
              row("dish", "Recorded dish", "1.000", {
                courseId: course.id,
                released: kind !== "held",
                ...(kind === "served"
                  ? { servedAt: "2026-10-10T20:00:00Z", servedQuantity: "1.000" }
                  : {}),
              }),
            ]),
          ],
        }),
      });
      const dialog = await openSentDish(el, "dish", kind);
      const change = sentAction(el, "change");
      expect(change !== null, "Change… is offered").toBe(kind !== "served");
      if (change !== null) {
        await userEvent.click(change);
        await el.updateComplete;
        await dialog.updateComplete;
      }
      const picker = dialog.querySelector<TillModifierPicker>("till-modifier-picker");
      expect(picker !== null, "the dish's fields are offered").toBe(kind !== "served");
      await picker?.updateComplete;
      expect(dialog.querySelector("wt-combobox")).toBeNull();
      expect(picker?.shadowRoot!.querySelector('wt-combobox[name="course"]') ?? null).toBeNull();
    },
  );

  it("keeps course information in the read-only fallback, with no separate course on extras", async () => {
    const { el } = await mount({
      courses: [],
      currentOrders: null,
      lines: [
        { ...storedDish, courseId: course.id, course },
        { ...storedExtra, courseId: course.id, course },
      ],
    });
    const fallback = el.shadowRoot!.querySelector("[data-sent-fallback]")!;
    expect(fallback.querySelector("[data-sent-course]")?.textContent?.trim()).toBe("Dessert $& $'");
    expect(fallback.querySelectorAll("[data-sent-course]")).toHaveLength(1);
    expect(fallback.querySelector("wt-combobox")).toBeNull();
  });
});

it.each(["held", "fired", "served"] as const)(
  "opening the table menu cannot edit a %s dish's recorded course",
  async (kind) => {
    const { el } = await mount({
      courses: [course],
      lines: [
        {
          ...storedDish,
          courseId: course.id,
          course,
          firedAt: kind === "held" ? null : "2026-10-10T20:00:00Z",
          servedAt: kind === "served" ? "2026-10-10T20:01:00Z" : null,
        },
      ],
    });
    const changed: Event[] = [];
    el.addEventListener("set-line-course", (event) => changed.push(event));
    await openPartyMenu(el);
    expect(
      el.shadowRoot!.querySelector("[data-line-course], [data-line-course-static]"),
    ).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-sent-course]")?.textContent?.trim()).toBe(
      "Dessert $& $'",
    );
    expect(changed).toEqual([]);
  },
);
