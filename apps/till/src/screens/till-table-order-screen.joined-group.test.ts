import { afterEach, expect, it, onTestFinished } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { CurrentOrders, OrderGroup } from "../api/kitchen-api.js";
import { en, es } from "../i18n/strings.js";
import { clockTime, currentLocale, setLocale } from "../i18n/t.js";
import type { Place } from "../state/draft-place.js";
import { DraftStore } from "../state/draft-sync.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import { moveChoiceText, moveSheetShown } from "./draft-move.test-helpers.js";
import {
  current,
  currentGroup,
  fired as firedAt,
  now,
  orderGroup,
  row,
} from "./till-table-order-screen.current-orders.test-helpers.js";
import { baskets, q } from "./till-table-order-screen.drag.test-helpers.js";
import { flan, mount, showView, tickToSelect } from "./till-table-order-screen.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { usePressClock } from "../widgets/early-press.test-helpers.js";

usePressClock();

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
const sharing = course("sharing", "Sharing plates", 1);
/** Deleted from the menu since its dish was sent. */
const deleted = course("sweets", "Sweets", 3);

const held = (id: string, at: number, ...courseIds: string[]): OrderGroup => ({
  ...orderGroup(id, at, "held"),
  courseIds,
});
const fired = (id: string, at: number, ...courseIds: string[]): OrderGroup => ({
  ...orderGroup(id, at, "fired"),
  courseIds,
});
const sentGroup = (group: OrderGroup) =>
  currentGroup(
    group.id,
    group.position,
    group.state,
    (group.courseIds.length === 0 ? [null] : group.courseIds).map((courseId, at) =>
      row(`${group.id}-${courseId}`, `Dish ${at}`, "1.000", {
        courseId,
        lineNo: at + 1,
        released: group.state === "fired",
        kitchen: {
          stationId: null,
          movable: false,
          state: "queued",
          firedAt: group.state === "fired" ? firedAt : null,
        },
      }),
    ),
  );

/** One new dish of `courseId` in each of `places`. */
async function drafted(
  places: Place[],
  groups: OrderGroup[],
  reminder: CurrentOrders["reminder"] = null,
  courseId = "mains",
) {
  const draft = new DraftStore();
  draft.loadFrom(
    "draft",
    places.map((place) => ({ product: { ...flan, courseId }, quantity: "1", place })),
  );
  const { el } = await mount({
    draftStore: draft,
    courses: [...live, sharing],
    groups,
    now,
    currentOrders: current({
      reminder,
      retainedCourses: [...live, sharing, deleted],
      groups: groups.map(sentGroup),
      ungrouped: [],
    }),
  });
  await showView(el, "order", { ifShown: true });
  await baskets(el);
  return el;
}

/** One reopened dish, a main unless `courseId` says otherwise, put back in `groupId`. */
const reopened = (
  groupId: string,
  groups: OrderGroup[],
  reminder?: CurrentOrders["reminder"],
  courseId?: string,
) => drafted([{ kind: "join", groupId }], groups, reminder, courseId);

const draftHeading = (el: TillTableOrderScreen, key: string) =>
  q(el, `[data-draft-group="${key}"] [data-draft-group-name]`)
    .textContent!.replace(/\s+/g, " ")
    .trim();
const heading = (el: TillTableOrderScreen, groupId: string) => draftHeading(el, `join:${groupId}`);
const spoken = (el: TillTableOrderScreen, groupId: string) =>
  q(el, `[data-draft-group="join:${groupId}"]`).getAttribute("aria-label");
const sentHeading = (el: TillTableOrderScreen, groupId: string) =>
  q(el, "till-sent-orders")
    .shadowRoot!.querySelector(`[data-sent-section="${groupId}"] [data-section-title]`)!
    .textContent!.replace(/\s+/g, " ")
    .trim();

