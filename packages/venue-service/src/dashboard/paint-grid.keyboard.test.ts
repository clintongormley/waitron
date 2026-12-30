import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { setLocale } from "@waitron/dashboard-kit";
import { cleanup, mount } from "@waitron/ui/src/test-helpers.js";
import type { Paint } from "../paint-model.js";
import type { PaintColumn } from "./paint-grid.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";
import "./paint-grid.js";
import "@waitron/ui/src/components/wt-modal.js";

afterEach(() => {
  cleanup();
  setLocale("en");
});

const monday = { key: "mon", label: "Monday" };
const tuesday = { key: "tue", label: "Tuesday" };
const lunch: Paint = { periodId: "lunch", startsAt: "13:00", endsAt: "16:00" };

async function grid(days: [string, Paint[]][] = [], columns: PaintColumn[] = [monday, tuesday]) {
  const el = (await mount("<paint-grid></paint-grid>")) as HTMLElementTagNameMap["paint-grid"];
  el.columns = columns;
  el.days = new Map(days);
  el.periods = [
    { id: "lunch", name: "Lunch", colour: "green" },
    { id: "dinner", name: "Dinner", colour: "red" },
  ];
  el.chosen = "lunch";
  el.addEventListener("paint-change", ({ detail }) => {
    el.days = new Map(el.days).set(detail.key, detail.day);
  });
  await el.updateComplete;
  return el;
}

function day(el: HTMLElement, key: string) {
  return el.shadowRoot!.querySelector<HTMLElement>(`.day[data-column="${key}"]`)!;
}

test("Tab stops once on each day and Enter opens Add hours on an empty day", async () => {
  const el = await grid([["mon", [lunch]]]);
  day(el, "mon").focus();
  await userEvent.tab();
  expect(el.shadowRoot!.activeElement).toBe(day(el, "tue"));
  await userEvent.keyboard("{Enter}");
  const popup = el.shadowRoot!.querySelector('[role="dialog"]:popover-open');
  expect(popup?.getAttribute("aria-label")).toBe("Add hours on Tuesday");
  expect(el.shadowRoot!.activeElement).toBe(popup?.querySelector('wt-combobox[name="period"]'));
  const outline = getComputedStyle(day(el, "tue"), "::after");
  expect(outline.outlineStyle).toBe("solid");
  expect(parseFloat(outline.outlineOffset)).toBeLessThan(0);
});

function block(el: HTMLElement, key: string, startsAt: string) {
  return day(el, key).querySelector<HTMLButtonElement>(`button[data-starts="${startsAt}"]`)!;
}

function popup(el: HTMLElement) {
  return el.shadowRoot!.querySelector<HTMLElement>(".add-hours:popover-open");
}

function field(el: HTMLElement, name: string) {
  return popup(el)!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
    `wt-combobox[name="${name}"]`,
  )!;
}

async function pick(el: HTMLElement, name: string, label: string) {
  const combo = field(el, name);
  combo.focus();
  await userEvent.keyboard("{Enter}");
  if (name !== "period") await userEvent.keyboard(label);
  const choice = [...combo.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (option) => option.textContent?.trim() === label,
  )!;
  await userEvent.click(choice);
}

function action(el: HTMLElement, label: string) {
  return [...popup(el)!.querySelectorAll("wt-button")].find(
    (button) => button.textContent?.trim() === label,
  )!;
}

async function open(el: HTMLElement, key: string) {
  day(el, key).focus();
  await userEvent.keyboard("{Enter}");
  expect(popup(el)).not.toBeNull();
}

