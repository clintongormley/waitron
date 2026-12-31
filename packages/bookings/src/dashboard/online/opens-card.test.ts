import { render } from "lit";
import { expect, it } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import type { Opens } from "../../online/opens.js";
import { openingPreview, opensCard } from "./opens-card.js";

const clock = { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] };

it.each<[Opens, string]>([
  [{ kind: "daily", days: 60 }, "Today customers can book until Wed 10 Mar 2027."],
  [
    { kind: "weekly", weekday: 1, at: "10:00", weeks: 4 },
    "The week of Mon 1 Feb opens on Mon 11 Jan 2027 at 10:00.",
  ],
  [
    { kind: "monthly", day: 1, at: "10:00", months: 1 },
    "All of March opens on Mon 1 Feb 2027 at 10:00.",
  ],
])("previews %j before the venue changes business day", (opens, expected) => {
  setLocale("en");
  expect(
    openingPreview(opens, new Date("2027-01-10T01:00Z"), clock).replaceAll("\u00a0", " "),
  ).toBe(expected);
});

it("changes the booking window and drops the preview while a required field is empty", async () => {
  setLocale("en");
  const host = document.createElement("div");
  document.body.append(host);
  const show = (opens: Opens, edits = {}): void => {
    render(opensCard(opens, new Date("2027-01-10T01:00Z"), clock, false, show, edits), host);
  };
  const change = (name: string, value: string) =>
    host
      .querySelector(`[name="${name}"]`)!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  try {
    show({ kind: "daily", days: 60 });
    const card = host.querySelector("wt-disclosure")!;
    expect(card.summary).toBe("Every day: 60 days");
    const mode = host.querySelector("wt-segmented-control")!;
    await mode.updateComplete;
    mode.shadowRoot!.querySelectorAll("button")[1]!.click();
    expect(host.querySelector("wt-combobox")!.value).toBe("1");
    expect(host.textContent?.replaceAll("\u00a0", " ")).toContain("The week of Mon 1 Feb");
    change("weekday", "0");
    change("at", "11:30");
    expect(card.summary).toBe("Every week: 4 weeks, on Sun at 11:30");
    expect(host.textContent?.replaceAll("\u00a0", " ")).toContain("11:30");
    change("kind", "monthly");
    change("day", "31");
    const months = host.querySelectorAll("wt-segmented-control")[1]!;
    await months.updateComplete;
    const buttons = months.shadowRoot!.querySelectorAll("button");
    expect([...buttons].map((b) => b.textContent?.trim())).toEqual([
      "1 month",
      "2 months",
      "3 months",
    ]);
    buttons[1]!.click();
    expect(card.summary).toBe("Every month: 2 months, on day 31 at 10:00");
    expect(host.textContent?.replaceAll("\u00a0", " ")).toContain(
      "All of March opens on Sun 31 Jan 2027 at 10:00.",
    );
    const day = host.querySelector("wt-number-stepper")!;
    await day.updateComplete;
    const input = day.shadowRoot!.querySelector("input")!;
    for (const text of ["32", "", "1"]) {
      input.value = text;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await day.updateComplete;
      expect(card.hasError).toBe(text !== "1");
      if (text === "32") expect(day.error).toContain("1 to 31");
      expect(input.value).toBe(text);
      expect(input.getAttribute("aria-invalid")).toBe(String(text !== "1"));
      expect(host.textContent?.includes("All of")).toBe(text === "1");
    }
  } finally {
    render(null, host);
    host.remove();
  }
});

it("disables every weekly control for a reader", () => {
  const host = document.createElement("div");
  render(
    opensCard(
      { kind: "weekly", weekday: 3, weeks: 5, at: "12:00" },
      new Date(),
      clock,
      true,
      () => {},
    ),
    host,
  );
  expect(host.querySelectorAll("[name][disabled]")).toHaveLength(4);
  render(null, host);
});
