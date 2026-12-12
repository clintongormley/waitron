import { afterEach, describe, expect, test, vi } from "vitest";
import { commands, userEvent } from "vitest/browser";
import { cleanup, host, mount } from "../test-helpers.js";
import type { WtRelativeTime } from "./wt-relative-time.js";
import "./wt-relative-time.js";
import "./wt-dialog.js";
import "./wt-data-table.js";

afterEach(async () => {
  vi.useRealTimers();
  cleanup();
  await commands.parkPointer();
});

const AT = "2026-10-05T11:49:00.000Z";
const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** `elapsed` is how long after `AT` the clock reads; a negative one puts `AT` in the future. */
async function shown(elapsed: number, attributes = 'locale="en-GB"'): Promise<WtRelativeTime> {
  const el = (await mount(
    `<wt-relative-time datetime="${AT}" time-zone="UTC" ${attributes}></wt-relative-time>`,
  )) as WtRelativeTime;
  el.now = () => new Date(Date.parse(AT) + elapsed);
  await el.updateComplete;
  return el;
}

const parts = (el: WtRelativeTime) => ({
  button: el.shadowRoot!.querySelector("button")!,
  time: el.shadowRoot!.querySelector("time")!,
  tip: el.shadowRoot!.querySelector<HTMLElement>("[popover]")!,
});
const words = (el: WtRelativeTime) => parts(el).time.textContent!.trim();

/** A table whose rows scroll inside its own box, in its shadow root, each row's last cell a time. */
async function timesInTable(): Promise<{ el: WtRelativeTime; scroll: HTMLElement }> {
  const table = (await mount(
    '<wt-data-table aria-label="Devices" style="--wt-table-max: 240px"></wt-data-table>',
  )) as HTMLElement & {
    rows: unknown[];
    columns: unknown[];
    rowKey: (row: { id: string }) => string;
    updateComplete: Promise<unknown>;
  };
  const { html } = await import("lit");
  table.rowKey = (row) => row.id;
  table.columns = [
    { key: "name", label: "Name", cell: (row: { id: string }) => row.id },
    {
      key: "seen",
      label: "Seen",
      cell: () => html`<wt-relative-time datetime=${AT} locale="en-GB"></wt-relative-time>`,
    },
  ];
  table.rows = Array.from({ length: 20 }, (_, index) => ({ id: `d${index}` }));
  await table.updateComplete;
  const scroll = table.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
  expect(scroll.scrollHeight).toBeGreaterThan(scroll.clientHeight);
  const el = table.shadowRoot!.querySelector("wt-relative-time") as WtRelativeTime;
  await el.updateComplete;
  return { el, scroll };
}

/** Resolves once the box has told its listeners it scrolled. */
function scrollBy(box: HTMLElement, top: number): Promise<unknown> {
  const scrolled = new Promise((resolve) =>
    box.addEventListener("scroll", resolve, { once: true }),
  );
  box.scrollTop += top;
  return scrolled;
}

describe("the relative phrase", () => {
  test.each([
    [DAY, 'locale="gl-ES" day-only mid-sentence', "onte"],
    [-2 * DAY, 'locale="gl-ES" future', "en 2 días"],
    [MINUTE, 'locale="gl-ES" future', "agora"],
  ] as const)("reads a Galician relative time at %s ms", async (elapsed, attributes, expected) => {
    expect(words(await shown(elapsed, attributes))).toBe(expected);
  });

  test.each([
    ["a recorded age", 75 * MINUTE, "1 h 15 min ago", "hace 1 h 15 min"],
    ["half a minute ahead", -30 * SECOND, "in 30 seconds", "dentro de 30 segundos"],
    [
      "a millisecond short of a minute ahead",
      -(MINUTE - 1),
      "in 59 seconds",
      "dentro de 59 segundos",
    ],
    ["a minute ahead", -MINUTE, "in 1 minute", "dentro de 1 minuto"],
    [
      "four and a half minutes ahead",
      -(4 * MINUTE + 30 * SECOND),
      "in 4 minutes",
      "dentro de 4 minutos",
    ],
    ["two hours ahead", -2 * HOUR, "in 2 hours", "dentro de 2 horas"],
    ["two days ahead", -2 * DAY, "in 2 days", "dentro de 2 días"],
  ])("%s reads in English and Spanish", async (_, elapsed, english, spanish) => {
    expect(words(await shown(elapsed, 'locale="en-GB"'))).toBe(english);
    expect(words(await shown(elapsed, 'locale="es-ES"'))).toBe(spanish);
  });

  test("says a moment already gone is now when it is told only the future counts", async () => {
    expect(words(await shown(5 * MINUTE, 'locale="en-GB" future'))).toBe("now");
    expect(words(await shown(5 * MINUTE, 'locale="es-ES" future'))).toBe("ahora");
    expect(words(await shown(-5 * MINUTE, 'locale="en-GB" future'))).toBe("in 5 minutes");
  });

  test("marks the moment up as a time element carrying the instant it was given", async () => {
    const el = await shown(MINUTE);
    expect(parts(el).time.getAttribute("datetime")).toBe(AT);
  });

  test("speaks the browser's language when it is given none", async () => {
    const el = await shown(MINUTE, "");
    expect(words(el)).toBe("1 min ago");
    expect(parts(el).tip.textContent!.trim()).toBe("5 Oct 2026 11:49");
  });

  test("follows a change of language", async () => {
    const el = await shown(MINUTE);
    el.locale = "es-ES";
    await el.updateComplete;
    expect(words(el)).toBe("hace 1 min");
  });

  test("draws nothing for a moment it cannot read", async () => {
    const el = (await mount(
      '<wt-relative-time datetime="not a time" locale="en-GB"></wt-relative-time>',
    )) as WtRelativeTime;
    expect(el.shadowRoot!.querySelector("button")).toBeNull();
    el.datetime = "";
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("button")).toBeNull();
    // A mouse passing over nothing drawn shows nothing and breaks nothing.
    el.dispatchEvent(new PointerEvent("pointerenter", { pointerType: "mouse" }));
    el.dispatchEvent(new PointerEvent("pointerleave", { pointerType: "mouse" }));
    expect(el.shadowRoot!.querySelector("[popover]")).toBeNull();
  });
});