test("day arrows follow the business day, and across columns use the block's clock time", async () => {
  const late = { periodId: "dinner", startsAt: "23:00", endsAt: "01:00" };
  const early = { periodId: "lunch", startsAt: "01:00", endsAt: "02:00" };
  const sameTime = { periodId: "dinner", startsAt: "22:00", endsAt: "02:00" };
  const wednesday = { key: "wed", label: "Wednesday" };
  const el = await grid(
    [
      ["mon", [early, late]],
      ["tue", [sameTime]],
    ],
    [monday, { ...tuesday, cutover: "08:00" }, wednesday],
  );
  const active = () => el.shadowRoot!.activeElement;
  day(el, "mon").focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(active()).toBe(day(el, "tue"));
  await userEvent.keyboard("{ArrowLeft}{ArrowUp}");
  expect(active()).toBe(block(el, "mon", "01:00"));
  await userEvent.keyboard("{ArrowUp}");
  expect(active()).toBe(block(el, "mon", "23:00"));
  await userEvent.keyboard("{ArrowRight}");
  expect(active()).toBe(block(el, "tue", "22:00"));
  await userEvent.keyboard("{ArrowRight}");
  expect(active()).toBe(day(el, "wed"));
  day(el, "mon").focus();
  await userEvent.keyboard("{ArrowDown}");
  expect(active()).toBe(block(el, "mon", "23:00"));
});

test("Add paints through midnight and joins a touching block of the same period", async () => {
  const el = await grid([["tue", [{ periodId: "lunch", startsAt: "22:00", endsAt: "23:00" }]]]);
  await open(el, "tue");
  expect(field(el, "period").value).toBe("lunch");
  await pick(el, "from", "23:00");
  await pick(el, "to", "01:00");
  await userEvent.click(action(el, "Add"));
  expect(popup(el)).toBeNull();
  expect(el.days.get("tue")).toEqual([{ periodId: "lunch", startsAt: "22:00", endsAt: "01:00" }]);
  expect(el.shadowRoot!.activeElement).toBe(day(el, "tue"));
});

test("Add shows the To error and disables the action across an off-quarter changeover", async () => {
  const el = await grid([], [{ ...monday, cutover: "06:07" }]);
  await open(el, "mon");
  await pick(el, "from", "06:00");
  await pick(el, "to", "06:15");
  expect(field(el, "to").error).toBe("Choose an end after From and within this day.");
  expect(popup(el)!.querySelector("wt-form-actions")!.error).toBe("");
  expect(action(el, "Add").disabled).toBe(true);
  expect(el.days.get("mon")).toBeUndefined();
  await pick(el, "to", "06:07");
  expect(field(el, "to").error).toBe("");
  await userEvent.click(action(el, "Add"));
  expect(el.days.get("mon")).toEqual([{ periodId: "lunch", startsAt: "06:00", endsAt: "06:07" }]);
});

test("a zone offers only its allowed brushes and stores Closed paint", async () => {
  const el = await grid();
  el.paintable = [null];
  el.closedErases = false;
  await el.updateComplete;
  await open(el, "mon");
  expect(field(el, "period").options.map(({ label }) => label)).toEqual(["Closed"]);
  await pick(el, "from", "23:00");
  await pick(el, "to", "01:00");
  await userEvent.click(action(el, "Add"));
  expect(el.days.get("mon")).toEqual([{ periodId: null, startsAt: "23:00", endsAt: "01:00" }]);
});

test("Cancel discards the chosen period, and Add uses a new choice", async () => {
  const el = await grid();
  await open(el, "tue");
  const startsAt = field(el, "from").value;
  const endsAt = field(el, "to").value;
  await pick(el, "period", "Dinner");
  expect(field(el, "period").value).toBe("dinner");
  await userEvent.click(action(el, "Cancel"));
  expect(popup(el)).toBeNull();
  expect(el.shadowRoot!.activeElement).toBe(day(el, "tue"));
  expect(el.days.get("tue")).toBeUndefined();

  await open(el, "tue");
  expect(field(el, "period").value).toBe("lunch");
  await pick(el, "period", "Dinner");
  await userEvent.click(action(el, "Add"));
  expect(el.days.get("tue")).toEqual([{ periodId: "dinner", startsAt, endsAt }]);
});

