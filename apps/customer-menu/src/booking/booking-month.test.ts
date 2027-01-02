import { render } from "lit";
import { expect, it, onTestFinished, vi } from "vitest";
import { bookingDays } from "./booking-month.js";

function chooser() {
  const root = document.body.appendChild(document.createElement("section"));
  onTestFinished(() => root.remove());
  const choose = vi.fn();
  let selected = "2027-01-12";
  const draw = (month?: string) => {
    render(
      bookingDays({
        locale: "en-GB",
        today: "2027-01-09",
        furthest: "2027-02-28",
        selected,
        available: [
          "2027-01-09",
          "2027-01-10",
          "2027-01-12",
          "2027-01-13",
          "2027-01-14",
          "2027-01-15",
          "2027-01-16",
          "2027-01-17",
          "2027-02-01",
        ],
        words: { today: "Today", more: "More…", previous: "Previous month", next: "Next month" },
        month,
        show: draw,
        choose(day) {
          selected = day;
          choose(day);
          draw();
        },
      }),
      root,
    );
  };
  draw();
  const buttons = () => [...root.querySelectorAll<HTMLElement>("button,wt-choice-tile,wt-button")];
  const press = (label: string) =>
    buttons()
      .find((b) => (b.getAttribute("label") ?? b.textContent.trim()) === label)!
      .click();
  return { root, buttons, press, choose };
}

it("offers seven available days, skipping Monday, then returns from the month with the later choice visible", async () => {
  const { root, buttons, press, choose } = chooser();
  expect(buttons()[0]?.getAttribute("accessible-name")).toContain("Today");
  expect(buttons().map((b) => b.getAttribute("label") ?? b.textContent.trim())).toEqual([
    "Today",
    "Sun 10",
    "Tue 12",
    "Wed 13",
    "Thu 14",
    "Fri 15",
    "Sat 16",
    "More…",
  ]);
  expect(root.querySelector("[selected]")?.getAttribute("label")).toBe("Tue 12");
  press("More…");
  expect(root.querySelector(".booking-month strong")?.textContent).toContain("January 2027");
  await Promise.resolve();
  root.querySelector('[label="11"]')!.shadowRoot!.querySelector("button")!.click();
  expect(choose).not.toHaveBeenCalled();
  press("17");
  expect(choose).toHaveBeenCalledWith("2027-01-17");
  expect(buttons()).toHaveLength(8);
  expect(root.querySelector("[selected]")?.getAttribute("label")).toBe("Sun 17");
});

it("limits navigation to the available months and lets a guest return to today", () => {
  const { root, press, choose } = chooser();
  press("More…");
  const arrow = (label: string) =>
    root.querySelector<HTMLButtonElement>('[aria-label="' + label + ' month"]')!;
  expect(arrow("Previous").disabled).toBe(true);
  arrow("Next").click();
  expect(root.querySelector(".booking-month strong")?.textContent).toContain("February 2027");
  expect(arrow("Next").disabled).toBe(true);
  press("Today");
  expect(choose).toHaveBeenCalledWith("2027-01-09");
});
