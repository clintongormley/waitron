import { supplementAmount, underSetMenus } from "@waitron/ui/src/bill-money/set-menu-rows.js";
import { portionRow } from "@waitron/ui/src/bill-money/portion-row.js";
import { formatDecimalInput } from "@waitron/ui-core/decimal-input";
import {
  type guestMenuWords,
  decimal,
  addDecimal,
  formatNameWithQuantity,
  formatMoney,
  centsToDecimal,
  stringToCents,
} from "@waitron/shared";
import type { GuestTable } from "./guest-table.js";

type Bill = NonNullable<GuestTable["bill"]>;
type Dish = Bill["courses"][number]["dishes"][number];

type Courses = { dishes: Dish[] }[];

export function dishRows(bill: Pick<Bill, "setMenus"> & { courses: Courses }) {
  const menus = new Map(bill.setMenus.map((menu) => [menu.id, menu]));
  return underSetMenus(
    bill.courses.flatMap((course) => course.dishes).filter((dish) => dish.money !== "paid"),
    (dish) => (dish.setMenu === null ? undefined : menus.get(dish.setMenu)),
    (menu) => menu.id,
  );
}

export function myDishes(courses: Courses) {
  const picks = new Map<string, number>();
  const dishes = courses.flatMap((course) => course.dishes);
  for (const dish of dishes) {
    if (dish.mine && dish.money === "owed")
      picks.set(dish.setMenu ?? dish.lineId, dish.setMenu || dish.unit ? 1 : dish.quantity);
  }
  for (const dish of dishes) {
    if (dish.setMenu && !dish.mine) picks.delete(dish.setMenu);
  }
  return picks;
}

function portionCents(dish: Dish, count: number) {
  const price = stringToCents(dish.price);
  return count === dish.quantity ? price : Math.round((price * count) / dish.quantity);
}

export function chosenDishes(
  bill: Pick<Bill, "setMenus" | "total" | "discount" | "owed"> & { courses: Courses },
  picks: ReadonlyMap<string, number> = myDishes(bill.courses),
) {
  const lines: { lineId: string; quantity: number }[] = [];
  const sets = new Set<string>();
  let cents = 0;
  let all = true;
  for (const { dishes } of bill.courses) {
    for (const dish of dishes) {
      if (dish.money !== "owed") continue;
      const { lineId, setMenu, quantity } = dish;
      const picked = picks.get(setMenu ?? lineId);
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
  row: ReturnType<typeof dishRows>[number],
  count: number,
  { text, language }: ReturnType<typeof guestMenuWords>,
  setCount: (count: number) => void,
  discount = "0.00",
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
      label: formatNameWithQuantity(
        formatDecimalInput(String(dish.quantity), language),
        dish.name,
        dish.unit,
      ),
      amount: inMenu ? supplementAmount(dish.price, language) : formatMoney(dish.price, language),
      details: [
        ...dish.choices,
        ...(inMenu ? [] : busy ? [text.beingPaid!] : dish.mine ? [text.youOrderedThis!] : []),
      ],
      units,
      remaining,
      busy,
      wholeFirst: dish.mine,
      portionAmount:
        !inMenu && remaining > 1 && units > 0 && discount === "0.00"
          ? formatMoney(centsToDecimal(portionCents(dish, units)), language)
          : "",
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
        price: row.menu.price,
        choices: [],
        mine: row.dishes.every((dish) => dish.mine),
      },
      false,
    ),
    ...row.dishes.map((dish) => draw(dish, true)),
  ];
}

export function myDishNames(rows: ReturnType<typeof dishRows>, language: string) {
  const groups = new Map<
    string,
    { name: string; unit?: string; quantity: ReturnType<typeof decimal> }
  >();
  for (const row of rows) {
    const dishes = row.kind === "line" ? [row.group] : row.dishes;
    if (!dishes.every((d) => d.mine && d.money === "owed")) continue;
    const { name, unit, quantity } =
      row.kind === "line" ? row.group : { name: row.menu.name, unit: undefined, quantity: 1 };
    const key = JSON.stringify([name, unit]);
    const previous = groups.get(key);
    groups.set(key, {
      name,
      unit,
      quantity: addDecimal(previous?.quantity ?? decimal("0"), decimal(String(quantity))),
    });
  }
  return [...groups.values()]
    .map(({ name, unit, quantity }) =>
      formatNameWithQuantity(formatDecimalInput(quantity, language), name, unit),
    )
    .join(", ");
}
