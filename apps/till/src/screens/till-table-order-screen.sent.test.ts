import { pastEarlyPress, usePressClock } from "../widgets/early-press.test-helpers.js";
import { actionSheetPart } from "@waitron/ui/src/test-helpers.js";
import { es } from "../i18n/strings.js";
import { afterEach, beforeEach, expect, it, onTestFinished } from "vitest";
import { page, userEvent } from "vitest/browser";
import { countButton, countShown, countStepper } from "../widgets/count-row.test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { bill as setMenus } from "../../test/set-menu-widgets.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import {
  cleanupWidgets,
  drawnLines,
  loadPhoneFont,
  PHONE_FONT,
  resizeTestWindow,
} from "../widgets/test-helpers.js";
import type { TabLine } from "../api/kitchen-api.js";
import {
  beer,
  flan,
  mount,
  resized,
  showView,
  tickToSelect,
} from "./till-table-order-screen.test-helpers.js";
import {
  current,
  currentGroup,
  fired,
  firedGroup3,
  firedGroups,
  groups,
  now,
  row,
} from "./till-table-order-screen.current-orders.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { partyBill, switcherParty } from "./till-table-order-screen.bill-switcher.test-helpers.js";
import {
  openSentChange,
  openSentDetails,
  sentFacts,
  sentServeButton,
  serveSentRow,
  undoServedCount,
} from "../../test/open-sent-row.js";

usePressClock();
beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});
const root = (el: TillTableOrderScreen) => el.shadowRoot!;
const find = (el: TillTableOrderScreen, selector: string) =>
  root(el).querySelector<HTMLElement>(selector)!;
function panel(el: TillTableOrderScreen): TillSentOrders {
  const child = root(el).querySelector<TillSentOrders>("till-sent-orders");
  expect(child, "Sent is connected to the table screen").not.toBeNull();
  return child!;
}
const inside = (el: TillTableOrderScreen, selector: string) =>
  panel(el).shadowRoot!.querySelector<HTMLElement>(selector)!;
function collect(el: TillTableOrderScreen, type: string) {
  const events: CustomEvent[] = [];
  el.addEventListener(type, (event) => events.push(event as CustomEvent));
  return events;
}
async function sent(over: Partial<TillTableOrderScreen> = {}, windowWidth = 1280) {
  const mounted = await mount({ currentOrders: current(), groups, now, ...over });
  await resizeTestWindow(windowWidth);
  mounted.el.style.width = "1280px";
  await resized(mounted.el);
  await panel(mounted.el).updateComplete;
  return mounted;
}
async function click(el: TillTableOrderScreen, selector: string) {
  await userEvent.click(inside(el, selector));
  await el.updateComplete;
  await panel(el).updateComplete;
}
async function details(el: TillTableOrderScreen, lineId: string) {
  await openSentDetails(panel(el), lineId);
  await el.updateComplete;
  await panel(el).updateComplete;
}

it.each(["en", "es"])("shows the sent rows before New order in %s", async (locale) => {
  setLocale(locale);
  const { el } = await sent();
  const pane = find(el, "[data-draft-pane]");
  expect(pane.contains(panel(el))).toBe(true);
  expect(
    panel(el).compareDocumentPosition(find(el, "[data-round-controls]")) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).not.toBe(0);
  const heading = inside(
    el,
    '[data-sent-section="g3"] wt-course-heading',
  ) as HTMLElementTagNameMap["wt-course-heading"];
  await heading.updateComplete;
  const heldBadge = heading.shadowRoot!.querySelector('[part="mark"]')!.textContent?.trim();
  expect(heldBadge).toBe(locale === "en" ? "Held · fire later" : es["table.group_held_badge"]);
  expect(heldBadge).toContain(" · ");
  expect(panel(el).billId).toBe("wo-4");
  expect(inside(el, '[data-held-line="l-flan"] .row-more').textContent?.trim()).toBe("Cream");
  expect(panel(el).shadowRoot!.querySelector('[data-fired-line="l-pulpo"]')).toBeNull();
});

