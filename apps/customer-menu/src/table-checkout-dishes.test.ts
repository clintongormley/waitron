import { render } from "lit";
import { guestMenuWords } from "@waitron/shared";
import { expect, it, onTestFinished } from "vitest";
import {
  chosenDishes,
  dishRows,
  hasDiscount,
  myDishNames,
  guestDishRow,
} from "./table-checkout-dishes.js";

const soup = {
  lineId: "soup",
  name: "Soup",
  choices: [] as string[],
  quantity: 1,
  cancelledQuantity: 0,
  price: "0.00",
  setMenu: "lunch",
  mine: true,
  money: "owed",
  state: "served",
} as const;
const meat = { ...soup, lineId: "meat", name: "Steak", price: "3.00" };
const drink = { ...soup, setMenu: null, mine: false };
const water = { ...drink, lineId: "water", name: "Water", price: "35.00" };
const bill = {
  discount: "10.00",
  total: "40.00",
  owed: "10.00",
  setMenus: [{ id: "lunch", name: "Lunch", price: "12.00" }],
  courses: [{ dishes: [soup, water] }, { dishes: [meat] }],
};

const picks = (counts: Record<string, number>) => new Map(Object.entries(counts));

it("counts a set across courses once and keeps its discounted price even above the balance", () => {
  const lines = ["soup", "meat"].map((lineId) => ({ lineId, quantity: 1 }));
  expect(chosenDishes(bill)).toEqual({ what: { kind: "dishes", lines }, toBill: "12.00" });
  expect(chosenDishes(bill, new Map([["lunch", 1]]))).toEqual(chosenDishes(bill));
  expect(chosenDishes(bill, picks({ water: 1, lunch: 1 }))).toEqual({
    what: { kind: "everything" },
    toBill: "10.00",
  });
});

it("drops taken lines on refresh and keeps measured dishes whole", () => {
  const byWeight = { ...water, lineId: "fish", unit: "kg", quantity: 0.45, price: "10.00" };
  const dishes = [byWeight, water, { ...meat, money: "being_paid" as const }];
  const sums = { total: "45.00", discount: "0.00", owed: "45.00" };
  const changed = { ...bill, courses: [{ dishes }], ...sums };
  expect(chosenDishes(changed)).toBeNull();
  expect(chosenDishes(changed, picks({ lunch: 1, fish: 1 }))).toEqual({
    what: { kind: "dishes", lines: [{ lineId: "fish", quantity: 0.45 }] },
    toBill: "10.00",
  });
});

it("counts a discount only on a dish still owed", () => {
  const having = (money: "owed" | "being_paid") => {
    const cheaper = { ...water, money, discounted: true as const };
    return hasDiscount({ ...bill, courses: [{ dishes: [soup, cheaper] }] });
  };
  expect([having("owed"), having("being_paid")]).toEqual([true, false]);
});

it("rounds a half cent up on a charged portion and the bill discount down", () => {
  const pair = { ...water, lineId: "pair", price: "5.01", quantity: 2, cancelledQuantity: 1 };
  const partial = { ...bill, courses: [{ dishes: [water, pair] }], total: "30.01", owed: "30.01" };
  expect(chosenDishes(partial, new Map([["pair", 1]]))).toEqual({
    what: { kind: "dishes", lines: [{ lineId: "pair", quantity: 1 }] },
    toBill: "1.89",
  });
});

it("never preselects only part of a set when the phone ordered one course", () => {
  const mixed = { ...bill, courses: [{ dishes: [soup, { ...meat, mine: false }, water] }] };
  expect(chosenDishes(mixed)).toBeNull();
});

it("shows one pick for a set across courses, keeps pending dishes and omits paid ones", () => {
  const pending = { ...water, lineId: "tea", money: "being_paid" as const };
  const paid = { ...water, lineId: "coffee", money: "paid" as const };
  expect(
    dishRows({ ...bill, courses: [{ dishes: [soup, water, paid] }, { dishes: [meat, pending] }] }),
  ).toEqual([
    { kind: "menu", menu: bill.setMenus[0], dishes: [soup, meat] },
    { kind: "line", group: water },
    { kind: "line", group: pending },
  ]);
});

