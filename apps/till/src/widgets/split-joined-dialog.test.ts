import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { fill, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { TableParty, TableState, TableToday } from "../api/floor-api.js";
import { groupSplitOf } from "../state/floor-today.js";
import "./split-joined-dialog.js";
import { countShown, offerCount, stepCountTo } from "./count-row.test-helpers.js";
import type { SplitJoinedDetail, TillSplitJoinedDialog } from "./split-joined-dialog.js";
import {
  chooseSplitParts as choose,
  splitChoiceError,
  splitChoices,
} from "./split-joined-dialog.test-helpers.js";

afterEach(cleanupWidgets);
beforeEach(() => setLocale("en"));

function today(seats: number | null, over: Partial<TableToday> = {}): TableToday {
  return {
    placement: { x: 0, y: 0, width: 2, height: 2, shape: "rect", rotation: 0 },
    seats,
    fixed: false,
    takenOff: false,
    joinId: null,
    joinSeats: null,
    zoneRevision: 0,
    ...over,
  };
}

function table(id: string, label: string, over: Partial<TableState> = {}): TableState {
  return {
    id,
    label,
    zoneId: "z1",
    state: "free",
    condition: "free",
    hasOpenTab: false,
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: today(4),
    signals: [],
    party: null,
    shortName: over.label ?? label,
    ...over,
  };
}

const party: TableParty = {
  kitchenNote: { scope: { partyId: "p1" }, note: null, revision: 0, ownerRevision: 1 },
  id: "p1",
  revision: 1,
  guestCount: 6,
  state: "open",
  name: null,
  displayName: "Long table",
  openingBillId: null,
  outstanding: "0.00",
  billCount: 1,
  tableIds: ["c3", "c4", "c5"],
  unsentDrafts: [],
  reminder: null,
};

const longTable = (over: Partial<TableState> = {}) =>
  table("long", "Long table", {
    today: today(10, {}),
    ...over,
  });
const part = (id: string, label: string, seats: number | null) =>
  table(id, label, { today: today(seats, {}) });
const parts = () => [
  part("c3", "Counter 3", 2),
  part("c4", "Counter 4", 6),
  part("c5", "Counter 5", 4),
];

async function mount(props: Partial<TillSplitJoinedDialog> = {}): Promise<TillSplitJoinedDialog> {
  const { el } = await mountWidget<TillSplitJoinedDialog>("till-split-joined-dialog", {
    joined: longTable(),
    parts: parts(),
    name: "Long table",
    guestsMoveTo: groupSplitOf(
      { ...(props.parts ?? parts())[0]!, today: today(10, { joinId: "g" }) },
      (props.parts ?? parts()).map((each) => ({
        ...each,
        today: { ...each.today!, joinId: "g" },
        party: props.joined?.party?.tableIds.includes(each.id) ? props.joined.party : each.party,
      })),
    )!.guestsMoveTo,
    ...props,
  });
  return el;
}

const seatsField = (el: TillSplitJoinedDialog) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-count-row"]>("wt-count-row[name=seats]");
const action = (el: TillSplitJoinedDialog) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-split-action]")!;
const cancelButton = (el: TillSplitJoinedDialog) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-split-cancel]")!;
const footError = (el: TillSplitJoinedDialog) =>
  el.renderRoot
    .querySelector("wt-foot-button-bar > .form-message[slot=message]")
    ?.textContent?.trim() ?? "";
const heading = (el: TillSplitJoinedDialog) =>
  el.renderRoot.querySelector("h2")!.textContent.trim();
const choiceLabels = (el: TillSplitJoinedDialog) =>
  splitChoices(el).map((input) => input.labels![0]!.textContent!.trim().replace(/\s+/g, " "));
const text = (el: TillSplitJoinedDialog) => el.shadowRoot!.textContent!.replace(/\s+/g, " ");