test("Enter leaves a day alone when its zone has no periods it can add", async () => {
  const el = await grid();
  el.paintable = [];
  await el.updateComplete;
  day(el, "mon").focus();
  await userEvent.keyboard("{Enter}");
  expect(popup(el)).toBeNull();
  expect(el.shadowRoot!.activeElement).toBe(day(el, "mon"));
  expect(el.days.size).toBe(0);
});

test("leaves edge and empty-day arrows available to the page", async () => {
  const el = await grid();
  const seen: string[] = [];
  el.addEventListener("keydown", (event) => {
    if (!event.defaultPrevented) seen.push(event.key);
  });
  day(el, "mon").focus();
  await userEvent.keyboard("{ArrowLeft}{ArrowUp}");
  expect(el.shadowRoot!.activeElement).toBe(day(el, "mon"));
  day(el, "tue").focus();
  await userEvent.keyboard("{ArrowRight}{ArrowDown}");
  expect(el.shadowRoot!.activeElement).toBe(day(el, "tue"));
  expect(seen).toEqual(["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown"]);
});

test("clicking outside Add discards its draft without returning focus to the grid", async () => {
  const el = await grid();
  const outside = document.createElement("button");
  outside.textContent = "Outside";
  el.after(outside);
  try {
    await open(el, "tue");
    await pick(el, "period", "Dinner");
    await userEvent.click(outside);
    await expect.poll(() => el.shadowRoot!.querySelector(".add-hours")).toBeNull();
    expect(document.activeElement).toBe(outside);
    expect(el.days.get("tue")).toBeUndefined();
  } finally {
    outside.remove();
  }
});

test("Shift-arrow moves a block's end, replaces the old span and focuses the joined result", async () => {
  const el = await grid([
    [
      "mon",
      [
        { periodId: "lunch", startsAt: "13:00", endsAt: "14:00" },
        { periodId: "dinner", startsAt: "14:00", endsAt: "14:15" },
        { periodId: "lunch", startsAt: "14:15", endsAt: "15:00" },
      ],
    ],
  ]);
  block(el, "mon", "13:00").focus();
  await userEvent.keyboard("{Shift>}{ArrowUp}{/Shift}");
  expect(el.days.get("mon")?.[0]?.endsAt).toBe("13:45");
  await userEvent.keyboard("{Shift>}{ArrowDown}{ArrowDown}{/Shift}");
  expect(el.days.get("mon")).toEqual([{ periodId: "lunch", startsAt: "13:00", endsAt: "15:00" }]);
  expect(el.shadowRoot!.activeElement?.getAttribute("aria-label")).toBe(
    "Lunch 13:00–15:00, Monday",
  );
  await userEvent.keyboard("{Delete}");
  expect(el.days.get("mon")).toEqual([]);
  expect(el.shadowRoot!.activeElement).toBe(day(el, "mon"));
});

test("Shift-arrow can reach the exact changeover and cannot erase a block", async () => {
  const el = await grid(
    [["mon", [{ periodId: "lunch", startsAt: "05:45", endsAt: "06:00" }]]],
    [{ ...monday, cutover: "06:07" }],
  );
  block(el, "mon", "05:45").focus();
  await userEvent.keyboard("{Shift>}{ArrowDown}{ArrowDown}{/Shift}");
  expect(el.days.get("mon")?.[0]?.endsAt).toBe("06:07");
  await userEvent.keyboard("{Shift>}{ArrowUp}{ArrowUp}{/Shift}");
  expect(el.days.get("mon")?.[0]?.endsAt).toBe("06:00");
});

