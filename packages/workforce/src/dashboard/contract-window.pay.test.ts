import { userEvent } from "vitest/browser";
import { codeMessage } from "@waitron/dashboard-kit";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { expect, it } from "vitest";
import { first, original, planned, show } from "../../test/contract-window.js";

function showPaid(terms: typeof original.terms) {
  return show([{ ...original, terms }], "light", undefined, [], true);
}

const hourly = {
  unit: "hour" as const,
  amountCents: 1250,
  paymentsPerYear: null,
  extraHourCents: null,
  socialSecurityBasisPoints: null,
  toCheck: false,
};
it.each([true, false])(
  "shows the wage for each change only with pay access (%s)",
  async (allowed) => {
    const terms = [
      { ...first, pay: { ...hourly, amountCents: 1100 } },
      { ...planned, pay: hourly },
    ];
    const { root, type, save, ready, apply, request } = await show(
      [{ ...original, terms: allowed ? terms : [first, planned] }],
      "light",
      undefined,
      [],
      allowed,
    );
    expect(!!root.querySelector('wt-price-input[name="rate"]')).toBe(allowed);
    expect(!!root.querySelector("wt-sum-lines")).toBe(allowed);
    const changes = [...root.querySelectorAll("wt-menu-row")].map((row) => row.description);
    expect(changes).toContain(
      allowed
        ? "36 h · Floor · €12.50 an hour\nRest between working days: 10 h → 12 h"
        : "36 h · Floor\nRest between working days: 10 h → 12 h",
    );
    expect(changes).toContain(allowed ? "40 h · Floor · €11.00 an hour" : "40 h · Floor");
    await type("hours", "20");
    await save();
    await ready();
    expect(root.textContent).toContain(
      allowed ? "36 h, Floor, €12.50 an hour, 12 h rest" : "36 h, Floor, 12 h rest",
    );
    if (!allowed) {
      await apply();
      expect(request).toHaveBeenCalledWith("/management-api/contracts/ana", "PUT", {
        revision: 1,
        contracts: [
          {
            ...original,
            terms: [
              first,
              { ...first, startsOn: "2026-01-10", id: null, minutesPerWeek: 1200 },
              planned,
            ],
          },
        ],
      });
    }
  },
);

it("shows the planned raise on a later hours change before saving both contracts", async () => {
  const terms = [
    { ...first, pay: { ...hourly, amountCents: 1100 } },
    { ...planned, pay: hourly },
  ];
  const { root, type, press, ready, apply } = await show(
    [{ ...original, endDate: "2026-03-01", terms }],
    "light",
    undefined,
    [],
    true,
  );
  await type("hours", "22");
  await press("[data-add]");
  await ready();
  await type("applies", "2026-02-10");
  await apply();
  expect([...root.querySelectorAll("wt-menu-row")].map((row) => row.description)).toEqual([
    "22 h · Floor · €12.50 an hour",
    "36 h · Floor · €12.50 an hour\nRest between working days: 10 h → 12 h",
    "40 h · Floor · €11.00 an hour",
  ]);
});

it("sends a payment count only for monthly wages and leaves review flags to the server", async () => {
  const wage = { amountCents: 1250, extraHourCents: null, socialSecurityBasisPoints: 0 };
  const terms = [
    { ...first, pay: { ...wage, unit: "hour" as const } },
    {
      ...planned,
      pay: { ...wage, unit: "month" as const, amountCents: 150000, paymentsPerYear: 14 },
    },
    {
      ...planned,
      id: "third",
      startsOn: "2026-03-01",
      pay: { ...wage, unit: "year" as const, amountCents: 2240000 },
    },
  ];
  const loaded = terms.map((row) => ({
    ...row,
    pay: { paymentsPerYear: null, ...row.pay, toCheck: row.pay.unit === "month" },
  }));
  const { type, save, request } = await showPaid(loaded);
  await type("ends", "2026-12-31");
  await save();
  expect(request).toHaveBeenCalledWith("/management-api/contracts/ana", "PUT", {
    revision: 1,
    contracts: [{ ...original, endDate: "2026-12-31", terms }],
  });
});

