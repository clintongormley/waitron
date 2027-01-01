import { contractsText } from "./i18n/strings/contracts.js";
import { setLocale } from "@waitron/dashboard-kit";
import { getCountryPack } from "@waitron/country-packs";
import { page } from "vitest/browser";
import { it, expect, onTestFinished } from "vitest";
import { customRules } from "./custom-rules-card.js";
import { show, original, first, planned } from "../../test/contract-window.js";

function change(field: Element, value: string) {
  field.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
}

it("keeps the difference across profiles, but updates the inherited figure and keeps only personal rules for None", async () => {
  const { root, el } = await show();
  expect(root.textContent).toContain("Rest between working days: 10 h");
  expect(root.textContent).toContain("Floor: 12 h");
  expect(root.querySelector("[data-add-rule]")!.closest("wt-card[raised]")).toBeTruthy();
  const profile = root.querySelector('[name="profile"]')!;
  change(profile, "kitchen");
  await el.updateComplete;
  expect(root.textContent).toContain("Kitchen: 11 h");
  expect(root.textContent).toContain("Rest between working days: 10 h");
  change(profile, "");
  await el.updateComplete;
  expect(root.textContent).toContain("Custom rules");
  expect(root.querySelector("[data-add-rule]")!.closest("wt-card")!.textContent).toContain("None");
  expect(root.querySelector(".difference")).toBeNull();
});
it("removes the key from the selected date, keeping earlier terms", async () => {
  const { press, save, ready, apply, request, root } = await show();
  root.querySelector<HTMLElement>("[data-remove-rule]")!.focus();
  await press("[data-remove-rule]");
  expect(root.activeElement).toBe(root.querySelector("[data-add-rule]"));
  await save();
  await ready();
  await apply();
  expect(request).toHaveBeenCalledWith("/management-api/contracts/ana", "PUT", {
    revision: 1,
    contracts: [
      {
        ...original,
        terms: [first, { ...first, id: null, startsOn: "2026-01-10", differences: {} }],
      },
    ],
  });
});
it("offers only remaining rules and keeps off distinct from Remove", async () => {
  const { press, root, save, ready, apply, request, el } = await show();
  await press("[data-add-rule]");
  await ready();
  const select = root.querySelector(
    "wt-combobox[name=rule]",
  ) as HTMLElementTagNameMap["wt-combobox"];
  change(root.querySelector("[name=rule]")!, "maxDayMinutes");
  await el.updateComplete;
  const inherited = select.closest("wt-modal")!.querySelector("dd")!;
  expect(inherited.textContent).toContain("9 h");
  expect(getComputedStyle(inherited).marginInlineStart).toBe("0px");
  expect(select.options.map((o) => o.value)).not.toContain("minRestMinutes");
  change(select, "maxDayMinutes");
  await el.updateComplete;
  root.querySelector("wt-switch[name=maxDayMinutes]")!.shadowRoot!.querySelector("input")!.click();
  await el.updateComplete;
  await press("[data-rule-done]");
  expect(root.textContent).toContain("Most hours in a day: Not checked");
  await save();
  await ready();
  await apply();
  expect(request).toHaveBeenCalledWith("/management-api/contracts/ana", "PUT", {
    revision: 1,
    contracts: [
      {
        ...original,
        terms: [
          first,
          {
            ...first,
            id: null,
            startsOn: "2026-01-10",
            differences: { minRestMinutes: 600, maxDayMinutes: null },
          },
        ],
      },
    ],
  });
});
it("opens all five split settings without a separate Check this rule", async () => {
  const { press, root, ready, el } = await show();
  await press("[data-add-rule]");
  await ready();
  change(root.querySelector("[name=rule]")!, "split");
  await el.updateComplete;
  expect([...root.querySelectorAll("wt-switch")].map((s) => s.getAttribute("name"))).toEqual([
    "allowed",
    "minPartMinutes",
    "maxPartMinutes",
    "minGapMinutes",
    "maxGapMinutes",
  ]);
});
it("changes only the corrected period", async () => {
  const { press, root, ready, save, request, el } = await show([
    { ...original, terms: [first, planned] },
  ]);
  await press("wt-menu-row");
  await ready();
  root.querySelectorAll<HTMLElement>("[data-remove-rule]")[1]!.click();
  await el.updateComplete;
  await press("[data-done]");
  await save();
  expect(request).toHaveBeenCalledWith("/management-api/contracts/ana", "PUT", {
    revision: 1,
    contracts: [{ ...original, terms: [first, { ...planned, differences: {} }] }],
  });
});

