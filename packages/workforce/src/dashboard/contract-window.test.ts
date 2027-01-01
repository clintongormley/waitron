import { registerCodeMessages } from "@waitron/dashboard-kit";
import { it, expect } from "vitest";
import { first, original, planned, show } from "../../test/contract-window.js";

const url = "/management-api/contracts/ana";
it("changes Ana's hours from the chosen date without rewriting January or losing her rules", async () => {
  const { root, request, type, save, apply, ready } = await show();
  await type("hours", "20");
  await save();
  await ready();
  expect(request).not.toHaveBeenCalled();
  expect(root.querySelector<HTMLElementTagNameMap["wt-input"]>('[name="applies"]')!.value).toBe(
    "2026-01-10",
  );
  await type("applies", "2026-01-15");
  await apply();
  expect(request).toHaveBeenCalledWith(url, "PUT", {
    revision: 1,
    contracts: [
      {
        ...original,
        terms: [first, { ...first, id: null, minutesPerWeek: 1200, startsOn: "2026-01-15" }],
      },
    ],
  });
});
it("names the next change and its rest until the selected day reaches that change", async () => {
  const later = {
    ...planned,
    differences: { ...planned.differences, daysOff: "two_together" as const, maxDaysInRow: 1 },
  };
  const { root, type, save, ready } = await show([{ ...original, terms: [first, later] }]);
  await type("hours", "20");
  await save();
  await ready();
  expect(root.textContent).toContain("36 h");
  expect(root.textContent).toMatch(/12 h.*rest|Rest.*12 h/i);
  expect(root.textContent).toContain("36 h, Floor, 12 h rest between working days");
  expect(root.textContent).toContain(
    "Days off each week: 2 days together, Most days in a row: 1 day",
  );
  await type("applies", planned.startsOn);
  expect(root.textContent).not.toContain("already planned");
});
it.each([
  ["starts", "2025-12-01"],
  ["ends", "2026-01-31"],
])("saves %s directly and shows the dated rows before saving", async (name, date) => {
  const { root, request, type, save } = await show([{ ...original, terms: [first, planned] }]);
  await type(name, date);
  const startDate = name === "starts" ? date : first.startsOn;
  const terms = name === "starts" ? [{ ...first, startsOn: date }, planned] : [first];
  expect(root.querySelectorAll("wt-menu-row")).toHaveLength(terms.length);
  await save();
  expect(request).toHaveBeenCalledWith(url, "PUT", {
    revision: 1,
    contracts: [{ ...original, startDate, endDate: name === "ends" ? date : null, terms }],
  });
});
it("corrects only March and waits for Save", async () => {
  const march = { ...planned, id: "march", startsOn: "2026-03-01", minutesPerWeek: 1440 };
  const { root, press, type, save, ready, request } = await show([
    { ...original, terms: [first, planned, march] },
  ]);
  await press("wt-menu-row");
  await ready();
  expect(
    [...root.querySelectorAll("wt-modal")].at(-1)!.querySelector('[name="starts"]'),
  ).toBeNull();
  await type("hours", "24.5");
  await press("[data-done]");
  expect(request).not.toHaveBeenCalled();
  await save();
  expect(request).toHaveBeenCalledWith(url, "PUT", {
    revision: 1,
    contracts: [{ ...original, terms: [first, planned, { ...march, minutesPerWeek: 1470 }] }],
  });
});
it("keeps a removed future change local until Save", async () => {
  const { root, press, ready, request } = await show([{ ...original, terms: [first, planned] }]);
  await press("wt-menu-row");
  await ready();
  await press("[data-remove]");
  expect(root.querySelectorAll("wt-menu-row")).toHaveLength(1);
  await press("[data-cancel]");
  expect(request).not.toHaveBeenCalled();
});
it("adds a contract after January without losing the one that ended", async () => {
  const ended = { ...original, endDate: "2026-01-31" };
  const { root, press, type, request, save } = await show([ended]);
  await press("[data-add]");
  await type("starts", "2026-02-01");
  await type("hours", "37.5");
  root.querySelector("wt-segmented-control")!.shadowRoot!.querySelectorAll("button")[1]!.click();
  await save();
  expect(request).toHaveBeenCalledWith(url, "PUT", {
    revision: 1,
    contracts: [
      ended,
      {
        id: null,
        startDate: "2026-02-01",
        endDate: null,
        terms: [
          {
            id: null,
            startsOn: "2026-02-01",
            minutesPerWeek: 2250,
            fullTime: false,
            profileId: null,
            differences: {},
          },
        ],
      },
    ],
  });
});
it("keeps refused hours until Reload reads the new revision", async () => {
  const { root, press, type, request, save, apply, data, ready } = await show();
  request
    .mockRejectedValueOnce({ code: "contract.changed" })
    .mockResolvedValueOnce({ ...data, revision: 3 });
  await type("hours", "20");
  await save();
  await ready();
  await apply();
  expect(root.querySelector("wt-number-stepper")!.value).toBe("20");
  expect(root.querySelector("wt-form-actions")!.error).toContain("Someone changed");
  await press("[data-reload]");
  expect(request).toHaveBeenLastCalledWith(url, "GET");
  expect(root.querySelector("wt-number-stepper")!.value).toBe("40");
});
it("moves the focus from Reload to the window's heading", async () => {
  const { root, type, request, save, apply, data, ready } = await show();
  request
    .mockRejectedValueOnce({ code: "contract.changed" })
    .mockResolvedValueOnce({ ...data, revision: 3 });
  await type("hours", "20");
  await save();
  await ready();
  await apply();
  const reload = () => root.querySelector<HTMLElement>("[data-reload]");
  await expect.poll(reload).toBeTruthy();
  reload()!.focus();
  expect(root.activeElement).toBe(reload());
  reload()!.click();
  await expect.poll(reload).toBeNull();
  await expect
    .poll(() => root.querySelector("wt-modal")!.shadowRoot!.activeElement?.localName)
    .toBe("h2");
});
it("keeps a start refused for a closed month beside its explanation until edited", async () => {
  registerCodeMessages({
    "contract.start_closed": { en: "Closed month", es: "Closed month" },
  });
  const { root, type, save, request } = await show();
  request.mockRejectedValueOnce({ code: "contract.start_closed" });
  await type("starts", "2026-01-05");
  await save();
  const start = root.querySelector<HTMLElementTagNameMap["wt-input"]>('[name="starts"]')!;
  expect(start.error).toBe("Closed month");
  expect(start.value).toBe("2026-01-05");
  expect(root.querySelector("wt-modal")!.open).toBe(true);
  await type("starts", "2026-01-01");
  expect(start.error).toBe("");
});
it("shows the other contract's dates beside Start date on overlap", async () => {
  const { root, type, save, request } = await show();
  request.mockRejectedValueOnce({
    code: "contract.overlaps",
    params: { startDate: "2025-11-01", endDate: "2025-12-31" },
  });
  await type("starts", "2025-12-01");
  await save();
  expect(root.querySelector("wt-input")!.error).toMatch(/1\sNov.*31\sDec/);
  expect(root.querySelector("wt-modal")!.open).toBe(true);
});
it("starts empty today and marks working time and hours after a save attempt", async () => {
  const { root, type, save, request } = await show([]);
  expect(root.querySelector("wt-input")!.value).toBe("2026-01-10");
  expect(root.querySelector("wt-number-stepper")!.value).toBe("");
  expect(root.querySelector("wt-combobox")!.options[0]?.value).toBe("");
  await type("starts", "2026-01-09");
  await save();
  expect(root.querySelector("wt-form-actions")!.error).toBe("2 fields are not valid.");
  expect(request).not.toHaveBeenCalled();
});
it("corrects a future contract directly, without marking ended terms as current", async () => {
  const future = { ...original, id: "next", startDate: planned.startsOn, terms: [planned] };
  const { root, type, save, request } = await show([
    { ...original, endDate: "2026-01-09" },
    future,
  ]);
  expect(root.querySelector("wt-number-stepper")!.value).toBe("36");
  expect([...root.querySelectorAll("wt-menu-row")].map((r) => r.value)).toEqual(["", ""]);
  await type("hours", "0");
  await save();
  expect(request).toHaveBeenCalledWith(url, "PUT", {
    revision: 1,
    contracts: [
      { ...original, endDate: "2026-01-09" },
      { ...future, terms: [{ ...planned, minutesPerWeek: 0 }] },
    ],
  });
});
it("removes the first future change by moving the start to the next terms", async () => {
  const next = { ...planned, id: "next", startsOn: "2026-03-01" };
  const future = { ...original, startDate: planned.startsOn, terms: [planned, next] };
  const { root, press, ready, save, request, el } = await show([future]);
  root.querySelectorAll("wt-menu-row")[1]!.shadowRoot!.querySelector("button")!.click();
  await el.updateComplete;
  await ready();
  await press("[data-remove]");
  await save();
  expect(request).toHaveBeenCalledWith(url, "PUT", {
    revision: 1,
    contracts: [{ ...future, startDate: next.startsOn, terms: [next] }],
  });
});
it("removes a sole future contract without saving a blank replacement", async () => {
  const future = { ...original, startDate: planned.startsOn, terms: [planned] };
  const { press, ready, save, request } = await show([future]);
  await press("wt-menu-row");
  await ready();
  await press("[data-remove]");
  await save();
  expect(request).toHaveBeenCalledWith(url, "PUT", { revision: 1, contracts: [] });
});
it("keeps the original terms id when correcting a moved first day", async () => {
  const { press, ready, type, save, request } = await show();
  await type("starts", "2025-12-01");
  await press("wt-menu-row");
  await ready();
  await type("hours", "30");
  await press("[data-done]");
  await save();
  expect(request).toHaveBeenCalledWith(url, "PUT", {
    revision: 1,
    contracts: [
      {
        ...original,
        startDate: "2025-12-01",
        terms: [{ ...first, startsOn: "2025-12-01", minutesPerWeek: 1800 }],
      },
    ],
  });
});
it("uses the standard contract window and shows split shift differences for the planned period", async () => {
  const split = {
    allowed: false,
    minPartMinutes: null,
    maxPartMinutes: null,
    minGapMinutes: null,
    maxGapMinutes: null,
  };
  const { root, type, save, ready } = await show([
    { ...original, terms: [first, { ...planned, differences: { split, noticeDays: 5 } }] },
  ]);
  await type("hours", "20");
  await save();
  await ready();
  expect(root.textContent).toMatch(/Split shifts.*Not allowed/);
  expect(root.textContent).toContain("Split shifts: Not allowed");
  expect(root.textContent).toContain("Notice of the rota: At least 5 days");
  expect(root.querySelector("wt-modal")!.size).toBe("standard");
});
it("shows None as the selected profile on an empty contract", async () => {
  const { root } = await show([]);
  expect(
    root.querySelector("wt-combobox")!.shadowRoot!.querySelector(".value")?.textContent?.trim(),
  ).toBe("None");
});
it("keeps dated rows visible while a start date is incomplete", async () => {
  const { type, root, save, request } = await show();
  await type("starts", "");
  await save();
  expect(root.querySelector("wt-input")!.error).toBeTruthy();
  expect(root.querySelector("wt-menu-row")!.label).toMatch(/1\sJan/);
  expect(request).not.toHaveBeenCalled();
});
it("restores February after correcting January inside a temporary end date", async () => {
  const { type, request, press, ready, save } = await show([
    { ...original, terms: [first, planned] },
  ]);
  await type("ends", "2026-01-31");
  await press("wt-menu-row");
  await ready();
  await type("hours", "38");
  await press("[data-done]");
  await type("ends", "");
  await save();
  expect(request).toHaveBeenCalledWith(url, "PUT", {
    revision: 1,
    contracts: [{ ...original, terms: [{ ...first, minutesPerWeek: 2280 }, planned] }],
  });
});
it("uses the loaded person's revision until an explicit reload", async () => {
  const { type, request, el, data, save, apply, ready } = await show();
  await type("hours", "30");
  el.data = { ...data, revision: 7 };
  await save();
  await ready();
  await apply();
  expect(request).toHaveBeenCalledWith(url, "PUT", expect.objectContaining({ revision: 1 }));
});
it("leaves a refused overlap retryable and names an open-ended contract", async () => {
  const { type, request, save, button, root } = await show();
  request.mockRejectedValueOnce({
    code: "contract.overlaps",
    params: { startDate: "2025-11-01", endDate: null },
  });
  await type("starts", "2025-12-01");
  await save();
  expect(button.disabled).toBe(false);
  expect(root.querySelector("wt-input")!.error).toMatch(/from 1\sNov/);
  await save();
  expect(request).toHaveBeenCalledTimes(2);
});
it("keeps Done quiet until hours change, and accepts a correction with Enter", async () => {
  const { root, press, type, ready, el, request, save } = await show();
  await press("wt-menu-row");
  await ready();
  expect(root.querySelector("[data-remove]")).toBeNull();
  expect(root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-done]")!.disabled).toBe(
    true,
  );
  await type("hours", "25");
  const input = [...root.querySelectorAll("wt-number-stepper")]
    .at(-1)!
    .shadowRoot!.querySelector("input")!;
  input.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }),
  );
  await el.updateComplete;
  await expect.poll(() => root.querySelectorAll("wt-modal").length).toBe(1);
  await save();
  expect(request).toHaveBeenCalledWith(url, "PUT", {
    revision: 1,
    contracts: [{ ...original, terms: [{ ...first, minutesPerWeek: 1500 }] }],
  });
});
it("lets removal stand when an empty Add card is all that remains", async () => {
  const { press, ready, request, save } = await show([
    { ...original, startDate: planned.startsOn, endDate: "2026-02-28", terms: [planned] },
  ]);
  await press("[data-add]");
  await press("wt-menu-row");
  await ready();
  await press("[data-remove]");
  await save();
  expect(request).toHaveBeenCalledWith(url, "PUT", { revision: 1, contracts: [] });
});
it("starts a change to an ended contract on its last terms and labels zero hours", async () => {
  const last = { ...planned, startsOn: "2026-01-05", minutesPerWeek: 0 };
  const { root, ready, type, save } = await show([
    { ...original, endDate: "2026-01-08", terms: [first, last] },
  ]);
  expect(root.querySelector("wt-menu-row")!.description).toContain("No fixed hours");
  await type("hours", "22");
  await save();
  await ready();
  expect([...root.querySelectorAll("wt-input")].at(-1)!.value).toBe(last.startsOn);
});
it("marks reversed dates and excessive hours, then keeps the typed hours when dates change", async () => {
  const { root, type, save, request } = await show();
  await type("ends", "2025-12-31");
  await type("hours", "169");
  await save();
  expect(root.querySelector("wt-number-stepper")!.error).toContain("168");
  expect(root.querySelectorAll("wt-input")[1]!.error).toContain("before");
  expect(request).not.toHaveBeenCalled();
  await type("hours", "30");
  await type("ends", "2026-01-31");
  expect(root.querySelector("wt-number-stepper")!.value).toBe("30");
});
it("does not offer removal when a started contract moves into the future", async () => {
  const { root, type, press, ready } = await show();
  await type("starts", "2026-03-01");
  await press("wt-menu-row");
  await ready();
  expect(root.querySelector("[data-remove]")).toBeNull();
});
it("keeps the staged hours after correcting another row and asks for their date before Add", async () => {
  const { root, press, type, apply, ready, request } = await show([
    { ...original, endDate: "2026-03-01", terms: [first, planned] },
  ]);
  await type("hours", "22");
  await press("wt-menu-row");
  await ready();
  await type("hours", "29");
  await press("[data-done]");
  expect(root.querySelector("wt-number-stepper")!.value).toBe("22");
  await press("[data-add]");
  await ready();
  expect(root.querySelector("[data-apply]")?.textContent?.trim()).toBe("Done");
  await apply();
  expect(request).not.toHaveBeenCalled();
  expect(root.querySelector("wt-input")!.value).toBe("2026-03-02");
  expect([...root.querySelectorAll("wt-menu-row")].map((r) => r.description)).toEqual([
    "29 h · Floor\nRest between working days: 10 h → 12 h",
    "22 h · Floor",
    "40 h · Floor",
  ]);
});
it("Enter saves, stays open during the request, and announces the accepted revision", async () => {
  const { root, el, type, request } = await show();
  let finish!: (value: { revision: number }) => void;
  const pending = new Promise<{ revision: number }>((resolve) => {
    finish = resolve;
  });
  request.mockReturnValueOnce(pending);
  const events: unknown[] = [];
  el.addEventListener("contract-saved", (e) => events.push((e as CustomEvent).detail));
  await type("ends", "2026-03-01");
  root
    .querySelector("wt-number-stepper")!
    .shadowRoot!.querySelector("input")!
    .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
  await el.updateComplete;
  expect(root.querySelector("wt-modal")!.dismissible).toBe(false);
  expect(events).toHaveLength(0);
  finish({ revision: 2 });
  await pending;
  await el.updateComplete;
  expect(events).toEqual([{ revision: 2 }]);
});
it("keeps a failed save open and retryable", async () => {
  const { root, request, type, save, button } = await show();
  request.mockRejectedValueOnce({ code: "server.internal" });
  await type("ends", "2026-03-01");
  await save();
  expect(root.querySelector("wt-form-actions")!.error).toBeTruthy();
  expect(button.disabled).toBe(false);
});
const future = {
  ...original,
  id: "future",
  startDate: planned.startsOn,
  endDate: "2026-03-31",
  terms: [planned],
};
const ended = { ...original, endDate: "2026-01-08" };
it.each([
  ["starts", "2026-03-10"],
  ["ends", "2026-02-28"],
])(
  "removing the only visible future terms after changing %s drops the contract",
  async (name, date) => {
    const march = { ...planned, id: "march", startsOn: "2026-03-01", minutesPerWeek: 1800 };
    const { type, press, ready, save, request } = await show([
      { ...future, terms: [planned, march] },
    ]);
    await type(name, date);
    await press("wt-menu-row");
    await ready();
    await press("[data-remove]");
    await save();
    expect(request).toHaveBeenCalledWith(url, "PUT", { revision: 1, contracts: [] });
  },
);
it("requires the replacement's hours when a new start date was typed", async () => {
  const { press, ready, type, save, request, root } = await show([future]);
  await press("wt-menu-row");
  await ready();
  await press("[data-remove]");
  await type("starts", "2026-04-01");
  await save();
  expect(request).not.toHaveBeenCalled();
  expect(root.querySelector("wt-number-stepper")!.error).toBeTruthy();
});
it("keeps the ended contract when removing a later one from an untouched Add card", async () => {
  const { press, ready, save, request } = await show([ended, future]);
  await press("[data-add]");
  await press("wt-menu-row");
  await ready();
  await press("[data-remove]");
  await save();
  expect(request).toHaveBeenCalledWith(url, "PUT", { revision: 1, contracts: [ended] });
});
it("puts a filled Add card directly after the remaining contract", async () => {
  const { press, ready, type, root, save, request } = await show([ended, future]);
  await press("[data-add]");
  await press("wt-menu-row");
  await ready();
  await press("[data-remove]");
  await type("hours", "30");
  root.querySelector("wt-segmented-control")!.shadowRoot!.querySelector("button")!.click();
  await save();
  expect(request).toHaveBeenCalledWith(url, "PUT", {
    revision: 1,
    contracts: [ended, expect.objectContaining({ startDate: "2026-04-01" })],
  });
});
it("drops the overlap warning on retry and reload", async () => {
  const { request, root, type, save, press, data } = await show();
  request
    .mockRejectedValueOnce({
      code: "contract.overlaps",
      params: { startDate: "2025-11-01", endDate: null },
    })
    .mockRejectedValueOnce({ code: "contract.changed" })
    .mockResolvedValueOnce(data);
  await type("starts", "2025-12-01");
  await save();
  await save();
  await press("[data-reload]");
  expect(root.querySelector("wt-input")!.error).toBe("");
});
it("does not remove a second change that has already started", async () => {
  const { root, press, ready } = await show([
    { ...original, terms: [first, { ...planned, startsOn: "2026-01-09" }] },
  ]);
  await press("wt-menu-row");
  await ready();
  expect(root.querySelector("[data-remove]")).toBeNull();
});
it("marks an earlier contract as current even when added after a later one", async () => {
  const { press, type, root, el, save, request } = await show([future]);
  await press("[data-add]");
  await type("starts", "2026-01-01");
  await type("ends", "2026-01-31");
  await type("hours", "30");
  root.querySelector("wt-segmented-control")!.shadowRoot!.querySelector("button")!.click();
  await el.updateComplete;
  expect(root.querySelector("[data-add]")).toBeNull();
  await save();
  const added = {
    ...original,
    id: "earlier",
    endDate: "2026-01-31",
    terms: [
      { ...first, id: "earlier-terms", minutesPerWeek: 1800, profileId: null, differences: {} },
    ],
  };
  expect(request).toHaveBeenCalledWith(url, "PUT", {
    revision: 1,
    contracts: [future, { ...added, id: null, terms: [{ ...added.terms[0], id: null }] }],
  });
  el.remove();
  const reopened = await show([added, future]);
  expect(reopened.root.querySelectorAll("wt-menu-row")[1]!.value).toBeTruthy();
});

