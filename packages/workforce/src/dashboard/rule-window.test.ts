import { userEvent } from "vitest/browser";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { formatWeekday } from "@waitron/shared";
import { setLocale } from "@waitron/dashboard-kit";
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
  const description = root.querySelector(".toggle-pill")!.getAttribute("aria-describedby")!;
  expect(root.querySelector(".rule")?.getAttribute("aria-describedby")).toBe(description);
  expect(root.getElementById(description)?.textContent?.trim()).toBe("No day chosen.");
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
  expect(time("startsAt").error).toBe(EMPTY_REQUIRED);
  expect(time("endsAt").error).toBe(EMPTY_REQUIRED);
  const native = time("startsAt").shadowRoot!.querySelector("input")!;
  native.focus();
  await userEvent.keyboard("1");
  expect(native.validity.badInput).toBe(true);
  await time("startsAt").updateComplete;
  expect(time("startsAt").shadowRoot!.querySelector("[data-error]")?.textContent).toBe(
    "Enter a valid time.",
  );
  await type("startsAt", "19:00");
  await type("endsAt", "00:00");
  await type("fromDate", "2026-01-12");
  await type("untilDate", "2026-01-11");
  expect(time("untilDate").error).toBe("The end date is before the start date.");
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
  setLocale("en");
  await type("startsAt", "19:05");
  await type("endsAt", "00:00");
  await press("[data-rule-done]");
  expect(input("startsAt").error).toBe("Times go in 15-minute steps.");
  await type("startsAt", "19:00");
  await type("endsAt", "19:00");
  expect(input("endsAt").error).toBe("Start and end times must differ.");
});

it("marks a changeover crossing and a past last day before adding the rule", async () => {
  const { root, el, press, ready, type } = await show([]);
  await press("[data-add-rule]");
  await ready();
  await press(".toggle-pill");
  root.querySelector("wt-switch")!.shadowRoot!.querySelector("input")!.click();
  await el.updateComplete;
  await type("startsAt", "22:00");
  await type("endsAt", "08:00");
  await press("[data-rule-done]");
  const error = (key: string) =>
    root.querySelector<HTMLElementTagNameMap["wt-input"]>('[name="' + key + '"]')?.error;
  expect(root.querySelector("[data-rule-done]")).toBeTruthy();
  expect(error("endsAt")).toContain("05:00");
  await type("endsAt", "04:45");
  await type("untilDate", "2026-01-09");
  expect(error("untilDate")).toBe("This date has passed.");
  await type("untilDate", "20270-01-01");
  expect(error("untilDate")).toBe("Enter a valid date.");
  await type("fromDate", "20270-01-01");
  await type("untilDate", "2027-02-01");
  expect(error("fromDate")).toBe("Enter a valid date.");
  expect(error("untilDate")).toBe("");
  await type("fromDate", "");
  await type("untilDate", "2026-01-10");
  await press("[data-rule-done]");
  expect(root.querySelector(".difference small")?.textContent).toContain(
    "until 10\u00a0Jan\u00a02026",
  );
});

it.each([true, false])(
  "keeps a new limit when removing a future contract (added another first: %s)",
  async (add) => {
    const future = {
      ...original,
      startDate: "2026-02-01",
      endDate: "2026-02-28",
      terms: [{ ...first, startsOn: "2026-02-01" }],
    };
    const { press, ready, request, save, root } = await show([future]);
    await press("[data-add-rule]");
    await ready();
    await press(".toggle-pill");
    await press("[data-rule-done]");
    if (add) await press("[data-add]");
    expect(root.querySelector(".difference small")?.textContent).toContain("Mondays");
    await press("wt-menu-row");
    await ready();
    await press("[data-remove]");
    await save();
    expect(request).toHaveBeenCalledWith("/management-api/contracts/ana", "PUT", {
      revision: 1,
      contracts: [],
      limits: [limit],
    });
  },
);

it("reloads the other manager's limit after a refused Save", async () => {
  const { press, ready, request, data, save, root, button } = await show([]);
  await press("[data-add-rule]");
  await ready();
  await press(".toggle-pill");
  await press("[data-rule-done]");
  request.mockRejectedValueOnce({ code: "contract.changed" }).mockResolvedValueOnce({
    ...data,
    revision: 2,
    limits: [{ ...limit, id: "new", personId: "ana", weekdays: [2] }],
  });
  await save();
  await press("[data-reload]");
  expect(root.querySelector(".difference small")?.textContent).toBe("Tuesdays");
  expect(button.disabled).toBe(true);
});

it("keeps the rule open for an incomplete optional date", async () => {
  const { root, press, ready } = await show([]);
  await press("[data-add-rule]");
  await ready();
  await press(".toggle-pill");
  const field = root.querySelector("wt-input[name=untilDate]")!.shadowRoot!;
  const input = field.querySelector("input")!;
  input.focus();
  await userEvent.keyboard("1");
  expect(input.validity.badInput).toBe(true);
  await press("[data-rule-done]");
  expect(field.host.isConnected).toBe(true);
  expect(field.querySelector("[data-error]")?.textContent).toBe("Enter a valid date.");
});