describe("the exact time", () => {
  test("is the date and time in the language and zone it is given", async () => {
    expect(parts(await shown(MINUTE, 'locale="en-GB"')).tip.textContent!.trim()).toBe(
      "5 Oct 2026 11:49",
    );
    expect(parts(await shown(MINUTE, 'locale="es-ES"')).tip.textContent!.trim()).toBe(
      "5 oct 2026 11:49",
    );
    const madrid = (await mount(
      `<wt-relative-time datetime="${AT}" locale="es-ES" time-zone="Europe/Madrid"></wt-relative-time>`,
    )) as WtRelativeTime;
    expect(parts(madrid).tip.textContent!.trim()).toBe("5 oct 2026 13:49");
  });

  test("describes the button to a screen reader while it is hidden", async () => {
    const el = await shown(MINUTE);
    const { button, tip } = parts(el);
    expect(tip.matches(":popover-open")).toBe(false);
    expect(tip.id).toMatch(/^wt-relative-time-\d+$/);
    expect(button.getAttribute("aria-describedby")).toBe(tip.id);
    expect(tip.getAttribute("role")).toBe("tooltip");
    // The phrase is the button's name; the exact time is only its description.
    // Exactly the words: a space inside the button would be drawn, and underlined, before them.
    expect(button.textContent).toBe("1 min ago");
    expect(button.getAttribute("aria-label")).toBeNull();
  });

  test("shows while the mouse is over the phrase and hides when it leaves", async () => {
    const el = await shown(MINUTE);
    const { button, tip } = parts(el);
    await userEvent.hover(button);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(true));
    expect(button.getAttribute("aria-expanded")).toBe("true");
    await commands.parkPointer();
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(false));
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  test("stays while the mouse moves from the phrase onto the exact time", async () => {
    const el = await shown(MINUTE);
    const { button, tip } = parts(el);
    await userEvent.hover(button);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(true));
    await userEvent.hover(tip);
    expect(tip.matches(":popover-open")).toBe(true);
  });

  test("a tap shows it, it stays when the pointer goes, and a second tap hides it", async () => {
    const el = await shown(MINUTE);
    const { button, tip } = parts(el);
    await userEvent.click(button);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(true));
    await commands.parkPointer();
    expect(tip.matches(":popover-open")).toBe(true);
    await userEvent.click(button);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(false));
  });

  test("a touch shows it on the tap alone", async () => {
    const el = await shown(MINUTE);
    const { button, tip } = parts(el);
    el.dispatchEvent(new PointerEvent("pointerenter", { pointerType: "touch" }));
    await el.updateComplete;
    expect(tip.matches(":popover-open")).toBe(false);
    button.click();
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(true));
    el.dispatchEvent(new PointerEvent("pointerleave", { pointerType: "touch" }));
    expect(tip.matches(":popover-open")).toBe(true);
  });

  test("closes on a click anywhere else", async () => {
    const el = await shown(MINUTE);
    const { button, tip } = parts(el);
    const outside = document.createElement("button");
    outside.textContent = "Outside";
    host.append(outside);
    await userEvent.click(button);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(true));
    await userEvent.click(outside);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(false));
  });

  test("Escape closes it, returns focus to the phrase and leaves an enclosing dialog open", async () => {
    const dialogHost = await mount(
      `<wt-dialog open heading="Devices"><wt-relative-time datetime="${AT}" locale="en-GB"></wt-relative-time></wt-dialog>`,
    );
    await (dialogHost as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    const dialog = dialogHost.shadowRoot!.querySelector("dialog")!;
    const el = dialogHost.querySelector("wt-relative-time") as WtRelativeTime;
    await el.updateComplete;
    const { button, tip } = parts(el);
    await userEvent.click(button);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(true));

    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(false));
    expect(dialog.matches(":modal")).toBe(true);
    expect(el.shadowRoot!.activeElement).toBe(button);
  });

  test("stays open, and lets the key through, when a key other than Escape is pressed", async () => {
    const el = await shown(MINUTE);
    const { button, tip } = parts(el);
    await userEvent.click(button);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(true));
    const seen: boolean[] = [];
    const record = (event: KeyboardEvent) => seen.push(event.defaultPrevented);
    document.addEventListener("keydown", record);
    try {
      await userEvent.keyboard("a");
    } finally {
      document.removeEventListener("keydown", record);
    }
    expect(seen).toEqual([false]);
    expect(tip.matches(":popover-open")).toBe(true);
  });

  test("closes when focus moves to the next control", async () => {
    const el = await shown(MINUTE);
    const { button, tip } = parts(el);
    const next = document.createElement("button");
    next.textContent = "Next";
    host.append(next);
    await userEvent.click(button);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(true));
    await userEvent.keyboard("{Tab}");
    expect(document.activeElement).toBe(next);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(false));
  });

  test("given a moment it cannot read while shown, lets the next Escape close an enclosing dialog", async () => {
    const dialogHost = await mount(
      `<wt-dialog open heading="Devices"><wt-relative-time datetime="${AT}" locale="en-GB"></wt-relative-time></wt-dialog>`,
    );
    await (dialogHost as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    const dialog = dialogHost.shadowRoot!.querySelector("dialog")!;
    const el = dialogHost.querySelector("wt-relative-time") as WtRelativeTime;
    await el.updateComplete;
    await userEvent.click(parts(el).button);
    await vi.waitFor(() => expect(parts(el).tip.matches(":popover-open")).toBe(true));

    el.datetime = "not a time";
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("button")).toBeNull();

    const errors: unknown[] = [];
    const record = (event: ErrorEvent) => {
      errors.push(event.error);
      event.preventDefault();
    };
    window.addEventListener("error", record);
    try {
      await userEvent.keyboard("{Escape}");
      await vi.waitFor(() => expect(dialog.matches(":modal")).toBe(false));
    } finally {
      window.removeEventListener("error", record);
    }
    expect(errors).toEqual([]);

    // Readable again, it starts closed rather than remembering the box it lost.
    el.datetime = AT;
    await el.updateComplete;
    expect(parts(el).tip.matches(":popover-open")).toBe(false);
    expect(parts(el).button.getAttribute("aria-expanded")).toBe("false");
  });

  test("day-only, given a moment over a minute ahead while shown, lets the next Escape close an enclosing dialog", async () => {
    const dialogHost = await mount(
      `<wt-dialog open heading="Devices"><wt-relative-time datetime="${AT}" locale="en-GB" time-zone="UTC" day-only></wt-relative-time></wt-dialog>`,
    );
    await (dialogHost as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    const dialog = dialogHost.shadowRoot!.querySelector("dialog")!;
    const el = dialogHost.querySelector("wt-relative-time") as WtRelativeTime;
    el.now = () => new Date(Date.parse(AT) + HOUR);
    await el.updateComplete;
    await userEvent.click(parts(el).button);
    await vi.waitFor(() => expect(parts(el).tip.matches(":popover-open")).toBe(true));

    el.datetime = new Date(Date.parse(AT) + HOUR + 2 * MINUTE).toISOString();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("button")).toBeNull();

    const errors: unknown[] = [];
    const record = (event: ErrorEvent) => {
      errors.push(event.error);
      event.preventDefault();
    };
    window.addEventListener("error", record);
    try {
      await userEvent.keyboard("{Escape}");
      await vi.waitFor(() => expect(dialog.matches(":modal")).toBe(false));
    } finally {
      window.removeEventListener("error", record);
    }
    expect(errors).toEqual([]);

    el.datetime = AT;
    await el.updateComplete;
    expect(parts(el).tip.matches(":popover-open")).toBe(false);
    expect(parts(el).button.getAttribute("aria-expanded")).toBe("false");
  });

  test("a pinned tooltip follows its phrase while visible and closes once the phrase is hidden", async () => {
    const box = await mount(
      `<div style="height: 100px; overflow: auto"><div style="height: 40px"></div><span style="display: contents; overflow: hidden"><wt-relative-time datetime="${AT}" locale="en-GB"></wt-relative-time></span><div style="height: 400px"></div></div>`,
    );
    const el = box.querySelector("wt-relative-time") as WtRelativeTime;
    await el.updateComplete;
    const { button, tip } = parts(el);
    await userEvent.click(button);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(true));

    await commands.parkPointer();
    await scrollBy(box, 30);
    expect(tip.matches(":popover-open")).toBe(true);
    expect(tip.getBoundingClientRect().top).toBeCloseTo(button.getBoundingClientRect().bottom, 0);
    expect(el.shadowRoot!.activeElement).toBe(button);
    await scrollBy(box, 70);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(false));
    await vi.waitFor(() => expect(button.getAttribute("aria-expanded")).toBe("false"));
  });

  test("closes when its table scrolls the phrase out of sight", async () => {
    const { el, scroll } = await timesInTable();
    const { button, tip } = parts(el);
    await userEvent.click(button);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(true));
    // Off the table, so a scroll brings no other row's time under the mouse to open in its place.
    await commands.parkPointer();
    expect(tip.matches(":popover-open")).toBe(true);
    await scrollBy(scroll, 120);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(false));
  });

  test("closes when a box around its table scrolls the phrase out of sight", async () => {
    const { el } = await timesInTable();
    const table = (el.getRootNode() as ShadowRoot).host;
    const box = document.createElement("div");
    box.style.cssText = "height: 120px; overflow: auto";
    host.append(box);
    box.append(table, Object.assign(document.createElement("div"), { style: "height: 400px" }));
    await el.updateComplete;
    const { button, tip } = parts(el);
    await userEvent.click(button);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(true));
    await commands.parkPointer();
    await scrollBy(box, 120);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(false));
  });

  test("closes when the dialog body scrolls its slotted phrase out of sight", async () => {
    const dialogHost = await mount(
      `<wt-dialog open heading="Devices"><wt-relative-time datetime="${AT}" locale="en-GB"></wt-relative-time><div style="height: ${innerHeight * 2}px"></div></wt-dialog>`,
    );
    await (dialogHost as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    const body = dialogHost.shadowRoot!.querySelector<HTMLElement>(".body")!;
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
    const el = dialogHost.querySelector("wt-relative-time") as WtRelativeTime;
    await el.updateComplete;
    const { button, tip } = parts(el);
    await userEvent.click(button);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(true));
    await commands.parkPointer();
    await scrollBy(body, 120);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(false));
  });

  test("closes when the page scrolls the phrase out of sight", async () => {
    const el = await shown(MINUTE);
    const tall = document.createElement("div");
    tall.style.height = `${innerHeight * 3}px`;
    host.append(tall);
    const { button, tip } = parts(el);
    await userEvent.click(button);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(true));

    const scrolled = new Promise((resolve) =>
      window.addEventListener("scroll", resolve, { once: true }),
    );
    try {
      scrollTo(0, 50);
      await scrolled;
      await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(false));
    } finally {
      scrollTo(0, 0);
    }
  });

  test("follows the phrase when the window is resized", async () => {
    const el = await shown(MINUTE);
    el.style.position = "fixed";
    el.style.insetInlineStart = "50%";
    el.style.insetBlockStart = "40%";
    const { button, tip } = parts(el);
    button.click();
    el.style.insetInlineStart = "20%";
    el.style.insetBlockStart = "10%";
    window.dispatchEvent(new Event("resize"));
    expect(tip.matches(":popover-open")).toBe(true);
    const anchor = button.getBoundingClientRect();
    const box = tip.getBoundingClientRect();
    expect(box.left + box.width / 2).toBeCloseTo(anchor.left + anchor.width / 2, 0);
    expect(box.top).toBeCloseTo(anchor.bottom, 0);
  });

  test("a scroll or a resize does nothing once it is closed, or once it is off the page", async () => {
    const { el, scroll } = await timesInTable();
    const { button, tip } = parts(el);
    const hidden = vi.spyOn(tip, "hidePopover");
    const untouched = async (step: string) => {
      hidden.mockClear();
      tip.style.left = "1px";
      await scrollBy(scroll, 20);
      window.dispatchEvent(new Event("resize"));
      expect(hidden, step).not.toHaveBeenCalled();
      expect(tip.style.left, step).toBe("1px");
    };
    await userEvent.click(button);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(true));
    await userEvent.click(button);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(false));
    await commands.parkPointer();
    await untouched("closed");

    await userEvent.click(button);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(true));
    await commands.parkPointer();
    el.remove();
    await untouched("removed");
  });

  test("lets an Escape through once it is closed", async () => {
    const el = await shown(MINUTE);
    const { button, tip } = parts(el);
    await userEvent.click(button);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(true));
    await userEvent.click(button);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(false));
    const seen: boolean[] = [];
    const record = (event: KeyboardEvent) => seen.push(event.defaultPrevented);
    document.addEventListener("keydown", record);
    try {
      await userEvent.keyboard("{Escape}");
    } finally {
      document.removeEventListener("keydown", record);
    }
    expect(seen).toEqual([false]);
  });

  test("is placed below the phrase, centred on it, before it is first painted", async () => {
    const el = await shown(MINUTE);
    el.style.position = "fixed";
    el.style.insetInlineStart = "50%";
    el.style.insetBlockStart = "40%";
    const { button, tip } = parts(el);
    button.click();
    // Measured in the same task as the click, before any frame could paint it elsewhere.
    const anchor = button.getBoundingClientRect();
    const box = tip.getBoundingClientRect();
    expect(box.left + box.width / 2).toBeCloseTo(anchor.left + anchor.width / 2, 0);
    expect(box.top).toBeCloseTo(anchor.bottom, 0);
  });

  test("goes above the phrase where the window has no room below, and stays 8px inside it", async () => {
    const el = await shown(MINUTE);
    el.style.position = "fixed";
    el.style.insetInlineEnd = "0";
    el.style.insetBlockEnd = "0";
    const { button, tip } = parts(el);
    button.click();
    const box = tip.getBoundingClientRect();
    expect(box.right).toBeCloseTo(innerWidth - 8, 0);
    expect(box.bottom).toBeCloseTo(button.getBoundingClientRect().top, 0);

    el.style.insetInlineEnd = "";
    el.style.insetBlockEnd = "";
    el.style.insetInlineStart = "0";
    el.style.insetBlockStart = "0";
    tip.hidePopover();
    button.click();
    expect(tip.getBoundingClientRect().left).toBeCloseTo(8, 0);
  });

  test("a tap on it in a clickable table row shows the time and does not open the row", async () => {
    const table = (await mount("<wt-data-table></wt-data-table>")) as HTMLElement & {
      rows: unknown[];
      columns: unknown[];
      rowKey: (row: { id: string }) => string;
      rowClick: (row: unknown) => void;
      updateComplete: Promise<unknown>;
    };
    const { html } = await import("lit");
    const opened: unknown[] = [];
    table.rowKey = (row) => row.id;
    table.rowClick = (row) => opened.push(row);
    table.columns = [
      { key: "name", label: "Name", cell: (row: { id: string }) => row.id },
      {
        key: "seen",
        label: "Seen",
        cell: () => html`<wt-relative-time datetime=${AT} locale="en-GB"></wt-relative-time>`,
      },
    ];
    table.rows = [{ id: "d1" }];
    await table.updateComplete;
    const el = table.shadowRoot!.querySelector("wt-relative-time") as WtRelativeTime;
    await el.updateComplete;
    const { button, tip } = parts(el);
    const middle = button.getBoundingClientRect();
    // The row's activator covers the row; the phrase must sit above it to be reached at all.
    expect(
      table.shadowRoot!.elementFromPoint(
        middle.left + middle.width / 2,
        middle.top + middle.height / 2,
      ),
    ).toBe(el);
    await userEvent.click(button);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(true));
    expect(opened).toEqual([]);
  });
});