it("keeps the displayed wage without asking for a date or confirming a planned raise", async () => {
  const wage = {
    unit: "month" as const,
    amountCents: 150000,
    paymentsPerYear: 14,
    extraHourCents: null,
    socialSecurityBasisPoints: null,
  };
  const raise = { ...wage, amountCents: 160000 };
  const terms = [
    { ...first, pay: { ...wage, toCheck: true } },
    { ...planned, pay: { ...raise, toCheck: true } },
  ];
  const { root, press, save, request } = await showPaid(terms);
  expect(root.textContent).toContain("Hours changed, check the pay");
  expect(root.querySelector("[data-keep-pay]")?.textContent?.trim()).toBe("Keep this pay");
  await press("[data-keep-pay]");
  expect(root.textContent).not.toContain("Hours changed, check the pay");
  await save();
  expect(request).toHaveBeenCalledWith("/management-api/contracts/ana", "PUT", {
    revision: 1,
    contracts: [
      {
        ...original,
        terms: [
          { ...first, pay: wage, keepPay: true },
          { ...planned, pay: raise },
        ],
      },
    ],
  });
});

it.each([
  [null, "0", 0],
  [0, "", null],
  [0, "31.47", 3147],
  [0, "031.47", 3147],
] as const)(
  "changes a personal percentage from %s to '%s' after a raise",
  async (before, input, after) => {
    const wage = {
      unit: "hour" as const,
      amountCents: 1250,
      extraHourCents: null,
      socialSecurityBasisPoints: before,
    };
    const raise = { ...wage, amountCents: 1400 };
    const terms = [
      { ...first, pay: wage },
      { ...planned, pay: raise },
    ];
    const loaded = terms.map((row) => ({
      ...row,
      pay: { ...row.pay, paymentsPerYear: null, toCheck: false },
    }));
    const { root, type, save, ready, apply, request } = await showPaid(loaded);
    const rate = root.querySelector(
      'wt-price-input[name="rate"]',
    ) as HTMLElementTagNameMap["wt-price-input"];
    expect(rate?.inherited?.value).toBe("32.23");
    expect(rate.value).toBe(before === null ? "" : "0.00");
    await type("rate", input);
    const cost = root.querySelector("wt-sum-lines");
    expect(cost?.totalLabel).toBe("One hour of work costs");
    expect(cost?.total).toBe(after === 0 ? "€12.50" : after === null ? "€16.53" : "€16.43");
    expect(cost?.lines.map((line) => line.label)).toEqual([
      "Hourly wage",
      ...(after === 0
        ? []
        : [after === null ? "Social security, 32.23%" : "Social security, 31.47%"]),
    ]);
    await save();
    await ready();
    await type("applies", "2026-02-10");
    await apply();
    expect(request).toHaveBeenCalledWith("/management-api/contracts/ana", "PUT", {
      revision: 1,
      contracts: [
        {
          ...original,
          terms: [
            ...terms,
            {
              ...planned,
              id: null,
              startsOn: "2026-02-10",
              pay: { ...raise, socialSecurityBasisPoints: after },
            },
          ],
        },
      ],
    });
  },
);

it("keeps an invalid personal rate visible when editing the end date and refuses to save", async () => {
  const { root, type, save, request } = await showPaid([{ ...first, pay: hourly }]);
  await type("rate", "100.01");
  await type("ends", "2026-12-31");
  await save();
  expect(
    root.querySelector<HTMLElementTagNameMap["wt-price-input"]>('[name="rate"]')?.error,
  ).toContain("100");
  expect(request).not.toHaveBeenCalled();
});

it("keeps the other pay fields while replacing a wage or switching units", async () => {
  const pay = {
    ...hourly,
    unit: "month" as const,
    paymentsPerYear: 15,
    extraHourCents: 1700,
    socialSecurityBasisPoints: 0,
  };
  const { root, type, el } = await showPaid([{ ...first, pay }]);
  const value = (name: string) =>
    root.querySelector<HTMLElement & { value: string }>(`[name="${name}"]`)?.value;
  await type("wage", "");
  await type("wage", "1600");
  expect(value("payments")).toBe("15");
  root.querySelector('[name="unit"]')!.shadowRoot!.querySelector("button")!.click();
  await el.updateComplete;
  expect(value("extra")).toBe("17.00");
  expect(value("rate")).toBe("0.00");
});