it.each(["2026-02-01", "2026-03-01"])(
  "keeps the planned hours and working time when only the profile changes on %s",
  async (day) => {
    const later = { ...planned, fullTime: false };
    const { root, el, request, save, ready, type, apply } = await show([
      { ...original, terms: [first, later] },
    ]);
    root
      .querySelector('[name="profile"]')!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "" } }));
    await el.updateComplete;
    await save();
    await ready();
    await type("applies", day);
    await apply();
    const sameDay = day === later.startsOn;
    expect(request).toHaveBeenCalledWith(url, "PUT", {
      revision: 1,
      contracts: [
        {
          ...original,
          terms: [
            first,
            ...(sameDay ? [] : [later]),
            { ...later, startsOn: day, id: sameDay ? later.id : null, profileId: null },
          ],
        },
      ],
    });
  },
);
it("does not offer another contract when one already follows", async () => {
  const { root } = await show([
    { ...original, endDate: "2026-01-31" },
    { ...original, id: "two", startDate: planned.startsOn, terms: [planned] },
  ]);
  expect(root.querySelector("[data-add]")).toBeNull();
});
it("does not append a second part-time label to the profile name", async () => {
  const { root } = await show([{ ...original, terms: [{ ...first, fullTime: false }] }]);
  expect(root.querySelector("wt-menu-row")!.description).toBe("40 h · Floor");
});
it("marks End date when it runs into the following contract", async () => {
  const { root, request, type, save } = await show([
    { ...original, endDate: "2026-01-31" },
    future,
  ]);
  request.mockRejectedValueOnce({
    code: "contract.overlaps",
    params: { startDate: future.startDate, endDate: future.endDate },
  });
  await type("ends", "2026-02-05");
  await save();
  expect(root.querySelectorAll("wt-input")[1]!.error).toMatch(/1\sFeb.*31\sMar/);
  expect(root.querySelector("[data-add]")).toBeNull();
  expect(root.querySelector("wt-input")!.error).toBe("");
});
it("flags a number on leaving Hours, but only flags an empty correction after Done", async () => {
  const { root, type, el, press, ready } = await show();
  await type("hours", "169");
  const hours = root.querySelector("wt-number-stepper")!;
  hours.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  await el.updateComplete;
  expect(hours.error).toContain("168");
  await type("hours", "40");
  await press("wt-menu-row");
  await ready();
  await type("hours", "");
  const second = root.querySelectorAll<HTMLElementTagNameMap["wt-number-stepper"]>(
    "wt-number-stepper[name=hours]",
  )[1]!;
  expect(second.error).toBe("");
  await press("[data-done]");
  expect(second.error).toBeTruthy();
});
it("edits the dates of a different contract only on the first row of that contract", async () => {
  const { root, press, type, save, ready, request, el } = await show([ended, future]);
  const rows = root.querySelectorAll("wt-menu-row");
  rows[1]!.shadowRoot!.querySelector("button")!.click();
  await el.updateComplete;
  await ready();
  expect(root.querySelectorAll("wt-input")).toHaveLength(4);
  await type("starts", "2025-12-15");
  await type("ends", "2026-01-07");
  await press("[data-done]");
  await save();
  expect(request).toHaveBeenCalledWith(url, "PUT", {
    revision: 1,
    contracts: [
      {
        ...ended,
        startDate: "2025-12-15",
        endDate: "2026-01-07",
        terms: [{ ...first, startsOn: "2025-12-15" }],
      },
      future,
    ],
  });
});
it("puts Cancel before Remove and keeps the contract heading on a raised card", async () => {
  const { root, press, ready } = await show([{ ...original, terms: [first, planned] }]);
  await press("wt-menu-row");
  await ready();
  expect(root.querySelector("[data-remove]")?.getAttribute("slot")).toBe("cancel");
  expect(root.querySelector("[data-remove]")?.previousElementSibling?.textContent?.trim()).toBe(
    "Cancel",
  );
  expect(root.querySelector("wt-card[raised] h3")?.textContent).toBe("Contract");
});
it("names a later contract in Changes and says when Remove takes the whole contract", async () => {
  const { root, press, ready } = await show([{ ...original, endDate: "2026-01-31" }, future]);
  const [second, firstRow] = root.querySelectorAll("wt-menu-row");
  expect(firstRow!.label).toMatch(/^From /);
  expect(second!.label).toMatch(/^New contract from 1\sFeb\s2026$/);
  await press("wt-menu-row");
  await ready();
  expect(root.querySelectorAll("wt-modal")[1]!.description).toBe(second!.label);
  expect(root.querySelector("[data-remove]")!.textContent!.trim()).toBe("Remove this contract");
});
it("takes the keyboard to Start date after Add contract", async () => {
  const { root, press } = await show([ended]);
  await press("[data-add]");
  expect(root.activeElement).toBe(root.querySelector("wt-input"));
  expect(root.querySelector("wt-modal")!.description).toBe("New contract");
});
it("closes a correction before removing it and focuses Changes when its row goes", async () => {
  const { root, press, ready } = await show([{ ...original, terms: [first, planned] }]);
  await press("wt-menu-row");
  await ready();
  const modal = root.querySelectorAll("wt-modal")[1]!;
  expect(root.querySelector("[data-remove]")!.textContent!.trim()).toBe("Remove this change");
  await press("[data-remove]");
  expect(modal.open).toBe(false);
  await expect.poll(() => root.activeElement?.id).toBe("changes");
});
it("keeps a correction open when the earlier contract runs into the next", async () => {
  const { root, type, el, press, ready } = await show([ended, future]);
  root.querySelectorAll("wt-menu-row")[1]!.shadowRoot!.querySelector("button")!.click();
  await el.updateComplete;
  await ready();
  await type("ends", "2026-02-05");
  await press("[data-done]");
  expect(root.querySelectorAll("wt-input")[3]?.error).toMatch(/1\sFeb.*31\sMar/);
});
it("aligns change dates with the contract card heading and uses its type size and weight", async () => {
  const { root } = await show();
  const title = root.querySelector("h3")!;
  const label = root.querySelector("wt-menu-row")!.shadowRoot!.querySelector('[part="label"]')!;
  expect(getComputedStyle(label).fontSize).toBe(getComputedStyle(title).fontSize);
  expect(getComputedStyle(label).fontWeight).toBe(getComputedStyle(title).fontWeight);
  expect(label.getBoundingClientRect().left).toBeCloseTo(title.getBoundingClientRect().left, 0);
});