describe("as the clock moves on", () => {
  test("replaces a recent age label with minutes at the first minute", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(Date.parse(AT) + 59 * SECOND);
    const el = (await mount(
      `<wt-relative-time datetime="${AT}" locale="en-GB" recent-label="a few seconds ago"></wt-relative-time>`,
    )) as WtRelativeTime;
    expect(words(el)).toBe("a few seconds ago");
    await vi.advanceTimersByTimeAsync(SECOND);
    await el.updateComplete;
    expect(words(el)).toBe("1 min ago");
  });

  test("re-reads the phrase the moment it changes, and not before", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(Date.parse(AT) + HOUR - 30 * SECOND);
    const el = (await mount(
      `<wt-relative-time datetime="${AT}" locale="en-GB"></wt-relative-time>`,
    )) as WtRelativeTime;
    expect(words(el)).toBe("59 min ago");
    await vi.advanceTimersByTimeAsync(30 * SECOND - 1);
    await el.updateComplete;
    expect(words(el)).toBe("59 min ago");
    await vi.advanceTimersByTimeAsync(1);
    await el.updateComplete;
    expect(words(el)).toBe("1 h ago");
    await vi.advanceTimersByTimeAsync(MINUTE);
    await el.updateComplete;
    expect(words(el)).toBe("1 h 1 min ago");
  });

  test("counts a closing window down in minutes, then in seconds near its end", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(Date.parse(AT) - (MINUTE + 30 * SECOND));
    const el = (await mount(
      `<wt-relative-time datetime="${AT}" locale="en-GB" future></wt-relative-time>`,
    )) as WtRelativeTime;
    expect(words(el)).toBe("in 1 minute");
    await vi.advanceTimersByTimeAsync(30 * SECOND);
    await el.updateComplete;
    expect(words(el)).toBe("in 1 minute");
    await vi.advanceTimersByTimeAsync(1);
    await el.updateComplete;
    expect(words(el)).toBe("in 59 seconds");
    await vi.advanceTimersByTimeAsync(SECOND);
    await el.updateComplete;
    expect(words(el)).toBe("in 58 seconds");
    await vi.advanceTimersByTimeAsync(MINUTE);
    await el.updateComplete;
    expect(words(el)).toBe("now");
    // Nothing is left to count once the window has gone.
    expect(vi.getTimerCount()).toBe(0);
  });

  test("wakes just after a deadline passes a whole minute, never at once", async () => {
    const wakes = vi.spyOn(globalThis, "setTimeout");
    // Exactly a minute ahead reads "in 1 minute"; it changes the moment less than that is left.
    await shown(-MINUTE);
    expect(wakes).toHaveBeenLastCalledWith(expect.any(Function), 1);
    await shown(-(MINUTE + 20 * SECOND));
    expect(wakes).toHaveBeenLastCalledWith(expect.any(Function), 20 * SECOND);
  });

  test("leaves no timer behind once it is taken off the page, and starts one when put back", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(Date.parse(AT) + MINUTE);
    const el = (await mount(
      `<wt-relative-time datetime="${AT}" locale="en-GB"></wt-relative-time>`,
    )) as WtRelativeTime;
    expect(vi.getTimerCount()).toBe(1);
    el.remove();
    expect(vi.getTimerCount()).toBe(0);
    vi.setSystemTime(Date.parse(AT) + 3 * MINUTE);
    host.append(el);
    await el.updateComplete;
    expect(words(el)).toBe("3 min ago");
    expect(vi.getTimerCount()).toBe(1);
  });

  test("keeps one timer however often it is drawn", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(Date.parse(AT) + MINUTE);
    const el = (await mount(
      `<wt-relative-time datetime="${AT}" locale="en-GB"></wt-relative-time>`,
    )) as WtRelativeTime;
    el.locale = "es-ES";
    await el.updateComplete;
    el.locale = "en-GB";
    await el.updateComplete;
    expect(vi.getTimerCount()).toBe(1);
  });
});