it("clears the wage on a unit change and dates the replacement without a monthly count", async () => {
  const pay = { ...hourly, unit: "month" as const, amountCents: 150000, paymentsPerYear: 15 };
  const { root, el, type, save, ready, apply, request } = await showPaid([{ ...first, pay }]);
  const wage = () => root.querySelector<HTMLElementTagNameMap["wt-price-input"]>('[name="wage"]');
  expect(wage()?.value).toBe("1500.00");
  const unit = root.querySelector("wt-segmented-control[name=unit]");
  expect(unit?.getAttribute("label")).toBe("Paid by");
  expect(unit?.hasAttribute("hide-label")).toBe(false);
  expect(wage()?.nextElementSibling).toBe(unit);
  expect(
    root.querySelector<HTMLElementTagNameMap["wt-number-stepper"]>('[name="payments"]')?.value,
  ).toBe("15");
  root.querySelector('[name="unit"]')!.shadowRoot!.querySelector("button")!.click();
  await el.updateComplete;
  expect(wage()?.value).toBe("");
  expect(root.querySelector("wt-sum-lines")).toBeNull();
  expect(wage()?.label).toBe("Gross wage before holiday pay");
  expect(root.querySelector('[name="payments"]')).toBeNull();
  await save();
  expect(wage()?.error).toBe(EMPTY_REQUIRED);
  await type("wage", "12.35");
  await save();
  await ready();
  await apply();
  expect(request).toHaveBeenCalledWith("/management-api/contracts/ana", "PUT", {
    revision: 1,
    contracts: [
      {
        ...original,
        terms: [
          {
            ...first,
            pay: {
              unit: "month",
              amountCents: 150000,
              paymentsPerYear: 15,
              extraHourCents: null,
              socialSecurityBasisPoints: null,
            },
          },
          {
            ...first,
            id: null,
            startsOn: "2026-01-10",
            pay: {
              unit: "hour",
              amountCents: 1235,
              extraHourCents: null,
              socialSecurityBasisPoints: null,
            },
          },
        ],
      },
    ],
  });
});

it.each(["new", "existing", "correction"] as const)(
  "keeps the wage typed in this window when Paid by changes (%s)",
  async (kind) => {
    const { root, el, type, press, ready, save, apply, request } = await show(
      kind === "new" ? [] : [{ ...original, terms: [first, { ...planned, pay: hourly }] }],
      "light",
      undefined,
      [],
      true,
    );
    if (kind === "correction") {
      await press("wt-menu-row");
      await ready();
    }
    const last = (name: string) =>
      [...root.querySelectorAll<HTMLElement & { value: string }>(`[name="${name}"]`)].at(-1)!;
    const paidBy = async (index: number) => {
      last("unit").shadowRoot!.querySelectorAll("button")[index]!.click();
      await el.updateComplete;
    };
    await type("wage", "1500");
    for (const unit of [2, 0, 1]) {
      await paidBy(unit);
      expect(last("wage").value).toBe("1500");
    }
    if (kind === "new") {
      last("full").shadowRoot!.querySelector("button")!.click();
      await el.updateComplete;
      await type("hours", "40");
    }
    if (kind === "correction") await press("[data-done]");
    await save();
    if (kind === "existing") {
      await ready();
      await apply();
    }
    const [, , body] = request.mock.calls[0] as unknown as [
      string,
      string,
      { contracts: { terms: { pay: unknown }[] }[] },
    ];
    expect(body.contracts[0]!.terms[kind === "new" ? 0 : 1]!.pay).toEqual({
      unit: "month",
      amountCents: 150000,
      paymentsPerYear: 14,
      extraHourCents: null,
      socialSecurityBasisPoints: null,
    });
  },
);

it("clears a saved wage on a unit change in the window that corrects a dated change", async () => {
  const { root, el, press, ready } = await showPaid([first, { ...planned, pay: hourly }]);
  await press("wt-menu-row");
  await ready();
  const last = (name: string) =>
    [...root.querySelectorAll<HTMLElement & { value: string }>(`[name="${name}"]`)].at(-1)!;
  expect(last("wage").value).toBe("12.50");
  last("unit").shadowRoot!.querySelectorAll("button")[1]!.click();
  await el.updateComplete;
  expect(last("wage").value).toBe("");
});

it("has nothing to save once the saved wage is typed back", async () => {
  const { type, button } = await showPaid([{ ...first, pay: hourly }]);
  await type("wage", "13");
  expect(button.disabled).toBe(false);
  await type("wage", "12.50");
  expect(button.disabled).toBe(true);
});

