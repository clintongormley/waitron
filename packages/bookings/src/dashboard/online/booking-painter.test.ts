import { applyTokens } from "@waitron/ui";
import { page } from "vitest/browser";
import { expect, test, vi } from "vitest";
import { bookingHours } from "./booking-paint.js";
import { createRequest } from "@waitron/dashboard-kit";
import "./booking-painter.js";

const quiet = { profileId: "quiet", startsAt: "13:00", endsAt: "16:00" };
const day = { dateId: "first", date: "2027-01-08", blocks: null, seasonBlocks: [quiet] };

async function mount(readOnly = false) {
  await page.viewport(1280, 900);
  const writes: unknown[] = [];
  const hours = bookingHours(
    createRequest({
      fetchImpl: async (_, init) => {
        writes.push(JSON.parse(String(init.body)));
        return writes.length === 1
          ? Response.json({}, { status: 500 })
          : Response.json({ days: [{ ...day, blocks: [] }] });
      },
    }),
    "bar",
    "special-day",
    "festival",
  );
  const editor = document.createElement("booking-painter");
  editor.model = {
    heading: "Festival",
    source: [day],
    hours,
    target: "festival",
    departmentName: "Bar",
    cutover: "06:00",
    columns: [{ key: "first", label: "Friday" }],
    periods: [],
    underlay: new Map(),
    profiles: [
      {
        id: "quiet",
        name: "Quiet",
        colour: "green",
        arrivals: { kind: "sittings", times: ["14:30"] },
      },
    ],
  };
  editor.readOnly = readOnly;
  document.body.append(editor);
  await editor.updateComplete;
  const frame = editor.shadowRoot?.querySelector("painter-frame");
  expect(frame).toBeTruthy();
  await frame!.updateComplete;
  const grid = editor.shadowRoot!.querySelector("paint-grid")!;
  await grid.updateComplete;
  return { editor, frame: frame!, grid, writes };
}

test("Help explains arrivals and links to Calendar on desktop and phone", async ({
  onTestFinished,
}) => {
  const { editor } = await mount();
  onTestFinished(async () => {
    editor.remove();
    await page.viewport(1280, 900);
  });
  const help = (parent: string) =>
    editor
      .shadowRoot!.querySelector(parent + ' wt-help-tooltip[mode="help-mode"]')
      ?.getAttribute("guide-href");
  const copy = () => editor.shadowRoot!.querySelector("wt-help-tooltip")?.textContent;
  expect.soft(copy()).toContain("Guests can book to arrive during these hours.");
  expect.soft(copy()).toContain("special date");
  expect(help(".paint")).toBe("/help/en/opening-hours");
  await page.viewport(390, 844);
  await vi.waitFor(() => expect(help(".day-choices")).toBe("/help/en/opening-hours"));
});

test("undoing a clear makes Save quiet, a refused save keeps the empty date for retry", async ({
  onTestFinished,
}) => {
  const { editor, frame, grid, writes } = await mount();
  onTestFinished(() => editor.remove());
  const save = frame.shadowRoot!.querySelector('[data-test="save"]') as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  expect(
    editor.shadowRoot!.querySelector('[data-test="paint-closed"]')!.getAttribute("label"),
  ).toBe("No bookings");
  const action = async (label: string) => {
    [...grid.shadowRoot!.querySelectorAll<HTMLElement>("wt-row-actions wt-button")]
      .find((button) => button.textContent!.trim() === label)!
      .click();
    await editor.updateComplete;
    await frame.updateComplete;
    await grid.updateComplete;
  };
  await action("Clear");
  expect(save.disabled).toBe(false);
  editor.model = { ...editor.model, heading: "Festival weekend" };
  await editor.updateComplete;
  await frame.updateComplete;
  expect(frame.heading).toBe("Festival weekend");
  expect(save.disabled).toBe(false);
  await action("Follow the season");
  expect(save.disabled).toBe(true);
  expect(grid.shadowRoot!.querySelector(".block")!.textContent).toContain("Quiet");
  await action("Clear");
  save.click();
  await vi.waitFor(() => expect(frame.refusal).toBe("Request unsuccessful, please try again."));
  expect(grid.shadowRoot!.querySelector(".block")).toBeNull();
  expect(save.disabled).toBe(false);
  save.click();
  await vi.waitFor(() => expect(save.disabled).toBe(true));
  expect(frame.refusal).toBe("");
  expect(writes).toEqual(Array(2).fill({ days: [{ dateId: "first", blocks: [] }] }));
});