describe("paints from tokens", () => {
  test("the exact time's box", async () => {
    const el = await shown(MINUTE);
    host.style.setProperty("--wt-color-surface", "rgb(1, 2, 3)");
    host.style.setProperty("--wt-color-border", "rgb(4, 5, 6)");
    host.style.setProperty("--wt-color-text", "rgb(7, 8, 9)");
    const { button, tip } = parts(el);
    button.click();
    const style = getComputedStyle(tip);
    expect(style.backgroundColor).toBe("rgb(1, 2, 3)");
    expect(style.borderTopColor).toBe("rgb(4, 5, 6)");
    expect(style.color).toBe("rgb(7, 8, 9)");
  });

  test("the phrase takes the colour and type of the text around it", async () => {
    const el = await shown(MINUTE);
    host.style.color = "rgb(10, 20, 30)";
    host.style.fontSize = "13px";
    const style = getComputedStyle(parts(el).button);
    expect(style.color).toBe("rgb(10, 20, 30)");
    expect(style.fontSize).toBe("13px");
    expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(style.textDecorationStyle).toBe("dotted");
  });

  test("the focus ring", async () => {
    const el = await shown(MINUTE);
    host.style.setProperty("--wt-focus-ring", "3px solid rgb(11, 12, 13)");
    const before = document.createElement("input");
    host.prepend(before);
    before.focus();
    await userEvent.keyboard("{Tab}");
    expect(el.shadowRoot!.activeElement).toBe(parts(el).button);
    const style = getComputedStyle(parts(el).button);
    expect(style.outlineColor).toBe("rgb(11, 12, 13)");
    expect(style.outlineWidth).toBe("3px");
  });
});