it("keeps the Spanish held course beside its actions with at most two lines of whole words at 390 px", async () => {
  setLocale("es");
  const viewport = [innerWidth, innerHeight] as const;
  onTestFinished(() => page.viewport(...viewport));
  await page.viewport(390, 844);
  const face = await loadPhoneFont();
  onTestFinished(() => {
    document.fonts.delete(face);
  });
  const mains = { id: "mains", name: "Platos principales", displayOrder: 1, fireNowZoneIds: [] };
  const orders = current({ reminder: null });
  orders.groups = orders.groups.map((group) =>
    group.id === "g3"
      ? { ...group, rows: group.rows.map((dish) => ({ ...dish, courseId: mains.id })) }
      : group,
  );
  const { el, host } = await mount({
    currentOrders: orders,
    groups: groups.map((group) =>
      group.id === "g3" ? { ...group, courseIds: [mains.id] } : group,
    ),
    now,
    courses: [mains],
    handheld: true,
  });
  host.style.setProperty("--wt-font-family", PHONE_FONT);
  // The phone’s order column has another small inset inside the viewport.
  el.style.width = "374px";
  await resized(el);
  await showView(el, "order", { ifShown: true });
  await panel(el).updateComplete;
  const title = inside(el, '[data-held-group="g3"] [data-section-title]');
  const fire = inside(el, '[data-group-fire="g3"]');
  const more = inside(el, '[data-group-more="g3"]');
  expect(title.textContent).toContain(mains.name);
  const text = document.createRange();
  text.selectNodeContents(title);
  const words = text.getBoundingClientRect();
  const marker = title
    .closest("wt-course-heading")!
    .shadowRoot!.querySelector('.course-toggle > [aria-hidden="true"]')!
    .getBoundingClientRect();
  const fireBox = fire.getBoundingClientRect();
  expect(Math.min(fireBox.width, fireBox.height)).toBeGreaterThanOrEqual(44);
  const lines = drawnLines(title);
  expect(lines.length).toBeLessThanOrEqual(2);
  for (const word of title.textContent!.trim().split(/\s+/)) {
    expect(
      lines.some((line) => line.includes(word)),
      word,
    ).toBe(true);
  }
  expect(words.bottom).toBeGreaterThan(marker.top);
  expect(words.top).toBeLessThan(marker.bottom);
  expect(words.top).toBeGreaterThanOrEqual(fireBox.top);
  expect(words.top + words.height / 2).toBeLessThanOrEqual(fireBox.bottom);
  expect(words.bottom).toBeLessThanOrEqual(
    title.closest("wt-course-heading")!.getBoundingClientRect().bottom,
  );
  expect(title.getBoundingClientRect().right).toBeLessThanOrEqual(
    more.getBoundingClientRect().left,
  );
});

it("leaves out the empty basket below the sent dishes", async () => {
  const { el } = await sent();
  const draft = find(el, "[data-round-controls]");
  const basket = draft.querySelector("till-basket");
  expect(panel(el).checkVisibility()).toBe(true);
  expect(basket?.checkVisibility() ?? false).toBe(false);
});

it.each([390, 1280])(
  "at %i px, the pay-first heading names an empty new order without drawing it",
  async (width) => {
    const { el } = await sent({ tablePayFirst: true }, width);
    el.style.width = `${width}px`;
    await resized(el);
    await showView(el, "order", { ifShown: true });
    const heading = find(el, "#draft-title");
    expect(heading.getBoundingClientRect().height).toBeLessThanOrEqual(1);
    expect(heading.textContent?.trim()).toBe("New order");
  },
);

it.each([
  ["en", "Bill 2", "Bill 3 · Clint"],
  ["es", "Cuenta 2", "Cuenta 3 · Clint"],
] as const)(
  "names another bill's dishes by the bill alone, in %s",
  async (locale, plain, named) => {
    setLocale(locale);
    const { el } = await sent({
      party: switcherParty,
      bills: [
        partyBill("wo-4", 1, "10.00"),
        partyBill("wo-5", 2, "10.00"),
        partyBill("wo-6", 3, "10.00", { billName: "Clint" }),
      ],
    });
    expect(panel(el).billLabels.get("wo-5")).toBe(plain);
    expect(panel(el).billLabels.get("wo-6")).toBe(named);
  },
);

it("opens a sent dish sheet at the bottom of the order on a wide till and a phone", async () => {
  const previous = [innerWidth, innerHeight] as const;
  try {
    await page.viewport(1920, 1080);
    const { el } = await sent({}, 1920);
    el.style.width = "100%";
    await resized(el);
    const openSheet = async () =>
      actionSheetPart((await openSentDetails(panel(el), "l-flan")).shadowRoot!);
    const column = find(el, "[data-draft-pane]").getBoundingClientRect();
    expect(column.left).toBeGreaterThan(0);
    const wide = (await openSheet()).getBoundingClientRect();
    expect(wide.left).toBeCloseTo(column.left, 0);
    expect(wide.right).toBeCloseTo(column.right, 0);
    expect(wide.bottom).toBeCloseTo(innerHeight, 0);
    await userEvent.keyboard("{Escape}");
    await page.viewport(390, 844);
    await resized(el);
    pastEarlyPress();
    await showView(el, "order", { ifShown: true });
    const phone = (await openSheet()).getBoundingClientRect();
    expect(phone).toMatchObject({ left: 0, right: 390 });
    expect(phone.bottom).toBeCloseTo(innerHeight, 0);
  } finally {
    await page.viewport(...previous);
  }
});