it("returns to an unchanged contract when Month then Hour leaves pay blank", async () => {
  const { root, el, button } = await show([original], "light", undefined, [], true);
  const units = root.querySelector('[name="unit"]')!.shadowRoot!;
  for (const index of [1, 0]) {
    units.querySelectorAll("button")[index]!.click();
    await el.updateComplete;
    expect(button.disabled).toBe(index === 0);
  }
});

it("adds monthly pay to unpaid terms with fourteen payments by default", async () => {
  const { root, el, type, save, ready, apply, request } = await show(
    [original],
    "light",
    undefined,
    [],
    true,
  );
  expect(root.querySelector('[name="unit"]')).toBeTruthy();
  root.querySelector('[name="unit"]')!.shadowRoot!.querySelectorAll("button")[1]!.click();
  await el.updateComplete;
  expect(
    root.querySelector<HTMLElementTagNameMap["wt-number-stepper"]>('[name="payments"]')?.value,
  ).toBe("14");
  expect(root.querySelector('[name="extra"], [name="payments"]')?.getAttribute("name")).toBe(
    "extra",
  );
  await type("wage", "1500");
  expect(root.querySelector("wt-sum-lines")?.total).toBeTruthy();
  await type("hours", "0");
  expect(root.querySelector("wt-sum-lines")).toBeNull();
  await type("hours", "40");
  await type("payments", "16");
  await save();
  await ready();
  await apply();
  expect(Array.from(request.mock.calls[0] ?? [])[2]).toMatchObject({
    contracts: [
      { terms: [first, { pay: { unit: "month", amountCents: 150000, paymentsPerYear: 16 } }] },
    ],
  });
});

it("rejects zero wages and clears the personal rate when pay is removed", async () => {
  const { root, el, type, save, ready, apply, request } = await showPaid([
    { ...first, pay: { ...hourly, socialSecurityBasisPoints: 1234 } },
  ]);
  expect(root.querySelector('[name="wage"]')).toBeTruthy();
  const amount = root.querySelector('[name="wage"]')!.shadowRoot!.querySelector("input")!;
  await type("wage", "0");
  await save();
  expect(
    root.querySelector<HTMLElementTagNameMap["wt-price-input"]>('[name="wage"]')?.error,
  ).toBeTruthy();
  amount.focus();
  await type("wage", "");
  amount.blur();
  await el.updateComplete;
  expect(root.querySelector("wt-menu-row")?.description).toBe("40 h · Floor");
  expect(root.querySelector<HTMLElementTagNameMap["wt-price-input"]>('[name="rate"]')?.value).toBe(
    "",
  );
  await save();
  await ready();
  await apply();
  expect(request).toHaveBeenCalledWith(
    expect.anything(),
    "PUT",
    expect.objectContaining({
      contracts: [
        {
          ...original,
          terms: [expect.anything(), { ...first, id: null, startsOn: "2026-01-10", pay: null }],
        },
      ],
    }),
  );
});

it("corrects a planned wage on its own date", async () => {
  const { root, press, ready, type, save, request } = await showPaid([
    first,
    { ...planned, pay: hourly },
  ]);
  await press("wt-menu-row");
  await ready();
  expect(root.querySelectorAll('[name="wage"]')).toHaveLength(2);
  await type("wage", "13");
  await press("[data-done]");
  await save();
  expect(request).toHaveBeenCalledWith(expect.anything(), "PUT", {
    revision: 1,
    contracts: [
      {
        ...original,
        terms: [
          first,
          {
            ...planned,
            pay: {
              unit: "hour",
              amountCents: 1300,
              extraHourCents: null,
              socialSecurityBasisPoints: null,
            },
          },
        ],
      },
    ],
  });
});

it("keeps a planned raise when the same wage is typed with fewer decimal places", async () => {
  const { type, save, ready, apply, request } = await show(
    [
      {
        ...original,
        terms: [
          { ...first, pay: hourly },
          { ...planned, pay: { ...hourly, amountCents: 1400 } },
        ],
      },
    ],
    "light",
    undefined,
    [],
    true,
  );
  await type("wage", "12.5");
  await type("hours", "20");
  await save();
  await ready();
  await type("applies", "2026-02-10");
  await apply();
  expect(request).toHaveBeenCalledWith(
    expect.anything(),
    "PUT",
    expect.objectContaining({
      contracts: [
        {
          ...original,
          terms: [
            expect.anything(),
            expect.anything(),
            expect.objectContaining({
              minutesPerWeek: 1200,
              pay: expect.objectContaining({ amountCents: 1400 }),
            }),
          ],
        },
      ],
    }),
  );
});