async function moveChoices(el: TillTableOrderScreen, kind: "join" | "new" = "join") {
  await tickToSelect(el);
  await userEvent.click(q(el, "[data-draft-move]"));
  await moveSheetShown(el.shadowRoot!);
  return [...el.shadowRoot!.querySelectorAll<HTMLElement>(`[data-draft-move-to^='${kind}:']`)].map(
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

it.each(["en", "es"] as const)(
  "two held groups of the same courses carry on their held headings the numbers a new dish and Move to give them, in %s",
  async (locale) => {
    setLocale(locale);
    const strings = locale === "en" ? en : es;
    const el = await reopened("g3", [
      held("g2", 2, "mains"),
      held("g3", 3, "mains"),
      held("g4", 4, "drinks"),
    ]);
    const state = strings["table.group_held"];
    if (locale === "en") expect(state).toBe("Held");
    expect(sentHeading(el, "g2")).toBe(`Mains · 1 · ${state}`);
    expect(sentHeading(el, "g3")).toBe(`Mains · 2 · ${state}`);
    expect(sentHeading(el, "g4")).toBe(`Drinks · ${state}`);
    expect(heading(el, "g3")).toBe("Mains · 2");
    const joins = (courses: string) =>
      strings["table.draft_joins_courses"].replace("{courses}", courses);
    const choices = await moveChoices(el);
    expect(choices).toHaveLength(3);
    expect(choices[0]).toBe(joins("Mains · 1"));
    expect(choices[1]).toBe(`Mains · 2 · ${strings["table.group_held_later"]}`);
    expect(choices[2]).toBe(joins("Drinks"));
  },
);

it.each([
  { which: "two held Mains", held: ["Mains · 1", "Mains · 2"], fresh: ["Mains · 3", "Mains · 4"] },
  { which: "one held Mains", held: ["Mains"], fresh: ["Mains · 2", "Mains · 3"] },
])("two new Mains courses beside $which read $fresh", async ({ held: heldNames, fresh }) => {
  const groups = heldNames.map((_, at) => held(`g${at + 2}`, at + 2, "mains"));
  const el = await drafted(
    [
      { kind: "new", slot: 1 },
      { kind: "new", slot: 2 },
    ],
    groups,
  );
  expect(groups.map(({ id }) => sentHeading(el, id))).toEqual(
    heldNames.map((name) => `${name} · Held`),
  );
  expect(["new:1", "new:2"].map((key) => draftHeading(el, key))).toEqual(fresh);
  expect(await moveChoices(el, "new")).toEqual(
    fresh.map((name) => `${name} · ${en["table.group_held_later"]}`),
  );
});

it("a dish going back to the only held Mains reads Mains, beside a new Mains course", async () => {
  const el = await drafted(
    [
      { kind: "join", groupId: "g2" },
      { kind: "new", slot: 1 },
    ],
    [held("g2", 2, "mains")],
  );
  expect(sentHeading(el, "g2")).toBe("Mains · Held");
  expect(heading(el, "g2")).toBe("Mains");
  expect(draftHeading(el, "new:1")).toBe("Mains · 2");
});

it("a held group alone in its courses carries no number beside a fired group of the same courses", async () => {
  const el = await reopened("g3", [fired("g2", 2, "mains"), held("g3", 3, "mains")]);
  expect(sentHeading(el, "g2")).toMatch(/^Mains · Fired/);
  expect(sentHeading(el, "g3")).toBe("Mains · Held");
  expect(heading(el, "g3")).toBe("Mains");
});

it("held headings drop their numbers once only one of the groups alike is still held", async () => {
  const groups = [held("g2", 2, "mains"), held("g3", 3, "mains")];
  const el = await reopened("g3", groups);
  expect(sentHeading(el, "g3")).toBe("Mains · 2 · Held");
  const after = [fired("g2", 2, "mains"), groups[1]!];
  el.groups = after;
  el.currentOrders = { ...el.currentOrders!, groups: after.map(sentGroup) };
  await el.updateComplete;
  await el.shadowRoot!.querySelector("till-sent-orders")!.updateComplete;
  expect(sentHeading(el, "g2")).toMatch(/^Mains · Fired/);
  expect(sentHeading(el, "g3")).toBe("Mains · Held");
  expect(heading(el, "g3")).toBe("Mains");
});

it.each([
  { label: undefined, name: "Group 3" },
  { label: "Table 4", name: "Group 3 · Table 4" },
])("a held group of no course is headed $name, as joining it says", async ({ label, name }) => {
  const group = { ...held("g3", 3), ...(label === undefined ? {} : { numberPartyLabel: label }) };
  const el = await reopened("g3", [held("g2", 2, "mains"), group]);
  expect(sentHeading(el, "g3")).toBe(`${name} · Held`);
  expect(heading(el, "g3")).toBe(`Mains · Joins ${name}`);
});

it.each([
  { groupId: "g3", name: "Mains\u00a0·\u00a02" },
  { groupId: "g4", name: "Group 4" },
])("a held heading whose reminder is due reads $name alone", async ({ groupId, name }) => {
  const el = await reopened("g3", [held("g2", 2, "mains"), held("g3", 3, "mains"), held("g4", 4)], {
    groupId,
    dueAt: new Date(now - 60_000).toISOString(),
  });
  const title = q(el, "till-sent-orders").shadowRoot!.querySelector(
    `[data-sent-section="${groupId}"] [data-section-title]`,
  )!;
  expect(title.textContent).toBe(name);
  expect(sentHeading(el, "g2")).toBe("Mains · 1 · Held");
});

it.each([
  { locale: "en", groupId: "g3" },
  { locale: "es", groupId: "g3" },
  { locale: "en", groupId: "g4" },
] as const)(
  "a reminder not yet due names held group $groupId as its heading does, in $locale",
  async ({ locale, groupId }) => {
    setLocale(locale);
    const strings = locale === "en" ? en : es;
    const dueAt = now + 5 * 60_000;
    const el = await reopened(
      "g3",
      [held("g2", 2, "mains"), held("g3", 3, "mains"), held("g4", 4)],
      { groupId, dueAt: new Date(dueAt).toISOString() },
    );
    const name = groupId === "g3" ? "Mains · 2" : strings["table.group_n"].replace("{n}", "4");
    expect(sentHeading(el, groupId)).toBe(`${name} · ${strings["table.group_held"]}`);
    const line = q(el, "till-sent-orders").shadowRoot!.querySelector(
      '[data-group-reminder="waiting"] > span',
    )!;
    expect(line.textContent).toBe(
      `${name} · ${strings["table.reminder_at"].replace("{time}", clockTime(dueAt))}`,
    );
  },
);

/** The heading's words as its lines break, each line's spaces plain. */
function drawnLines(words: Element): string[] {
  const lines: string[] = [];
  let bottom = -Infinity;
  const walker = document.createTreeWalker(words, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode())
    for (let at = 0; at < node.textContent!.length; at++) {
      const letter = node.textContent![at]!;
      if (letter.trim() === "") {
        if (lines.length > 0) lines[lines.length - 1] += " ";
        continue;
      }
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + 1);
      const box = range.getBoundingClientRect();
      if (box.top >= bottom - 1) lines.push("");
      bottom = box.bottom;
      lines[lines.length - 1] += letter;
    }
  return lines.map((line) => line.replace(/ +/g, " ").trim());
}

it.each([
  { which: "new", words: "Sharing plates · Joins Mains · 2" },
  { which: "held", words: "Sharing plates · 2 · Held" },
])(
  "at 390 px and narrower no line of the $which heading $words starts with a dot or its number",
  async ({ which, words }) => {
    await page.viewport(390, 844);
    onTestFinished(() => page.viewport(1280, 900));
    const joins = which === "new" ? "mains" : "sharing";
    const el = await reopened("g3", [held("g2", 2, joins), held("g3", 3, joins)], null, "sharing");
    const title =
      which === "new"
        ? q(el, '[data-draft-group="join:g3"] [data-draft-group-name]')
        : q(el, "till-sent-orders").shadowRoot!.querySelector<HTMLElement>(
            '[data-sent-section="g3"] wt-course-heading',
          )!;
    const text = title.querySelector(which === "new" ? "span" : "[data-section-title]")!;
    let wrapped = 0;
    // Narrower widths move the break through the words, so the check holds in any font.
    for (let width = title.getBoundingClientRect().width; width >= 180; width -= 4) {
      title.style.width = `${width}px`;
      const lines = drawnLines(text);
      expect(lines.join(" ")).toBe(words);
      if (lines.length > 1) wrapped++;
      for (const line of lines) expect(line, lines.join(" / ")).not.toMatch(/^(·|\d)/);
    }
    expect(wrapped).toBeGreaterThan(0);
  },
);