type Row = Parameters<typeof guestDishRow>[0];
let count = 0;
async function draw(row: Row, units = 0, { locale = "en" } = {}) {
  count = 0;
  const host = document.createElement("div");
  document.body.append(host);
  onTestFinished(() => host.remove());
  const words = guestMenuWords(locale, "en");
  const drawn = guestDishRow(row, units, words, (value) => (count = value));
  render(drawn, host);
  const rows = [...host.querySelectorAll("wt-dish-pick-row")];
  await Promise.all(rows.map((each) => each.updateComplete));
  return rows;
}
const tick = (row: Element) => row.shadowRoot!.querySelector("input")!;

it("starts with one of six drinks ordered elsewhere and hides uncertain portion prices", async () => {
  const six = { kind: "line" as const, group: { ...water, quantity: 6, price: "18.00" } };
  tick((await draw(six))[0]!).click();
  expect(count).toBe(1);
  expect((await draw(six, 1))[0]!.portionAmount).toBe("€3.00");
  const cheaper = { ...six, group: { ...six.group, discounted: true as const } };
  expect((await draw(cheaper, 1))[0]!.portionAmount).toBe("");
});

it("starts with every portion of the guest's own dish and locks a pending dish", async () => {
  const group = { ...water, mine: true, quantity: 2 };
  const [none] = await draw({ kind: "line", group });
  tick(none!).click();
  expect(count).toBe(2);
  const [both] = await draw({ kind: "line", group }, 2);
  expect(both!.label).toBe("Water\u00a0×\u00a02");
  const [one] = await draw({ kind: "line", group }, 1);
  expect(one!.indeterminate).toBe(true);
  expect(one!.portionAmount).toBe("€17.50");
  expect(one!.querySelector("wt-stepper")).toMatchObject({ value: 1, max: 2 });
  const [pending] = await draw({ kind: "line", group: { ...group, money: "being_paid" } }, 1);
  expect(tick(pending!).disabled).toBe(true);
  expect(pending!.checked).toBe(false);
  expect(pending!.querySelector("wt-stepper")).toBeNull();
  const kilo = { ...water, unit: "kg", quantity: 1 };
  const [weighed] = await draw({ kind: "line", group: kilo }, 0, { locale: "es" });
  expect(weighed!.label).toBe("Water\u00a01\u00a0kg");
});

it("offers a set as one choice with the supplement beside the dish that costs extra", async () => {
  const rows = await draw(dishRows(bill)[0]!);
  expect(rows.map((row) => row.quantity)).toEqual(["", "", ""]);
  expect(rows.map((row) => [row.label, row.amount])).toEqual([
    ["Lunch", "€12.00"],
    ["Soup", ""],
    ["Steak", "+€3.00"],
  ]);
  const inputs = rows.flatMap((row) => [...row.shadowRoot!.querySelectorAll("input")]);
  expect(inputs).toHaveLength(1);
  inputs[0]!.click();
  expect(count).toBe(1);
});

it("summarises repeated dishes and weights but counts a set only once", () => {
  const drink = { ...water, mine: true };
  const fish = { ...drink, lineId: "fish", name: "Fish", quantity: 0.35, unit: "kg" };
  const rows = dishRows({
    ...bill,
    courses: [
      { dishes: [soup, drink, fish, meat, { ...drink, lineId: "second", quantity: 2 }, water] },
    ],
  });
  expect(myDishNames(rows, "es")).toBe("Lunch, Water\u00a0×\u00a03, Fish\u00a00,35\u00a0kg");
});

it.each([
  [0.35, "350\u00a0g"],
  [1.25, "1,25\u00a0kg"],
])("reads %d kg of a weighed dish as Our order does", async (quantity, amount) => {
  const fish = { ...water, mine: true, quantity, unit: "kg", hardwareUnit: "kg" as const };
  const rows = dishRows({ ...bill, courses: [{ dishes: [fish] }] });
  const [row] = await draw(rows[0]!, 0, { locale: "es" });
  expect(row!.label).toBe("Water\u00a0" + amount);
  expect(myDishNames(rows, "es")).toBe("Water\u00a0" + amount);
});
