import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { bill, daily, special } from "../../test/set-menu-widgets.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import { partyBill, switcherParty } from "./till-table-order-screen.bill-switcher.test-helpers.js";
import {
  baskets,
  open,
  places,
  point,
  pointer,
  q,
} from "./till-table-order-screen.drag.test-helpers.js";
import { resized, showView } from "./till-table-order-screen.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

/** Where the first letter of `element`'s own words is drawn. */
function wordsStart(element: Element): number {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, (node) =>
    node.textContent!.trim() === "" ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  );
  const words = document.createRange();
  words.selectNodeContents(walker.nextNode()!);
  return words.getClientRects()[0]!.left;
}

async function openAt(width: number, menus = 1) {
  await page.viewport(width, 1800);
  const opened = await open(`${width}px`);
  const { el } = opened;
  el.party = switcherParty;
  const [saved] = bill.setMenus;
  el.bills = [
    partyBill("wo-4", 1, "47.00", {
      setMenus: {
        ...bill,
        setMenus: Array.from({ length: menus }, (_, at) => ({ ...saved!, lineId: `menu-${at}` })),
        dishes: [],
      },
    }),
  ];
  el.setMenuCopies = [daily, special].map((copy) => ({ copy, versionId: "lunch" }));
  await resized(el);
  await showView(el, "order", { ifShown: true });
  await baskets(el);
  return opened;
}

async function billHeadings(el: TillTableOrderScreen, kind: string): Promise<Element[]> {
  await userEvent.click(page.elementLocator(el).getByRole("radio", { name: "Bill", exact: true }));
  const view = q(el, "till-set-menu-bill-view") as HTMLElementTagNameMap["till-set-menu-bill-view"];
  await view.updateComplete;
  return [...view.shadowRoot!.querySelectorAll(`wt-disclosure[${kind}] > [slot="heading"]`)];
}

function sentMarkerStart(title: Element): number {
  const marker = title
    .closest("wt-course-heading")!
    .shadowRoot!.querySelector(".course-toggle > span")!;
  const edge = wordsStart(marker);
  expect(wordsStart(title)).toBeGreaterThan(edge);
  return edge;
}

it.each([390, 1280])(
  "at %i px sent course markers, new course words and set menu headings share a left edge",
  async (width) => {
    const { el } = await openAt(width);
    const sent = [
      ...q(el, "till-sent-orders").shadowRoot!.querySelectorAll("[data-section-title]"),
    ];
    expect(sent.length).toBeGreaterThan(1);
    const edge = sentMarkerStart(sent[0]!);
    for (const title of sent) {
      expect(sentMarkerStart(title)).toBeCloseTo(edge, 1);
      expect(wordsStart(title)).toBeCloseTo(wordsStart(sent[0]!), 1);
    }

    expect(q(el, '[data-draft-group="new:1"] [data-draft-course-grip]')).not.toBeNull();
    expect(q(el, '[data-draft-group="join:g3"] [data-draft-course-grip]')).toBeNull();
    for (const key of ["fire", "new:1", "new:2", "join:g3"])
      expect
        .soft(wordsStart(q(el, `[data-draft-group="${key}"] [data-draft-group-name]`)), key)
        .toBeCloseTo(edge, 1);

    const menus = await billHeadings(el, "data-bill-menu");
    expect(menus).toHaveLength(1);
    expect(menus[0]!.querySelector(".name")!.textContent).toBe("Daily menu");
    expect(wordsStart(menus[0]!)).toBeCloseTo(edge, 1);
  },
);

it.each([390, 1280])(
  "at %i px a set-menu heading with a count starts its count at the headings' edge",
  async (width) => {
    const { el } = await openAt(width, 7);
    const edge = sentMarkerStart(
      q(el, "till-sent-orders").shadowRoot!.querySelector("[data-section-title]")!,
    );
    const [kind] = await billHeadings(el, "data-bill-menu-kind");
    const count = kind!.querySelector(".quantity")!;
    expect(count.textContent).toBe("7");
    expect(wordsStart(count)).toBeCloseTo(edge, 1);
    expect(wordsStart(kind!.querySelector(".name")!)).toBeCloseTo(edge + 28, 1);
  },
);

it.each([390, 1280])(
  "at %i px a new course's grip is drawn clear of its words, keeps a whole 44 px tap square and still drags",
  async (width) => {
    const { el, draft } = await openAt(width);
    const grip = q(el, '[data-draft-course-grip="new:2"]');
    const box = grip.getBoundingClientRect();
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    const { x, y } = point(grip);
    for (const [left, top] of [
      [box.left + 1, y],
      [box.right - 1, y],
      [x, box.top + 1],
      [x, box.bottom - 1],
    ] as const)
      expect(el.shadowRoot!.elementFromPoint(left, top)?.closest("button")).toBe(grip);

    const dots = grip
      .querySelector("wt-icon")!
      .shadowRoot!.querySelector("svg path")!
      .getBoundingClientRect();
    const words = wordsStart(q(el, '[data-draft-group="new:2"] [data-draft-group-name]'));
    expect(words - dots.right).toBeGreaterThanOrEqual(4);
    expect(dots.left).toBeGreaterThanOrEqual(box.left);

    const first = q(el, '[data-draft-group="new:1"] wt-course-heading').getBoundingClientRect();
    const at = { x: first.x + first.width / 2, y: first.y + 6 };
    pointer(grip, "pointerdown", { x, y });
    pointer(window, "pointermove", at);
    pointer(window, "pointerup", at);
    await el.updateComplete;
    expect(places(draft).slice(0, 3)).toMatchObject([
      { kind: "fire" },
      { kind: "new", slot: 2 },
      { kind: "new", slot: 1 },
    ]);
  },
);
