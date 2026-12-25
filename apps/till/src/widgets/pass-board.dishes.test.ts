import { page } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setContentLanguages } from "@waitron/ui";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import { allergenLabel, allergenName } from "@waitron/shared";
import {
  cleanupWidgets,
  mountWidget,
  namedIcons,
  pageAt,
  resetPage,
  textRects,
  tokenColour,
  usePhoneFont,
} from "./test-helpers.js";
import { PASS_COLUMNS } from "../state/kitchen-columns.js";
import type { PassBoard, PassCard, PassCardItem } from "../api/kitchen-api.js";
import {
  PASS_NOW,
  minutesAgo,
  passBoard,
  passCard,
  passItem,
} from "../../test/pass-board-fixtures.js";
import { allergyBlock } from "../../test/kitchen-allergy-fixtures.js";
import type { TillPassBoard } from "./pass-board.js";
import "./pass-board.js";

beforeEach(async () => {
  await page.viewport(1280, 900);
});
afterEach(resetPage);
afterEach(cleanupWidgets);

async function mountBoard(board: PassBoard) {
  const { el } = await mountWidget<TillPassBoard>("till-pass-board", {
    board,
    mode: "pass",
    runsPass: true,
    columns: PASS_COLUMNS,
    now: PASS_NOW,
    sending: new Set<string>(),
    reducedMotion: false,
  });
  return el;
}

const inProgress = (items: PassCardItem[], card: Partial<PassCard> = {}) =>
  mountBoard(passBoard({ inProgress: [passCard({ items, ...card })] }));
