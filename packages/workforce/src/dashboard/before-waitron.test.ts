import { expect, it } from "vitest";
import { show, original, first } from "../../test/contract-window.js";
import type { BeforeWaitron } from "../contract-draft.js";

const empty = {
  countFrom: null,
  workedMinutes: null,
  holidayDays: null,
  owedMinutes: null,
  owedBy: null,
};
const open = (saved?: BeforeWaitron) =>
  show([saved ? { ...original, beforeWaitron: saved } : original], "light", undefined, [], false, {
    today: "2026-12-10",
    firstClockIns: { venue: "2026-02-01", person: "2026-11-01" },
    correctedHolidayYears: { one: [2026] },
  });
it("saves earlier figures to the minute with no change of terms or extra date question", async () => {
  const { root, type, save, request } = await open();
  expect(root.querySelector<HTMLInputElement>("[name=countFrom]")?.value).toBe("2026-11-01");
  await type("workedHours", "1500");
  await type("earlierDays", "0");
  expect(root.textContent).toContain("This takes away the correction of 2026's holidays.");
  await type("owedHours", "8");
  await type("owedMinutes", "15");
  const date = root.querySelector<HTMLInputElement>("[name=owedBy]")!;
  expect(date.required).toBe(true);
  expect(date.value).toBe("2027-02-28");
  await type("countFrom", "2026-11-15");
  expect(date.value).toBe("2027-02-28");
  await type("owedBy", "2027-02-01");
  await type("countFrom", "2026-12-01");
  expect(date.value).toBe("2027-02-01");
  await save();
  expect(request).toHaveBeenCalledWith("/management-api/contracts/ana", "PUT", {
    revision: 1,
    contracts: [
      {
        ...original,
        beforeWaitron: {
          countFrom: "2026-12-01",
          workedMinutes: 90000,
          holidayDays: 0,
          owedMinutes: 495,
          owedBy: "2027-02-01",
        },
      },
    ],
  });
});
it("folds a saved balance, warns on clearing corrected holidays and requires a date for minutes alone", async () => {
  const { root, type, save, request } = await open({ ...empty, holidayDays: 5 });
  const card = root.querySelector("wt-disclosure")!;
  expect(card.open).toBe(false);
  card.open = true;
  await card.updateComplete;
  expect(root.textContent).not.toContain("takes away");
  await type("earlierDays", "");
  expect(root.textContent).toContain("takes away");
  await type("owedMinutes", "45");
  await type("owedBy", "");
  await save();
  expect(request).not.toHaveBeenCalled();
  expect(root.querySelector("wt-input[name=owedBy]")!.getAttribute("required")).not.toBeNull();
  await type("owedBy", "2027-02-28");
  await save();
  expect(request).toHaveBeenCalledWith(expect.anything(), "PUT", {
    revision: 1,
    contracts: [
      { ...original, beforeWaitron: { ...empty, owedMinutes: 45, owedBy: "2027-02-28" } },
    ],
  });
});
it("keeps typed figures while hidden but omits them on saving a January start", async () => {
  const { root, type, save, request } = await show();
  await type("workedHours", "0");
  await type("earlierDays", "3");
  expect(root.textContent).not.toContain("takes away");
  await type("countFrom", first.startsOn);
  expect(root.querySelector("[name=workedHours]")).toBeNull();
  await type("countFrom", "2026-01-03");
  expect(root.querySelector<HTMLInputElement>("[name=workedHours]")!.value).toBe("0");
  expect(root.querySelector<HTMLInputElement>("[name=earlierDays]")!.value).toBe("3");
  await type("countFrom", first.startsOn);
  await save();
  expect(request).toHaveBeenCalledWith(expect.anything(), "PUT", {
    revision: 1,
    contracts: [
      {
        ...original,
        beforeWaitron: { countFrom: first.startsOn, owedMinutes: null, owedBy: null },
      },
    ],
  });
});
it("marks the earliest clock date, invalid hours and a refused holiday figure on their fields", async () => {
  const { root, type, save, request } = await open();
  await type("countFrom", "2026-01-09");
  await type("workedHours", "8785");
  await save();
  expect(request).not.toHaveBeenCalled();
  expect(
    root.querySelector<HTMLInputElement & { error: string }>("[name=countFrom]")!.error,
  ).toContain("1 Feb 2026");
  expect(
    root.querySelector<HTMLElementTagNameMap["wt-number-stepper"]>("[name=workedHours]")!.error,
  ).toBeTruthy();
  await type("countFrom", "2026-11-01");
  await type("workedHours", "8784");
  await type("earlierDays", "50");
  request.mockRejectedValueOnce({ code: "contract.invalid", params: { field: "holidayDays" } });
  await save();
  expect(request).toHaveBeenCalledOnce();
  expect(
    root.querySelector<HTMLElementTagNameMap["wt-number-stepper"]>("[name=earlierDays]")!.error,
  ).toBeTruthy();
});
it("keeps fractions and negative values out of the opening figures", async () => {
  const { root, type, save, request } = await open();
  await type("workedHours", "0.5");
  await type("earlierDays", "-1");
  await type("owedHours", "-2");
  await type("owedMinutes", "60");
  await save();
  expect(request).not.toHaveBeenCalled();
  for (const name of ["workedHours", "earlierDays", "owedHours", "owedMinutes"])
    expect(
      root.querySelector<HTMLElementTagNameMap["wt-number-stepper"]>('[name="' + name + '"]')!
        .error,
    ).toBeTruthy();
});

it("uses the time-off period on a renewal, and the country's period without a profile", async () => {
  const earlier = { ...original, endDate: "2026-09-30" };
  const renewal = {
    ...original,
    id: "renewal",
    startDate: "2026-10-01",
    terms: [
      {
        ...first,
        id: "second",
        startsOn: "2026-10-01",
        differences: {
          extraHours: { kind: "time_off" as const, months: 6, backMinutesPerHour: 60 },
        },
      },
    ],
  };
  const { root, el, type } = await show([earlier, renewal], "light", undefined, [], false, {
    today: "2026-12-10",
  });
  const due = () => root.querySelector<HTMLInputElement>("[name=owedBy]")!.value;
  await type("countFrom", "2026-11-15");
  expect(due()).toBe("2027-04-30");
  root
    .querySelector("[name=profile]")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "" } }));
  await el.updateComplete;
  expect(due()).toBe("2027-02-28");
  await type("countFrom", "2026-03-01");
  expect(root.querySelector("[name=workedHours]")).toBeTruthy();
  await type("starts", "2026-12-11");
  expect(root.querySelector("[name=countFrom]")).toBeNull();
});

it("aligns the opening date with the contract start", async () => {
  const { root } = await open();
  const left = (name: string) =>
    root.querySelector('[name="' + name + '"]')!.getBoundingClientRect().left;
  expect(left("countFrom")).toBeCloseTo(left("starts"), 0);
});