async function setSeats(el: TillSplitJoinedDialog, value: number): Promise<void> {
  await stepCountTo(seatsField(el)!, value);
  await el.updateComplete;
}
/** Required seats have no − to blank them, so blank is offered directly. */
async function blankSeats(el: TillSplitJoinedDialog): Promise<void> {
  await offerCount(seatsField(el)!, null);
  await el.updateComplete;
}
async function press(el: TillSplitJoinedDialog): Promise<void> {
  action(el).click();
  await el.updateComplete;
}
function captured(el: TillSplitJoinedDialog) {
  const seen: { confirmed: SplitJoinedDetail[]; cancelled: number } = {
    confirmed: [],
    cancelled: 0,
  };
  el.addEventListener("split-joined-confirm", (event) =>
    seen.confirmed.push((event as CustomEvent<SplitJoinedDetail>).detail),
  );
  el.addEventListener("split-joined-cancel", () => (seen.cancelled += 1));
  return seen;
}

it.each([
  ["keeps the first table by default", null, "c4"],
  ["keeps the second table when chosen", /Counter 4/, "c3"],
] as const)("%s and splits the other one from a seated pair", async (_, choice, away) => {
  const seated = { ...party, tableIds: ["c3", "c4"] };
  const el = await mount({
    parts: parts()
      .slice(0, 2)
      .map((part) => ({ ...part, party: seated })),
  });
  const seen = captured(el);
  const mark = splitChoices(el)[1]!.nextElementSibling!;
  expect(mark.getBoundingClientRect().width).toBe(22);
  expect(splitChoices(el).map((input) => input.checked)).toEqual([true, false]);
  if (choice !== null) {
    await page.getByRole("radio", { name: choice }).click();
    expect(splitChoices(el).map((input) => input.checked)).toEqual([false, true]);
  }
  await press(el);
  expect(seen.confirmed).toEqual([{ partIds: [away], seats: null }]);
});

it("splits an empty pair in one confirmation", async () => {
  const el = await mount({ parts: parts().slice(0, 2) });
  const seen = captured(el);
  expect(text(el)).toContain("Split Counter 3 and Counter 4?");
  const headingBox = el.renderRoot.querySelector("h2")!.getBoundingClientRect();
  const footer = el.renderRoot.querySelector("wt-foot-button-bar")!;
  const divider = footer.renderRoot.querySelector("footer")!.getBoundingClientRect().top;
  expect(divider - headingBox.bottom).toBe(16);
  await press(el);
  expect(seen.confirmed).toEqual([{ partIds: ["c4"], seats: null }]);
});

it("keeps a selection refusal visible on an empty pair without a choice list", async () => {
  const el = await mount({ parts: parts().slice(0, 2) });
  el.refusal = { code: "merge.member_invalid", field: "partIds" };
  await el.updateComplete;
  expect(footError(el)).toBe(codeMessage("merge.member_invalid"));
});

it("leaves the last unticked table disabled until staff untick another", async () => {
  const el = await mount();
  const last = page.getByRole("checkbox", { name: /Counter 5/ });
  const mark = splitChoices(el)[2]!.nextElementSibling!;
  expect(getComputedStyle(mark.nextElementSibling!).fontSize).toBe("17px");
  const enabledFill = getComputedStyle(mark).backgroundColor;
  await page.getByRole("checkbox", { name: /Counter 3/ }).click();
  const second = page.getByRole("checkbox", { name: /Counter 4/ });
  await second.click();
  await expect.element(last).toBeDisabled();
  expect(mark.getBoundingClientRect().width).toBe(22);
  expect(getComputedStyle(mark).backgroundColor).not.toBe(enabledFill);
  const check = splitChoices(el)[1]!.nextElementSibling!.querySelector("wt-icon")!;
  const primaryAction = action(el).renderRoot.querySelector("button")!;
  expect(getComputedStyle(check).color).toBe(getComputedStyle(primaryAction).color);
  await second.click();
  await expect.element(last).toBeEnabled();
  expect(getComputedStyle(mark).backgroundColor).toBe(enabledFill);
  expect(captured(el).confirmed).toEqual([]);
});

