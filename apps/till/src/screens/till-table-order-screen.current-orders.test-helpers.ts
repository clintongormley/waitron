/** Current orders fixtures shared by the table screen's Current orders suites. */
import { grossOf } from "@waitron/shared";
import type {
  CurrentOrderGroup,
  CurrentOrderRow,
  CurrentOrders,
  OrderGroup,
} from "../api/kitchen-api.js";
import { rowRequestedAt, withCurrentKitchenStamps } from "../../test/kitchen-stamps.js";

export const fired = "2026-09-28T19:50:00.000Z";
/** 20:15, when group 3's reminder falls due. */
export const now = Date.parse("2026-09-28T20:15:00.000Z");

/** A row fixture's overrides; a kitchen may leave out its request fields, which follow its stamps. */
export type RowOverrides = Partial<RowFixture> & Partial<Pick<CurrentOrderRow, "requestedAt">>;
type RowFixture = Omit<CurrentOrderRow, "kitchen" | "requestedAt"> & {
  kitchen: Parameters<typeof withCurrentKitchenStamps>[0] | null;
};

/** A dish row whose request time is {@link rowRequestedAt} unless the fixture states one. */
export function row(lineId: string, name: string, quantity: string, over: RowOverrides = {}) {
  const { requestedAt, ...rest } = over;
  const shaped: RowFixture = {
    billStatus: "open",
    netAmount: grossOf("2.00", quantity),
    readyAt: null,
    firedAt: fired,
    lineId,
    workingOrderId: "wo-4",
    lineNo: 1,
    courseId: null,
    name,
    quantity,
    unitPrecision: 0,
    servedQuantity: "0.000",
    servedAt: null,
    released: true,
    kitchen: { stationId: null, movable: false, state: "queued", firedAt: fired },
    note: null,
    extras: [],
    ...rest,
  };
  const kitchen = shaped.kitchen === null ? null : withCurrentKitchenStamps(shaped.kitchen);
  return {
    ...shaped,
    kitchen,
    requestedAt:
      requestedAt === undefined
        ? rowRequestedAt({ firedAt: shaped.firedAt, kitchen })
        : requestedAt,
  } satisfies CurrentOrderRow;
}

export const croquettes = row("l-croq", "Croquetas", "4.000", { servedQuantity: "2.000" });
export const salad = row("l-salad", "Salad", "1.000", {
  servedQuantity: "1.000",
  servedAt: "2026-09-28T20:05:00.000Z",
});
export const beer = row("l-beer", "Beer", "1.000", {
  kitchen: { stationId: null, movable: false, state: "ready", firedAt: fired },
});
export const spicyPotatoes = row("l-bravas", "Bravas", "1.000", {
  kitchen: {
    stationId: null,
    movable: false,
    state: "ready",
    firedAt: fired,
  },
});
export const steak = row("l-steak", "Steak", "1.000", { kitchen: null });
export const fish = row("l-fish", "Fish", "1.000", {
  kitchen: { stationId: null, movable: false, state: "preparing", firedAt: fired },
});
export const octopus = row("l-pulpo", "Pulpo", "1.000", { workingOrderId: "wo-check" });
export const flan = row("l-flan", "Flan", "2.000", {
  released: false,
  kitchen: { stationId: null, movable: false, state: "queued", firedAt: null },
  netAmount: "6.00",
  extras: [
    {
      lineId: "l-cream",
      name: "Cream",
      quantity: "2.000",
      perDish: 1,
      netAmount: "2.00",
      unitPriceGross: "1.00",
      priceQuantity: "1.000",
    },
  ],
});
export const cake = row("l-tarta", "Tarta", "1.000", {
  released: false,
  kitchen: { stationId: null, movable: false, state: "queued", firedAt: null },
});
export const coffee = row("l-coffee", "Coffee", "1.000", { kitchen: null });

/** When group 3 was sent to hold. */
export const heldAt = "2026-09-28T20:02:00.000Z";
/** When group 4 was sent to hold. */
export const laterHeldAt = "2026-09-28T20:07:00.000Z";

export function currentGroup(
  id: string,
  position: number,
  state: "held" | "fired",
  rows: CurrentOrderRow[],
  sent: Partial<Pick<CurrentOrderGroup, "sentAt" | "sentBy">> = {},
): CurrentOrderGroup {
  return {
    id,
    position,
    displayNumber: position,
    numberPartyId: "v1",
    state,
    firedAt: state === "fired" ? fired : null,
    remindAt: null,
    sentAt: state === "fired" ? fired : heldAt,
    sentBy: state === "fired" ? "Luis" : "Ana",
    ...sent,
    rows,
  };
}

export function orderGroup(id: string, position: number, state: "held" | "fired"): OrderGroup {
  return {
    courseIds: [],
    id,
    position,
    displayNumber: position,
    numberPartyId: "v1",
    state,
    firedAt: state === "fired" ? fired : null,
    remindAt: null,
    lineIds: [],
    summary: `summary of ${id}`,
  };
}

export const groups = [
  orderGroup("g1", 1, "fired"),
  orderGroup("g2", 2, "fired"),
  orderGroup("g3", 3, "held"),
  orderGroup("g4", 4, "held"),
];

export function current(over: Partial<CurrentOrders> = {}): CurrentOrders {
  return {
    hasGroups: true,
    nextDisplayNumber: 5,
    retainedCourses: [],
    revision: 7,
    reminder: { groupId: "g3", dueAt: "2026-09-28T20:15:00.000Z" },
    groups: [
      currentGroup("g1", 1, "fired", [
        { ...croquettes, lineNo: 3 },
        { ...salad, lineNo: 4 },
        beer,
        { ...spicyPotatoes, lineNo: 2 },
      ]),
      currentGroup("g2", 2, "fired", [steak, fish, octopus], { sentBy: null }),
      currentGroup("g3", 3, "held", [flan]),
      currentGroup("g4", 4, "held", [cake], { sentAt: laterHeldAt, sentBy: null }),
    ],
    ungrouped: [coffee],
    ...over,
  };
}

/** Current orders with group 3 snoozed until `dueAt`, the time its reminder then reads. */
export function snoozed(dueAt: string | null = "2026-09-28T20:15:00.000Z"): CurrentOrders {
  const shown = current({ reminder: { groupId: "g3", dueAt } });
  return {
    ...shown,
    groups: shown.groups.map((group) =>
      group.id === "g3" ? { ...group, remindAt: "2026-09-28T20:15:00.000Z" } : group,
    ),
  };
}

/** `orders` with group 3 fired and its dishes not started, as `firedGroups` lists it: their
 * Change… asks whether the kitchen has started them. */
export function firedGroup3(orders: CurrentOrders): CurrentOrders {
  return {
    ...orders,
    groups: orders.groups.map((group) =>
      group.id !== "g3"
        ? group
        : {
            ...currentGroup("g3", 3, "fired", []),
            rows: group.rows.map(({ kitchen, ...each }) =>
              row(each.lineId, each.name, each.quantity, {
                ...each,
                released: true,
                firedAt: fired,
                requestedAt: fired,
                kitchen: kitchen && { ...kitchen, firedAt: fired, requestedAt: fired },
              }),
            ),
          },
    ),
  };
}

export const firedGroups = groups.map((group) =>
  group.id === "g3" ? orderGroup("g3", 3, "fired") : group,
);