it("beside the menu, paints the sent section the page colour across the whole order column", async () => {
  const { el } = await sent();
  el.style.setProperty("--wt-color-bg", "rgb(1, 2, 3)");
  el.style.setProperty("--wt-color-surface", "rgb(4, 5, 6)");
  const pane = find(el, "[data-draft-pane]");
  const box = panel(el);
  const paneStyle = getComputedStyle(pane);
  expect(paneStyle.backgroundColor).toBe("rgb(1, 2, 3)");
  expect(getComputedStyle(box).backgroundColor).toBe("rgb(1, 2, 3)");
  const column = pane.getBoundingClientRect();
  const section = box.getBoundingClientRect();
  expect(section.left).toBeCloseTo(column.left + parseFloat(paneStyle.borderInlineStartWidth), 1);
  expect(section.right).toBeCloseTo(column.right, 1);
  const heading = box.shadowRoot!.querySelector("wt-course-heading")!.getBoundingClientRect();
  expect(heading.left).toBeCloseTo(section.left, 1);
  expect(heading.right).toBeCloseTo(section.right, 1);
});

it.each([1280, 844])(
  "at %ipx beside the menu, gives the sent section and the stuck selection foot one left edge at the divider",
  async (width) => {
    const { el } = await sent();
    await resizeTestWindow(width);
    el.style.width = `${width}px`;
    await resized(el);
    el.draftStore!.addProduct(beer, "1");
    await el.updateComplete;
    await tickToSelect(el);
    await resized(el);
    const pane = find(el, "[data-draft-pane]");
    const divider =
      pane.getBoundingClientRect().left + parseFloat(getComputedStyle(pane).borderInlineStartWidth);
    const bar = find(el, "[data-selection-foot]");
    expect(panel(el).getBoundingClientRect().left).toBeCloseTo(divider, 1);
    expect(bar.getBoundingClientRect().left).toBeCloseTo(divider, 1);
    expect(bar.getBoundingClientRect().right).toBeCloseTo(pane.getBoundingClientRect().right, 1);
    const first = bar.firstElementChild!.getBoundingClientRect();
    expect(first.left - divider).toBeCloseTo(12, 1);
  },
);

it.each([1280, 390])("at %ipx draws the same divider between Sent and New order", async (width) => {
  const { el } = await sent();
  await resizeTestWindow(width);
  el.style.width = `${width}px`;
  el.style.setProperty("--wt-space-3", "20px");
  await resized(el);
  const section = inside(el, "[data-sent-panel]");
  expect(getComputedStyle(section).paddingBlockEnd).toBe("20px");

  el.draftStore!.addProduct(beer, "1");
  await resized(el);
  const headings = [...section.querySelectorAll("wt-course-heading")].filter((heading) =>
    heading.checkVisibility(),
  );
  const last = headings.at(-1)!.getBoundingClientRect();
  const title = find(el, "#draft-title").getBoundingClientRect();
  expect(title.height).toBeGreaterThanOrEqual(48);
  expect(title.top - last.bottom).toBeCloseTo(15, 0);
});

it("the draft already counts 330 ml as one item while keeping its quantity", async () => {
  const drink = {
    ...beer,
    name: "Milk",
    unit: {
      id: "00000000-0000-0000-0000-000000000005",
      staffName: "Millilitre",
      staffAbbreviation: "ml",
      name: { en: "Millilitre" },
      abbreviation: { en: "ml" },
      hardwareUnit: null,
      precision: 0,
      measure: true as const,
    },
  };
  const { el } = await sent({ products: [drink] });
  el.style.width = "390px";
  await resizeTestWindow(390);
  await resized(el);
  el.draftStore!.addProduct(drink, "330");
  await el.updateComplete;
  pastEarlyPress();
  await showView(el, "menu");
  expect(find(el, "[data-menu-foot-new]").textContent!.replace(/\s+/g, " ").trim()).toMatch(
    /^1 new · /,
  );
  expect(el.draftStore!.lines[0]!.quantity).toBe("330");
});

it("serves a fired row's entire active remainder through the table's real event boundary once", async () => {
  const { el } = await sent({
    currentOrders: current({
      groups: [],
      reminder: null,
      ungrouped: [
        row("fish", "Fish", "4.000", {
          servedQuantity: "1.000",
          cancelledQuantity: "1.000",
          readyAt: "2026-09-28T20:14:00Z",
        }),
      ],
    }),
  });
  const events = collect(el, "serve-lines");
  await serveSentRow(panel(el), "fish", "rest");
  await el.updateComplete;
  expect(events.map((e) => [e.detail, e.bubbles, e.composed])).toEqual([
    [{ items: [{ lineId: "fish", quantity: "2" }] }, true, true],
  ]);
  expect(find(el, "[data-serve-dialog]").hasAttribute("open")).toBe(false);
});

