import { render, type TemplateResult } from "lit";
import { afterEach, expect, it } from "vitest";
import { codeMessage, currentLocale, setLocale } from "@waitron/dashboard-kit";
import { chooseOption, chooseOptions } from "@waitron/ui/src/test-helpers.js";
import { tf } from "../strings.js";
import type { Editable } from "./accept-section.js";
import type { BookingProfile } from "../../online/profile.js";

const initial = currentLocale();
const host = document.createElement("div");
afterEach(() => {
  render(null, host);
  host.remove();
  setLocale(initial);
});

async function show(view: TemplateResult) {
  document.body.append(host);
  render(view, host);
  await Promise.resolve();
}

function select(value: string) {
  const segments = host.querySelectorAll("wt-segmented-control");
  const button = Array.from(segments)
    .map((s) => s.shadowRoot!.querySelector<HTMLButtonElement>(`button[value="${value}"]`))
    .find(Boolean);
  expect(button, value).toBeDefined();
  button!.click();
}

it("keeps the two reasons for staff approval independent, and removes both for Always", async () => {
  setLocale("en");
  const { acceptSection } = await import("./accept-section.js");
  let answer: Editable<BookingProfile["accept"]> = { kind: "never" };
  const draw = () =>
    show(
      acceptSection(answer, false, (next) => {
        answer = next;
      }),
    );
  await draw();
  expect(host.querySelector("wt-number-stepper")).toBeNull();
  select("sometimes");
  await draw();
  const fields = host.querySelectorAll("wt-number-stepper");
  expect(Array.from(fields, (f) => f.unit)).toEqual(["Off", "Off"]);
  fields[0]!.shadowRoot!.querySelectorAll("button")[1]!.click();
  await draw();
  expect(answer).toEqual({ kind: "sometimes", partiesOver: 1, lessThanHours: null });
  fields[1]!.shadowRoot!.querySelectorAll("button")[1]!.click();
  await draw();
  fields[0]!.shadowRoot!.querySelector("button")!.click();
  expect(answer).toEqual({ kind: "sometimes", partiesOver: null, lessThanHours: 1 });
  select("always");
  await draw();
  expect(answer).toEqual({ kind: "always" });
  expect(host.querySelector("wt-number-stepper")).toBeNull();
});

it("replaces interval, stay and guest cap with editable sittings", async () => {
  setLocale("en");
  const { arrivalTimesSection } = await import("./arrival-times-section.js");
  let answer: Editable<BookingProfile["arrivals"]> = {
    kind: "any",
    everyMinutes: 30,
    keptMinutes: 120,
    guestsPerTime: null,
  };
  const draw = () =>
    show(
      arrivalTimesSection(answer, false, (next) => {
        answer = next;
      }),
    );
  await draw();
  select("15");
  await draw();
  await chooseOption(host.querySelector("wt-combobox")!, "105");
  await draw();
  host.querySelector("wt-number-stepper")!.shadowRoot!.querySelectorAll("button")[1]!.click();
  expect(answer).toEqual({ kind: "any", everyMinutes: 15, keptMinutes: 105, guestsPerTime: 1 });
  select("sittings");
  await draw();
  expect(host.textContent).toContain("A table is kept until the next sitting.");
  expect(host.querySelectorAll("wt-segmented-control")).toHaveLength(1);
  expect(host.querySelector("wt-number-stepper,wt-combobox")).toBeNull();
  const time = host.querySelector("wt-input")!;
  expect(time.step).toBe(900);
  const input = time.shadowRoot!.querySelector("input")!;
  input.value = "13:30";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await draw();
  host.querySelector<HTMLElement>("[data-add]")!.click();
  await draw();
  expect(answer).toEqual({ kind: "sittings", times: ["13:30", ""] });
  host.querySelector<HTMLElement>("[data-remove]")!.click();
  await draw();
  expect(answer).toEqual({ kind: "sittings", times: [""] });
  select("any");
  expect(answer).toEqual({ kind: "any", everyMinutes: 30, keptMinutes: 120, guestsPerTime: null });
});

const rooms = [
  { id: "in", name: "Inside" },
  { id: "out", name: "Terrace" },
];
type Limits = Pick<BookingProfile, "zones" | "largestParty">;

async function showLimits(draft: Limits, capacity: number | null, available = rooms) {
  const { zoneSection } = await import("./zone-section.js");
  await show(zoneSection(draft, available, capacity, false, (next) => Object.assign(draft, next)));
  const limits = host.querySelector("booking-size-limits");
  expect(limits).not.toBeNull();
  return limits!.shadowRoot!;
}

it("uses the supplied capacity for a single zone without asking which zones to offer", async () => {
  setLocale("en");
  const draft = { zones: null, largestParty: null };
  const table = await showLimits(draft, 6, rooms.slice(0, 1));
  expect(host.querySelector("wt-combobox")).toBeNull();
  expect(host.querySelector("wt-number-stepper")!.unit).toBe("6 guests");
  expect(table.textContent).toContain("1 to 6 guests");
  expect(table.querySelectorAll("thead th")).toHaveLength(2);
  table.querySelector("wt-number-stepper")!.shadowRoot!.querySelectorAll("button")[1]!.click();
  expect(draft).toEqual({
    largestParty: null,
    zones: [{ zoneId: "in", sizes: [null, null, null, null, null, null], walkInTables: 1 }],
  });
});

