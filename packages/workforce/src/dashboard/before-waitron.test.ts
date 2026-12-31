import { userEvent } from "vitest/browser";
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
it("folds a contract starting on the venue's first clock-in day", async () => {
  const { root } = await show([original], "light", undefined, [], false, {
    firstClockIns: { venue: "2026-01-01", person: "2026-01-05" },
  });
  const card = root.querySelector("wt-disclosure")!;
  expect(card.open).toBe(false);
  expect(card.summary).toMatch(/Hours count from 5\sJan\s2026/);
});
it("folds a later hire at the start of employment before any figures are saved", async () => {
  const { root } = await show([original], "light", undefined, [], false, {
    firstClockIns: { venue: "2025-12-31", person: "2026-01-05" },
  });
  const card = root.querySelector("wt-disclosure")!;
  expect(card.open).toBe(false);
  expect(card.summary).toMatch(/Hours count from 1\sJan\s2026/);
});
it("folds a saved balance, warns on clearing corrected holidays and requires a date for minutes alone", async () => {
  const { root, type, save, request } = await open({ ...empty, holidayDays: 5 });
  const card = root.querySelector("wt-disclosure")!;
  expect(card.open).toBe(false);
  expect(card.summary).toMatch(/Hours count from 1\sNov\s2026/);
  card.open = true;
  await card.updateComplete;
  expect(root.textContent).not.toContain("takes away");
  await type("earlierDays", "");
  expect(root.textContent).toContain("takes away");
  await type("owedMinutes", "45");
  await type("owedBy", "");
  await save();
  expect(request).not.toHaveBeenCalled();
  expect(
    root
      .querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=owedBy]")!
      .getAttribute("required"),
  ).not.toBeNull();
  await type("owedBy", "2027-02-28");
  await save();
  expect(request).toHaveBeenCalledWith(expect.anything(), "PUT", {
    revision: 1,
    contracts: [
      {
        ...original,
        beforeWaitron: { ...empty, countFrom: "2026-11-01", owedMinutes: 45, owedBy: "2027-02-28" },
      },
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
  const { root, type, save, request, button } = await open();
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
  expect(button.disabled).toBe(false);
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

it("marks a partial counting date instead of saving the suggested date", async () => {
  const { root, type, save, request } = await open();
  await type("workedHours", "1");
  const field = root.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=countFrom]")!;
  const input = field.shadowRoot!.querySelector("input")!;
  let partial = false;
  input.addEventListener(
    "input",
    () => {
      partial ||= input.validity.badInput;
    },
    true,
  );
  input.focus();
  await userEvent.keyboard("{ArrowLeft}{Backspace}");
  expect(partial).toBe(true);
  await save();
  expect(request).not.toHaveBeenCalled();
  expect(field.error).toBe("Enter a valid date.");
});
it("marks invalid minutes on leaving and forgets a reverted change", async () => {
  const { root, type, button, el } = await open({
    ...empty,
    owedMinutes: 480,
    owedBy: "2027-02-28",
  });
  const card = root.querySelector("wt-disclosure")!;
  card.open = true;
  await card.updateComplete;
  const minutes = root.querySelector<HTMLElementTagNameMap["wt-number-stepper"]>(
    "wt-number-stepper[name=owedMinutes]",
  )!;

  await type("owedMinutes", "60");
  minutes.dispatchEvent(new FocusEvent("focusout"));
  await el.updateComplete;
  expect.soft(minutes.error).toBeTruthy();
  await type("owedMinutes", "0");
  expect(button.disabled).toBe(true);
});
it("marks a rejected counting date without locking Save", async () => {
  const { root, type, button, save, request, press, data } = await open();
  await type("countFrom", "2026-10-10");
  request.mockRejectedValueOnce({ code: "contract.invalid", params: { field: "countFrom" } });
  await save();
  expect(
    root.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=countFrom]")!.error,
  ).toBeTruthy();
  expect(button.disabled).toBe(false);
  request
    .mockRejectedValueOnce({ code: "contract.changed" })
    .mockResolvedValueOnce({ ...data, revision: 2 });
  await save();
  await press("[data-reload]");
  expect(root.querySelector("wt-input[name=countFrom]")).toHaveProperty("error", "");
});
it("keeps the previous figures visible when adding a consecutive contract", async () => {
  const { root, press } = await show(
    [{ ...original, endDate: "2026-11-30", beforeWaitron: { ...empty, workedMinutes: 6000 } }],
    "light",
    undefined,
    [],
    false,
    { today: "2026-12-10" },
  );
  await press("[data-add]");
  expect(root.querySelector("[name=workedHours]")).toHaveProperty("value", "100");
});
it("shows the later first clock-in and permits unrelated changes", async () => {
  const { root, type, save, request } = await open({ ...empty, countFrom: "2026-01-05" });
  expect.soft(root.querySelector("[name=countFrom]")).toHaveProperty("value", "2026-02-01");
  await type("ends", "2026-12-31");
  await save();
  expect(request).toHaveBeenCalledOnce();
});
it("marks a future start refused because of an existing balance", async () => {
  const { root, type, save, request } = await open({ ...empty, workedMinutes: 600 });
  await type("starts", "2026-12-11");
  request.mockRejectedValueOnce({ code: "contract.invalid", params: { field: "startDate" } });
  await save();
  expect(request).toHaveBeenCalledOnce();
  expect(
    root.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=starts]")!.error,
  ).toContain("Before Waitron");
});
it("allows a cleared counting date to return to the default", async () => {
  const { type, save, request } = await open({ ...empty, countFrom: "2026-10-01" });
  await type("countFrom", "");
  await save();
  expect(request).toHaveBeenCalledWith(expect.anything(), "PUT", {
    revision: 1,
    contracts: [{ ...original, beforeWaitron: { ...empty, countFrom: "2026-11-01" } }],
  });
  expect(request).toHaveBeenCalledOnce();
});
it("sends the suggested date with the figures when nobody has clocked in", async () => {
  const { type, save, request } = await show(undefined, "light", undefined, [], false, {
    today: "2026-12-30",
  });
  await type("workedHours", "1500");
  await save();
  expect(request).toHaveBeenCalledWith(
    expect.anything(),
    "PUT",
    expect.objectContaining({
      contracts: [
        expect.objectContaining({
          beforeWaitron: expect.objectContaining({ countFrom: "2026-12-30", workedMinutes: 90000 }),
        }),
      ],
    }),
  );
});
it("marks an unfinished due date even before hours are entered", async () => {
  const { root, type, request, save } = await open();
  await type("workedHours", "100");
  const field = root.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=owedBy]")!;
  const input = field.shadowRoot!.querySelector("input")!;
  input.focus();
  await userEvent.keyboard("{ArrowLeft}{Backspace}");
  expect(input.validity.badInput).toBe(true);
  await save();
  expect(request).not.toHaveBeenCalled();
  expect(field.error).toBe("Enter a valid date.");
});
it("still shows the balance on the day a continuous contract renews", async () => {
  const { root } = await show(
    [
      { ...original, endDate: "2026-11-30" },
      {
        ...original,
        id: "renewal",
        startDate: "2026-12-01",
        terms: [{ ...first, startsOn: "2026-12-01" }],
        beforeWaitron: { ...empty, workedMinutes: 6000 },
      },
    ],
    "light",
    undefined,
    [],
    false,
    { today: "2026-12-01" },
  );
  expect(root.querySelector("[name=workedHours]")).toHaveProperty("value", "100");
});
it.each(["2026-01-05", "2026-03-01"])(
  "keeps the right opening day on changing hours and restoring the displayed date %s",
  async (day) => {
    const { type, save, request } = await open({ ...empty, countFrom: day });
    if (day === "2026-03-01") await type("starts", "2026-04-01");
    await type("owedHours", "5");
    if (day === "2026-01-05") {
      await type("countFrom", "2026-06-01");
      await type("countFrom", "2026-02-01");
    }
    await save();
    const countFrom = day === "2026-01-05" ? day : "2026-04-01";
    expect(request).toHaveBeenCalledWith(
      expect.anything(),
      "PUT",
      expect.objectContaining({
        contracts: [
          expect.objectContaining({ beforeWaitron: expect.objectContaining({ countFrom }) }),
        ],
      }),
    );
  },
);