it("asks for the remaining seats next and keeps a changed count across Back", async () => {
  const el = await mount();
  const seen = captured(el);
  await page.getByRole("checkbox", { name: /Counter 5/ }).click();
  expect(seatsField(el)).toBeNull();
  await press(el);
  expect(seen.confirmed).toEqual([]);
  expect(seatsField(el)?.value).toBe(8);
  await setSeats(el, 9);
  await page.getByRole("button", { name: "Back" }).click();
  expect(seatsField(el)).toBeNull();
  await expect.element(page.getByRole("checkbox", { name: /Counter 5/ })).toBeChecked();
  await press(el);
  expect(seatsField(el)?.value).toBe(9);
  await press(el);
  expect(seen.confirmed).toEqual([{ partIds: ["c5"], seats: 9 }]);
});

it("goes back to table choices if the floor read changes the group on the seats step", async () => {
  const el = await mount();
  await page.getByRole("checkbox", { name: /Counter 5/ }).click();
  await press(el);
  expect(seatsField(el)?.value).toBe(8);
  el.parts = [...parts().slice(0, 2), part("c6", "Counter 6", 1)];
  await el.updateComplete;
  expect(seatsField(el)).toBeNull();
  await expect.element(page.getByRole("checkbox", { name: /Counter 6/ })).toBeVisible();
  expect(action(el).disabled).toBe(true);
});

it("lists the parts still joined in the order given, each with its seats", async () => {
  const el = await mount({
    parts: [part("c5", "Counter 5", 4), part("c3", "Counter 3", 1), part("c4", "Counter 4", null)],
  });
  expect(heading(el)).toBe("Split Long table");
  expect(choiceLabels(el)).toEqual(["Counter 5 · 4 seats", "Counter 3 · 1 seat", "Counter 4"]);
  await expect.element(page.getByRole("checkbox", { name: "Counter 5 · 4 seats" })).toBeVisible();
});

it("opens with nothing chosen and Split quiet and disabled", async () => {
  const el = await mount();
  expect(splitChoices(el).some((choice) => choice.checked)).toBe(false);
  expect(action(el).textContent!.trim()).toBe("Split");
  expect([action(el).variant, action(el).disabled]).toEqual(["secondary", true]);
  await choose(el, ["c5"]);
  expect([action(el).variant, action(el).disabled]).toEqual(["primary", false]);
});

it("suggests Long table's seats only while two or more tables would stay", async () => {
  const el = await mount();
  await choose(el, ["c5"]);
  await press(el);
  const seats = seatsField(el)!;
  expect(seats).not.toBeNull();
  expect(seats.required).toBe(true);
  expect(seats.value).toBe(8);
  expect(seats.renderRoot.querySelector("[part=label]")!.getBoundingClientRect().height).toBe(0);
  expect([seats.min, seats.max]).toEqual([1, 999]);
  expect(heading(el)).toBe("How many seats at Counter 3 and Counter 4?*");
  await page.getByRole("button", { name: "Back" }).click();
  await choose(el, ["c5", "c4"]);
  await press(el);
  expect(seatsField(el)).toBeNull();
});

it("marks a Split with no seats", async () => {
  const el = await mount();
  const seen = captured(el);
  await choose(el, ["c5"]);
  await press(el);
  await blankSeats(el);
  await press(el);
  expect(seen.confirmed).toEqual([]);
  expect(seatsField(el)!.error).toBe(EMPTY_REQUIRED);
  expect(el.shadowRoot!.querySelector("h2[data-invalid]")).not.toBeNull();
  expect(splitChoiceError(el)).toBe("");
  expect(footError(el)).toBe("");
  expect(action(el).disabled).toBe(true);
});

it("explains seats outside 1 to 999 beside Seats", async () => {
  const el = await mount();
  await choose(el, ["c5"]);
  await press(el);
  await offerCount(seatsField(el)!, 1000);
  await el.updateComplete;
  await press(el);
  expect(seatsField(el)!.error).toBe("Seats must be from 1 to 999");
  expect(footError(el)).toBe("");
});