it("each fired heading's Serve all sends only its own group's fired rows of this bill, and no held or other-bill row", async () => {
  const orders = current();
  let lineNo = 0;
  const currentOrders = {
    ...orders,
    groups: orders.groups.map((group) => ({
      ...group,
      rows: group.rows.map((dish) => ({ ...dish, lineNo: ++lineNo })),
    })),
  };
  const { el } = await sent({ currentOrders });
  const events = collect(el, "serve-lines");
  expect(panel(el).shadowRoot!.querySelectorAll("[data-serve-all]")).toHaveLength(3);
  expect(panel(el).shadowRoot!.querySelector("[data-held-group] [data-serve-all]")).toBeNull();
  for (const id of ["g1", "g2", ""]) {
    await click(el, `[data-sent-section="${id}"] [data-serve-all]`);
  }
  expect(events.map((e) => e.detail)).toEqual([
    {
      items: [
        { lineId: "l-croq", quantity: "2" },
        { lineId: "l-beer", quantity: "1" },
        { lineId: "l-bravas", quantity: "1" },
      ],
    },
    {
      items: [
        { lineId: "l-steak", quantity: "1" },
        { lineId: "l-fish", quantity: "1" },
      ],
    },
    { items: [{ lineId: "l-coffee", quantity: "1" }] },
  ]);
});

it.each(["busy", "groupCommandBusy"] as const)(
  "prevents native Sent actions while %s",
  async (key) => {
    const { el } = await sent({ [key]: true });
    const events = collect(el, "serve-lines");
    expect(inside(el, "[data-serve-all]").hasAttribute("disabled")).toBe(true);
    inside(el, "[data-serve-all]").click();
    expect(events).toEqual([]);
  },
);

it("confirms shared paid-group Fire", async () => {
  const { el } = await sent({});
  const events = collect(el, "fire-group");
  await click(el, "[data-reminder-fire]");
  expect(events).toEqual([]);
  expect(find(el, "[data-fire-dialog]").hasAttribute("open")).toBe(true);
  await userEvent.click(find(el, "[data-fire-confirm]"));
  await el.updateComplete;
  expect(events.map((e) => e.detail)).toEqual([{ groupId: "g3" }]);
});

it("keeps a due group's Fire behind the same confirmation", async () => {
  const { el } = await sent();
  const events = collect(el, "fire-group");
  await click(el, "[data-reminder-fire]");
  expect(events).toEqual([]);
  expect(find(el, "[data-fire-summary]").textContent).toContain("summary of g3");
  await userEvent.click(find(el, "[data-fire-dismiss]"));
  expect(events).toEqual([]);
});

it.each([
  ["en", "held", "It goes to the station now: Fish 1.5, 2 × small 0.375 lb, Bread × 2"],
  [
    "es",
    "held",
    es["table.fire_group_body"].replace("{summary}", "Fish 1.5, 2 × small 0,375 libra, Bread × 2"),
  ],
  ["en", "reminder", "It goes to the station now: Fish 1.5, 2 × small 0.375 lb, Bread × 2"],
  [
    "es",
    "reminder",
    es["table.fire_group_body"].replace("{summary}", "Fish 1.5, 2 × small 0,375 libra, Bread × 2"),
  ],
] as const)("shows %s quantities before the native %s Fire", async (locale, entry, expected) => {
  setLocale(locale);
  const held = {
    ...groups[2]!,
    lineIds: ["own-fish", "other-fish", "bread"],
    summary: "Fish 1.5, 2 × small\u00a00.375\u00a0lb, Bread\u00a0×\u00a02",
  };
  const { el } = await sent({
    groups: [held],
    currentOrders: current({
      reminder: entry === "held" ? null : current().reminder,
      groups: [
        currentGroup("g3", 3, "held", [
          row("own-fish", "Fish 1.5, 2 × small", "0.375", {
            unitPrecision: 3,
            countsWholePortions: false,
            unitName: { en: "lb", es: "libra" },
            cancelledQuantity: "0.125",
            released: false,
          }),
          row("other-fish", "Fish 1.5, 2 × small", "0.125", {
            workingOrderId: "other-bill",
            unitPrecision: 3,
            countsWholePortions: false,
            unitName: { en: "lb", es: "libra" },
            released: false,
          }),
          row("bread", "Bread", "2.000", { released: false }),
          row("cancelled", "Omitted fish", "1.000", {
            cancelledQuantity: "1.000",
            released: false,
          }),
        ]),
        currentGroup("g4", 4, "held", [
          row("elsewhere", "Fish 1.5, 2 × small", "4.000", { released: false }),
        ]),
      ],
      ungrouped: [],
    }),
  });
  const events = collect(el, "fire-group");
  if (entry === "held") {
    await click(el, '[data-group-fire="g3"]');
  } else await click(el, "[data-reminder-fire]");
  expect(events).toEqual([]);
  expect(find(el, "[data-fire-summary]").textContent!.replace(/\s+/g, " ").trim()).toBe(expected);
  await userEvent.click(find(el, "[data-fire-confirm]"));
  await el.updateComplete;
  expect(events.map((event) => event.detail)).toEqual([{ groupId: "g3" }]);
});