test("Escape from Add stays in the hours editor and returns to its day", async () => {
  const modal = (await mount(
    '<wt-modal size="full" heading="Winter week"><paint-grid></paint-grid></wt-modal>',
  )) as HTMLElementTagNameMap["wt-modal"];
  let closeAttempts = 0;
  let outerEscapes = 0;
  modal.addEventListener("keydown", (event) => {
    if (event.key === "Escape") outerEscapes++;
  });
  modal.beforeClose = async () => {
    closeAttempts++;
    return false;
  };
  modal.open = true;
  const el = modal.querySelector("paint-grid")!;
  el.columns = [monday];
  el.periods = [{ id: "lunch", name: "Lunch", colour: "green" }];
  await modal.updateComplete;
  await el.updateComplete;
  await open(el, "mon");
  await userEvent.keyboard("{Enter}{Escape}");
  expect(popup(el)).not.toBeNull();
  await userEvent.keyboard("{Escape}");
  expect(popup(el)).toBeNull();
  expect(el.shadowRoot!.activeElement).toBe(day(el, "mon"));
  expect(closeAttempts).toBe(0);
  expect(outerEscapes).toBe(0);
  expect(modal.open).toBe(true);
});

test("a closed or read-only day refuses Add, and changing the target dismisses it", async () => {
  const el = await grid();
  el.closedAllDay = new Set(["mon"]);
  await el.updateComplete;
  day(el, "mon").focus();
  await userEvent.keyboard("{Enter}");
  expect(popup(el)).toBeNull();
  await open(el, "tue");
  el.target = "another zone";
  await el.updateComplete;
  expect(popup(el)).toBeNull();
  await open(el, "tue");
  el.readOnly = true;
  await el.updateComplete;
  expect(popup(el)).toBeNull();
  day(el, "tue").focus();
  await userEvent.keyboard("{Enter}");
  expect(popup(el)).toBeNull();
});

test.each(["removed day", "closed day", "changed ruler", "removed brush"] as const)(
  "dismisses Add when the open form's %s is no longer available",
  async (update) => {
    const el = await grid();
    await open(el, "tue");
    switch (update) {
      case "removed day":
        el.columns = [monday];
        break;
      case "closed day":
        el.closedAllDay = new Set(["tue"]);
        break;
      case "changed ruler":
        el.columns = [monday, { ...tuesday, cutover: "05:50" }];
        break;
      case "removed brush":
        el.periods = el.periods.filter(({ id }) => id !== "lunch");
        break;
    }
    await el.updateComplete;
    expect(Boolean(popup(el))).toBe(false);
  },
);

test("a close notification from the previous Add box leaves the reopened box focused", async () => {
  const el = await grid();
  await open(el, "mon");
  const previous = popup(el)!;
  await userEvent.keyboard("{Escape}{Enter}");
  previous.dispatchEvent(new ToggleEvent("toggle", { oldState: "open", newState: "closed" }));
  await el.updateComplete;
  expect(popup(el)).not.toBeNull();
  expect(el.shadowRoot!.activeElement).toBe(field(el, "period"));
});

test.each(["es", "gl-ES", "eu-ES", "ca-ES", "ca-ES-valencia"] as const)(
  "the %s Add heading names the weekday in lowercase",
  async (locale) => {
    setLocale(locale);
    const weekday =
      locale !== "es"
        ? VENUE_SERVICE_STRINGS[locale === "ca-ES-valencia" ? "ca-ES" : locale][
            "hours.day.2"
          ].toLowerCase()
        : new Intl.DateTimeFormat("es", { weekday: "long", timeZone: "UTC" }).format(
            new Date("2026-12-15T12:00:00Z"),
          );
    const columnLabel = weekday[0]!.toUpperCase() + weekday.slice(1);
    const el = await grid([], [{ key: "tue", label: columnLabel }]);
    await open(el, "tue");
    const expected = VENUE_SERVICE_STRINGS[locale]["paint.add_on_day"].replace("{day}", weekday);
    expect(popup(el)?.getAttribute("aria-label")).toBe(expected);
  },
);