it("saves a new yearly wage typed over a leading zero", async () => {
  const { root, el, type, save, request } = await show([], "light", undefined, [], true);
  root.querySelector('[name="full"]')!.shadowRoot!.querySelector("button")!.click();
  await el.updateComplete;
  await type("hours", "40");
  root.querySelector('[name="unit"]')!.shadowRoot!.querySelectorAll("button")[2]!.click();
  await el.updateComplete;
  await type("wage", "022400");
  await save();
  expect(request).toHaveBeenCalledWith(
    expect.anything(),
    "PUT",
    expect.objectContaining({
      contracts: [
        expect.objectContaining({
          terms: [
            expect.objectContaining({
              pay: {
                unit: "year",
                amountCents: 2240000,
                extraHourCents: null,
                socialSecurityBasisPoints: null,
              },
            }),
          ],
        }),
      ],
    }),
  );
});

it.each([
  [null, "0", 0],
  [1500, "", null],
] as const)(
  "dates an extra hour change from %s to '%s' and shows the ordinary hour",
  async (before, input, after) => {
    const terms = [{ ...first, pay: { ...hourly, extraHourCents: before } }];
    const { root, data, type, save, ready, apply, request } = await showPaid(terms);
    const extra = root.querySelector<HTMLElementTagNameMap["wt-price-input"]>('[name="extra"]');
    expect(extra?.inherited?.value).toBe("12.50");
    expect(extra?.value).toBe(before === null ? "" : "15.00");
    expect(extra?.label).toBe("Extra hour");
    const figures = data.profiles[0]!.versions[0]!.figures;
    figures.extraHours = { ...figures.extraHours, kind: "time_off" };
    await type("wage", "13");
    expect(extra?.label).toBe("Extra hour, if paid");
    expect(extra?.inherited?.value).toBe("13.00");
    await type("wage", "12.50");
    await type("extra", input);
    await save();
    await ready();
    await apply();
    expect(request.mock.calls[0]).toMatchObject([
      "/management-api/contracts/ana",
      "PUT",
      {
        contracts: [
          {
            terms: [
              { pay: { extraHourCents: before } },
              { startsOn: "2026-01-10", pay: { extraHourCents: after } },
            ],
          },
        ],
      },
    ]);
  },
);

it.each(["extra", "rate"])("marks the missing wage when only %s is entered", async (name) => {
  const { root, type, save } = await show([original], "light", undefined, [], true);
  await type(name, "0");
  await save();
  expect(root.querySelector<HTMLElementTagNameMap["wt-price-input"]>('[name="wage"]')?.error).toBe(
    EMPTY_REQUIRED,
  );
  expect(root.querySelector('[name="wage"]')!.shadowRoot!.querySelector("input")!.required).toBe(
    true,
  );
  expect(root.querySelector("[data-apply]")).toBeNull();
});

it("keeps the pay warning separate from the planned change sentence", async () => {
  const terms = [first, { ...planned, pay: { ...hourly, toCheck: true } }];
  const { root, type, save, ready } = await showPaid(terms);
  await type("hours", "20");
  await save();
  await ready();
  expect(root.textContent).toContain("36 h, Floor, €12.50 an hour, 12 h rest");
  expect(root.querySelector("wt-menu-row")?.description).toContain(
    "\nHours changed, check the pay",
  );
});

it("confirms a later change of hours in its own window without changing today's wage", async () => {
  const pay = {
    ...hourly,
    unit: "month" as const,
    amountCents: 150000,
    paymentsPerYear: 14,
    toCheck: true,
  };
  const terms = [
    { ...first, pay: hourly },
    { ...planned, pay },
  ];
  const { root, press, ready, save, request } = await showPaid(terms);
  expect(root.querySelector("wt-menu-row")?.description).toContain("Hours changed, check the pay");
  expect(root.querySelector("[data-keep-pay]")).toBeNull();
  await press("wt-menu-row");
  await ready();
  await press("[data-keep-pay]");
  expect(root.activeElement).toBe([...root.querySelectorAll('[name="wage"]')].at(-1));
  await press("[data-done]");
  expect(root.querySelector("wt-menu-row")?.description).not.toContain("Hours changed");
  await save();
  expect(request.mock.calls[0]).toMatchObject([
    expect.anything(),
    "PUT",
    {
      contracts: [
        {
          terms: [{ pay: { amountCents: 1250 } }, { keepPay: true, pay: { amountCents: 150000 } }],
        },
      ],
    },
  ]);
});

