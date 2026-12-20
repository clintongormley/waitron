import { describe, expect, it, vi } from "vitest";
import type { TillProduct } from "../api/menu-api.js";
import type { EndedPeriod } from "../state/late-send.js";
import type { OrderLine } from "../state/working-order.js";
import {
  askedPrompt,
  closedZonePrompt,
  lateSendPrompt,
  showMarkedLateSend,
  withRest,
  type LateSendPrompt,
} from "./late-send-prompts.js";

function line(name: string, menuItemId: string, endedPeriod?: EndedPeriod): OrderLine {
  const product = { id: name, name, menuItemId } as unknown as TillProduct;
  return { product, quantity: "1", ...(endedPeriod === undefined ? {} : { endedPeriod }) };
}

const lunch = { menuId: "m-lunch", periodName: "Lunch" };
const timeZone = "Europe/Madrid";
const kitchen = {
  ...lunch,
  station: "Kitchen",
  stationId: "st-kitchen",
  stopped: { at: 1_000, timeZone },
};
const bar = { ...lunch, station: "Bar", stationId: "st-bar", stopped: { at: 2_000, timeZone } };
const steak = line("Steak", "mi-steak", kitchen);
const flan = line("Flan", "mi-flan", bar);
const toast = line("Toast", "mi-toast", { menuId: "m-breakfast", periodName: "Breakfast" });
const coffee = line("Coffee", "mi-coffee");

const shown = (prompt: LateSendPrompt | undefined) =>
  prompt?.stations?.map(({ stationId, name, stopped, dishes }) => ({
    stationId,
    name,
    stopped,
    dishes: dishes.map((dish) => dish.name),
  }));

function marked(lines: readonly OrderLine[], carried?: Parameters<typeof showMarkedLateSend>[2]) {
  let prompt: LateSendPrompt | undefined;
  const retry = vi.fn(async () => undefined);
  const asked = showMarkedLateSend(
    (open) => (prompt = open),
    lines,
    carried,
    "send",
    retry,
    vi.fn(),
    true,
  );
  return { asked, prompt, retry };
}

describe("showMarkedLateSend", () => {
  it("groups identical portions but counts a weighed dish once and keeps extras apart", () => {
    const topped = {
      ...flan,
      extras: [
        { name: "Cream", quantity: 1, productId: "cream", listId: "toppings", price: "1.00" },
      ],
    } as OrderLine;
    const weighed = {
      ...steak,
      quantity: "250",
      product: { ...steak.product, pricingUnit: "weight" },
    } as OrderLine;
    const { prompt } = marked([flan, topped, flan, weighed]);
    expect(prompt!.count).toBe(4);
    expect(prompt!.dishes).toMatchObject([
      { name: "Flan", quantity: "2" },
      { name: "Flan", quantity: "1", extras: ["Cream"] },
      { name: "Steak", quantity: "250" },
    ]);
  });

  it("groups the marked dishes by the station each asks, and a dish the read does not answer by its period", async () => {
    const { prompt, retry } = marked([steak, coffee, flan, toast]);
    expect(shown(prompt)).toEqual([
      { stationId: "st-kitchen", name: "Kitchen", stopped: kitchen.stopped, dishes: ["Steak"] },
      { stationId: "st-bar", name: "Bar", stopped: bar.stopped, dishes: ["Flan"] },
      { stationId: null, name: "Breakfast", stopped: null, dishes: ["Toast"] },
    ]);
    expect(prompt!.dishes.map((dish) => dish.name)).toEqual(["Steak", "Flan", "Toast"]);
    await prompt!.agree();
    expect(retry).toHaveBeenCalledWith({
      menuIds: ["m-lunch", "m-breakfast"],
      stationIds: ["st-kitchen", "st-bar"],
    });
  });

  it("gives a station the stop of its dishes that stopped by its own last orders, and none when no dish did", () => {
    const tart = line("Tart", "mi-tart", { ...lunch, station: "Bar", stationId: "st-bar" });
    expect(shown(marked([tart, flan]).prompt)).toEqual([
      { stationId: "st-bar", name: "Bar", stopped: bar.stopped, dishes: ["Tart", "Flan"] },
    ]);
    expect(shown(marked([tart]).prompt)).toEqual([
      { stationId: "st-bar", name: "Bar", stopped: null, dishes: ["Tart"] },
    ]);
  });

  it("keeps the periods alone when the read answers none of the marked dishes", async () => {
    const { prompt, retry } = marked([toast, coffee]);
    expect(prompt!.stations).toBeUndefined();
    expect(prompt!.periodNames).toEqual(["Breakfast"]);
    await prompt!.agree();
    expect(retry).toHaveBeenCalledWith({ menuIds: ["m-breakfast"] });
  });

  it("asks again when the confirmation carried covers the menu but not the station", () => {
    expect(marked([steak], { menuIds: ["m-lunch"], stationIds: ["st-bar"] }).asked).toBe(true);
    expect(marked([steak], { menuIds: ["m-lunch"], stationIds: ["st-kitchen"] }).asked).toBe(false);
  });
});