it("explains an empty rule after the first press of Done", async () => {
  const { press, ready, root, el } = await show();
  await press("[data-add-rule]");
  await ready();
  const done = root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-rule-done]")!;
  change(root.querySelector("[name=rule]")!, "maxDayMinutes");
  await el.updateComplete;
  const field = done.closest("wt-modal")!.querySelector("wt-number-stepper")!;
  expect.soft(field.label).toBe("At most");
  expect.soft(field.clientWidth).toBeLessThan(field.parentElement!.clientWidth);
  change(field, "");
  await el.updateComplete;
  expect(done.disabled).toBe(false);
  expect(done.variant).toBe("primary");
  await press("[data-rule-done]");
  expect(field.error).toBeTruthy();
  expect(done.disabled).toBe(true);
});

it("refuses a custom rule of more hours than a day holds", async () => {
  const { press, ready, root, type, el } = await show();
  await press("[data-add-rule]");
  await ready();
  change(root.querySelector("[name=rule]")!, "maxDayMinutes");
  await el.updateComplete;
  await type("maxDayMinutes", "25");
  await press("[data-rule-done]");
  const field = root.querySelector('wt-number-stepper[name="maxDayMinutes"]')!;
  expect(field).toHaveProperty("error", "Hours must be between 0 and 24.");
  expect(root.querySelector("[data-rule-done]")).toHaveProperty("disabled", true);
  await type("maxDayMinutes", "24");
  await press("[data-rule-done]");
  expect(root.textContent).toContain("Most hours in a day: 24 h");
});

it("keeps Save disabled after restoring the same two rules in reverse order", async () => {
  const { press, ready, root, button, el, type, save, request } = await show([
    {
      ...original,
      terms: [{ ...first, differences: { minRestMinutes: 600, maxDayMinutes: null } }],
    },
  ]);
  await press("[data-remove-rule]");
  await press("[data-add-rule]");
  await ready();
  const modal = root.querySelector("[data-rule-done]")!.closest("wt-modal")!;
  change(root.querySelector("[name=rule]")!, "minRestMinutes");
  await el.updateComplete;
  expect(modal.querySelector("wt-number-stepper")!.label).toBe("At least");
  change(modal.querySelector("wt-number-stepper")!, "10");
  await el.updateComplete;
  await press("[data-rule-done]");
  expect(root.textContent).toContain("Rest between working days: 10 h");
  expect(button.disabled).toBe(true);
  await type("ends", "2026-03-31");
  await save();
  expect(request).toHaveBeenCalledOnce();
});

it("shows the profile figure in force on the start of a future contract", async () => {
  const { data, root, type } = await show();
  const floor = data.profiles[0]!;
  floor.versions.push({
    id: "spring",
    startsOn: "2026-03-01",
    figures: { ...floor.versions[0]!.figures, minRestMinutes: 780 },
  });
  await type("starts", "2026-03-01");
  expect(root.textContent).toContain("Floor: 13 h");
});

it("keeps a correction unchanged after restoring its first rule", async () => {
  const { press, ready, root, el } = await show([
    {
      ...original,
      terms: [first, { ...planned, differences: { minRestMinutes: 600, maxDayMinutes: null } }],
    },
  ]);
  await press("wt-menu-row");
  await ready();
  const done = root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-done]")!;
  const modal = done.closest("wt-modal")!;
  modal.querySelector<HTMLElement>("[data-remove-rule]")!.click();
  await el.updateComplete;
  expect(done.disabled).toBe(false);
  modal.querySelector<HTMLElement>("[data-add-rule]")!.click();
  await ready();
  change(
    root
      .querySelector("[data-rule-done]")!
      .closest("wt-modal")!
      .querySelector("wt-number-stepper")!,
    "10",
  );
  await el.updateComplete;
  await press("[data-rule-done]");
  expect(done.disabled).toBe(true);
});

