import { describe, expect, it, vi } from "vitest";
import type { TillProduct } from "../api/menu-api.js";
import type { EndedPeriod } from "../state/late-send.js";
import type { OrderLine } from "../state/working-order.js";
import {
  askedPrompt,
  showMarkedLateSend,
  withRest,
  type LateSendPrompt,
} from "./late-send-prompts.js";

function line(name: string, menuItemId: string, endedPeriod?: EndedPeriod): OrderLine {
  const product = { id: name, name, menuItemId } as unknown as TillProduct;
  return { product, quantity: "1", ...(endedPeriod === undefined ? {} : { endedPeriod }) };
}

const lunch = { menuId: "m-lunch", periodName: "Lunch" };
const kitchen = { ...lunch, station: "Kitchen", stationId: "st-kitchen", stoppedAt: 1_000 };
const bar = { ...lunch, station: "Bar", stationId: "st-bar", stoppedAt: 2_000 };
const steak = line("Steak", "mi-steak", kitchen);
const flan = line("Flan", "mi-flan", bar);
const toast = line("Toast", "mi-toast", { menuId: "m-breakfast", periodName: "Breakfast" });
const coffee = line("Coffee", "mi-coffee");

const shown = (prompt: LateSendPrompt | undefined) =>
  prompt?.stations?.map(({ stationId, name, stoppedAt, dishes }) => ({
    stationId,
    name,
    stoppedAt,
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
  );
  return { asked, prompt, retry };
}

describe("showMarkedLateSend", () => {
  it("groups the marked dishes by the station each asks, and a dish the read does not answer by its period", async () => {
    const { prompt, retry } = marked([steak, coffee, flan, toast]);
    expect(shown(prompt)).toEqual([
      { stationId: "st-kitchen", name: "Kitchen", stoppedAt: 1_000, dishes: ["Steak"] },
      { stationId: "st-bar", name: "Bar", stoppedAt: 2_000, dishes: ["Flan"] },
      { stationId: null, name: "Breakfast", stoppedAt: null, dishes: ["Toast"] },
    ]);
    expect(prompt!.dishes.map((dish) => dish.name)).toEqual(["Steak", "Flan", "Toast"]);
    await prompt!.agree();
    expect(retry).toHaveBeenCalledWith({
      menuIds: ["m-lunch", "m-breakfast"],
      stationIds: ["st-kitchen", "st-bar"],
    });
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
      { listed: [steak, flan], periods, stations },
      "send",
      retry,
      vi.fn(),
    );
    expect(shown(prompt)).toEqual([
      {
        stationId: "st-bar",
        name: "Bar",
        stoppedAt: Date.parse(stations[0]!.stoppedAt!),
        dishes: ["Flan"],
      },
      { stationId: null, name: "Lunch", stoppedAt: null, dishes: ["Steak"] },
    ]);
    await prompt.agree();
    expect(retry).toHaveBeenCalledWith({ menuIds: ["m-lunch"], stationIds: ["st-bar"] });
  });

  it("keeps the periods' window for a refusal naming no station", async () => {
    const retry = vi.fn();
    const prompt = askedPrompt({ listed: [steak], periods }, "send", retry, vi.fn());
    expect(prompt.stations).toBeUndefined();
    await prompt.agree();
    expect(retry).toHaveBeenCalledWith({ menuIds: ["m-lunch"] });
  });
});

describe("withRest", () => {
  it("offers Send the rest only when another line is left to send", () => {
    const prompt = askedPrompt({ listed: [steak], periods: [lunch] }, "send", vi.fn(), vi.fn());
    const rest = vi.fn();
    expect(withRest(prompt, [coffee], rest).rest).toBe(rest);
    expect(withRest(prompt, [], rest).rest).toBeUndefined();
  });
});