test("a keyboard-focused block shows its end grip without extending the outline over the next block", async () => {
  const el = await grid([
    ["mon", [lunch, { periodId: "dinner", startsAt: "16:00", endsAt: "18:00" }]],
  ]);
  day(el, "mon").focus();
  await userEvent.keyboard("{ArrowDown}");
  const focused = block(el, "mon", "13:00");
  expect(el.shadowRoot!.activeElement).toBe(focused);
  const outline = getComputedStyle(focused);
  expect(parseFloat(outline.outlineOffset)).toBeLessThan(0);
  expect(outline.boxShadow).toContain("inset");
  const grip = getComputedStyle(focused, "::after");
  expect(grip.content).toBe('""');
  expect(grip.insetBlockEnd).toBe("0px");
});

test("the focused block scrolls clear of the right fade on a phone", async () => {
  const el = await grid([["tue", [lunch]]], [monday, tuesday, { key: "wed", label: "Wednesday" }]);
  el.style.width = "356px";
  day(el, "mon").focus();
  await userEvent.keyboard("{ArrowRight}{ArrowDown}");
  const chosen = block(el, "tue", "13:00");
  const scroller = el.shadowRoot!.querySelector(".scroll")!;
  expect(el.shadowRoot!.activeElement).toBe(chosen);

  expect(chosen.getBoundingClientRect().right).toBeLessThanOrEqual(
    scroller.getBoundingClientRect().right - 64,
  );
});

test("on a phone Add leaves the sticky day headings visible", async () => {
  const previous = [innerWidth, innerHeight] as const;
  try {
    await page.viewport(390, 844);
    const el = await grid([["tue", [lunch]]]);
    el.style.height = "300px";
    const scroll = el.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
    scroll.scrollTop = 110;
    day(el, "tue").focus({ preventScroll: true });
    await userEvent.keyboard("{Enter}");
    const heading = el.shadowRoot!.querySelector('.heading[data-column="tue"]')!;
    expect(popup(el)!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      heading.getBoundingClientRect().bottom,
    );
  } finally {
    await page.viewport(...previous);
  }
});

test("shortening special hours keeps lunch closed until the closure is deleted", async () => {
  const dinner = { ...lunch, periodId: "dinner" };
  const el = await grid([["mon", [dinner]]]);
  el.closedErases = false;
  el.underlay = new Map([["mon", [lunch]]]);
  await el.updateComplete;
  block(el, "mon", "13:00").focus();
  await userEvent.keyboard("{Shift>}{ArrowUp}{/Shift}");
  expect(el.days.get("mon")).toEqual([
    { ...dinner, endsAt: "15:45" },
    { periodId: null, startsAt: "15:45", endsAt: "16:00" },
  ]);
  await userEvent.keyboard("{Delete}");
  expect(el.days.get("mon")).toEqual([{ ...lunch, periodId: null }]);
  await userEvent.keyboard("{Delete}");
  expect(el.days.get("mon")).toEqual([]);
});

test("Delete keeps focus on the joined closure so a second Delete restores the season", async () => {
  const closed = { periodId: null, startsAt: "12:00", endsAt: "13:00" };
  const later = { ...lunch, startsAt: "18:00", endsAt: "20:00" };
  const el = await grid([["mon", [closed, lunch, later]]]);
  el.closedErases = false;
  el.underlay = new Map([["mon", [{ ...lunch, startsAt: "12:00" }]]]);
  await el.updateComplete;
  block(el, "mon", "13:00").focus();
  await userEvent.keyboard("{Delete}");
  expect(el.shadowRoot!.activeElement).toBe(block(el, "mon", "12:00"));
  await userEvent.keyboard("{Delete}");
  expect(el.days.get("mon")).toEqual([later]);
});

test("Delete on a zone's Open override reveals its usual closure", async () => {
  const el = await grid([["mon", [{ ...lunch, periodId: "open" }]]]);
  el.closedErases = false;
  el.paintable = [null, "open"];
  el.underlay = new Map([["mon", [{ ...lunch, periodId: null }]]]);
  await el.updateComplete;
  block(el, "mon", "13:00").focus();
  await userEvent.keyboard("{Delete}");
  expect(el.days.get("mon")).toEqual([]);
});