it("sends the parts and the seats", async () => {
  const el = await mount();
  const seen = captured(el);
  await choose(el, ["c5"]);
  await press(el);
  await setSeats(el, 6);
  await press(el);
  expect(seen.confirmed).toEqual([{ partIds: ["c5"], seats: 6 }]);
});

it("sends no seats when one part would be left", async () => {
  const el = await mount();
  const seen = captured(el);
  await choose(el, ["c5"]);
  await press(el);
  await setSeats(el, 6);
  await page.getByRole("button", { name: "Back" }).click();
  await choose(el, ["c5", "c4"]);
  await press(el);
  expect(seen.confirmed).toEqual([{ partIds: ["c4", "c5"], seats: null }]);
});

it("says Long table is reserved today", async () => {
  const el = await mount({ joined: longTable({ nextReservation: { time: "21:00" } }) });
  expect(text(el)).toContain("Reserved 21:00");
  const plain = await mount();
  expect(text(plain)).not.toContain("Reserved");
});

it("says the guests move to the part left", async () => {
  const el = await mount({ joined: longTable({ party, condition: "held", state: "open-tab" }) });
  await choose(el, ["c5"]);
  expect(text(el)).toContain("Guests move to Counter 3 and Counter 4.");
  await choose(el, ["c3", "c5"]);
  expect(text(el)).toContain("Guests move to Counter 4.");
  const empty = await mount();
  await choose(empty, ["c3", "c5"]);
  expect(text(empty)).not.toContain("Guests move");
});

it("shows a refusal naming partIds under Tables to split off until the choice changes", async () => {
  const el = await mount();
  await choose(el, ["c4", "c5"]);
  el.refusal = { code: "merge.member_invalid", field: "partIds" };
  await el.updateComplete;
  const group = el.renderRoot.querySelector("fieldset")!;
  expect(group.matches(":focus")).toBe(true);
  expect(parseFloat(getComputedStyle(group).marginBlockStart)).toBeGreaterThanOrEqual(4);
  expect(group.getAttribute("aria-describedby")).toBe("split-parts-error");
  expect(group.getAttribute("aria-invalid")).toBe("true");
  expect(splitChoiceError(el)).toBe(codeMessage("merge.member_invalid"));
  expect(footError(el)).toBe("");
  expect(action(el).disabled).toBe(false);
  await choose(el, ["c5"]);
  expect(splitChoiceError(el)).toBe("");
  expect(footError(el)).toBe("");

  el.refusal = { code: "merge.member_invalid", field: "partIds" };
  await el.updateComplete;
  await choose(el, ["c4", "c5"]);
  el.refusal = { code: "merge.member_invalid", field: "partIds" };
  await el.updateComplete;
  await press(el);
  expect(splitChoiceError(el)).toBe("");
  expect(footError(el)).toBe("");
});

it("shows a refusal naming Seats under Seats until the number changes", async () => {
  const el = await mount();
  await choose(el, ["c5"]);
  await press(el);
  await setSeats(el, 6);
  el.refusal = { code: "merge.seats_required", field: "seats" };
  await el.updateComplete;
  expect(seatsField(el)!.error).toBe(codeMessage("merge.seats_required"));
  expect(splitChoiceError(el)).toBe("");
  expect(footError(el)).toBe("");
  await setSeats(el, 7);
  expect(seatsField(el)!.error).toBe("");
  expect(footError(el)).toBe("");
});

it("shows a refusal naming Seats at the foot while Seats is not shown", async () => {
  const el = await mount();
  await choose(el, ["c4", "c5"]);
  el.refusal = { code: "management.request_invalid", field: "seats" };
  await el.updateComplete;
  expect(seatsField(el)).toBeNull();
  expect(footError(el)).toBe(codeMessage("management.request_invalid"));
  expect(splitChoiceError(el)).toBe("");
});