it("orders limits before profile rules and preserves hidden expired limits on removal", async () => {
  const old = {
    personId: "ana",
    id: "old",
    kind: "cannot" as const,
    weekdays: [2],
    startsAt: null,
    endsAt: null,
    fromDate: null,
    untilDate: "2026-01-09",
  };
  const current = { ...old, id: "today", untilDate: "2026-01-10" };
  const later = { ...old, id: "later", weekdays: [0], kind: "prefers" as const, untilDate: null };
  const { root, press, request, save } = await show(undefined, "light", undefined, [
    later,
    old,
    current,
  ]);
  expect([...root.querySelectorAll(".difference strong")].map((e) => e.textContent)).toEqual([
    "Cannot work",
    "Prefers to work",
    "Rest between working days: 10 h",
  ]);
  expect(root.querySelector(".difference small")!.textContent).toContain("Tuesdays");
  expect(root.querySelector(".difference wt-button")?.getAttribute("aria-label")).toBe(
    "Remove: Cannot work on Tuesdays, until 10\u00a0Jan\u00a02026",
  );
  await press('[aria-label="Remove: Cannot work on Tuesdays, until 10\u00a0Jan\u00a02026"]');
  expect(root.activeElement).toBe(root.querySelector("[data-add-rule]"));
  await save();
  expect(request).toHaveBeenCalledWith("/management-api/contracts/ana", "PUT", {
    revision: 1,
    contracts: [original],
    limits: [later, old],
  });
});

it("keeps the two times together on a phone", async () => {
  const size = [innerWidth, innerHeight] as const;
  onTestFinished(() => page.viewport(...size));
  await page.viewport(390, 844);
  const { root } = await show(undefined, "dark", undefined, [
    {
      id: "evening",
      personId: "ana",
      weekdays: [1, 3],
      kind: "cannot",
      startsAt: "17:00",
      endsAt: "19:00",
      fromDate: null,
      untilDate: "2027-06-30",
    },
  ]);
  const line = root.querySelector(".difference small")!;
  const text = document
    .createTreeWalker(line, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) =>
        node.textContent!.includes("17:00") ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP,
    })
    .nextNode()!;
  const range = document.createRange();
  range.setStart(text, text.textContent!.indexOf("17:00"));
  range.setEnd(text, text.textContent!.indexOf("19:00") + 5);
  expect(range.getClientRects()).toHaveLength(1);
});

it("offers both weekly rest and consecutive days as custom limits", async () => {
  const { press, ready, root, el } = await show();
  await press("[data-add-rule]");
  await ready();
  const select =
    root.querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox[name=rule]")!;
  expect(select.options.map((o) => o.value)).toEqual(
    expect.arrayContaining(["daysOff", "maxDaysInRow"]),
  );
  change(select, "daysOff");
  await el.updateComplete;
  root.querySelector("wt-switch[name=daysOff]")!.shadowRoot!.querySelector("input")!.click();
  await el.updateComplete;
  expect(
    root.querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox[name=daysOff]")!.label,
  ).toBe("Days off each week");
  change(root.querySelector("wt-combobox[name=daysOff]")!, "day_and_half");
  await el.updateComplete;
  await press("[data-rule-done]");
  expect(root.textContent).toContain("Days off each week: 1½ days together");
});

it("names the unit in a custom run limit", async () => {
  await show();
  expect([1, 6].map((maxDaysInRow) => customRules({ maxDaysInRow })[0]!.text)).toEqual([
    "Most days in a row: 1 day",
    "Most days in a row: 6 days",
  ]);
});