it("explains the decimal format for both amounts", async () => {
  const { root, type, save } = await show([original], "light", undefined, [], true);
  await type("wage", "1.500");
  await type("extra", "1.500,00");
  await save();
  for (const name of ["wage", "extra"])
    expect(
      root.querySelector<HTMLElementTagNameMap["wt-price-input"]>("[name=" + name + "]")?.error,
    ).toContain("up to two decimals and no thousands separator");
});

it.each([true, false])("restores a removed pay change with another edit (%s)", async (edited) => {
  const { root, press, ready, request, save, type, button } = await show([
    { ...original, terms: [first, planned] },
  ]);
  await press("wt-menu-row");
  await ready();
  await press("[data-remove]");
  if (edited) await type("ends", "2026-04-30");
  request.mockRejectedValueOnce({
    code: "contract.pay_change",
    params: { startsOn: planned.startsOn },
  });
  button.focus();
  await save();
  expect(request).toHaveBeenCalledOnce();
  expect(root.querySelectorAll("wt-menu-row")).toHaveLength(2);
  if (!edited) {
    expect(button.disabled).toBe(true);
    await expect.poll(() => root.activeElement?.id).toBe("changes");
    return;
  }
  expect(root.querySelector("wt-form-actions")!.error).toBe(
    "From 1 Feb 2026 — " + codeMessage("contract.pay_change"),
  );
  button.focus();
  await save();
  expect(request).toHaveBeenLastCalledWith(expect.anything(), "PUT", {
    revision: 1,
    contracts: [{ ...original, endDate: "2026-04-30", terms: [first, planned] }],
  });
});

it("shows only the refusal if no saved change starts on that day", async () => {
  const { root, type, request, save } = await show();
  await type("starts", "2025-12-01");
  request.mockRejectedValueOnce({
    code: "contract.pay_change",
    params: { startsOn: "2025-12-01" },
  });
  await save();
  expect(root.querySelector("wt-form-actions")!.error).toBe(codeMessage("contract.pay_change"));
  expect(root.querySelectorAll("wt-menu-row")).toHaveLength(1);
});

it("ignores payment count after returning to hourly", async () => {
  const { root, el, button, type } = await show([original], "light", undefined, [], true);
  const units = root.querySelector('[name="unit"]')!.shadowRoot!;
  for (const index of [1, 0]) {
    units.querySelectorAll("button")[index]!.click();
    await el.updateComplete;
    if (index) await type("payments", "16");
    expect(button.disabled).toBe(index === 0);
  }
});

it("abandons a monthly wage emptied before leaving the field", async () => {
  const { root, el, button, type } = await show([original], "light", undefined, [], true);
  root.querySelector('[name="unit"]')!.shadowRoot!.querySelectorAll("button")[1]!.click();
  await el.updateComplete;
  const amount = root.querySelector('[name="wage"]')!.shadowRoot!.querySelector("input")!;
  amount.focus();
  await type("wage", "1500");
  await type("wage", "");
  await userEvent.keyboard("{Enter}");
  expect(root.querySelector("[data-apply]")).toBeNull();
  amount.blur();
  await el.updateComplete;
  expect(button.disabled).toBe(true);
});

it("accepts Enter to remove a wage with an extra hour", async () => {
  const { root, type, ready, apply, request } = await showPaid([
    { ...first, pay: { ...hourly, extraHourCents: 1500 } },
  ]);
  root.querySelector('[name="wage"]')!.shadowRoot!.querySelector("input")!.focus();
  await type("wage", "");
  await userEvent.keyboard("{Enter}");
  await ready();
  expect(root.querySelector("[data-apply]")).toBeTruthy();
  await apply();
  expect(request).toHaveBeenCalledWith(
    expect.anything(),
    "PUT",
    expect.objectContaining({
      contracts: [
        expect.objectContaining({
          terms: [expect.anything(), expect.objectContaining({ pay: null })],
        }),
      ],
    }),
  );
});