it("shows a refusal naming no field at the foot", async () => {
  const el = await mount();
  await choose(el, ["c5"]);
  el.refusal = { code: "table.taken_off" };
  await el.updateComplete;
  expect(footError(el)).toBe(codeMessage("table.taken_off"));
  expect(splitChoiceError(el)).toBe("");
  await choose(el, ["c4"]);
  expect(footError(el)).toBe(codeMessage("table.taken_off"));
});

it("disables every field and refuses to close while busy", async () => {
  const el = await mount();
  const seen = captured(el);
  await choose(el, ["c5"]);
  await press(el);
  await setSeats(el, 6);
  el.busy = true;
  await el.updateComplete;
  expect(seatsField(el)).not.toBeNull();
  expect(seatsField(el)!.disabled).toBe(true);
  expect(cancelButton(el).disabled).toBe(true);
  expect([action(el).variant, action(el).disabled]).toEqual(["primary", true]);
  await press(el);
  expect(seen.confirmed).toEqual([]);
  const dialog = el.renderRoot.querySelector("wt-step-sheet")!;
  cancelButton(el).click();
  await el.updateComplete;
  expect(dialog.open).toBe(true);
  expect(seen.cancelled).toBe(0);
});

it("shows Spanish choices, guest destinations and the seats refusal", async () => {
  setLocale("es-ES");
  const el = await mount({ joined: longTable({ party, condition: "held", state: "open-tab" }) });
  expect(heading(el)).toBe(t("floor.split_title").replace("{table}", "Long table"));
  expect(el.renderRoot.querySelector("legend")!.textContent).toBe(t("floor.split_parts"));
  expect(choiceLabels(el)[0]).toBe(`Counter 3 · ${t("floor.seats").replace("{n}", "2")}`);
  await choose(el, ["c3", "c4"]);
  expect(text(el)).toContain(t("floor.split_guests_move").replace("{table}", "Counter 5"));
  await choose(el, ["c5"]);
  await press(el);
  await blankSeats(el);
  await press(el);
  expect(seatsField(el)!.error).toBe(EMPTY_REQUIRED);
});