const itemOf = (el: TillPassBoard, id: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-item="${id}"]`)!;
const names = (el: TillPassBoard) =>
  [...el.shadowRoot!.querySelectorAll(".item-name")].map((name) => name.textContent);
const portion = (id: string, overrides: Partial<PassCardItem> = {}) =>
  passItem({
    id,
    name: "Burger",
    qty: "1.000",
    unitName: null,
    unitPrecision: 0,
    soldInEach: true,
    state: "preparing",
    phase: "preparing",
    ...overrides,
  });

/** Each icon under `within` is large, and drawn wider than a default-size icon on the same page,
 * for a cook reading from a distance. */
async function expectLargerThanDefault(el: TillPassBoard, within: Element): Promise<void> {
  const reference = document.createElement("wt-icon");
  reference.name = "allergen-milk";
  el.parentElement!.append(reference);
  await reference.updateComplete;
  const defaultWidth = reference.getBoundingClientRect().width;
  reference.remove();
  expect(defaultWidth).toBeGreaterThan(0);
  const icons = [...within.querySelectorAll("wt-icon")];
  expect(icons.length).toBeGreaterThan(0);
  for (const icon of icons) {
    expect(icon.getAttribute("size")).toBe("lg");
    expect(icon.getBoundingClientRect().width).toBeGreaterThan(defaultWidth);
  }
}

describe("A773 pass board widget: dishes", () => {
  it("keeps CHEESEBURGER within a weighed card on a tablet and aligns the names", async () => {
    await pageAt(1024, 844);
    const el = await inProgress([
      portion("long", { name: "CHEESEBURGER" }),
      portion("weighed", {
        name: "Fish",
        qty: "0.375",
        unitName: { "en-GB": "kilograms" },
        unitPrecision: 3,
        soldInEach: false,
      }),
    ]);
    el.parentElement!.style.paddingInline = "var(--wt-space-4)";
    const row = itemOf(el, "long");
    const rects = textRects(row.querySelector(".dish-name")!);
    const card = row.closest("[data-card]")!.getBoundingClientRect();
    expect(Math.max(...rects.map(({ right }) => right))).toBeLessThanOrEqual(card.right);
    const weighed = itemOf(el, "weighed");
    const nameStart = textRects(weighed.querySelector(".dish-name")!)[0]!.left;
    expect(rects[0]!.left).toBe(nameStart);
    const quantity = textRects(weighed.querySelector(".row-qty")!);
    expect(Math.max(...quantity.map(({ right }) => right))).toBeLessThan(nameStart);
  });

  it("aligns option answers, the note and Contains with the dish name, and indents only extras", async () => {
    const el = await inProgress([
      passItem({
        id: "ti-9",
        name: "Flat white",
        crossRefs: [{ kind: "with", name: "Toast", stationName: "Grill" }],
        note: "Sauce on the side",
        asServed: { allergens: { milk: {} }, pending: false },
        optionSnapshots: [
          {
            listName: { en: "Size" },
            listCustomerName: { en: "Customer size" },
            listKitchenName: "Kitchen size",
            labelName: { en: "Large" },
            labelCustomerName: { en: "Customer large" },
            labelKitchenName: "Kitchen large",
          },
        ],
        modifiers: [{ name: "Oat milk" }, { name: "Syrup", perDish: 2 }],
      }),
    ]);
    const item = itemOf(el, "ti-9");
    const subText = item.querySelector<HTMLElement>(".item-modifiers")!;
    const answer = subText.querySelector(".modifier-answer")!;
    expect(answer.textContent).toContain("Kitchen large");
    const nameStyle = getComputedStyle(item.querySelector(".item-name")!);
    expect.soft(nameStyle.fontSize).toBe("26px");
    expect.soft(nameStyle.fontWeight).toBe("700");
    el.style.setProperty("--wt-color-text", "rgb(4, 5, 6)");
    el.style.setProperty("--wt-color-text-muted", "rgb(1, 2, 3)");
    expect.soft(getComputedStyle(answer).fontSize).toBe("19px");
    expect.soft(getComputedStyle(answer).color).toBe("rgb(4, 5, 6)");
    const extraStyle = getComputedStyle(subText.querySelector(".modifier")!);
    expect.soft(extraStyle.fontSize).toBe("19px");
    expect.soft(extraStyle.color).toBe("rgb(1, 2, 3)");
    expect(subText.textContent).not.toContain("Customer large");
    expect(
      [...subText.querySelectorAll(".modifier")].map((modifier) => modifier.textContent!.trim()),
    ).toEqual(["+ Oat milk", "+ 2 × Syrup"]);
    const name = item.querySelector(".dish-name")!.getBoundingClientRect();
    const option = answer.getBoundingClientRect();
    const extraText = document.createRange();
    extraText.selectNodeContents(subText.querySelector(".modifier")!);
    const extra = extraText.getBoundingClientRect();
    const note = item.querySelector("[data-note] svg")!.getBoundingClientRect();
    const crossRef = item.querySelector("[data-crossref]")!.getBoundingClientRect();
    const contains = item.querySelector(".allergen-label")!.getBoundingClientRect();
    expect.soft(option.left).toBe(name.left);
    expect.soft(note.left).toBe(name.left);
    expect.soft(crossRef.left).toBe(name.left);
    expect.soft(contains.left).toBe(name.left);
    expect.soft(option.top).toBeGreaterThan(name.top);
    expect.soft(extra.left).toBeGreaterThan(name.left);
    expect.soft(extra.top).toBeGreaterThan(option.top);
    expect.soft(note.top).toBeGreaterThan(extra.top);
    expect.soft(crossRef.top).toBeGreaterThan(note.top);
    expect.soft(contains.top).toBeGreaterThan(crossRef.top);
  });

  it("draws a measured extra with its trimmed amount and unit", async () => {
    const el = await inProgress([
      passItem({
        id: "toast",
        modifiers: [
          {
            name: "Ham",
            amount: "150.000",
            unitName: { "en-GB": "gr", "es-ES": "g" },
          },
          { name: "Cheese", amount: "0.250", unitName: { "es-ES": "kg" } },
        ],
      }),
    ]);
    expect(
      [...itemOf(el, "toast").querySelectorAll(".modifier")].map((modifier) =>
        modifier.textContent!.trim(),
      ),
    ).toEqual(["+ 150 gr Ham", "+ 0.25 kg Cheese"]);
  });

  it("names a measured extra made at another station with its amount and unit", async () => {
    const el = await inProgress([
      passItem({
        id: "with",
        crossRefs: [
          {
            kind: "with",
            name: "HAM",
            amount: "0.250",
            unitName: { "es-ES": "kg" },
            stationName: "Fryer",
          },
        ],
      }),
    ]);
    expect(itemOf(el, "with").querySelector("[data-crossref]")!.textContent).toContain(
      "with 0.25 kg HAM from Fryer",
    );
  });

  it.each(["Tea $& $' $`", "Tea {station}"])(
    "shows a dish and station named %s exactly as typed in a cross-reference",
    async (name) => {
      const el = await inProgress([
        passItem({
          id: "with",
          crossRefs: [{ kind: "with", name, stationName: `Bar ${name}` }],
        }),
      ]);
      expect(itemOf(el, "with").querySelector("[data-crossref]")!.textContent).toContain(
        `with ${name} from Bar ${name}`,
      );
    },
  );

  it("draws no option sub-text on a dish with none", async () => {
    const el = await inProgress([passItem()]);
    expect(el.shadowRoot!.querySelectorAll(".item-modifiers")).toHaveLength(0);
  });

  it("draws the line's frozen note beneath the dish, and no row for an empty or missing one", async () => {
    const el = await inProgress([
      passItem({ id: "noted", note: "no salt" }),
      passItem({ id: "empty", note: "" }),
      passItem({ id: "none", note: null }),
      passItem({ id: "keyless" }),
    ]);
    const note = itemOf(el, "noted").querySelector(
      '[data-item-customisation="noted"] [data-note]',
    )!;
    el.style.setProperty("--wt-color-text", "rgb(4, 5, 6)");
    el.style.setProperty("--wt-color-text-muted", "rgb(1, 2, 3)");
    expect(note.textContent).toContain("no salt");
    expect.soft(note.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect.soft(getComputedStyle(note).fontSize).toBe("19px");
    expect.soft(getComputedStyle(note).color).toBe("rgb(4, 5, 6)");
    expect(itemOf(el, "empty").querySelector(".item-customisation")).toBeNull();
    expect(itemOf(el, "none").querySelector(".item-customisation")).toBeNull();
    expect(itemOf(el, "keyless").querySelector(".item-customisation")).toBeNull();
  });

  it("draws the dish's own allergen icons and no not-reviewed warning", async () => {
    const el = await inProgress([
      passItem({
        id: "milk",
        asServed: {
          allergens: { milk: {}, eggs: {}, gluten: { kinds: ["wheat"] } },
          pending: false,
        },
      }),
      passItem({ id: "pending", asServed: { allergens: {}, pending: true } }),
      passItem({ id: "plain" }),
    ]);
    const row = itemOf(el, "milk").querySelector('[data-item-allergens="milk"]')!;
    expect(await namedIcons(row)).toEqual([
      ["allergen-gluten", "img", allergenLabel("gluten", { kinds: ["wheat"] }, currentLocale())],
      ["allergen-eggs", "img", allergenName("eggs", currentLocale())],
      ["allergen-milk", "img", allergenName("milk", currentLocale())],
    ]);
    expect(row.querySelector(".allergen-chip")).toBeNull();
    await expectLargerThanDefault(el, row);
    expect(row.querySelector("wt-icon")!.getBoundingClientRect().width).toBe(26);
    expect(getComputedStyle(row.querySelector(".allergen-label")!).fontSize).toBe("16px");
    expect(row.textContent).toContain(t("allergens.contains"));
    expect(itemOf(el, "pending").querySelector(".item-allergens")).toBeNull();
    expect(itemOf(el, "pending").textContent).not.toMatch(/review|revisi/i);
    expect(itemOf(el, "plain").querySelector(".item-allergens")).toBeNull();
  });

  it("omits the Diet row for declared, meat, pending and plain dishes", async () => {
    const el = await inProgress([
      passItem({ id: "vegan", asServedDiet: { vegan: "yes", vegetarian: "yes", contains: [] } }),
      passItem({ id: "meat", asServedDiet: { vegan: "no", vegetarian: "no", contains: ["meat"] } }),
      passItem({
        id: "unknown",
        asServedDiet: { vegan: "unknown", vegetarian: "unknown", contains: [] },
      }),
      passItem({ id: "plain" }),
    ]);
    for (const id of ["vegan", "meat", "unknown", "plain"]) {
      expect
        .soft(
          itemOf(el, id).querySelector(
            ".line-diet, [data-diet], [data-diet-contains], [data-diet-pending]",
          ),
        )
        .toBeNull();
    }
  });

  it("names extras made at another station, with the extra's nutrition, and never as a '+' extra", async () => {
    const el = await inProgress([
      passItem({
        id: "with",
        crossRefs: [
          {
            kind: "with",
            name: "CHIPS",
            perDish: 2,
            stationName: "Fryer",
            addAllergens: { gluten: { kinds: ["wheat"] } },
            suitableFor: ["vegan"],
          },
        ],
      }),
      passItem({ id: "for", crossRefs: [{ kind: "for", name: "BURG", stationName: "Grill" }] }),
      passItem({ id: "plain" }),
    ]);
    const withRef = itemOf(el, "with").querySelector("[data-crossref]")!;
    expect(withRef.textContent).toContain("with 2 × CHIPS from Fryer");
    expect(await namedIcons(withRef.querySelector(".extra-allergens")!)).toEqual([
      ["allergen-gluten", "img", allergenLabel("gluten", { kinds: ["wheat"] }, currentLocale())],
    ]);
    expect(withRef.querySelector(".extra-allergens wt-icon")!.getBoundingClientRect().width).toBe(
      26,
    );
    expect(withRef.querySelector(".allergen-chip, [data-diet]")).toBeNull();
    expect(itemOf(el, "for").querySelector("[data-crossref]")!.textContent).toContain(
      "for BURG at Grill",
    );
    expect(itemOf(el, "plain").querySelector("[data-crossref]")).toBeNull();
    expect(el.shadowRoot!.textContent).not.toContain("+ CHIPS");
  });

  describe("in Spanish", () => {
    let previous: string;
    beforeEach(() => {
      previous = currentLocale();
      setLocale("es-ES");
    });
    afterEach(() => setLocale(previous));

    it("draws a measured extra's unit in Spanish", async () => {
      const el = await inProgress([
        passItem({
          id: "toast",
          modifiers: [
            {
              name: "Ham",
              amount: "150.000",
              unitName: { "en-GB": "gr", "es-ES": "g" },
            },
          ],
        }),
      ]);
      expect(itemOf(el, "toast").querySelector(".modifier")!.textContent!.trim()).toBe(
        "+ 150 g Ham",
      );
    });

    it("draws a fractional measured extra without trailing zeros in the Spanish decimal mark", async () => {
      const el = await inProgress([
        passItem({
          id: "toast",
          modifiers: [{ name: "Cheese", amount: "0.250", unitName: { "es-ES": "kg" } }],
        }),
      ]);
      expect(itemOf(el, "toast").querySelector(".modifier")!.textContent!.trim()).toBe(
        "+ 0,25 kg Cheese",
      );
    });

    it("names a fractional measured extra at another station in the Spanish decimal mark", async () => {
      const el = await inProgress([
        passItem({
          id: "with",
          crossRefs: [
            {
              kind: "with",
              name: "CHEESE",
              amount: "0.250",
              unitName: { "es-ES": "kg" },
              stationName: "Fryer",
            },
          ],
        }),
      ]);
      expect(itemOf(el, "with").querySelector("[data-crossref]")!.textContent).toContain(
        fill(t("station.crossref_with"), { name: "0,25 kg CHEESE", station: "Fryer" }),
      );
    });

    it("words extras made at another station in Spanish", async () => {
      const el = await inProgress([
        passItem({
          id: "with",
          crossRefs: [{ kind: "with", name: "CHIPS", perDish: 2, stationName: "Fryer" }],
        }),
        passItem({ id: "none", crossRefs: [{ kind: "for", name: "WATER", stationName: null }] }),
      ]);
      expect(itemOf(el, "with").querySelector("[data-crossref]")!.textContent).toContain(
        "con 2 × CHIPS de Fryer",
      );
      expect(itemOf(el, "none").querySelector("[data-crossref]")!.textContent).toContain(
        "para WATER, sin preparación",
      );
    });
  });

  it("draws identical portions as one row with their count", async () => {
    const el = await inProgress([portion("p1"), portion("f1", { name: "Fish" }), portion("p2")]);
    expect(names(el)).toEqual(["2 × Burger", "1 × Fish"]);
    expect(el.shadowRoot!.querySelectorAll("[data-item]")).toHaveLength(2);
  });

  it.each<[string, Partial<PassCardItem>]>([
    ["another station", { stationName: "Griddle" }],
    ["another state", { state: "ready", phase: "ready" }],
    ["another note", { note: "no salt" }],
  ])("draws a portion with %s apart", async (_, overrides) => {
    const el = await inProgress([portion("p1"), portion("p2", overrides)]);
    expect(el.shadowRoot!.querySelectorAll("[data-item]")).toHaveLength(2);
  });

  it("draws a forgotten portion apart from a fresh one, and marks only the forgotten", async () => {
    const el = await inProgress([
      portion("p1"),
      portion("p2", { queuedAt: minutesAgo(20), band: "fresh" }),
    ]);
    expect(names(el)).toEqual(["1 × Burger", "1 × Burger"]);
    expect(el.shadowRoot!.querySelectorAll("[data-forgotten]")).toHaveLength(1);
    expect(itemOf(el, "p2").querySelector("[data-forgotten]")).not.toBeNull();
  });

  it.each<[string, Partial<PassCardItem>, Partial<PassCardItem>]>([
    [
      "another phase",
      { phase: "requested", state: "queued", firedAt: null },
      { phase: "held", state: "queued", firedAt: null, requestedAt: null },
    ],
    ["one dimmed", {}, { informational: true }],
    ["its station closed", {}, { stationClosed: true }],
  ])("draws a portion with %s apart from an otherwise identical one", async (_, first, second) => {
    const el = await inProgress([portion("p1", first), portion("p2", { ...first, ...second })]);
    expect(names(el)).toEqual(["1 × Burger", "1 × Burger"]);
  });

  it("draws the same dish in another course apart", async () => {
    const el = await inProgress([
      portion("starter", {
        name: "Chips",
        course: { id: "course-starters", name: "Starters", displayOrder: 1 },
      }),
      portion("main", { name: "Chips" }),
    ]);
    expect(names(el)).toEqual(["1 × Chips", "1 × Chips"]);
  });

  it("draws the same dish from two bills on one group card apart", async () => {
    const el = await mountBoard(
      passBoard({
        inProgress: [
          passCard({
            key: "group:p3:g3",
            target: { kind: "group", partyId: "p3", groupId: "g3" },
            party: { id: "p3", revision: 2 },
            group: { displayNumber: 4, position: 1 },
            orders: [
              {
                dining: "eat_in",
                orderId: "order-21",
                orderNumber: 21,
                tableLabel: "T11",
                kitchenNote: null,
              },
              {
                dining: "eat_in",
                orderId: "order-22",
                orderNumber: 22,
                tableLabel: "T11",
                kitchenNote: null,
              },
            ],
            items: [
              portion("ana", { name: "Chips", orderId: "order-21" }),
              portion("clint", { name: "Chips", orderId: "order-22" }),
            ],
          }),
        ],
      }),
    );
    expect(names(el)).toEqual(["1 × Chips", "1 × Chips"]);
  });

  it("separates adjacent dishes with a hairline without boxing either dish", async () => {
    const el = await inProgress([
      passItem({ id: "first" }),
      passItem({ id: "second", name: "Fish" }),
    ]);
    const first = getComputedStyle(itemOf(el, "first"));
    const second = getComputedStyle(itemOf(el, "second"));
    expect(first.borderTopWidth).toBe("0px");
    expect([
      second.borderTopWidth,
      second.borderRightWidth,
      second.borderBottomWidth,
      second.borderLeftWidth,
    ]).toEqual(["1px", "0px", "0px", "0px"]);
  });

  it("shows a single table warning across two bills on a held card", async () => {
    const orders = [21, 22].map((orderNumber) => ({
      orderId: String(orderNumber),
      orderNumber,
      dining: "eat_in" as const,
      kitchenNote: null,
      tableLabel: "T11",
    }));
    const el = await mountBoard(
      passBoard({
        held: [
          passCard({
            kind: "held",
            orders,
            heldAllergies: [{ who: "May", allergens: { milk: {} } }],
            items: orders.map(({ orderId }) =>
              passItem({ id: orderId, orderId, phase: "held", firedAt: null, requestedAt: null }),
            ),
          }),
        ],
      }),
    );
    const bands = el.shadowRoot!.querySelectorAll(".table-allergy");
    expect(bands).toHaveLength(1);
    expect(bands[0]!.textContent).toContain("Table allergy · May: milk");
  });

  it("keeps a held reference dish muted and separates it with a solid hairline", async () => {
    const el = await mountBoard(
      passBoard({
        held: [
          passCard({
            kind: "held",
            items: [
              passItem({
                id: "held-own",
                phase: "held",
                firedAt: null,
                requestedAt: null,
              }),
              passItem({
                id: "held-elsewhere",
                phase: "held",
                firedAt: null,
                requestedAt: null,
                informational: true,
                stationName: "Bar",
              }),
            ],
          }),
        ],
      }),
    );
    el.style.setProperty("--wt-color-text", "rgb(4, 5, 6)");
    el.style.setProperty("--wt-color-text-muted", "rgb(1, 2, 3)");
    expect(getComputedStyle(itemOf(el, "held-own").querySelector(".item-name")!).color).toBe(
      "rgb(4, 5, 6)",
    );
    expect(getComputedStyle(itemOf(el, "held-elsewhere").querySelector(".item-name")!).color).toBe(
      "rgb(1, 2, 3)",
    );
    const box = getComputedStyle(itemOf(el, "held-elsewhere"));
    expect(box.borderTopColor).toBe(tokenColour(el.parentElement!, "--wt-color-border"));
    expect([
      box.borderTopStyle,
      box.borderRightStyle,
      box.borderBottomStyle,
      box.borderLeftStyle,
    ]).toEqual(["solid", "none", "none", "none"]);
  });

  it("marks a held dish with a dashed line when the same card has cooking dishes", async () => {
    const el = await inProgress([
      passItem({ id: "cooking", phase: "preparing", state: "preparing" }),
      passItem({ id: "held", phase: "held", firedAt: null, requestedAt: null }),
    ]);
    const style = getComputedStyle(itemOf(el, "held"));
    expect(style.borderTopStyle).toBe("dashed");
    expect(style.borderTopColor).toBe(tokenColour(el.parentElement!, "--wt-color-field-line"));
  });

  it("keeps notes and option answers muted on dishes shown for reference", async () => {
    const details = {
      note: "Sauce on the side",
      optionSnapshots: [
        {
          listName: { en: "Cooking" },
          listCustomerName: { en: "Cooking" },
          listKitchenName: "Cooking",
          labelName: { en: "Rare" },
          labelCustomerName: { en: "Rare" },
          labelKitchenName: "Rare",
        },
      ],
    };
    const el = await inProgress([
      passItem({ id: "reference", stationName: "Bar", informational: true, ...details }),
      passItem({ id: "own", ...details }),
    ]);
    el.style.setProperty("--wt-color-text-muted", "rgb(1, 2, 3)");
    el.style.setProperty("--wt-color-text", "rgb(4, 5, 6)");
    for (const selector of ["[data-note]", ".modifier-answer"]) {
      expect
        .soft(getComputedStyle(itemOf(el, "reference").querySelector(selector)!).color)
        .toBe("rgb(1, 2, 3)");
      expect
        .soft(getComputedStyle(itemOf(el, "own").querySelector(selector)!).color)
        .toBe("rgb(4, 5, 6)");
    }
  });

  it("marks a forgotten dish in view by its age on the board's clock, dimmed or not, never by the server's band", async () => {
    const el = await inProgress([
      passItem({ id: "own", queuedAt: minutesAgo(20), band: "fresh" }),
      passItem({
        id: "dimmed",
        informational: true,
        stationName: "Bar",
        queuedAt: minutesAgo(20),
        band: "fresh",
      }),
      passItem({ id: "young", queuedAt: minutesAgo(1), band: "forgotten" }),
    ]);
    for (const id of ["own", "dimmed"]) {
      expect(itemOf(el, id).querySelector("[data-forgotten]")!.textContent).toContain(
        t("expo.item_forgotten"),
      );
    }
    expect(itemOf(el, "young").querySelector("[data-forgotten]")).toBeNull();
  });

  it("marks no held dish forgotten, however old", async () => {
    const el = await mountBoard(
      passBoard({
        held: [
          passCard({
            key: "bill:held",
            kind: "held",
            requestedAt: null,
            items: [
              passItem({
                id: "held",
                phase: "held",
                firedAt: null,
                requestedAt: null,
                queuedAt: minutesAgo(60),
                band: "forgotten",
              }),
            ],
          }),
        ],
      }),
    );
    expect(itemOf(el, "held")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-forgotten]")).toBeNull();
  });

  it("heads a card with its former numbers, kitchen note and the allergy line's marker", async () => {
    const el = await inProgress(
      [passItem({ id: "allergic", allergy: allergyBlock }), passItem({ id: "plain" })],
      {
        orders: [
          {
            dining: "eat_in",
            orderId: "order-1",
            orderNumber: 27,
            formerNumbers: [28, 30],
            tableLabel: "T1",
            kitchenNote: "Birthday, bring candles",
          },
        ],
      },
    );
    const head = el.shadowRoot!.querySelector(".ticket-head")!;
    expect(head.querySelector(".number")!.textContent!.replace(/\s+/g, " ")).toBe(
      "#27 (was 28, 30)",
    );
    expect(head.querySelectorAll("[data-allergy-marker]")).toHaveLength(1);
    expect(el.shadowRoot!.querySelector("[data-kitchen-note]")!.textContent).toContain(
      `${t("kitchen_note.heading")}: Birthday, bring candles`,
    );
    const warning = itemOf(el, "allergic").querySelector("[data-kitchen-allergy]")!;
    expect(warning.textContent).toContain("Allergies: captured milk");
    el.style.setProperty("--wt-color-danger", "rgb(10, 11, 12)");
    expect.soft(getComputedStyle(warning).fontSize).toBe("19px");
    expect.soft(getComputedStyle(warning).fontWeight).toBe("800");
    expect.soft(getComputedStyle(warning).color).toBe("rgb(10, 11, 12)");
    expect(itemOf(el, "plain").querySelector("[data-kitchen-allergy]")).toBeNull();
  });

  it("marks the card head only for an allergy on a dish in the pass's view", async () => {
    const el = await inProgress([
      passItem({ id: "burger", name: "Burger" }),
      passItem({
        id: "chips",
        name: "Chips",
        stationName: "Fryer",
        visible: false,
        informational: true,
        allergy: allergyBlock,
      }),
    ]);
    expect(itemOf(el, "chips")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-allergy-marker]")).toBeNull();
  });

  it("draws each extra's own allergens beside it, apart from the dish's allergens", async () => {
    const el = await inProgress([
      passItem({
        id: "burger",
        asServed: { allergens: { gluten: { kinds: ["wheat"] } }, pending: false },
        modifiers: [
          {
            name: "Bacon",
            addAllergens: { milk: {} },
            suitableFor: ["halal"],
          },
        ],
      }),
    ]);
    const milk = allergenName("milk", currentLocale());
    const extraAllergens = el.shadowRoot!.querySelector(
      '.modifier [data-test="item-modifier-allergens-burger-0"]',
    )!;
    expect(await namedIcons(extraAllergens)).toEqual([["allergen-milk", "img", milk]]);
    expect(extraAllergens.querySelector(".allergen-chip")).toBeNull();
    await expectLargerThanDefault(el, extraAllergens);
    expect(extraAllergens.closest(".modifier")!.querySelector("[data-diet]")).toBeNull();
    const dish = el.shadowRoot!.querySelector('[data-item-allergens="burger"]')!;
    expect(await namedIcons(dish)).toEqual([
      ["allergen-gluten", "img", allergenLabel("gluten", { kinds: ["wheat"] }, currentLocale())],
    ]);
  });

  it.each([
    ["en-GB", [28], "#27 (was 28)"],
    ["es-ES", [28], "#27 (antes 28)"],
    ["en-GB", [], "#27"],
    ["en-GB", undefined, "#27"],
  ] as const)(
    "heads a card with the numbers its dishes were sent under (%s, %j)",
    async (locale, formerNumbers, text) => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        const el = await inProgress([passItem()], {
          orders: [
            {
              dining: "eat_in",
              orderId: "order-1",
              orderNumber: 27,
              ...(formerNumbers === undefined ? {} : { formerNumbers: [...formerNumbers] }),
              tableLabel: "T1",
              kitchenNote: null,
            },
          ],
        });
        expect(
          el.shadowRoot!.querySelector(".ticket-head .number")!.textContent!.replace(/\s+/g, " "),
        ).toBe(text);
      } finally {
        setLocale(previous);
      }
    },
  );

  it("keeps a dish's and its extras' receipt snapshots with an unrelated content default", async () => {
    const previous = currentLocale();
    setLocale("en-GB");
    setContentLanguages({ defaultLanguage: "ca", languages: ["ca"] });
    try {
      const el = await inProgress([
        passItem({
          id: "bread",
          name: "Bread",
          qty: "1.000",
          modifiers: [{ name: "BUTTER" }],
        }),
      ]);
      expect(names(el)).toEqual(["1 × Bread"]);
      expect(itemOf(el, "bread").querySelector(".item-modifiers")!.textContent).toContain(
        "+ BUTTER",
      );
    } finally {
      setLocale(previous);
    }
  });

  it("emphasises Ready in the same readable size as other dish states", async () => {
    const el = await inProgress([
      passItem({ id: "cooking", state: "preparing", phase: "preparing" }),
      passItem({ id: "finished", state: "ready", phase: "ready" }),
    ]);
    const cooking = getComputedStyle(itemOf(el, "cooking").querySelector(".item-caption")!);
    const ready = itemOf(el, "finished").querySelector(".item-caption")!;
    expect(cooking.fontSize).toBe("16px");
    expect(getComputedStyle(ready).fontSize).toBe(cooking.fontSize);
    const word = ready.querySelector("strong")!;
    expect(word.textContent).toBe("Ready");
    expect(getComputedStyle(word).fontWeight).toBe("700");
  });

  it("draws a fractional dish with its frozen unit", async () => {
    const el = await inProgress([
      passItem({ name: "Bread", qty: "0.375", unitName: { "es-ES": "kg" }, unitPrecision: 3 }),
    ]);
    expect(names(el)).toEqual(["0.375 kg Bread"]);
  });

  it("draws a dish in Waitron's kilograms in grams", async () => {
    const el = await inProgress([
      passItem({
        name: "Bread",
        qty: "0.375",
        unitName: { "es-ES": "kg" },
        hardwareUnit: "kg",
        unitPrecision: 3,
      }),
    ]);
    expect(names(el)).toEqual(["375 g Bread"]);
  });

  it("keeps an amount in Waitron's kilograms on one line on a medium ticket at the largest size", async () => {
    await usePhoneFont();
    const el = await inProgress([
      passItem({
        id: "ti-kg",
        name: "SEA BASS",
        qty: "11.375",
        unitName: { "es-ES": "kg" },
        hardwareUnit: "kg",
        soldInEach: false,
      }),
      passItem({ id: "ti-each", name: "TOMATO BREAD" }),
    ]);
    el.textScale = 1.3;
    const card = itemOf(el, "ti-kg").closest<HTMLElement>("[data-card]")!;
    card.style.width = "400px";
    await el.updateComplete;
    const amount = textRects(
      itemOf(el, "ti-kg").querySelector(".row-qty")!.firstChild!.nextSibling!,
    );
    const [name] = textRects(itemOf(el, "ti-kg").querySelector(".dish-name")!);
    const [counted] = textRects(itemOf(el, "ti-each").querySelector(".dish-name")!);
    expect(amount).toHaveLength(1);
    expect(name!.top).toBe(amount[0]!.top);
    expect(amount[0]!.right).toBeLessThan(name!.left);
    expect(counted!.left).toBe(name!.left);
  });

  it("leaves the unit out for a dish sold in Each, and keeps it for every other unit", async () => {
    const el = await inProgress([
      passItem({
        id: "ti-each",
        name: "Croquette",
        qty: "2.000",
        unitName: { "es-ES": "pc" },
        unitPrecision: 0,
        soldInEach: true,
      }),
      passItem({
        id: "ti-kg",
        name: "Octopus",
        qty: "0.500",
        unitName: { "es-ES": "kg" },
        unitPrecision: 3,
        soldInEach: false,
      }),
      passItem({
        id: "ti-g",
        name: "Almonds",
        qty: "200.000",
        unitName: { "es-ES": "g" },
        unitPrecision: 0,
        soldInEach: false,
      }),
    ]);
    expect(names(el)).toEqual(["2 × Croquette", "0.5 kg Octopus", "200 g Almonds"]);
    const item = itemOf(el, "ti-each");
    expect(item.querySelector(".row-qty")?.textContent).toBe("2 ×");
    const nameStart = (id: string) =>
      itemOf(el, id).querySelector(".dish-name")!.getBoundingClientRect().left;
    expect(nameStart("ti-each")).toBe(nameStart("ti-kg"));
    expect(nameStart("ti-kg")).toBe(nameStart("ti-g"));
  });

  it("draws no allergy marker and no kitchen note on a card without them", async () => {
    const el = await inProgress([passItem()]);
    expect(el.shadowRoot!.querySelector("[data-allergy-marker]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-kitchen-note]")).toBeNull();
  });
});