it("neither lists nor offers to Fire another bill's dish in a held group that is already made and ready", async () => {
  const held = {
    ...groups[2]!,
    lineIds: ["own-croq", "other-hake", "other-croq"],
    summary: "Croquettes\u00a0×\u00a02, Hake, Croquettes\u00a01\u00a0kg",
  };
  const { el } = await sent({
    groups: [held],
    currentOrders: current({
      groups: [
        currentGroup("g3", 3, "held", [
          row("own-croq", "Croquettes", "2.000", { released: false }),
          row("other-hake", "Hake", "1.000", {
            workingOrderId: "other-bill",
            readyAt: "2026-09-28T20:10:00.000Z",
          }),
          row("other-croq", "Croquettes", "1.000", {
            workingOrderId: "other-bill",
            countsWholePortions: false,
            unitName: { en: "kg" },
            readyAt: "2026-09-28T20:10:00.000Z",
          }),
        ]),
      ],
      ungrouped: [],
    }),
  });
  expect(panel(el).shadowRoot!.querySelectorAll("[data-companion]")).toHaveLength(0);
  await click(el, "[data-reminder-fire]");
  expect(find(el, "[data-fire-summary]").textContent!.replace(/\s+/g, " ").trim()).toBe(
    "It goes to the station now: Croquettes × 2",
  );
});

it("names only the weighed dish not yet sent, in grams, when Fire's group has another already sent", async () => {
  const weighed = (id: string, name: string, quantity: string, released: boolean) =>
    row(id, name, quantity, {
      countsWholePortions: false,
      unitName: { en: "kg" },
      hardwareUnit: "kg",
      released,
    });
  const { el } = await sent({
    groups: [
      {
        ...groups[2]!,
        lineIds: ["ham", "fish"],
        summary: "Ham\u00a0200\u00a0g, Fish\u00a0375\u00a0g",
      },
    ],
    currentOrders: current({
      groups: [
        currentGroup("g3", 3, "held", [
          weighed("ham", "Ham", "0.200", false),
          weighed("fish", "Fish", "0.375", true),
        ]),
      ],
      ungrouped: [],
    }),
  });
  await click(el, "[data-reminder-fire]");
  expect(find(el, "[data-fire-summary]").textContent!.replace(/\s+/g, " ").trim()).toBe(
    "It goes to the station now: Ham 200 g",
  );
});

it("keeps Fire's server summary when its dishes go to the kitchen while it is open", async () => {
  const orders = (released: boolean) =>
    current({
      groups: [
        currentGroup("g3", 3, "held", [row("own-croq", "Croquettes", "2.000", { released })]),
      ],
      ungrouped: [],
    });
  const { el } = await sent({
    groups: [{ ...groups[2]!, lineIds: ["own-croq"], summary: "Croquettes\u00a0×\u00a02" }],
    currentOrders: orders(false),
  });
  await click(el, "[data-reminder-fire]");
  el.currentOrders = orders(true);
  await el.updateComplete;
  expect(find(el, "[data-fire-summary]").textContent!.replace(/\s+/g, " ").trim()).toBe(
    "It goes to the station now: Croquettes × 2",
  );
});

it("retains every dish in Fire's server summary when the structured read lacks a group line", async () => {
  const { el } = await sent({
    groups: [
      {
        ...groups[2]!,
        lineIds: ["l-flan", "missing-other-bill-line"],
        summary: "Flan\u00a0×\u00a02, Fish\u00a0×\u00a00.125",
      },
    ],
  });
  await click(el, "[data-reminder-fire]");
  expect(find(el, "[data-fire-summary]").textContent!.replace(/\s+/g, " ").trim()).toBe(
    "It goes to the station now: Flan × 2, Fish × 0.125",
  );
});

it("retains Fire's server quantity when the structured read has the same line with an older quantity", async () => {
  const { el } = await sent({
    groups: [{ ...groups[2]!, lineIds: ["l-flan"], summary: "Flan\u00a0×\u00a03" }],
  });
  await click(el, "[data-reminder-fire]");
  expect(find(el, "[data-fire-summary]").textContent!.replace(/\s+/g, " ").trim()).toBe(
    "It goes to the station now: Flan × 3",
  );
});

it("forwards due Snooze and Clear snooze once, with nothing in Sent to open first", async () => {
  const { el } = await sent();
  const snooze = collect(el, "snooze-group");
  await click(el, "[data-reminder-snooze]");
  expect(snooze.map((e) => e.detail)).toEqual([{ groupId: "g3", minutes: 5 }]);
  el.currentOrders = current({
    groups: current().groups.map((g) =>
      g.id === "g3" ? { ...g, remindAt: "2026-09-28T20:20:00Z" } : g,
    ),
    reminder: { groupId: "g3", dueAt: "2026-09-28T20:20:00Z" },
  });
  await el.updateComplete;
  await panel(el).updateComplete;
  const clear = collect(el, "unsnooze-group");
  await click(el, "[data-reminder-unsnooze]");
  expect(clear.map((e) => e.detail)).toEqual([{ groupId: "g3" }]);
  expect(panel(el).shadowRoot!.querySelectorAll('[aria-expanded="false"]').length).toBeGreaterThan(
    0,
  );
  expect(panel(el).shadowRoot!.querySelector('[aria-expanded="true"], [data-open]')).toBeNull();
});

