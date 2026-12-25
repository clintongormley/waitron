import { supplementAmount, underSetMenus } from "@waitron/ui/src/bill-money/set-menu-rows.js";
import { portionRow } from "@waitron/ui/src/bill-money/portion-row.js";
import { dishText } from "./customer-menu-dish.js";
import {
  type guestMenuWords,
  decimal,
  addDecimal,
  formatMoney,
  centsToDecimal,
  stringToCents,
} from "@waitron/shared";
import type { GuestTable } from "./guest-table.js";

type Bill = NonNullable<GuestTable["bill"]>;
type Dish = Bill["courses"][number]["dishes"][number];

type PayBill = Pick<Bill, "setMenus" | "total" | "discount" | "owed"> & {
  courses: { dishes: Dish[] }[];
};
type Row = ReturnType<typeof dishRows>[number];

export const dishRowId = (row: Row) => (row.kind === "line" ? row.group.lineId : row.menu.id);
const dishesOf = (row: Row) => (row.kind === "line" ? [row.group] : row.dishes);
const allMine = (row: Row) => dishesOf(row).every((dish) => dish.mine && dish.money === "owed");
const pickKey = (dish: Dish) => dish.setMenu ?? dish.lineId;
const portionsOf = (dish: Dish) => (dish.setMenu || dish.unit ? 1 : dish.quantity);

export const hasDiscount = (bill: PayBill) =>
  bill.courses.some(({ dishes }) =>
    dishes.some((dish) => dish.money === "owed" && dish.discounted),
  );

export function dishRows(bill: PayBill) {
  const menus = new Map(bill.setMenus.map((menu) => [menu.id, menu]));
  return underSetMenus(
    bill.courses.flatMap((course) => course.dishes).filter((dish) => dish.money !== "paid"),
    (dish) => (dish.setMenu === null ? undefined : menus.get(dish.setMenu)),
    (menu) => menu.id,
  );
}

export const myDishes = (bill: PayBill) =>
  new Map(
    dishRows(bill)
      .filter(allMine)
      .map((row) => dishesOf(row)[0]!)
      .map((dish) => [pickKey(dish), portionsOf(dish)]),
  );

/** The picks the bill can still take, each cut to the portions it still owes. */
export function keepPicks(bill: PayBill, picks: ReadonlyMap<string, number>) {
  const kept = new Map<string, number>();
  for (const dish of bill.courses.flatMap((course) => course.dishes)) {
    const count = picks.get(pickKey(dish));
    if (count && dish.money === "owed") kept.set(pickKey(dish), Math.min(count, portionsOf(dish)));
  }
  return kept;
}

function portionCents(dish: Dish, count: number) {
  const price = stringToCents(dish.price);
  return count === dish.quantity ? price : Math.round((price * count) / dish.quantity);
}

export function chosenDishes(bill: PayBill, picks: ReadonlyMap<string, number> = myDishes(bill)) {
  const lines: { lineId: string; quantity: number }[] = [];
  const sets = new Set<string>();
  let cents = 0;
  let all = true;
  for (const { dishes } of bill.courses) {
    for (const dish of dishes) {
      if (dish.money !== "owed") continue;
      const { lineId, setMenu, quantity } = dish;
      const picked = picks.get(pickKey(dish));
      const count = !picked ? 0 : setMenu || dish.unit ? quantity : Math.min(quantity, picked);
      if (count < quantity) all = false;
      if (!count) continue;
      lines.push({ lineId, quantity: count });
      if (setMenu) sets.add(setMenu);
      cents += portionCents(dish, count);
    }
  }
  if (!lines.length) return null;
  if (all) return { what: { kind: "everything" as const }, toBill: bill.owed! };
  for (const menu of bill.setMenus) if (sets.has(menu.id)) cents += stringToCents(menu.price);
  const discount = BigInt(stringToCents(bill.discount));
  const gross = BigInt(stringToCents(bill.total)) + discount;
  const share = (discount * BigInt(cents)) / gross;
  return {
    what: { kind: "dishes" as const, lines },
    toBill: centsToDecimal(cents - Number(share)),
  };
}

export function guestDishRow(
  row: Row,
  count: number,
  { text, language }: ReturnType<typeof guestMenuWords>,
  setCount: (count: number) => void,
) {
  function draw(dish: Dish, inMenu: boolean) {
    const busy = dish.money !== "owed";
    const remaining = dish.unit ? 1 : dish.quantity;
    const units = busy ? 0 : Math.min(count, remaining);
    return portionRow({
      inMenu,
      displayOnly: inMenu,
      menuHeading: !inMenu && row.kind === "menu",
      name: dish.name,
      label: dishText(dish, language),
      amount: inMenu ? supplementAmount(dish.price, language) : formatMoney(dish.price, language),
      details: [
        ...dish.choices,
        ...(inMenu ? [] : busy ? [text.beingPaid!] : dish.mine ? [text.youOrderedThis!] : []),
      ],
      units,
      remaining,
      busy,
      wholeFirst: dish.mine,
      portionAmount: dish.discounted
        ? ""
        : formatMoney(centsToDecimal(portionCents(dish, units)), language),
      portionLabel: text.payingFor!,
      formatCount: (value, max) =>
        text.portionCount!.replace("{count}", String(value)).replace("{total}", String(max)),
      decreaseLabel: (name) => text.decreaseDish!.replace("{dish}", name),
      increaseLabel: (name) => text.increaseDish!.replace("{dish}", name),
      setCount,
    });
  }
  if (row.kind === "line") return draw(row.group, false);
  return [
    draw(
      {
        ...row.dishes[0]!,
        name: row.menu.name,
        quantity: 1,
        unit: undefined,
        hardwareUnit: undefined,
        price: row.menu.price,
        choices: [],
        mine: row.dishes.every((dish) => dish.mine),
      },
      false,
    ),
    ...row.dishes.map((dish) => draw(dish, true)),
  ];
}

export function myDishNames(rows: Row[], language: string) {
  const totals = new Map<string, Parameters<typeof dishText>[0]>();
  for (const row of rows.filter(allMine)) {
    const dish = row.kind === "line" ? row.group : { name: row.menu.name, quantity: 1 };
    const key = JSON.stringify([dish.name, "unit" in dish && dish.unit]);
    const before = decimal(String(totals.get(key)?.quantity ?? 0));
    totals.set(key, { ...dish, quantity: addDecimal(before, decimal(String(dish.quantity))) });
  }
  return [...totals.values()].map((dish) => dishText(dish, language)).join(", ");
}