it("names the other contract when both dates changed and the server reports this one", async () => {
  const { root, press, type, ready, request, save } = await show([
    { ...original, endDate: "2026-01-31" },
    { ...future, endDate: null },
  ]);
  await press("wt-menu-row");
  await ready();
  await type("starts", "2026-02-08");
  await press("[data-done]");
  await type("ends", "2026-02-08");
  request.mockRejectedValueOnce({
    code: "contract.overlaps",
    params: { startDate: original.startDate, endDate: "2026-02-08" },
  });
  await save();
  expect(root.querySelector("wt-input")!.error).toBe("");
  expect(root.querySelectorAll("wt-input")[1]!.error).toMatch(/from 8\sFeb\s2026/);
});

it("names an earlier contract in the footer when its later start leaves out a closed month", async () => {
  registerCodeMessages({
    "contract.start_closed": { en: "Closed month", es: "Closed month" },
  });
  const earlier = {
    id: "previous",
    startDate: "2025-03-01",
    endDate: "2025-10-31",
    terms: [{ ...first, id: "previous-term", startsOn: "2025-03-01" }],
  };
  const { root, el, ready, type, press, request, save } = await show([earlier, original]);
  root.querySelectorAll("wt-menu-row")[1]!.shadowRoot!.querySelector("button")!.click();
  await el.updateComplete;
  await ready();
  await type("starts", "2025-03-05");
  await press("[data-done]");
  request.mockRejectedValueOnce({ code: "contract.start_closed" });
  await save();
  expect(root.querySelector("wt-form-actions")!.error).toMatch(/5\sMar.*31\sOct.*Closed month/);
  expect(root.querySelector("wt-input")!.error).toBe("");
});