it('shows a passive ready update on its row, and a new bill\'s ready row, with no box or "!"', async () => {
  const data = current({ groups: [], reminder: null, ungrouped: [row("one", "One", "1.000")] });
  const { el } = await sent({ currentOrders: data });
  expect(inside(el, '[data-fired-line="one"]').querySelector(".row-ready")).toBeNull();
  el.currentOrders = {
    ...data,
    ungrouped: [{ ...data.ungrouped[0]!, readyAt: "2026-09-28T20:14:00Z" }],
  };
  await el.updateComplete;
  await panel(el).updateComplete;
  expect(inside(el, '[data-fired-line="one"] .row-ready').textContent!.trim()).toBe(
    "Ready 1 min ago",
  );
  expect(panel(el).shadowRoot!.querySelectorAll('[aria-expanded="false"]').length).toBeGreaterThan(
    0,
  );
  expect(
    panel(el).shadowRoot!.querySelector(
      '[data-sent-attention], [aria-expanded="true"], [data-open]',
    ),
  ).toBeNull();
  el.orderId = "other";
  el.currentOrders = {
    ...data,
    ungrouped: [
      row("other-line", "Other", "1.000", {
        workingOrderId: "other",
        readyAt: "2026-09-28T20:14:00Z",
      }),
    ],
  };
  await el.updateComplete;
  await panel(el).updateComplete;
  expect(inside(el, '[data-fired-line="other-line"] .row-ready').textContent!.trim()).toBe(
    "Ready 1 min ago",
  );
});

it("keeps service available without an editable outbox", async () => {
  const { el } = await sent({ draftStore: null });
  const events = collect(el, "serve-lines");
  expect(panel(el).checkVisibility()).toBe(true);
  await click(el, "[data-serve-all]");
  expect(events).toHaveLength(1);
});

it("puts a failed current-orders read beside Sent without offering old service rows", async () => {
  const { el } = await sent();
  el.currentOrders = null;
  el.currentOrdersUnread = true;
  await el.updateComplete;
  await panel(el).updateComplete;
  expect(find(el, "[data-sent-unread]").textContent).toContain("could not");
  expect(panel(el).shadowRoot!.querySelector("[data-sent-row]")).toBeNull();
});

it("refuses a serve tap while the dish list is unread, as the dish window does", async () => {
  const { el } = await sent();
  const events = collect(el, "serve-lines");
  const lineId = inside(el, "[data-fired-line]").dataset.firedLine!;
  const line = await sentServeButton(panel(el), lineId, "one", "fired");
  expect(line.disabled).toBe(false);
  el.currentOrdersUnread = true;
  await el.updateComplete;
  await panel(el).updateComplete;
  expect(panel(el).busy).toBe(true);
  expect(line.disabled || !line.isConnected).toBe(true);
  line.click();
  expect(events).toEqual([]);
});

it.each([
  "group-fired",
  "group-gone",
  "api",
  "visit",
  "party",
  "busy",
  "command",
  "detached",
] as const)(
  "does not fire a retained confirmation after %s changes its authority",
  async (change) => {
    const { el } = await sent();
    const events = collect(el, "fire-group");
    await click(el, "[data-reminder-fire]");
    const confirm = find(el, "[data-fire-confirm]");
    if (change === "group-fired")
      el.groups = groups.map((g) => (g.id === "g3" ? { ...g, state: "fired" } : g));
    if (change === "group-gone") el.groups = groups.filter((g) => g.id !== "g3");
    if (change === "api") el.api = {} as TillTableOrderScreen["api"];
    if (change === "visit") el.serviceVisit++;
    if (change === "party") el.party = { ...switcherParty, id: "another-party" };
    if (change === "busy") el.busy = true;
    if (change === "command") el.groupCommandBusy = true;
    if (change === "detached") el.remove();
    await el.updateComplete;
    confirm.click();
    expect(events).toEqual([]);
  },
);

it("keeps every sent section drawn when the same bill starts a new visit", async () => {
  const { el } = await sent();
  const sections = () =>
    [...panel(el).shadowRoot!.querySelectorAll("[data-sent-section]")].map((section) =>
      section.getAttribute("data-sent-section"),
    );
  expect(sections()).toEqual(["g1", "g2", "g3", "g4", ""]);
  el.serviceVisit++;
  await el.updateComplete;
  await panel(el).updateComplete;
  expect(sections()).toEqual(["g1", "g2", "g3", "g4", ""]);
  expect(panel(el).shadowRoot!.querySelectorAll('[aria-expanded="false"]').length).toBeGreaterThan(
    0,
  );
  expect(panel(el).shadowRoot!.querySelector('[aria-expanded="true"], [data-open]')).toBeNull();
});