it("keeps the selected zone's limits when capacity is unknown and drops the last row on reduction", async () => {
  setLocale("en");
  const terrace = { zoneId: "out", sizes: [2, 0], walkInTables: 1 };
  const draft: Limits = {
    largestParty: null,
    zones: [{ zoneId: "in", sizes: [], walkInTables: 0 }, terrace],
  };
  const table = await showLimits(draft, null);
  expect(table.querySelectorAll("tbody tr")).toHaveLength(2);
  const picker = host.querySelector("wt-combobox")!;
  expect(picker.values).toEqual(["in", "out"]);
  await chooseOptions(picker, ["out"]);
  expect(draft.zones).toEqual([terrace]);
  await showLimits(draft, null);
  expect(table.textContent).not.toContain("Inside");
  expect(table.textContent).toContain("Terrace");
  const field = host.querySelector("wt-number-stepper")!;
  field.shadowRoot!.querySelectorAll("button")[1]!.click();
  expect(draft.largestParty).toBe(1);
  await showLimits(draft, null);
  expect(draft.zones).toEqual([{ ...terrace, sizes: [2] }]);
});

it("extends None when the explicit largest party increases", async () => {
  const draft: Limits = {
    largestParty: 2,
    zones: [{ zoneId: "out", sizes: [1, 0], walkInTables: 0 }],
  };
  await showLimits(draft, 8);
  host.querySelector("wt-number-stepper")!.shadowRoot!.querySelectorAll("button")[1]!.click();
  expect(draft).toEqual({
    largestParty: 3,
    zones: [{ zoneId: "out", sizes: [1, 0, 0], walkInTables: 0 }],
  });
});

it("offers Delete until the box reports the seasons or dates using the profile", async () => {
  setLocale("en");
  const { profileDeleteDialog } = await import("./profile-delete-dialog.js");
  let deletes = 0;
  let closed = false;
  const draw = async (error?: unknown) => {
    await show(
      profileDeleteDialog(
        { id: "busy", name: "Busy" },
        false,
        error,
        () => {
          closed = true;
        },
        () => {
          deletes++;
        },
      ),
    );
    expect(host.querySelector("wt-delete-dialog")).not.toBeNull();
    return host.querySelector("wt-delete-dialog")!.shadowRoot!;
  };
  const dialog = await draw();
  dialog.querySelector<HTMLElement>('[data-test="delete-confirm"]')!.click();
  expect(deletes).toBe(1);
  for (const [seasons, dates, where] of [
    [["Winter"], [`${new Date().getFullYear()}-12-24`], "in Winter and on 24 Dec"],
    [["Summer", "Winter"], [], "in Summer and Winter"],
    [
      [],
      [`${new Date().getFullYear()}-12-24`, `${new Date().getFullYear()}-12-25`],
      "on 24 Dec and 25 Dec",
    ],
  ] as const) {
    const blocked = await draw({
      code: "booking_profile.painted",
      params: { name: "Busy", seasons, dates },
    });
    expect(host.textContent?.replaceAll("\u00a0", " ").trim()).toBe(`Busy is painted ${where}.`);
    expect(Array.from(blocked.querySelectorAll("wt-button"), (b) => b.textContent)).toEqual([
      "Close",
    ]);
  }
  dialog.querySelector<HTMLElement>('[data-test="delete-cancel"]')!.click();
  expect(closed).toBe(true);
  expect(deletes).toBe(1);
});

it("does not double the full stop after an abbreviated month", async () => {
  setLocale("ca-ES");
  const { profileDeleteDialog } = await import("./profile-delete-dialog.js");
  await show(
    profileDeleteDialog(
      { id: "busy", name: "Busy" },
      false,
      {
        code: "booking_profile.painted",
        params: { name: "Busy", seasons: [], dates: [`${new Date().getFullYear()}-12-24`] },
      },
      () => {},
      () => {},
    ),
  );
  expect(host.textContent?.trim()).toMatch(/24.*[^.][.]$/);
});

it("repeats the article before each date in Spanish, and keeps Delete after a request that failed", async () => {
  setLocale("es");
  const { profileDeleteDialog } = await import("./profile-delete-dialog.js");
  const year = new Date().getFullYear();
  const none = () => {};
  const draw = (error: unknown) =>
    show(profileDeleteDialog({ id: "busy", name: "Busy" }, false, error, none, none));
  const params = { name: "Busy", seasons: [], dates: [`${year}-12-24`, `${year}-12-25`] };
  await draw({ code: "booking_profile.painted", params });
  const where = [24, 25].map((day) => tf("booking.on_dates", { dates: `${day} dic` })).join(" y ");
  expect(host.textContent?.replaceAll("\u00a0", " ").trim()).toBe(
    tf("booking.painted", { name: "Busy", where }),
  );
  await draw({ code: "connection.failed" });
  const dialog = host.querySelector("wt-delete-dialog")!;
  expect(dialog.actionError).toBe(codeMessage("connection.failed"));
  expect(dialog.shadowRoot!.querySelector('[data-test="delete-confirm"]')).not.toBeNull();
});
it("offers the one replacement zone unticked until staff choose it", async () => {
  setLocale("en");
  const { zoneSection } = await import("./zone-section.js");
  const draft: Limits = { zones: [], largestParty: 2 };
  const draw = () =>
    show(zoneSection(draft, rooms.slice(0, 1), 2, false, (next) => Object.assign(draft, next)));
  await draw();
  const selector = host.querySelector("wt-combobox");
  expect(selector?.values).toEqual([]);
  expect(host.textContent).toContain("Guests cannot book any zone.");
  await chooseOptions(selector!, ["in"]);
  await draw();
  expect(draft.zones).toEqual([{ zoneId: "in", sizes: [null, null], walkInTables: 0 }]);
  expect(host.querySelector("wt-combobox")).toBeNull();
  expect(host.querySelector("booking-size-limits")).toBeTruthy();
});
