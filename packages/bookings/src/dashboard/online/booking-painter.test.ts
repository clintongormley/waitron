import { expect, test, vi } from "vitest";
import { bookingHours } from "./booking-paint.js";
import { createRequest } from "@waitron/dashboard-kit";
import "./booking-painter.js";

const quiet = { profileId: "quiet", startsAt: "13:00", endsAt: "16:00" };
const day = { dateId: "first", date: "2027-01-08", blocks: null, seasonBlocks: [quiet] };

async function mount(readOnly = false) {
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