/** The bill line behind the held Flan row, at a station that allows no change after sending. */
const flanLine: TabLine = {
  customerName: "Customer name",
  changesAfterSending: "never",
  id: "l-flan",
  name: "Flan",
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
  stationId: null,
  movable: false,
};

it("a dish at a Not allowed station opens its ⋮ sheet read-only, with no Change…", async () => {
  const { el } = await sent({ lines: [flanLine], bills: [partyBill("wo-4", 1, "10.00")] });
  const events = collect(el, "serve-lines");
  await details(el, "l-flan");
  const facts = sentFacts(panel(el));
  expect(facts.getAttribute("heading")).toBe("Flan");
  expect(facts.querySelector("wt-stepper")!.value).toBe(2);
  expect(inside(el, "[data-sent-line-change]")).toBeNull();
  expect(find(el, "[data-sent-line-dialog]").hasAttribute("open")).toBe(false);
  expect(
    find(el, "[data-sent-line-dialog]").querySelector(
      "input,textarea,wt-input,wt-combobox,till-modifier-picker,[data-sent-change]",
    ),
  ).toBeNull();
  expect(events).toEqual([]);
});

it("a fired line's ⋮ sheet shows its note", async () => {
  const { el } = await sent({
    currentOrders: current({
      groups: [],
      reminder: null,
      ungrouped: [
        row("dish", "Fish", "5.000", {
          servedQuantity: "1.000",
          cancelledQuantity: "1.000",
          readyAt: "2026-09-28T20:14:00Z",
          note: "no salt",
        }),
      ],
    }),
  });
  await details(el, "dish");
  expect(sentFacts(panel(el)).textContent).toContain("no salt");
});

it("closing a sent dish's window after the screen narrows gives focus to the menu sheet over the dish", async () => {
  const { el } = await sent({
    currentOrders: firedGroup3(current()),
    groups: firedGroups,
    lines: [{ ...flanLine, changesAfterSending: "held-or-waiting", firedAt: fired }],
    bills: [partyBill("wo-4", 1, "10.00")],
  });
  await openSentChange(panel(el), "l-flan");
  await el.updateComplete;
  expect(find(el, "[data-sent-line-dialog]").hasAttribute("open")).toBe(true);
  el.style.width = "390px";
  await resizeTestWindow(390);
  await resized(el);
  pastEarlyPress();
  await showView(el, "menu", { scripted: true });
  expect(find(el, "[data-draft-pane]").checkVisibility()).toBe(false);
  await userEvent.click(find(el, "[data-sent-line-close]"));
  await el.updateComplete;
  expect(root(el).activeElement).toBe(find(el, "[data-menu-sheet]"));
});

it("offers Not served for the served slice and reuses its partial quantity choice", async () => {
  const { el } = await sent();
  const events = collect(el, "unserve-lines");
  await details(el, "l-salad");
  expect(inside(el, "[data-sent-line-unserve]")).not.toBeNull();
  await userEvent.keyboard("{Escape}");
  await details(el, "l-croq");
  inside(el, "[data-sent-line-unserve]").click();
  await el.updateComplete;
  const count = undoServedCount(el);
  await count.updateComplete;
  await countStepper(count).updateComplete;
  expect(countShown(count)).toBe("2");
  await userEvent.click(countButton(count, -1));
  await el.updateComplete;
  await userEvent.click(find(el, "[data-serve-confirm]"));
  await el.updateComplete;
  expect(events.map((e) => e.detail)).toEqual([{ items: [{ lineId: "l-croq", quantity: "1" }] }]);
});

it("keeps a charged cancellation read-only with no service action", async () => {
  const { el } = await sent({
    currentOrders: current({
      groups: [],
      reminder: null,
      ungrouped: [row("cancelled", "Soup", "1.000", { cancelledQuantity: "1.000" })],
    }),
  });
  await details(el, "cancelled");
  expect(sentFacts(panel(el)).subtitle).toContain("Cancelled, charged");
  expect(
    panel(el).shadowRoot!.querySelector(
      "li[data-open] :is([data-sent-serve],[data-sent-line-unserve])",
    ),
  ).toBeNull();
});