it("withdraws the extra hour preview while weekly hours are blank with yearly hours", async () => {
  const { root, type, data } = await showPaid([{ ...first, pay: hourly }]);
  data.profiles[0]!.versions[0]!.figures.fullTimeYearMinutes = 106200;
  const extra = root.querySelector<HTMLElementTagNameMap["wt-price-input"]>('[name="extra"]')!;
  expect(extra.inherited).toBeTruthy();
  await type("hours", "");
  expect(extra.inherited).toBeUndefined();
});

it("keeps a personal percentage for a date with a wage after refusing a date without one", async () => {
  const terms = [
    { ...first, pay: hourly },
    { ...planned, pay: null },
  ];
  const { root, type, ready, apply, request, save } = await showPaid(terms);
  await type("rate", "10");
  await save();
  await ready();
  await type("applies", "2026-02-10");
  const date = root.querySelector<HTMLElementTagNameMap["wt-input"]>('[name="applies"]')!;
  expect(date.error).toBe("There is no wage on this date.");
  expect(root.querySelector("[data-apply]")!.hasAttribute("disabled")).toBe(true);
  await type("applies", "2026-01-20");
  expect(date.error).toBe("");
  await apply();
  expect(Array.from(request.mock.calls[0] ?? [])[2]).toMatchObject({
    contracts: [
      {
        terms: [
          expect.anything(),
          { startsOn: "2026-01-20", pay: { socialSecurityBasisPoints: 1000 } },
          { startsOn: planned.startsOn, pay: null },
        ],
      },
    ],
  });
});

it("keeps the payment count when re-entering a monthly wage after leaving it blank", async () => {
  const pay = { ...hourly, unit: "month" as const, paymentsPerYear: 15 };
  const { root, type, el } = await showPaid([{ ...first, pay }]);
  const amount = root.querySelector('[name="wage"]')!.shadowRoot!.querySelector("input")!;
  amount.focus();
  await type("wage", "");
  amount.blur();
  await el.updateComplete;
  await type("wage", "1600");
  expect(
    root.querySelector<HTMLElementTagNameMap["wt-number-stepper"]>(
      "wt-number-stepper[name=payments]",
    )?.value,
  ).toBe("15");
});

it("does not restore a refused change past the end of the shortened contract", async () => {
  const { root, type, press, request, save } = await show([
    { ...original, terms: [first, planned] },
  ]);
  await type("ends", "2026-01-31");
  await press("[data-add]");
  await type("hours", "37");
  root.querySelector("wt-segmented-control")!.shadowRoot!.querySelectorAll("button")[1]!.click();
  request.mockRejectedValueOnce({
    code: "contract.pay_change",
    params: { startsOn: planned.startsOn },
  });
  await save();
  expect(request).toHaveBeenCalledOnce();
  expect(root.querySelector("wt-form-actions")!.error).toBe(codeMessage("contract.pay_change"));
  await save();
  expect(Array.from(request.mock.calls[1] ?? [])[2]).toMatchObject({
    contracts: [{ endDate: "2026-01-31", terms: [first] }, { startDate: planned.startsOn }],
  });
});

it("prices the person's own year and uses their extra-hour arrangement", async () => {
  const { root } = await showPaid([
    {
      ...first,
      pay: { ...hourly, unit: "year", amountCents: 3600000, socialSecurityBasisPoints: 0 },
      differences: {
        fullTimeYearMinutes: 108000,
        extraHours: { kind: "time_off", backMinutesPerHour: 60, months: 0 },
      },
    },
  ]);
  expect.soft(root.querySelector("wt-sum-lines")?.total).toBe("€20.00");
  expect(root.querySelector<HTMLElementTagNameMap["wt-price-input"]>('[name="extra"]')?.label).toBe(
    "Extra hour, if paid",
  );
});

it.each([
  ["extra", "12,345", "up to two decimals"],
  ["payments", "17", "12"],
  ["rate", "101", "100"],
])("marks a wrong %s on leaving its field, before any Save", async (name, value, reason) => {
  const pay = { ...hourly, unit: "month" as const, amountCents: 150000, paymentsPerYear: 14 };
  const { root, el, type } = await showPaid([{ ...first, pay }]);
  const field = root.querySelector<HTMLElementTagNameMap["wt-price-input"]>(`[name="${name}"]`)!;
  await type(name, value);
  expect(field.error).toBe("");
  field.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  await el.updateComplete;
  expect(field.error).toContain(reason);
});