describe("as a control on the page", () => {
  test("hands focus given to it to the phrase", async () => {
    const el = await shown(MINUTE);
    el.focus();
    expect(el.shadowRoot!.activeElement).toBe(parts(el).button);
  });

  test("tells its controllers when it leaves the page", async () => {
    const el = await shown(MINUTE);
    const gone = vi.fn();
    el.addController({ hostDisconnected: gone });
    el.remove();
    expect(gone).toHaveBeenCalledOnce();
  });
});

describe("at the edges", () => {
  test("a deadline reached this very moment reads now, and no clock is left running", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(Date.parse(AT));
    const el = (await mount(
      `<wt-relative-time datetime="${AT}" locale="en-GB" future></wt-relative-time>`,
    )) as WtRelativeTime;
    expect(words(el)).toBe("now");
    expect(vi.getTimerCount()).toBe(0);
  });

  test("a moment that is this very moment re-reads a whole minute later, not at once", async () => {
    const wakes = vi.spyOn(globalThis, "setTimeout");
    expect(words(await shown(0))).toBe("0 min ago");
    expect(wakes).toHaveBeenLastCalledWith(expect.any(Function), MINUTE);
  });

  test("tells a screen reader the exact time is collapsed before anyone has touched it", async () => {
    const { button } = parts(await shown(MINUTE));
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  test("a touch lifting off the phrase leaves the exact time the mouse opened", async () => {
    const el = await shown(MINUTE);
    const { button, tip } = parts(el);
    await userEvent.hover(button);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(true));
    el.dispatchEvent(new PointerEvent("pointerleave", { pointerType: "touch" }));
    expect(tip.matches(":popover-open")).toBe(true);
  });

  test("once a click elsewhere closes a tapped exact time, hovering shows it only while the mouse stays", async () => {
    const el = await shown(MINUTE);
    el.style.position = "fixed";
    el.style.insetInlineStart = "50%";
    el.style.insetBlockStart = "40%";
    const { button, tip } = parts(el);
    // Text, not a control, so the click takes no focus and only the browser's own dismissal acts.
    const outside = document.createElement("p");
    outside.textContent = "Outside";
    host.append(outside);
    await userEvent.click(button);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(true));
    await userEvent.click(outside);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(false));
    await vi.waitFor(() => expect(button.getAttribute("aria-expanded")).toBe("false"));

    // Closed, a resize no longer moves it.
    const left = tip.style.left;
    el.style.insetInlineStart = "10%";
    window.dispatchEvent(new Event("resize"));
    expect(tip.style.left).toBe(left);

    await userEvent.hover(button);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(true));
    await commands.parkPointer();
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(false));
  });

  test("the Escape that closes it never reaches a key handler on the page around it", async () => {
    const el = await shown(MINUTE);
    const { button, tip } = parts(el);
    const heard: string[] = [];
    host.addEventListener("keydown", (event) => heard.push(event.key));
    await userEvent.click(button);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(true));
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(false));
    expect(heard).toEqual([]);
    await userEvent.keyboard("{Escape}");
    expect(heard).toEqual(["Escape"]);
  });

  test("stays open when focus moves onto the phrase it describes", async () => {
    const el = await shown(MINUTE);
    const { button, tip } = parts(el);
    await userEvent.hover(button);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(true));
    button.focus();
    expect(el.shadowRoot!.activeElement).toBe(button);
    expect(tip.matches(":popover-open")).toBe(true);
  });

  test("goes below the phrase when it fits there with exactly 8px to spare, and above when it does not", async () => {
    const el = await shown(MINUTE);
    el.style.position = "fixed";
    el.style.insetInlineStart = "40%";
    el.style.insetBlockStart = "100px";
    const { button, tip } = parts(el);
    button.click();
    const height = tip.getBoundingClientRect().height;
    tip.hidePopover();
    const fitsExactly = 100 + (innerHeight - 8 - height - button.getBoundingClientRect().bottom);
    el.style.insetBlockStart = `${fitsExactly}px`;
    button.click();
    expect(button.getBoundingClientRect().bottom + height).toBe(innerHeight - 8);
    expect(tip.getBoundingClientRect().top).toBeCloseTo(button.getBoundingClientRect().bottom, 0);
    tip.hidePopover();

    el.style.insetBlockStart = `${fitsExactly + 4}px`;
    button.click();
    expect(tip.getBoundingClientRect().bottom).toBeCloseTo(button.getBoundingClientRect().top, 0);
  });
});