test("viewers see hours without brushes, date actions or Save", async ({ onTestFinished }) => {
  const { editor, frame, grid } = await mount(true);
  onTestFinished(() => editor.remove());
  expect(grid.shadowRoot!.querySelector(".block")!.textContent).toContain("Quiet");
  expect(grid.shadowRoot!.querySelector("wt-row-actions")).toBeNull();
  expect(editor.shadowRoot!.querySelector(".paint")).toBeNull();
  expect(frame.shadowRoot!.querySelector('[data-test="save"]')).toBeNull();
});

test("shortening inherited hours shows the gap as no bookings and changes only the draft", async ({
  onTestFinished,
}) => {
  const { editor, grid, frame, writes } = await mount();
  onTestFinished(() => editor.remove());
  grid.shadowRoot!.querySelector<HTMLElement>(".block")!.click();
  await editor.updateComplete;
  const dialog = editor.shadowRoot!.querySelector("wt-modal");
  expect(dialog?.heading).toBe("Change hours on Friday");
  const field = dialog!.querySelector<HTMLElementTagNameMap["wt-combobox"]>('[name="period"]')!;
  expect(field.label).toBe("Profile");
  expect(field.options.map((o) => o.label)).toEqual(["Quiet", "No bookings"]);
  dialog!
    .querySelector('[name="to"]')!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "15:00" } }));
  await editor.updateComplete;
  expect(dialog!.querySelector("strong")?.textContent).toContain("No bookings");
  dialog!.querySelector<HTMLElement>('[data-test="apply-hours"]')!.click();
  await editor.updateComplete;
  expect(grid.days.get("first")).toEqual([
    { periodId: "quiet", startsAt: "13:00", endsAt: "15:00" },
  ]);
  expect(grid.following.has("first")).toBe(false);
  expect(frame.dirty).toBe(true);
  expect(writes).toEqual([]);
});

test("on a phone a single date can clear inherited hours, add hours or follow again", async ({
  onTestFinished,
}) => {
  const { editor, frame, writes } = await mount();
  onTestFinished(async () => {
    editor.remove();
    await page.viewport(1280, 900);
  });
  applyTokens(editor);
  const lunch = { periodId: "lunch", startsAt: "12:00", endsAt: "16:00" };
  const dinner = { periodId: "dinner", startsAt: "19:00", endsAt: "23:00" };
  editor.model = { ...editor.model, underlay: new Map([["first", [lunch, dinner]]]) };
  await page.viewport(360, 800);
  const root = editor.shadowRoot!;
  await vi.waitFor(() => expect(root.querySelector("painter-day-list")).toBeTruthy());
  const label = document.createRange();
  label.selectNodeContents(root.querySelector('[data-test="add-hours"]')!);
  expect.soft(label.getClientRects().length).toBe(1);
  const list = root.querySelector("painter-day-list")!;
  expect(root.querySelector("paint-grid")).toBeNull();
  expect(root.querySelector("painter-day-strip")).toBeNull();
  expect(list.rows).toMatchObject([{ name: "Quiet", inherited: true }]);
  expect(list.shadowRoot!.querySelector("button")?.textContent).toContain("14:30");
  const actions = [...root.querySelectorAll<HTMLElement>("wt-row-actions wt-button")];
  expect(actions.map((a) => a.textContent!.trim())).toEqual(["Clear", "Follow the season"]);
  actions[0]!.click();
  await editor.updateComplete;
  expect(list.rows).toMatchObject([{ name: "No bookings" }]);
  expect(frame.dirty).toBe(true);
  actions[1]!.click();
  await editor.updateComplete;
  expect(frame.dirty).toBe(false);
  root.querySelector<HTMLElement>('[data-test="add-hours"]')!.click();
  await editor.updateComplete;
  expect(root.querySelector("wt-modal")?.heading).toBe("Add hours on Friday");
  expect(writes).toEqual([]);
});

