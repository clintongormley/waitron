import { afterEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import type { OrderGroup } from "../api/kitchen-api.js";
import { en, es } from "../i18n/strings.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { DraftStore } from "../state/draft-sync.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import { moveChoiceText, moveSheetShown } from "./draft-move.test-helpers.js";
import {
  current,
  currentGroup,
  orderGroup,
  row,
} from "./till-table-order-screen.current-orders.test-helpers.js";
import { baskets, q } from "./till-table-order-screen.drag.test-helpers.js";
import { flan, mount, showView, tickToSelect } from "./till-table-order-screen.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

const before = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(before);
});

const course = (id: string, name: string, displayOrder: number) => ({
  id,
  name,
  displayOrder,
  fireNowZoneIds: [],
});
const live = [course("mains", "Mains", 2), course("drinks", "Drinks", 0)];
/** Deleted from the menu since its dish was sent. */
const deleted = course("sweets", "Sweets", 3);

const held = (id: string, at: number, ...courseIds: string[]): OrderGroup => ({
  ...orderGroup(id, at, "held"),
  courseIds,
});
const sentGroup = (group: OrderGroup) =>
  currentGroup(
    group.id,
    group.position,
    "held",
    group.courseIds.map((courseId, at) =>
      row(`${group.id}-${courseId}`, `Dish ${at}`, "1.000", {
        courseId,
        lineNo: at + 1,
        released: false,
        kitchen: { stationId: null, movable: false, state: "queued", firedAt: null },
      }),
    ),
  );

/** One reopened main put back in `groupId`. */
async function reopened(groupId: string, groups: OrderGroup[]) {
  const draft = new DraftStore();
  draft.loadFrom("draft", [
    {
      product: { ...flan, courseId: "mains" },
      quantity: "1",
      place: { kind: "join", groupId },
    },
  ]);
  const { el } = await mount({
    draftStore: draft,
    courses: live,
    groups,
    currentOrders: current({
      reminder: null,
      retainedCourses: [...live, deleted],
      groups: groups.map(sentGroup),
      ungrouped: [],
    }),
  });
  await showView(el, "order", { ifShown: true });
  await baskets(el);
  return el;
}

const heading = (el: TillTableOrderScreen, groupId: string) =>
  q(el, `[data-draft-group="join:${groupId}"] [data-draft-group-name]`).textContent!.trim();
const spoken = (el: TillTableOrderScreen, groupId: string) =>
  q(el, `[data-draft-group="join:${groupId}"]`).getAttribute("aria-label");
const sentHeading = (el: TillTableOrderScreen, groupId: string) =>
  q(el, "till-sent-orders")
    .shadowRoot!.querySelector(`[data-sent-section="${groupId}"] [data-section-title]`)!
    .textContent!.replace(/\s+/g, " ")
    .trim();

async function moveChoices(el: TillTableOrderScreen) {
  await tickToSelect(el);
  await userEvent.click(q(el, "[data-draft-move]"));
  await moveSheetShown(el.shadowRoot!);
  return [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-draft-move-to^='join:']")].map(
    (choice) => moveChoiceText(choice),
  );
}

it.each(["en", "es"] as const)(
  "a reopened dish's heading, seen and spoken, names the courses its group's sent heading names, a deleted one included, in %s",
  async (locale) => {
    setLocale(locale);
    const strings = locale === "en" ? en : es;
    const el = await reopened("g2", [held("g2", 2, "sweets", "drinks")]);
    expect(sentHeading(el, "g2")).toMatch(/^Drinks, Sweets ·/);
    const name = `Mains · ${strings["table.draft_joins_courses"].replace("{courses}", "Drinks, Sweets")}`;
    if (locale === "en") expect(name).toBe("Mains · Joins Drinks, Sweets");
    expect(heading(el, "g2")).toBe(name);
    expect(spoken(el, "g2")).toBe(name);
  },
);

it("a reopened main going back to the Mains reads Mains once, and Move to names every held group by its courses", async () => {
  const el = await reopened("g2", [held("g2", 2, "mains"), held("g3", 3, "drinks", "sweets")]);
  expect(heading(el, "g2")).toBe("Mains");
  expect(spoken(el, "g2")).toBe("Mains");
  const choices = await moveChoices(el);
  expect(choices).toHaveLength(2);
  expect(choices[0]).toContain("Mains");
  expect(choices[0]).not.toContain("Joins");
  expect(choices[1]).toBe("Joins Drinks, Sweets");
});

it("Move to tells two held groups of the same courses apart by their place", async () => {
  const el = await reopened("g4", [
    held("g2", 2, "drinks"),
    held("g3", 3, "drinks"),
    held("g4", 4, "sweets"),
  ]);
  const choices = await moveChoices(el);
  expect(choices.slice(0, 2)).toEqual(["Joins Drinks · 1", "Joins Drinks · 2"]);
});