it("offers one stretch and edits night hours as a single custom rule", async () => {
  const { press, ready, root, el } = await show();
  await press("[data-add-rule]");
  await ready();
  const select =
    root.querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox[name=rule]")!;
  expect(select.options.map((o) => o.value)).toEqual(
    expect.arrayContaining(["maxStretchMinutes", "night"]),
  );
  change(select, "night");
  await el.updateComplete;
  expect(root.querySelector("wt-switch[name=night]")).toBeNull();
  root
    .querySelector("wt-switch[name=extraBasisPoints]")!
    .shadowRoot!.querySelector("input")!
    .click();
  await el.updateComplete;
  const amount = root.querySelector("wt-price-input[name=extraBasisPoints]")!;
  expect(
    root.querySelector("wt-switch[name=warn]")!.getBoundingClientRect().top -
      amount.getBoundingClientRect().bottom,
  ).toBeGreaterThan(0);
  change(amount, "25");
  await el.updateComplete;
  change(root.querySelector("wt-input[name=startMinute]")!, "21:00");
  await el.updateComplete;
  const end = root.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=endMinute]")!;
  change(end, "21:00");
  await el.updateComplete;
  expect(end.error).toBe("");
  end.dispatchEvent(new FocusEvent("focusout"));
  await el.updateComplete;
  expect(end.error).toBe("Start and end times must differ.");
  change(end, "05:00");
  await el.updateComplete;
  root.querySelector("wt-switch[name=warn]")!.shadowRoot!.querySelector("input")!.click();
  await el.updateComplete;
  await press("[data-rule-done]");
  expect(root.textContent).toContain(
    "Night hours: 21:00–\u206005:00 · Warns about night shifts · 25% more at night",
  );
  expect(root.textContent).toContain("Floor: Not checked");
});

it("adds time off without a Check switch and removes the extra hours override", async () => {
  const { press, ready, root, el } = await show();
  await press("[data-add-rule]");
  await ready();
  const select =
    root.querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox[name=rule]")!;
  expect(select.options.map((o) => o.value)).toContain("extraHours");
  expect(select.options.find((o) => o.value === "extraHours")?.label).toBe("Extra hours");
  change(select, "extraHours");
  await el.updateComplete;
  expect(root.querySelector("wt-switch[name=extraHours]")).toBeNull();
  change(root.querySelector("wt-segmented-control[name=extraHours]")!, "time_off");
  await el.updateComplete;
  expect(root.querySelector("[name=backMinutesPerHour]")!.hasAttribute("hide-label")).toBe(false);
  expect(
    root.querySelector<HTMLElementTagNameMap["wt-number-stepper"]>("[name=backMinutesPerHour]")!
      .value,
  ).toBe("1");
  change(root.querySelector("[name=months]")!, "6");
  await el.updateComplete;
  await press("[data-rule-done]");
  expect(root.textContent).toContain("Extra hours: Time off · 1 h · 6 months");
  await press('[aria-label="Remove: Extra hours: Time off · 1 h · 6 months"]');
  await press("[data-add-rule]");
  await ready();
  expect(
    root
      .querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox[name=rule]")!
      .options.map((o) => o.value),
  ).toContain("extraHours");
});

it.each([
  ["holidayDays", "23", "Holidays a year: 23 days"],
  ["fullTimeYearMinutes", "1800", "Full-time hours in a year: 1,800 h"],
])("adds and removes %s without a Check switch", async (key, value, line) => {
  const { press, ready, root, el } = await show();
  await press("[data-add-rule]");
  await ready();
  const select =
    root.querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox[name=rule]")!;
  expect(select.options.map((o) => o.value)).toContain(key);
  change(select, key);
  await el.updateComplete;
  expect(root.querySelector("wt-switch[name=" + key + "]")).toBeNull();
  expect(root.querySelector("[name=" + key + "]")!.hasAttribute("hide-label")).toBe(false);
  change(root.querySelector("[name=" + key + "]")!, value);
  await el.updateComplete;
  await press("[data-rule-done]");
  expect(root.textContent).toContain(line);
  await press('[aria-label="Remove: ' + line + '"]');
  expect(root.textContent).not.toContain(line);
});

it("uses the contract's holiday allowance for its annual estimate without pay access", async () => {
  const { root, el, press, ready } = await show([
    { ...original, terms: [{ ...first, differences: { holidayDays: 23 } }] },
  ]);
  await press("[data-add-rule]");
  await ready();
  change(root.querySelector("[name=rule]")!, "fullTimeYearMinutes");
  await el.updateComplete;
  const field = root.querySelector("[name=fullTimeYearMinutes]")!;
  expect(field.shadowRoot!.querySelector("input")!.placeholder).toBe("1,861");
});

