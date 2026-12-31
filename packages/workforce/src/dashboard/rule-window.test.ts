import { formatWeekday } from "@waitron/shared";
import { setLocale } from "@waitron/dashboard-kit";
import { limitField } from "./i18n/strings/limit-fields.js";
import { it, expect } from "vitest";
import { show, original, first } from "../../test/contract-window.js";

const limit = {
  id: null,
  kind: "cannot",
  weekdays: [1],
  startsAt: null,
  endsAt: null,
  fromDate: null,
  untilDate: null,
};
it("saves a limit without a contract and keeps times and dates across kinds", async () => {
  const { press, ready, root, el, type, save, request } = await show([]);
  expect(root.querySelector("[data-add-rule]")).toBeTruthy();
  await press("[data-add-rule]");
  await ready();
  const select = root.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=rule]")!;
  expect(select.options.map((o) => o.value)).toEqual([
    "cannot",
    "works_only",
    "prefers_not",
    "prefers",
  ]);
  await press("[data-rule-done]");
  expect(root.querySelector("[aria-invalid=true]")).toBeTruthy();
  const pills = [...root.querySelectorAll<HTMLButtonElement>(".toggle-pill")];
  expect(pills.map((p) => p.textContent!.trim())).toEqual([
    "Mon",
    "Tue",
    "Wed",
    "Thu",
    "Fri",
    "Sat",
    "Sun",
  ]);
  pills[0]!.click();
  await el.updateComplete;
  const all = root.querySelector("wt-switch")!;
  expect(all.checked).toBe(true);
  all.shadowRoot!.querySelector("input")!.click();
  await el.updateComplete;
  const time = (key: string) =>
    root.querySelector<HTMLElementTagNameMap["wt-input"]>('[name="' + key + '"]')!;
  expect(time("startsAt").error).toBeTruthy();
  expect(time("endsAt").error).toBeTruthy();
  await type("startsAt", "19:00");
  await type("endsAt", "00:00");
  await type("fromDate", "2026-01-12");
  await type("untilDate", "2026-01-11");
  expect(time("untilDate").error).toBeTruthy();
  await type("untilDate", "2026-01-18");
  select.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "prefers" } }));
  await el.updateComplete;
  await press("[data-rule-done]");
  expect(request).not.toHaveBeenCalled();
  await save();
  expect(request).toHaveBeenCalledWith("/management-api/contracts/ana", "PUT", {
    revision: 1,
    contracts: [],
    limits: [
      {
        ...limit,
        kind: "prefers",
        startsAt: "19:00",
        endsAt: "00:00",
        fromDate: "2026-01-12",
        untilDate: "2026-01-18",
      },
    ],
  });
});

it("dates a change to rest independently of an all-day limit", async () => {
  const base = { ...first, differences: {} };
  const { press, ready, root, el, type, save, apply, request } = await show([
    { ...original, terms: [base] },
  ]);
  await press("[data-add-rule]");
  await ready();
  expect(root.querySelectorAll(".toggle-pill")).toHaveLength(7);
  await press(".toggle-pill");
  const toggle = () => root.querySelector("wt-switch")!.shadowRoot!.querySelector("input")!.click();
  toggle();
  await el.updateComplete;
  await type("startsAt", "19:00");
  await type("endsAt", "23:00");
  toggle();
  await el.updateComplete;
  await press("[data-rule-done]");
  await press("[data-add-rule]");
  await ready();
  root
    .querySelector("[name=rule]")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "minRestMinutes" } }));
  await el.updateComplete;
  root
    .querySelector("wt-number-stepper[name=minRestMinutes]")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "10" } }));
  await el.updateComplete;
  await press("[data-rule-done]");
  await save();
  await ready();
  await type("applies", "2026-02-01");
  await apply();
  expect(request).toHaveBeenCalledWith("/management-api/contracts/ana", "PUT", {
    revision: 1,
    contracts: [{ ...original, terms: [base, { ...first, id: null, startsOn: "2026-02-01" }] }],
    limits: [limit],
  });
});

it("capitalises Spanish weekday labels and flags off-step and equal times", async () => {
  const { root, el, press, ready, type } = await show([]);
  setLocale("es");
  await press("[data-add-rule]");
  await ready();
  const input = (key: string) =>
    root.querySelector<HTMLElementTagNameMap["wt-input"]>('[name="' + key + '"]')!;
  expect
    .soft(root.querySelector(".toggle-pill")!.textContent!.trim())
    .toBe(formatWeekday("2027-01-11", "es", "short").replace(/^./, (c) => c.toUpperCase()));

  await press(".toggle-pill");
  root.querySelector("wt-switch")!.shadowRoot!.querySelector("input")!.click();
  await el.updateComplete;
  await type("startsAt", "19:05");
  await type("endsAt", "00:00");
  await press("[data-rule-done]");
  expect(input("startsAt").error).toBe(limitField("invalid"));
  await type("startsAt", "19:00");
  await type("endsAt", "19:00");
  expect(input("endsAt").error).toBe(limitField("invalid"));
});
