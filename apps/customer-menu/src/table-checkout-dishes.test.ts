import { render } from "lit";
import { guestMenuWords } from "@waitron/shared";
import { expect, it } from "vitest";
import { chosenDishes, dishRows, myDishNames, guestDishRow } from "./table-checkout-dishes.js";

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
const water = {
  ...soup,
  lineId: "water",
  name: "Water",
  price: "35.00",
  setMenu: null,
  mine: false,
};
const bill = {
  discount: "10.00",
  total: "40.00",
  owed: "10.00",
  setMenus: [{ id: "lunch", name: "Lunch", price: "12.00" }],
  courses: [{ dishes: [soup, water] }, { dishes: [meat] }],
};

it("counts a set across courses once and keeps its discounted price even above the balance", () => {
  const lines = [
    { lineId: "soup", quantity: 1 },
    { lineId: "meat", quantity: 1 },
  ];
  expect(chosenDishes(bill)).toEqual({ what: { kind: "dishes", lines }, toBill: "12.00" });
  expect(chosenDishes(bill, new Map([["lunch", 1]]))).toEqual(chosenDishes(bill));
  expect(
    chosenDishes(
      bill,
      new Map([
        ["water", 1],
        ["lunch", 1],
      ]),
    ),
  ).toEqual({
    what: { kind: "everything" },
    toBill: "10.00",
  });
});

it("drops taken lines on refresh and keeps measured dishes whole", () => {
  const byWeight = { ...water, lineId: "fish", unit: "kg", quantity: 0.45, price: "10.00" };
  const changed = {
    ...bill,
    courses: [{ dishes: [byWeight, water, { ...meat, money: "being_paid" as const }] }],
    total: "45.00",
    discount: "0.00",
    owed: "45.00",
  };
  expect(chosenDishes(changed)).toBeNull();
  expect(
    chosenDishes(
      changed,
      new Map([
        ["lunch", 1],
        ["fish", 1],
      ]),
    ),
  ).toEqual({
    what: { kind: "dishes", lines: [{ lineId: "fish", quantity: 0.45 }] },
    toBill: "10.00",
  });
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

it("starts with one of six drinks ordered elsewhere and hides uncertain portion prices", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  try {
    let count = 0;
    const draw = (discount: string) => {
      render(
        guestDishRow(
          { kind: "line", group: { ...water, quantity: 6, price: "18.00" } },
          count,
          guestMenuWords("en", "en"),
          (value) => {
            count = value;
          },
          discount,
        ),
        host,
      );
      return host.querySelector("wt-dish-pick-row")!;
    };
    const row = draw("0.00");
    await row.updateComplete;
    row.shadowRoot!.querySelector("input")!.click();
    expect(count).toBe(1);
    expect(draw("0.00").portionAmount).toBe("€3.00");
    expect(draw("1.00").portionAmount).toBe("");
  } finally {
    host.remove();
  }
});

it("reduces a guest pick by one portion without clearing it and locks a pending dish", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  try {
    let count = 0;
    const draw = (money: "owed" | "being_paid") => {
      render(
        guestDishRow(
          { kind: "line", group: { ...water, mine: true, money, quantity: 2 } },
          count,
          guestMenuWords("en", "en"),
          (value) => {
            count = value;
            draw(money);
          },
        ),
        host,
      );
      return host.querySelector("wt-dish-pick-row")!;
    };
    const row = draw("owed");
    await row.updateComplete;
    row.shadowRoot!.querySelector("input")!.click();
    expect(count).toBe(2);
    expect(row.label).toBe("Water\u00a0×\u00a02");
    const step = row.querySelector("wt-stepper")!;
    await step.updateComplete;
    step.shadowRoot!.querySelector<HTMLButtonElement>('[data-step="-1"]')!.click();
    expect(count).toBe(1);
    expect(row.indeterminate).toBe(true);
    expect(row.portionAmount).toBe("€17.50");
    draw("being_paid");
    await row.updateComplete;
    expect(row.shadowRoot!.querySelector("input")!.disabled).toBe(true);
    expect(row.checked).toBe(false);
    expect(row.querySelector("wt-stepper")).toBeNull();
    render(
      guestDishRow(
        { kind: "line", group: { ...water, unit: "kg", quantity: 1 } },
        0,
        guestMenuWords("es", "en"),
        () => {},
      ),
      host,
    );
    expect(host.querySelector("wt-dish-pick-row")!.label).toBe("Water\u00a01\u00a0kg");
  } finally {
    host.remove();
  }
});

it("offers a set as one choice with the supplement beside the dish that costs extra", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  try {
    let count = 0;
    render(
      guestDishRow(dishRows(bill)[0]!, 0, guestMenuWords("en", "en"), (value) => {
        count = value;
      }),
      host,
    );
    const rows = [...host.querySelectorAll("wt-dish-pick-row")];
    await Promise.all(rows.map((row) => row.updateComplete));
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
  } finally {
    host.remove();
  }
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
])("reads %d kg of a weighed dish as Our order does", (quantity, amount) => {
  const kg = { unit: "kg", hardwareUnit: "kg" as const };
  const rows = dishRows({
    ...bill,
    courses: [{ dishes: [{ ...water, mine: true, quantity, ...kg }] }],
  });
  const host = document.createElement("div");
  render(
    guestDishRow(rows[0]!, 0, guestMenuWords("es", "en"), () => {}),
    host,
  );
  expect(host.querySelector("wt-dish-pick-row")!.label).toBe("Water\u00a0" + amount);
  expect(myDishNames(rows, "es")).toBe("Water\u00a0" + amount);
});