test("sideways phone copies to another date but refuses a block across its day start", async ({
  onTestFinished,
}) => {
  const { editor, frame } = await mount();
  onTestFinished(async () => {
    editor.remove();
    await page.viewport(1280, 900);
  });
  editor.model = {
    ...editor.model,
    target: "three",
    columns: [
      ...editor.model.columns,
      { key: "second", label: "Saturday", cutover: "14:00" },
      { key: "third", label: "Sunday" },
    ],
    source: [
      day,
      { ...day, dateId: "second", date: "2027-01-09", blocks: [] },
      { ...day, dateId: "third", date: "2027-01-10", blocks: [] },
    ],
  };
  applyTokens(editor);
  await page.viewport(844, 390);
  const root = editor.shadowRoot!;
  await vi.waitFor(() => expect(root.querySelector("painter-day-strip")?.days).toHaveLength(3));
  root.querySelector<HTMLElement>(".day-heading wt-button[icon=menu-copy]")!.click();
  await editor.updateComplete;
  const popup = root.querySelector("wt-modal")!;
  const copy = popup.querySelectorAll("wt-button")[1]!;
  const second = popup.querySelector<HTMLInputElement>("[name=copyTo-second]")!;
  expect(second.closest("label")!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  second.click();
  await editor.updateComplete;
  copy.click();
  await editor.updateComplete;
  expect(popup.textContent).toContain(
    "The copied paint does not fit the business-day start on Saturday.",
  );
  expect(frame.dirty).toBe(false);
  second.click();
  popup.querySelector<HTMLInputElement>("[name=copyTo-third]")!.click();
  await editor.updateComplete;
  copy.click();
  await editor.updateComplete;
  const strip = root.querySelector("painter-day-strip")!;
  expect(strip.days[2]!.name).toContain("Quiet 13:00–16:00");
  strip.dispatchEvent(new CustomEvent("day-pick", { detail: "third" }));
  await editor.updateComplete;
  expect(root.querySelector("h3")!.textContent).toContain("Sunday");
  expect(root.querySelector("painter-day-list")!.rows[0]!.inherited).toBe(false);
  expect(frame.dirty).toBe(true);
});

test("the later profile owns a shared sitting and stays selected for Add hours on a phone", async ({
  onTestFinished,
}) => {
  const { editor, grid } = await mount();
  onTestFinished(async () => {
    editor.remove();
    await page.viewport(1280, 900);
  });
  editor.model = {
    ...editor.model,
    target: "touching",
    profiles: [
      ...editor.model.profiles,
      { ...editor.model.profiles[0]!, id: "busy", name: "Busy" },
    ],
    source: [
      {
        ...day,
        blocks: [
          { ...quiet, startsAt: "12:00", endsAt: "14:30" },
          { ...quiet, profileId: "busy", startsAt: "14:30", endsAt: "17:00" },
        ],
      },
    ],
  };
  await editor.updateComplete;
  await grid.updateComplete;
  const blocks = grid.shadowRoot!.querySelectorAll("button.block");
  expect.soft(blocks[0]!.textContent).not.toContain("14:30");
  expect(blocks[1]!.textContent).toContain("14:30");
  const root = editor.shadowRoot!;
  root.querySelector<HTMLElement>('[data-test="paint-busy"]')!.click();
  await page.viewport(390, 844);
  await vi.waitFor(() => expect(root.querySelector('[data-test="add-hours"]')).toBeTruthy());
  expect(
    root.querySelector("painter-day-list")!.rows.find((row) => row.startsAt === "12:00")?.times,
  ).toBe("No sittings in these hours");
  root.querySelector<HTMLElement>('[data-test="add-hours"]')!.click();
  await editor.updateComplete;
  expect(root.querySelector<HTMLElementTagNameMap["wt-combobox"]>('[name="period"]')!.value).toBe(
    "busy",
  );
});

test("Clear can opt out of an empty season day before the season gets hours", async ({
  onTestFinished,
}) => {
  const { editor, grid, frame } = await mount();
  onTestFinished(async () => {
    editor.remove();
    await page.viewport(1280, 900);
  });
  editor.model = {
    ...editor.model,
    target: "empty",
    cutover: "05:07",
    source: [{ ...day, seasonBlocks: [] }],
  };
  await editor.updateComplete;
  await grid.updateComplete;
  const action = (name: string) =>
    [...grid.shadowRoot!.querySelectorAll<HTMLElement>("wt-row-actions wt-button")]
      .find((b) => b.textContent!.trim() === name)!
      .click();
  action("Clear");
  await editor.updateComplete;
  expect.soft(frame.dirty).toBe(true);
  expect.soft(grid.following.has("first")).toBe(false);
  action("Follow the season");
  await page.viewport(390, 844);
  await vi.waitFor(() => expect(editor.shadowRoot!.querySelector("painter-day-list")).toBeTruthy());
  expect(editor.shadowRoot!.querySelector("painter-day-list")!.rows[0]!.name).toBe(
    "Follows the season",
  );
  const actions = editor.shadowRoot!.querySelectorAll<HTMLElement>("wt-row-actions wt-button");
  actions[0]!.click();
  await editor.updateComplete;
  expect(frame.dirty).toBe(true);
  expect(editor.shadowRoot!.querySelector("painter-day-list")!.rows[0]!.name).toBe("No bookings");
  actions[1]!.click();
  await editor.updateComplete;
  expect(frame.dirty).toBe(false);
  editor.shadowRoot!.querySelector<HTMLElement>('[data-test="add-hours"]')!.click();
  await editor.updateComplete;
  expect(
    editor.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>('[name="to"]')!.value,
  ).toBe("05:30");
});

test("one save covers both departments and retries only the refused one", async ({
  onTestFinished,
}) => {
  const { editor, frame, grid, writes } = await mount();
  onTestFinished(() => editor.remove());
  const bar = editor.model;
  const hallSave = vi.fn(async () => [{ ...day, blocks: [] }]);
  const hall = {
    ...bar,
    departmentName: "Hall",
    target: "hall",
    hours: { ...bar.hours, save: hallSave },
  };
  const clear = async () => {
    grid.dispatchEvent(new CustomEvent("paint-change", { detail: { key: "first", day: [] } }));
    await editor.updateComplete;
  };
  editor.model = hall;
  await editor.updateComplete;
  await clear();
  editor.model = bar;
  await editor.updateComplete;
  expect(grid.days.get("first")).toHaveLength(1);
  await clear();
  editor.model = hall;
  await editor.updateComplete;
  expect(grid.days.get("first")).toEqual([]);
  const save = frame.shadowRoot!.querySelector<HTMLElement>('[data-test="save"]')!;
  save.click();
  await expect
    .poll(() => frame.refusal)
    .toBe("Bar: Request unsuccessful, please try again. Hall is saved.");
  expect(hallSave).toHaveBeenCalledWith([day], new Map([["first", []]]));
  save.click();
  await expect.poll(() => frame.dirty).toBe(false);
  expect(hallSave).toHaveBeenCalledOnce();
  expect(writes).toEqual(Array(2).fill({ days: [{ dateId: "first", blocks: [] }] }));
});

test("Enter offers clock quarters even when the business day starts between them", async ({
  onTestFinished,
}) => {
  const { editor, grid } = await mount();
  onTestFinished(() => editor.remove());
  editor.model = { ...editor.model, cutover: "05:07" };
  await editor.updateComplete;
  await grid.updateComplete;
  const root = grid.shadowRoot!;
  root
    .querySelector(".day")!
    .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await grid.updateComplete;
  await editor.updateComplete;
  const from =
    editor.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>('[name="from"]')!;
  expect.soft(from.value).toBe("05:15");
  expect(from.options.map((o) => o.value)).not.toContain("05:07");
});

test("painting the same profile keeps a date following its season", async ({ onTestFinished }) => {
  const { editor, frame, grid } = await mount();
  onTestFinished(() => editor.remove());
  grid.dispatchEvent(
    new CustomEvent("paint-change", {
      detail: { key: "first", day: [...grid.days.get("first")!] },
    }),
  );
  await editor.updateComplete;
  expect(frame.dirty).toBe(false);
  expect(grid.following.has("first")).toBe(true);
});

test("copying identical hours on a phone keeps the destination following", async ({
  onTestFinished,
}) => {
  const { editor, frame } = await mount();
  onTestFinished(async () => {
    editor.remove();
    await page.viewport(1280, 900);
  });
  editor.model = {
    ...editor.model,
    target: "pair",
    columns: [...editor.model.columns, { key: "second", label: "Saturday" }],
    source: [day, { ...day, dateId: "second", date: "2027-01-09" }],
  };
  await page.viewport(390, 844);
  const root = editor.shadowRoot!;
  await vi.waitFor(() => expect(root.querySelector("painter-day-strip")?.days).toHaveLength(2));
  root.querySelector<HTMLElement>(".day-heading wt-button[icon=menu-copy]")!.click();
  await editor.updateComplete;
  const popup = root.querySelector("wt-modal")!;
  popup.querySelector<HTMLInputElement>("[name=copyTo-second]")!.click();
  await editor.updateComplete;
  popup.querySelectorAll("wt-button")[1]!.click();
  await editor.updateComplete;
  expect(frame.dirty).toBe(false);
});

test("Add hours wraps past the last bookable quarter on the phone", async ({ onTestFinished }) => {
  const { editor } = await mount();
  onTestFinished(async () => {
    editor.remove();
    await page.viewport(1280, 900);
  });
  editor.model = {
    ...editor.model,
    target: "night",
    cutover: "05:07",
    source: [{ ...day, seasonBlocks: [{ ...quiet, startsAt: "19:00", endsAt: "05:00" }] }],
  };
  await page.viewport(390, 844);
  const root = editor.shadowRoot!;
  await vi.waitFor(() => expect(root.querySelector("[data-test=add-hours]")).toBeTruthy());
  root.querySelector<HTMLElement>("[data-test=add-hours]")!.click();
  await editor.updateComplete;
  expect(
    [...root.querySelectorAll("wt-combobox")]
      .filter((c) => ["from", "to"].includes(c.name))
      .map((c) => c.value),
  ).toEqual(["05:15", "05:30"]);
});

test("a special day without dates says so on the phone", async ({ onTestFinished }) => {
  const { editor } = await mount();
  onTestFinished(async () => {
    editor.remove();
    await page.viewport(1280, 900);
  });
  await page.viewport(390, 844);
  await vi.waitFor(() => expect(editor.shadowRoot!.querySelector("painter-day-list")).toBeTruthy());
  editor.model = { ...editor.model, target: "empty", band: "special", columns: [], source: [] };
  await editor.updateComplete;
  expect(editor.shadowRoot!.querySelector('wt-card [role="status"]')?.textContent).toBe(
    "This special day has no dates yet.",
  );
  expect(editor.shadowRoot!.querySelector("painter-frame")!.heading).toBe("Festival: special day");
  expect(editor.shadowRoot!.querySelector("[data-test=add-hours]")).toBeNull();
});

test("a late save leaves another department's hours alone", async ({ onTestFinished }) => {
  const { editor, frame, grid } = await mount();
  onTestFinished(() => editor.remove());
  let answer!: (days: (typeof day)[]) => void;
  const saved = new Promise<(typeof day)[]>((resolve) => (answer = resolve));
  const save = vi.fn(() => saved);
  editor.model = { ...editor.model, hours: { ...editor.model.hours, save } };
  const shown = () => grid.shadowRoot!.querySelector(".block")?.textContent;
  const drawn = async () => {
    await editor.updateComplete;
    await frame.updateComplete;
    await grid.updateComplete;
  };
  const detail = { key: "first", day: [], clear: true };
  grid.dispatchEvent(new CustomEvent("paint-change", { detail }));
  await drawn();
  expect(shown()).toBeUndefined();
  frame.shadowRoot!.querySelector<HTMLElement>('[data-test="save"]')!.click();
  expect(save).toHaveBeenCalledOnce();
  editor.model = { ...editor.model, target: "other" };
  answer([{ ...day, seasonBlocks: [] }]);
  await saved;
  await drawn();
  expect(shown()).toContain("Quiet");
});
