import { render } from "lit";
import { afterEach, expect, it } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import { timeLimitsCard } from "./time-limits-card.js";

const host = document.createElement("div");
afterEach(() => {
  render(null, host);
  host.remove();
});

async function show(lastChangeMinutes: number, disabled = false) {
  setLocale("en");
  document.body.append(host);
  const changes: unknown[] = [];
  render(
    timeLimitsCard(
      { lastBookingMinutes: 60, lastChangeMinutes, lateMinutes: 15 },
      disabled,
      (field, value) => changes.push([field, value]),
    ),
    host,
  );
  const card = host.querySelector("wt-disclosure");
  expect(card).toBeTruthy();
  await card!.updateComplete;
  return { card: card!, changes, inputs: [...host.querySelectorAll("wt-number-stepper")] };
}

it("summarises both advance deadlines and the time held after arrival", async () => {
  const { card, inputs, changes } = await show(120);
  expect(card.open).toBe(false);
  expect(card.summaryFields).toEqual([
    { label: "Last moment to book", value: "60\u00a0min\u00a0before" },
    { label: "Last moment to change", value: "2\u00a0h\u00a0before" },
    { label: "Hold a late table for", value: "15\u00a0min" },
  ]);
  expect(inputs.map((i) => [i.value, i.min, i.max])).toEqual([
    ["60", 0, 10080],
    ["2", 0, 168],
    ["15", 5, 120],
  ]);
  for (const [index, value] of ["0", "3", ""].entries()) {
    inputs[index]!.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  }
  expect(changes).toEqual([
    ["lastBookingMinutes", "0"],
    ["lastChangeMinutes", "180"],
    ["lateMinutes", ""],
  ]);
});

it("retains a partial hour in minutes and locks all fields for a reader", async () => {
  const { card, inputs } = await show(90, true);
  expect(card.summaryFields[1]?.value).toBe("90\u00a0min\u00a0before");
  expect(inputs[1]?.value).toBe("90");
  expect(inputs.map((i) => i.disabled)).toEqual([true, true, true]);
});

it("keeps the original units and a cleared field while the person types", async () => {
  const { inputs, card } = await show(90);
  card.open = true;
  await card.updateComplete;
  const edits: Record<string, string> = {};
  function draw() {
    render(
      timeLimitsCard(
        { lastBookingMinutes: 60, lastChangeMinutes: 90, lateMinutes: 15 },
        false,
        (field, value) => {
          edits[field] = value;
          draw();
        },
        edits,
      ),
      host,
    );
  }
  draw();
  const input = inputs[1]!.shadowRoot!.querySelector("input")!;
  for (const value of ["", "10081", "60", "605"]) {
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await inputs[1]!.updateComplete;
    expect(card.hasError).toBe(!value || value === "10081");
    if (value === "10081") expect(inputs[1]!.error).toContain("0 to 10080");
    expect(inputs[1]!.value).toBe(value);
    expect(inputs[1]!.unit).toBe("min before");
    expect(edits.lastChangeMinutes).toBe(value);
    expect(card.summaryFields[1]?.value).toBe(value ? value + "\u00a0min\u00a0before" : "");
  }
});
