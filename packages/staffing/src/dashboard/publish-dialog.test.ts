import { afterEach, expect, it, vi } from "vitest";
import { applyTokens } from "@waitron/ui";
import { rotaWeek } from "../testing/rota-fixture.js";
import { PublishDialog } from "./publish-dialog.js";
let el: PublishDialog;
afterEach(() => el?.remove());
it("keeps the actual dialog open during publication and allows closing after the request", async () => {
  el = new PublishDialog();
  el.open = true;
  el.week = rotaWeek();
  el.busy = true;
  document.body.append(el);
  applyTokens(el);
  await el.updateComplete;
  const dialog = el.shadowRoot!.querySelector("wt-modal")!;
  await dialog.updateComplete;
  expect(await dialog.requestClose("escape")).toBe(false);
  expect(dialog.shadowRoot!.querySelector("dialog")!.open).toBe(true);
  el.busy = false;
  await el.updateComplete;
  const close = vi.fn();
  el.addEventListener("back", close);
  const event = new Promise<void>((resolve) =>
    dialog.addEventListener("wt-close", () => resolve(), { once: true }),
  );
  expect(await dialog.requestClose("escape")).toBe(true);
  await event;
  expect(close).toHaveBeenCalledTimes(1);
});

it("paints Back to the rota as a visible control", async () => {
  el = new PublishDialog();
  el.open = true;
  el.week = rotaWeek();
  document.body.append(el);
  applyTokens(el);
  await el.updateComplete;
  const back =
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=back]")!;
  await back.updateComplete;
  await vi.waitFor(() =>
    expect(back.shadowRoot!.querySelector("button")!.getBoundingClientRect().width).toBeGreaterThan(
      0,
    ),
  );
});

it("lists gaps, partial and extra cover, then warnings and finally missing contracts across areas", async () => {
  el = new PublishDialog();
  el.open = true;
  const week = rotaWeek();
  const shift = week.shifts[0]!;
  week.shifts.push({
    ...shift,
    shiftId: "restaurant",
    personId: "ibra",
    area: week.areas[1]!.area,
  });
  week.absences.push({ personId: "ana", startsOn: shift.businessDay, endsOn: shift.businessDay });
  week.people[1]!.contractedMinutes = 0;
  week.people.push({ ...week.people[4]!, personId: "off", name: "Off duty" });
  el.week = week;
  document.body.append(el);
  await el.updateComplete;
  const root = el.shadowRoot!;
  expect([...root.querySelectorAll("h3, strong")].map((n) => n.textContent)).toEqual([
    "1 unfilled",
    "1 partly uncovered",
    "1 not needed",
    "Ana",
    "Ibra",
  ]);
  expect(root.textContent).toMatch(/Ibra\s*No contract\s*Back to the rota/);
  expect(root.textContent).not.toContain("Off duty");
});

it("names former staff on partly covered and unneeded places and marks places in amber", async () => {
  const week = rotaWeek();
  week.people = week.people.filter((p) => !["joan", "laia"].includes(p.personId));
  for (const shift of week.shifts) {
    if (shift.personId === "joan") shift.inactiveName = "Joan";
    if (shift.personId === "laia") shift.inactiveName = "Laia";
  }
  el = new PublishDialog();
  el.open = true;
  el.week = week;
  document.body.append(el);
  applyTokens(el);
  await el.updateComplete;
  const lists = el.shadowRoot!.querySelectorAll("h3 + ul");
  expect(lists[1]!.textContent).toContain(
    "Tue 1 Dec · 09:00–\u206017:00 · Kitchen · Sous chef · Joan",
  );
  expect(lists[2]!.textContent).toContain(
    "Thu 3 Dec · 09:00–\u206017:00 · Kitchen · Sous chef · Laia",
  );
  const places = lists[0]!;
  expect(getComputedStyle(places.previousElementSibling!).marginBottom).toBe("4px");
  expect(getComputedStyle(places).listStyleType).toBe("none");
  const sample = document.createElement("span");
  sample.style.color = "var(--wt-color-warning)";
  el.shadowRoot!.append(sample);
  expect(getComputedStyle(places).color).toBe(getComputedStyle(sample).color);
});

it("lists a late shift but still offers Publish anyway", async () => {
  el = new PublishDialog();
  el.week = rotaWeek();
  el.breaches = [
    {
      kind: "short_notice",
      personId: "ana",
      businessDay: "2026-12-01",
      shiftId: "filled",
      days: 0,
      leastDays: 1,
      published: false,
      source: { kind: "person", profileName: null, profileFigure: null },
    },
  ];
  el.open = true;
  document.body.append(el);
  await el.updateComplete;
  expect(el.shadowRoot!.textContent).toContain(
    "The same day, if published today. Custom rule: at least 1 day.",
  );
  expect(el.shadowRoot!.textContent?.replaceAll("\u2060", "")).toContain(
    "Tue 1 Dec · 09:00–17:00 · Kitchen · The same day",
  );
  const publish = el.shadowRoot!.querySelector<HTMLElement>("[data-test=publish]")!;
  expect(publish.textContent).toContain("Publish anyway");
  const sent = vi.fn();
  el.addEventListener("publish", sent);
  publish.click();
  expect(sent).toHaveBeenCalledOnce();
});