it("leaves the contract as saved after Cancel in a correction", async () => {
  const { root, press, type, ready, el, button } = await show();
  await press("wt-menu-row");
  await ready();
  await type("hours", "25");
  const correction = [...root.querySelectorAll("wt-modal")].at(-1)!;
  [...correction.querySelectorAll("wt-button")]
    .find((item) => item.textContent.trim() === "Cancel")!
    .click();
  await expect.poll(() => root.querySelectorAll("wt-modal").length).toBe(1);
  await el.updateComplete;
  expect(root.querySelector("wt-menu-row")!.description).toContain("40 h");
  expect(button.disabled).toBe(true);
});

it("keeps the typed hours, unsaved, after Cancel on the date they apply from", async () => {
  const { root, type, save, ready, request, button } = await show();
  await type("hours", "20");
  await save();
  await ready();
  const dates = [...root.querySelectorAll("wt-modal")].at(-1)!;
  [...dates.querySelectorAll("wt-button")]
    .find((item) => item.textContent.trim() === "Cancel")!
    .click();
  await expect.poll(() => root.querySelectorAll("wt-modal").length).toBe(1);
  const hours = root.querySelector<HTMLElementTagNameMap["wt-number-stepper"]>('[name="hours"]')!;
  expect(hours.value).toBe("20");
  expect(button.disabled).toBe(false);
  expect(request).not.toHaveBeenCalled();
});

it("shows the changed stretch but leaves an intervening rest change in the profile", async () => {
  const terms = [first, planned].map((row, i) => ({
    ...row,
    minutesPerWeek: 2400,
    differences: { maxStretchMinutes: i ? 420 : 360 },
  }));
  const { root, data, el } = await show([{ ...original, terms }]);
  const versions = data.profiles[0]!.versions;
  const figures = { ...versions[0]!.figures, minRestMinutes: 660 };
  versions.push({ id: "rest", startsOn: "2026-01-15", figures });
  el.requestUpdate();
  await el.updateComplete;
  expect(root.querySelector("wt-menu-row")!.description).toBe(
    "40 h · Floor\nMost hours in one stretch: 6 h → 7 h",
  );
});