describe("askedPrompt", () => {
  const periods = [lunch] as const;
  const stations = [
    {
      stationId: "st-bar",
      name: "Bar",
      stoppedAt: "2026-12-06T16:30:00.000Z",
      menuItemIds: ["mi-flan"],
    },
    { stationId: null, name: "Lunch", stoppedAt: null, menuItemIds: ["mi-steak"] },
  ];

  it("lists each refused dish under the station the refusal names, and agrees for the named stations", async () => {
    const retry = vi.fn();
    const prompt = askedPrompt(
      { listed: [steak, flan], periods, stations, timeZone },
      "send",
      retry,
      vi.fn(),
    );
    expect(shown(prompt)).toEqual([
      {
        stationId: "st-bar",
        name: "Bar",
        stopped: { at: Date.parse(stations[0]!.stoppedAt!), timeZone },
        dishes: ["Flan"],
      },
      { stationId: null, name: "Lunch", stopped: null, dishes: ["Steak"] },
    ]);
    await prompt.agree();
    expect(retry).toHaveBeenCalledWith({ menuIds: ["m-lunch"], stationIds: ["st-bar"] });
  });

  it("lists each stored line under the station that asks it when two lines of one dish ask different stations", () => {
    const stored = (id: string) => ({ ...line("Salad", "mi-salad"), workingOrderLineId: id });
    const [first, second] = [stored("wol-1"), stored("wol-2")];
    const station = (stationId: string, name: string, lineId: string) => ({
      stationId,
      name,
      stoppedAt: null,
      menuItemIds: ["mi-salad"],
      workingOrderLineIds: [lineId],
    });
    const prompt = askedPrompt(
      {
        listed: [first, second],
        periods,
        stations: [
          station("st-kitchen", "Kitchen", "wol-1"),
          station("st-bar", "Bar", "wol-2"),
          { stationId: "st-grill", name: "Grill", stoppedAt: null, menuItemIds: ["mi-salad"] },
        ],
        timeZone,
      },
      "stored",
      vi.fn(),
      vi.fn(),
    );
    expect(prompt.stations?.map(({ name, dishes }) => ({ name, dishes: dishes.length }))).toEqual([
      { name: "Kitchen", dishes: 1 },
      { name: "Bar", dishes: 1 },
      { name: "Grill", dishes: 0 },
    ]);
  });

  it("lists a dish by its offer when the basket does not hold the stored line the station names", () => {
    const prompt = askedPrompt(
      {
        listed: [steak],
        periods,
        stations: [
          {
            stationId: "st-kitchen",
            name: "Kitchen",
            stoppedAt: null,
            menuItemIds: ["mi-steak"],
            workingOrderLineIds: ["wol-unknown"],
          },
        ],
        timeZone,
      },
      "stored",
      vi.fn(),
      vi.fn(),
    );
    expect(shown(prompt)).toEqual([
      { stationId: "st-kitchen", name: "Kitchen", stopped: null, dishes: ["Steak"] },
    ]);
  });

  it("keeps the periods' window for a refusal naming no station", async () => {
    const retry = vi.fn();
    const prompt = askedPrompt({ listed: [steak], periods, timeZone }, "send", retry, vi.fn());
    expect(prompt.stations).toBeUndefined();
    await prompt.agree();
    expect(retry).toHaveBeenCalledWith({ menuIds: ["m-lunch"] });
  });
});

describe("closedZonePrompt", () => {
  const zone = { zoneId: "z-terrace", closedZoneName: "Terrace", closesAt: "22:00" };
  const lateSend = { menus: [lunch] as const, menuItemIds: ["mi-steak"], timeZone };
  const kitchenStation = {
    stationId: "st-kitchen",
    name: "Kitchen",
    stoppedAt: "2026-12-06T13:45:00.000Z",
    menuItemIds: ["mi-steak"],
  };

  it("lists the late dish under the station the combined refusal names, and agrees for it with the zone", async () => {
    const retry = vi.fn();
    const prompt = closedZonePrompt(
      { ...zone, lateSend: { ...lateSend, stations: [kitchenStation] } },
      [steak, coffee],
      "send",
      retry,
    );
    expect(prompt.closedZone?.zoneId).toBe("z-terrace");
    expect(shown(prompt)).toEqual([
      {
        stationId: "st-kitchen",
        name: "Kitchen",
        stopped: { at: Date.parse(kitchenStation.stoppedAt), timeZone },
        dishes: ["Steak"],
      },
    ]);
    await prompt.agree();
    expect(retry).toHaveBeenCalledWith({ menuIds: ["m-lunch"], stationIds: ["st-kitchen"] });
  });

  it("agrees for the menus alone when the combined refusal names no station, and for nothing with no late dish", async () => {
    const retry = vi.fn();
    const prompt = closedZonePrompt({ ...zone, lateSend }, [steak], "send", retry);
    expect(prompt.stations).toBeUndefined();
    await prompt.agree();
    await closedZonePrompt(zone, [steak], "send", retry).agree();
    expect(retry.mock.calls).toEqual([[{ menuIds: ["m-lunch"] }], [undefined]]);
  });
});

describe("withRest", () => {
  it("offers Send the rest only when another line is left to send", () => {
    const prompt = askedPrompt(
      { listed: [steak], periods: [lunch], timeZone },
      "send",
      vi.fn(),
      vi.fn(),
    );
    const rest = vi.fn();
    expect(withRest(prompt, [coffee], rest).rest).toBe(rest);
    expect(withRest(prompt, [], rest).rest).toBeUndefined();
  });
});

it("puts a repeated extra's count after its name and leaves a single extra bare", () => {
  const dish = {
    ...steak,
    extras: [
      { listId: "toppings", productId: "cheese", name: "Cheese", quantity: 2, price: "1.00" },
      { listId: "toppings", productId: "bacon", name: "Bacon", quantity: 1, price: "1.00" },
    ],
  };
  const prompt = lateSendPrompt([dish], [lunch], "extras", vi.fn(), vi.fn());
  expect(prompt.dishes[0]?.extras).toEqual(["Cheese\u00a0×\u00a02", "Bacon"]);
});