describe("as a calendar, for a moment more than a day gone", () => {
  // AT is Monday 5 October 2026, 11:49 UTC.
  const NEW_YEAR = Date.parse("2027-01-01T00:00:00.000Z") - Date.parse(AT);

  test.each([
    ["under a day ago", DAY - 1, "23 h 59 min ago", "hace 23 h 59 min"],
    ["a day ago", DAY, "Yesterday 11:49", "Ayer 11:49"],
    ["a millisecond short of six days ago", 6 * DAY - 1, "5 Oct 11:49", "5 oct 11:49"],
    ["six days ago", 6 * DAY, "5 Oct 11:49", "5 oct 11:49"],
    ["a millisecond before the new year", NEW_YEAR - 1, "5 Oct 11:49", "5 oct 11:49"],
    ["in the new year", NEW_YEAR, "5 Oct 2026 11:49", "5 oct 2026 11:49"],
    ["two days ahead", -2 * DAY, "in 2 days", "dentro de 2 días"],
  ])("%s reads in English and Spanish", async (_, elapsed, english, spanish) => {
    expect(words(await shown(elapsed, 'locale="en-GB" calendar'))).toBe(english);
    expect(words(await shown(elapsed, 'locale="es-ES" calendar'))).toBe(spanish);
  });

  test("leaves the phrase counting days when it is not asked for a calendar", async () => {
    expect(words(await shown(6 * DAY))).toBe("6 days ago");
  });

  test("says a deadline gone days ago is now, as without the calendar", async () => {
    expect(words(await shown(2 * DAY, 'locale="en-GB" calendar future'))).toBe("now");
  });

  test("names the date and time in the zone it is given", async () => {
    // 11:49 UTC on 5 October is 00:49 on Tuesday 6 October in Auckland (UTC+13).
    const auckland = 'locale="en-GB" calendar time-zone="Pacific/Auckland"';
    const at = async (elapsed: number, attributes: string) => {
      const el = (await mount(
        `<wt-relative-time datetime="${AT}" ${attributes}></wt-relative-time>`,
      )) as WtRelativeTime;
      el.now = () => new Date(Date.parse(AT) + elapsed);
      await el.updateComplete;
      return words(el);
    };
    expect(await at(2 * DAY, auckland)).toBe("6 Oct 00:49");
    // 12:00 UTC on 31 December is already 1 January 2027 in Auckland, and still 2026 in UTC.
    const lateDecember = Date.parse("2026-12-31T12:00:00.000Z") - Date.parse(AT);
    expect(await at(lateDecember, auckland)).toBe("6 Oct 2026 00:49");
    expect(await at(lateDecember, 'locale="en-GB" calendar time-zone="UTC"')).toBe("5 Oct 11:49");
  });

  test.each([
    // The Buddhist calendar numbers 2026 as 2569; Egyptian Arabic writes its digits as ٢٠٢٦.
    ["th-TH", "2569"],
    ["ar-EG", "٢٠٢٦"],
  ])(
    "leaves this year's year off in %s, whose year is not written 2026, and adds it in the new year",
    async (locale, year) => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      vi.setSystemTime(Date.parse(AT) + 6 * DAY);
      const el = (await mount(
        `<wt-relative-time datetime="${AT}" locale="${locale}" time-zone="UTC" calendar></wt-relative-time>`,
      )) as WtRelativeTime;
      expect(words(el)).not.toContain(year);
      // The words still change at the new year, so a wait for it is set.
      expect(vi.getTimerCount()).toBe(1);
      el.now = () => new Date(Date.parse(AT) + NEW_YEAR);
      el.requestUpdate();
      await el.updateComplete;
      expect(words(el)).toContain(year);
    },
  );

  test("re-reads the phrase at the day and at midnight, and not before", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const wakes = vi.spyOn(globalThis, "setTimeout");
    const instant = "2026-10-23T22:01:00.000Z";
    const untilMidnight = DAY + 59 * MINUTE;
    vi.setSystemTime(Date.parse(instant) + DAY - 30 * SECOND);
    const el = (await mount(
      `<wt-relative-time datetime="${instant}" locale="en-GB" time-zone="Europe/Madrid" calendar></wt-relative-time>`,
    )) as WtRelativeTime;
    expect(words(el)).toBe("23 h 59 min ago");
    await vi.advanceTimersByTimeAsync(30 * SECOND - 1);
    await el.updateComplete;
    expect(words(el)).toBe("23 h 59 min ago");
    await vi.advanceTimersByTimeAsync(1);
    await el.updateComplete;
    expect(words(el)).toBe("Yesterday 00:01");
    expect(wakes).toHaveBeenLastCalledWith(expect.any(Function), untilMidnight);
    await vi.advanceTimersByTimeAsync(untilMidnight - 1);
    await el.updateComplete;
    expect(words(el)).toBe("Yesterday 00:01");
    await vi.advanceTimersByTimeAsync(1);
    await el.updateComplete;
    expect(words(el)).toBe("24 Oct 00:01");
  });

  test("adds the year the moment the new year starts in its zone", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    // New year in Auckland is 11:00 UTC on 31 December.
    vi.setSystemTime(Date.parse("2026-12-31T10:59:30.000Z"));
    const el = (await mount(
      `<wt-relative-time datetime="${AT}" locale="en-GB" time-zone="Pacific/Auckland" calendar></wt-relative-time>`,
    )) as WtRelativeTime;
    expect(words(el)).toBe("6 Oct 00:49");
    await vi.advanceTimersByTimeAsync(30 * SECOND - 1);
    await el.updateComplete;
    expect(words(el)).toBe("6 Oct 00:49");
    await vi.advanceTimersByTimeAsync(1);
    await el.updateComplete;
    expect(words(el)).toBe("6 Oct 2026 00:49");
    // Nothing is left to change once the year is shown.
    expect(vi.getTimerCount()).toBe(0);
  });

  test("never asks for a longer wait than a timer can hold, and reads the same when it wakes early", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    // Six days on is 11 October, months before the new year.
    vi.setSystemTime(Date.parse(AT) + 6 * DAY);
    const wakes = vi.spyOn(globalThis, "setTimeout");
    const el = (await mount(
      `<wt-relative-time datetime="${AT}" locale="en-GB" time-zone="UTC" calendar></wt-relative-time>`,
    )) as WtRelativeTime;
    expect(wakes).toHaveBeenLastCalledWith(expect.any(Function), 2 ** 31 - 1);
    await vi.advanceTimersByTimeAsync(2 ** 31 - 1);
    await el.updateComplete;
    expect(words(el)).toBe("5 Oct 11:49");
    expect(vi.getTimerCount()).toBe(1);
  });
});