it("adds a public holiday premium to the contract", async () => {
  const { press, ready, root, el } = await show();
  await press("[data-add-rule]");
  await ready();
  const select =
    root.querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox[name=rule]")!;
  expect(select.options.map((o) => o.value)).toContain("holidayExtraBasisPoints");
  change(select, "holidayExtraBasisPoints");
  await el.updateComplete;
  root
    .querySelector("wt-switch[name=holidayExtraBasisPoints]")!
    .shadowRoot!.querySelector("input")!
    .click();
  await el.updateComplete;
  expect(root.textContent).toContain("No extra pay");
  const premium = root.querySelector("wt-price-input[name=holidayExtraBasisPoints]")!;
  expect(premium.getAttribute("label")).toBe("Percentage");
  expect(premium.hasAttribute("hide-label")).toBe(false);
  change(premium, "74.99");
  await el.updateComplete;
  expect(root.textContent).toContain("The law asks for 75% more, or another day off.");
  const note = [...root.querySelectorAll('[role="status"]')].find((node) =>
    node.textContent?.includes("The law asks for 75% more"),
  );
  expect(note).toBeDefined();
  expect(getComputedStyle(note!).fontSize).toBe("12px");
  await press("[data-rule-done]");
  expect(root.textContent).toContain("Extra pay on public holidays: 74.99%");
});

it("offers notice in whole days and keeps the chosen minimum on this contract", async () => {
  const { press, root, ready, el } = await show();
  await press("[data-add-rule]");
  await ready();
  const select =
    root.querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox[name=rule]")!;
  expect(select.options.map((o) => o.value)).toContain("noticeDays");
  change(select, "noticeDays");
  await el.updateComplete;
  root.querySelector("wt-switch[name=noticeDays]")!.shadowRoot!.querySelector("input")!.click();
  await el.updateComplete;
  const field = root.querySelector("wt-number-stepper[name=noticeDays]")!;
  expect(field).toMatchObject({ min: 1, max: 60, step: 1, unit: "days" });
  change(field, "5");
  await el.updateComplete;
  await press("[data-rule-done]");
  expect(root.textContent).toContain("Notice of the rota: At least 5 days");
});

it("lets one contract count public holidays against leave without changing the profile", async () => {
  const { press, root, el, save, ready, apply, request } = await show();
  await press("[data-add-rule]");
  await ready();
  change(root.querySelector("[name=rule]")!, "publicHolidaysUseLeave");
  await el.updateComplete;
  root
    .querySelector("wt-switch[name=publicHolidaysUseLeave]")!
    .shadowRoot!.querySelector("input")!
    .click();
  await el.updateComplete;
  await press("[data-rule-done]");
  expect(root.textContent).toContain("Public holidays use up holiday days: Yes");
  expect(root.textContent).toContain("Floor: No");
  await save();
  await ready();
  await apply();
  expect(request).toHaveBeenCalledWith("/management-api/contracts/ana", "PUT", {
    revision: 1,
    contracts: [
      {
        ...original,
        terms: [
          first,
          {
            ...first,
            id: null,
            startsOn: "2026-01-10",
            differences: { ...first.differences, publicHolidaysUseLeave: true },
          },
        ],
      },
    ],
  });
});

it("keeps following the profile when Done leaves the holiday switch unchanged", async () => {
  const { press, root, el, ready, button } = await show();
  await press("[data-add-rule]");
  await ready();
  change(root.querySelector("[name=rule]")!, "publicHolidaysUseLeave");
  await el.updateComplete;
  await press("[data-rule-done]");
  expect(button.disabled).toBe(true);
  expect(root.textContent).not.toContain("Public holidays use up holiday days: No");
});