describe("on a group", () => {
  const inGroup = (id: string, label: string, seats: number, over: Partial<TableToday> = {}) =>
    table(id, label, { today: today(seats, { joinId: "g", ...over }) });
  const splitOff = {};
  const bar = inGroup("bar", "Bar", 4);
  const zone = [
    inGroup("c5", "Counter 5", 4, splitOff),
    table("long", "Long table", {
      today: today(10, {
        placement: null,
      }),
    }),
    inGroup("c3", "Counter 3", 2, splitOff),
    bar,
    inGroup("c4", "Counter 4", 6, splitOff),
  ];
  const group = groupSplitOf(bar, zone)!;
  const mountGroup = (props: Partial<TillSplitJoinedDialog> = {}) =>
    mount({
      joined: bar,
      parts: group.members,
      name: group.name,
      ...props,
    });

  it("lists the group's tables with their seats, under the group's name", async () => {
    const el = await mountGroup();
    expect(heading(el)).toBe("Split Bar, Counter 3, Counter 4 and Counter 5");
    expect(choiceLabels(el)).toEqual([
      "Bar · 4 seats",
      "Counter 3 · 2 seats",
      "Counter 4 · 6 seats",
      "Counter 5 · 4 seats",
    ]);
  });

  it("asks seats when Bar is ticked, and sends the remaining seats", async () => {
    const el = await mountGroup();
    const seen = captured(el);
    await choose(el, ["bar"]);
    await press(el);
    expect(seatsField(el)!.value).toBe(12);
    await press(el);
    expect(seen.confirmed).toEqual([{ partIds: ["bar"], seats: 12 }]);
  });

  it("asks the seats for what stays when Counter 5 is ticked, and sends them", async () => {
    const el = await mountGroup();
    const seen = captured(el);
    await choose(el, ["c5"]);
    await press(el);
    const seats = seatsField(el)!;
    expect(seats.required).toBe(true);
    expect(heading(el)).toBe("How many seats at Bar, Counter 3, and Counter 4?*");
    await blankSeats(el);
    await press(el);
    expect(seats.error).toBe(EMPTY_REQUIRED);
    await setSeats(el, 10);
    await press(el);
    expect(seen.confirmed).toEqual([{ partIds: ["c5"], seats: 10 }]);
  });

  it("says where the guests go when a ticked table holds them, as its host names it", async () => {
    const el = await mountGroup({
      guestsMoveTo: (ticked) => (ticked.includes("c3") ? ["Counter 4"] : []),
    });
    await choose(el, ["c5"]);
    expect(text(el)).not.toContain("Guests move");
    await choose(el, ["c3"]);
    expect(el.shadowRoot!.querySelector("[data-guests-move]")!.textContent!.trim()).toBe(
      "Guests move to Counter 4.",
    );
  });

  it("says nothing of guests when Bar's guests keep Bar and the counters are ticked", async () => {
    const seated = { ...bar, party: { ...party, tableIds: ["bar"] } };
    const el = await mountGroup({ joined: seated });
    await choose(el, ["c3", "c4", "c5"]);
    expect(text(el)).not.toContain("Guests move");
  });

  const seatedAt = (...ids: string[]) =>
    zone.map((each) =>
      ids.includes(each.id)
        ? { ...each, condition: "held" as const, party: { ...party, tableIds: ids } }
        : each,
    );
  const mountSeated = (...ids: string[]) => {
    const tables = seatedAt(...ids);
    const seated = groupSplitOf(
      tables.find((each) => each.id === "bar")!,
      tables,
    )!;
    return mountGroup({
      joined: seated.members[0],
      parts: seated.members,
      guestsMoveTo: seated.guestsMoveTo,
      strandsGuests: seated.strandsGuests,
    });
  };

  it("explains a Split ticking every table the guests hold beside the field alone, and keeps Split disabled until fixed", async () => {
    const el = await mountSeated("bar");
    const seen = captured(el);
    await choose(el, ["bar"]);
    expect(splitChoiceError(el)).toBe("");
    await press(el);
    expect(seen.confirmed).toEqual([]);
    expect(splitChoiceError(el)).toBe("This split would leave some guests without a table.");
    await expect.poll(() => el.renderRoot.querySelector("fieldset")?.matches(":focus")).toBe(true);
    expect(footError(el)).toBe("");
    expect(action(el).disabled).toBe(true);
    await choose(el, ["c3"]);
    expect(splitChoiceError(el)).toBe("");
    await press(el);
    await setSeats(el, 8);
    expect(footError(el)).toBe("");
    expect(action(el).disabled).toBe(false);
  });

  it("lets Bar go when its guests also hold Counter 3", async () => {
    const el = await mountSeated("bar", "c3");
    const seen = captured(el);
    await choose(el, ["bar"]);
    await press(el);
    await setSeats(el, 8);
    await press(el);
    expect(splitChoiceError(el)).toBe("");
    expect(seen.confirmed).toEqual([{ partIds: ["bar"], seats: 8 }]);
  });

  it("shows a merge.strands_party refusal under the list with the reason the split was refused, until the choice changes, without disabling Split", async () => {
    const el = await mountGroup();
    await choose(el, ["bar"]);
    el.refusal = { code: "merge.strands_party", field: "partIds" };
    await el.updateComplete;
    expect(splitChoiceError(el)).toBe("This split would leave some guests without a table.");
    expect(footError(el)).toBe("");
    expect(action(el).disabled).toBe(false);
    await choose(el, ["c3"]);
    expect(splitChoiceError(el)).toBe("");
    expect(footError(el)).toBe("");
  });

  it("keeps a tab.already_open refusal's own words in a joined table's window", async () => {
    const el = await mount();
    await choose(el, ["c5"]);
    el.refusal = { code: "tab.already_open" };
    await el.updateComplete;
    expect(footError(el)).toBe(codeMessage("tab.already_open"));
    expect(splitChoiceError(el)).toBe("");
  });
});