it.each(["busy", "groupCommandBusy", "serviceVisit", "api", "row-gone", "bill"] as const)(
  "a retained Undo served cannot take a dish back after %s changes",
  async (change) => {
    const { el } = await sent();
    const events = collect(el, "unserve-lines");
    await details(el, "l-salad");
    const serve = inside(el, "[data-sent-line-unserve]");
    if (change === "busy") el.busy = true;
    if (change === "groupCommandBusy") el.groupCommandBusy = true;
    if (change === "serviceVisit") el.serviceVisit++;
    if (change === "api") el.api = {} as TillTableOrderScreen["api"];
    if (change === "row-gone")
      el.currentOrders = current({ groups: [], ungrouped: [], reminder: null });
    if (change === "bill") el.orderId = "other";
    await el.updateComplete;
    serve.click();
    expect(events).toEqual([]);
  },
);

it.each(["busy", "command", "api", "visit", "party", "unread", "unserved-elsewhere"] as const)(
  "Undo served's how-many confirmation refuses after %s",
  async (change) => {
    const { el } = await sent();
    const events = collect(el, "unserve-lines");
    await details(el, "l-croq");
    await userEvent.click(inside(el, "[data-sent-line-unserve]"));
    await el.updateComplete;
    const confirm = find(el, "[data-serve-confirm]");
    if (change === "busy") el.busy = true;
    if (change === "command") el.groupCommandBusy = true;
    if (change === "api") el.api = {} as TillTableOrderScreen["api"];
    if (change === "visit") el.serviceVisit++;
    if (change === "party") el.party = { ...switcherParty, id: "other" };
    if (change === "unread") {
      el.currentOrders = null;
      el.currentOrdersUnread = true;
    }
    if (change === "unserved-elsewhere")
      el.currentOrders = current({
        groups: current().groups.map((g) => ({
          ...g,
          rows: g.rows.map((r) =>
            r.lineId === "l-croq" ? { ...r, servedQuantity: "0.000", servedAt: null } : r,
          ),
        })),
      });
    await el.updateComplete;
    confirm.click();
    expect(events).toEqual([]);
  },
);

it("does not reopen a departed information window when the old bill returns", async () => {
  const { el } = await sent();
  await details(el, "l-beer");
  el.orderId = "other";
  await el.updateComplete;
  el.orderId = "wo-4";
  await el.updateComplete;
  expect(find(el, "[data-sent-line-dialog]").hasAttribute("open")).toBe(false);
});

it.each(["unread", "older"] as const)(
  "keeps confirmed Fire available with an %s Current orders read and a known held group",
  async (read) => {
    const { el } = await sent();
    const events = collect(el, "fire-group");
    await click(el, "[data-reminder-fire]");
    el.currentOrders =
      read === "unread" ? null : current({ groups: [], ungrouped: [], reminder: null });
    el.currentOrdersUnread = read === "unread";
    await el.updateComplete;
    await userEvent.click(find(el, "[data-fire-confirm]"));
    await el.updateComplete;
    expect(events.map((event) => event.detail)).toEqual([{ groupId: "g3" }]);
  },
);

const servedBeer = row("l-beer", "Beer", "1.000", {
  servedQuantity: "1.000",
  servedAt: "2026-09-28T20:05:00.000Z",
});
const takenOffCake = row("l-cake", "Cake", "1.000", {
  lineNo: 2,
  cancelledQuantity: "1.000",
  netAmount: "0.00",
  kitchen: null,
});

it("leaves a dish taken off a printed bill out of the order and out of Done", async () => {
  const { el } = await sent({
    currentOrders: current({
      groups: [currentGroup("g1", 1, "fired", [servedBeer, takenOffCake])],
      ungrouped: [],
      reminder: null,
    }),
  });
  await click(el, "[data-done]");
  const done = inside(el, "[data-done]");
  expect(
    [...done.querySelectorAll<HTMLElement>("[data-sent-row]")].map((node) => node.dataset.sentRow),
  ).toEqual(["l-beer"]);
  expect(panel(el).shadowRoot!.textContent).not.toContain("Cancelled, charged");
});

it("lists nothing as sent when every dish was taken off a printed bill", async () => {
  const { el } = await sent({
    currentOrders: current({
      groups: [currentGroup("g1", 1, "fired", [takenOffCake])],
      ungrouped: [],
      reminder: null,
    }),
  });
  expect(inside(el, "[data-sent-panel]")).toBeNull();
  expect(panel(el).hasAttribute("data-empty")).toBe(true);
});

it("keeps a cancelled dish of a set menu on the order, and opens its window", async () => {
  const { el } = await sent({
    party: switcherParty,
    bills: [
      partyBill("wo-4", 1, "42.00", {
        setMenus: { ...setMenus, dishes: [{ ...setMenus.dishes[0]!, lineId: "l-cake" }] },
      }),
    ],
    currentOrders: current({
      groups: [currentGroup("g1", 1, "fired", [servedBeer, takenOffCake])],
      ungrouped: [],
      reminder: null,
    }),
  });
  await openSentDetails(panel(el), "l-cake", "cancelled");
  await el.updateComplete;
  await panel(el).updateComplete;
  expect(sentFacts(panel(el)).subtitle).toContain("Cancelled, charged");
});