describe("once a press elsewhere or a new reading comes", () => {
  test("lets an Escape through once a press on something that takes no focus has closed it", async () => {
    const el = await shown(MINUTE);
    const { button, tip } = parts(el);
    const outside = document.createElement("div");
    outside.textContent = "Outside";
    host.append(outside);
    const opened = new Promise((resolve) =>
      tip.addEventListener("toggle", resolve, { once: true }),
    );
    await userEvent.click(button);
    await opened;
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(true));
    const closed = new Promise<ToggleEvent>((resolve) =>
      tip.addEventListener("toggle", (event) => resolve(event as ToggleEvent), { once: true }),
    );
    await userEvent.click(outside);
    expect((await closed).newState).toBe("closed");
    const seen: boolean[] = [];
    const record = (event: KeyboardEvent) => seen.push(event.defaultPrevented);
    document.addEventListener("keydown", record);
    try {
      await userEvent.keyboard("{Escape}");
    } finally {
      document.removeEventListener("keydown", record);
    }
    expect(seen).toEqual([false]);
  });

  test("day-only, a tapped exact time stays open when the words are read again", async () => {
    const el = await shown(5 * MINUTE, 'locale="en-GB" day-only');
    const { button, tip } = parts(el);
    await userEvent.click(button);
    await vi.waitFor(() => expect(tip.matches(":popover-open")).toBe(true));
    el.now = () => new Date(Date.parse(AT) + 6 * MINUTE);
    await el.updateComplete;
    expect(words(el)).toBe("6 min ago");
    expect(tip.matches(":popover-open")).toBe(true);
  });
});