describe("today's names", () => {
  const renamed = (id: string, label: string, seats: number, name: string | null) =>
    table(id, label, {
      today: today(seats, { ...(name === null ? {} : { name }) }),
    });

  it("lists each table by its name for today, and says the guests move to it by that name", async () => {
    const el = await mount({
      joined: longTable({ party, condition: "held", state: "open-tab" }),
      parts: [
        renamed("c3", "Counter 3", 2, null),
        renamed("c4", "Counter 4", 6, "Window"),
        renamed("c5", "Counter 5", 4, null),
      ],
    });
    expect(choiceLabels(el)).toEqual([
      "Counter 3 · 2 seats",
      "Window · 6 seats",
      "Counter 5 · 4 seats",
    ]);
    await choose(el, ["c3", "c5"]);
    expect(text(el)).toContain("Guests move to Window");
  });
});

it("updates the suggestion when staff go Back and choose another table", async () => {
  const el = await mount();
  await choose(el, ["c5"]);
  await press(el);
  expect(seatsField(el)!.value).toBe(8);
  await page.getByRole("button", { name: "Back" }).click();
  await choose(el, ["c4"]);
  await press(el);
  expect(seatsField(el)!.value).toBe(6);
});

it.each([
  { a: null, b: 6, want: "" },
  { a: 700, b: 600, want: "999" },
  { a: 0, b: 0, want: "1" },
])("A747 remaining seats $a plus $b suggest $want", async ({ a, b, want }) => {
  const el = await mount({
    parts: [part("c3", "Counter 3", a), part("c4", "Counter 4", b), part("c5", "Counter 5", 4)],
  });
  await choose(el, ["c5"]);
  await press(el);
  expect(seatsField(el)!.value).toBe(want === "" ? null : Number(want));
  const seen = captured(el);
  await press(el);
  if (want === "") {
    await stepCountTo(seatsField(el)!, null);
    expect(countShown(seatsField(el)!)).toBe("–");
    expect(seen.confirmed).toEqual([]);
    expect(seatsField(el)!.error).toBe(EMPTY_REQUIRED);
    expect(seatsField(el)!.shadowRoot!.querySelector("[data-error]")).toBeNull();
  } else {
    expect(seen.confirmed).toEqual([{ partIds: ["c5"], seats: Number(want) }]);
  }
});

describe("tables named by digits alone", () => {
  const numbered = () => [part("t3", "3", 2), part("t4", "4", 6), part("t5", "5", 4)];

  it("names each table in its choices and the seats heading by its own name alone", async () => {
    const el = await mount({ parts: numbered(), name: "3+4+5" });
    expect(heading(el)).toBe("Split 3+4+5");
    expect(choiceLabels(el)).toEqual(["3 · 2 seats", "4 · 6 seats", "5 · 4 seats"]);
    await choose(el, ["t5"]);
    await press(el);
    expect(heading(el)).toBe("How many seats at 3 and 4?*");
  });

  it("lists three tables left by their own names alone", async () => {
    const el = await mount({
      parts: [...numbered(), part("b1", "B1", 2)],
      name: "3+4+5+B1",
    });
    await choose(el, ["t4"]);
    await press(el);
    expect(heading(el)).toBe("How many seats at 3, 5, and B1?*");
  });

  it("names both tables of an empty pair, and a joined name of digits alone, by their own names alone", async () => {
    const el = await mount({ parts: numbered().slice(0, 2), name: "34" });
    expect(text(el)).toContain("Split 3 and 4?");

    cleanupWidgets();
    const named = await mount({ parts: numbered(), name: "34" });
    expect(heading(named)).toBe("Split 34");
  });

  it("lists them by their own names in Spanish", async () => {
    setLocale("es-ES");
    const el = await mount({ parts: numbered().slice(0, 2), name: "3+4" });
    expect(text(el)).toContain(fill(t("floor.split_pair"), { tables: "3 y 4" }));
  });
});
