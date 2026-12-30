import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, mount } from "@waitron/ui/src/test-helpers.js";
import "./painter.js";

afterEach(cleanup);

test("seven days fit in 332px, announce hours and pick a day by keyboard", async () => {
  const strip = (await mount(
    "<painter-day-strip></painter-day-strip>",
  )) as HTMLElementTagNameMap["painter-day-strip"];
  strip.style.width = "332px";
  strip.selected = "Monday";
  strip.days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map(
    (key, index) => ({
      key,
      label: key[0]!,
      name: index ? key + " Closed" : "Monday Lunch 11:00–17:00",
      blocks: index ? [] : [{ start: 360, end: 720, colour: "green" as const }],
    }),
  );
  const pick = vi.fn();
  strip.addEventListener("day-pick", pick);
  await strip.updateComplete;
  const buttons = [...(strip.shadowRoot?.querySelectorAll("wt-choice-tile") ?? [])].map((tile) =>
    tile.shadowRoot!.querySelector("button")!,
  );
  expect(buttons).toHaveLength(7);
  expect(strip.scrollWidth).toBe(332);
  expect(buttons[0]!.getAttribute("aria-label")).toBe("Monday Lunch 11:00–17:00");
  expect(buttons[0]!.getAttribute("aria-pressed")).toBe("true");
  const block = strip.shadowRoot!.querySelector("[data-colour=green]")!;
  const bar = block.parentElement!.getBoundingClientRect();
  expect(bar.height).toBe(40);
  expect(block.getBoundingClientRect().top - bar.top).toBe(10);
  expect(block.getBoundingClientRect().height).toBe(10);
  const tuesday = buttons[1]!;
  expect(tuesday.getAttribute("aria-label")).toBe("Tuesday Closed");
  expect(tuesday.getAttribute("aria-pressed")).toBe("false");
  tuesday.focus();
  await userEvent.keyboard("{Enter}");
  expect(pick.mock.calls[0]![0].detail).toBe("Tuesday");
  strip.style.width = "290px";
  expect(tuesday.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
  expect(strip.scrollWidth).toBeGreaterThan(strip.clientWidth);
  strip.selected = "Sunday";
  await strip.updateComplete;
  expect(buttons[6]!.getBoundingClientRect().right).toBeLessThanOrEqual(
    strip.getBoundingClientRect().right,
  );
  strip.scrollLeft = 0;
  strip.days = [...strip.days];
  await strip.updateComplete;
  expect(strip.scrollLeft).toBe(0);
});

test("simultaneous roles share the bar and a later single block fills it", async () => {
  const strip = (await mount(
    "<painter-day-strip></painter-day-strip>",
  )) as HTMLElementTagNameMap["painter-day-strip"];
  strip.days = [
    {
      key: "1",
      label: "M",
      name: "Monday",
      blocks: [
        { start: 180, end: 360, colour: "green", lane: 0, lanes: 2 },
        { start: 180, end: 360, colour: "blue", lane: 1, lanes: 2 },
        { start: 360, end: 720, colour: "green" },
      ],
    },
  ];
  await strip.updateComplete;
  const bar = strip.shadowRoot!.querySelector(".bar")!;
  const { left, width } = bar.getBoundingClientRect();
  expect(
    [...bar.children].map((block) => {
      const box = block.getBoundingClientRect();
      return [box.left - left, box.width];
    }),
  ).toEqual([
    [0, width / 2],
    [width / 2, width / 2],
    [0, width],
  ]);
});