it("can explicitly give one person the allowance and set a separate paid limit", async () => {
  const { press, root, save, ready, apply, request, el } = await show();
  for (const key of ["allowanceEnabled", "maxPaidYearMinutes"]) {
    await press("[data-add-rule]");
    await ready();
    const select =
      root.querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox[name=rule]")!;
    expect(select.options.map((o) => o.value)).toContain(key);
    change(select, key);
    await el.updateComplete;
    const toggle = root.querySelector<HTMLElementTagNameMap["wt-switch"]>(
      "wt-switch[name=" + key + "]",
    )!;
    if (!toggle.checked) toggle.shadowRoot!.querySelector("input")!.click();
    await el.updateComplete;
    if (key === "maxPaidYearMinutes") {
      change(root.querySelector("wt-number-stepper[name=maxPaidYearMinutes]")!, "35.5");
      await el.updateComplete;
    }
    await press("[data-rule-done]");
  }
  await save();
  await ready();
  await apply();
  expect(request).toHaveBeenCalledWith("/management-api/contracts/ana", "PUT", {
    revision: 1,
    contracts: [
      {
        ...original,
        terms: [
          first,
          {
            ...first,
            id: null,
            startsOn: "2026-01-10",
            differences: { minRestMinutes: 600, allowanceEnabled: true, maxPaidYearMinutes: 2130 },
          },
        ],
      },
    ],
  });
});

it.each([
  { fullTime: true, expected: true },
  { fullTime: false, expected: false },
  { fullTime: true, expected: false, paid: true },
  { fullTime: true, expected: false, disabled: true },
  { fullTime: true, expected: false, empty: true },
  { fullTime: true, expected: true, neutral: true },
])(
  "keeps the inherited allowance on Done for %j",
  async ({ fullTime, expected, paid, disabled, empty, neutral }) => {
    const figures = {
      ...getCountryPack("ES")!.work!.profileStart,
      allowanceEnabled: disabled ? false : neutral || !fullTime ? true : null,
      ...(empty && { yearToleranceBasisPoints: null }),
    };
    const { root, press, ready, el } = await show(
      [
        {
          ...original,
          terms: [
            {
              ...first,
              fullTime,
              differences: paid
                ? { extraHours: { ...figures.extraHours, kind: "paid" } }
                : first.differences,
            },
          ],
        },
      ],
      "light",
      undefined,
      [],
      false,
      {
        countryCode: neutral ? "" : "ES",
        profiles: [
          {
            id: "floor",
            name: "Floor",
            versions: [{ id: "start", startsOn: "0001-01-01", figures }],
          },
        ],
      },
    );
    await press("[data-add-rule]");
    await ready();
    change(root.querySelector("[name=rule]")!, "allowanceEnabled");
    await el.updateComplete;
    const toggle = root.querySelector<HTMLElementTagNameMap["wt-switch"]>(
      "wt-switch[name=allowanceEnabled]",
    )!;
    expect(toggle.checked).toBe(expected);
    expect(toggle.closest("wt-modal")!.querySelector("dd")!.textContent).toContain(
      expected ? "Yes" : "No",
    );
    await press("[data-rule-done]");
    expect(root.querySelectorAll("[data-remove-rule]")).toHaveLength(1);
  },
);

it("names the part-time year separately using the pack's term", async () => {
  const { root, press, ready } = await show();
  setLocale("es");
  await press("[data-add-rule]");
  await ready();
  const options = root.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=rule]")!.options;
  const label = options.find((o) => o.value === "maxAdditionalYearBasisPoints")!.label;
  const part = getCountryPack("ES")!.additionalYearLabel!.es;
  expect(label).toContain(part);
  expect(label).not.toBe(part);
});

it("names the part-time year in contract Changes and the planned change", async () => {
  const terms = [first, planned].map((row, i) => ({
    ...row,
    differences: { maxAdditionalYearBasisPoints: i ? 2500 : 3000 },
  }));
  const { root, el, type, save } = await show([{ ...original, terms }]);
  setLocale("es");
  await type("hours", "20");
  const label = getCountryPack("ES")!.additionalYearLabel!.es;
  expect(root.querySelector("wt-menu-row")!.description).toContain(label);
  await save();
  await el.updateComplete;
  expect(root.querySelectorAll("wt-modal")[1]!.textContent).toContain(label);
});

it("identifies part time outside the card even without a country term", async () => {
  await show();
  setLocale("es");
  expect(customRules({ maxAdditionalYearBasisPoints: 2500 })[0]!.text).toContain(
    contractsText("partYear"),
  );
});
