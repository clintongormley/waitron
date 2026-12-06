import { afterEach, describe, expect, it } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import type { TableState, TableToday } from "../api/floor-api.js";
import "./split-joined-dialog.js";
import type { TillSplitJoinedDialog } from "./split-joined-dialog.js";
import {
  chooseSplitParts as choose,
  splitChoiceError,
} from "./split-joined-dialog.test-helpers.js";

afterEach(cleanupWidgets);
afterEach(() => setLocale("en"));

function today(seats: number, over: Partial<TableToday> = {}): TableToday {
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
function table(id: string, label: string, todayRow: TableToday, over: Partial<TableState> = {}) {
  const state: TableState = {
    id,
    label,
    shortName: label,
    zoneId: "z1",
    state: "free",
    condition: "free",
    hasOpenTab: false,
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: { time: "21:00" },
    today: todayRow,
    signals: [],
    party: null,
  };
  return { ...state, ...over };
}
const joined = table("long", "Long table", today(10, {}), {
  state: "open-tab",
  condition: "held",
  party: {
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
    tableIds: ["long"],
    unsentDrafts: [],
    reminder: null,
  },
});
const parts = [
  table("c3", "Counter 3", today(2, {})),
  table("c4", "Counter 4", today(6, {})),
  table("c5", "Counter 5", today(4, {})),
];

async function pressSplit(el: TillSplitJoinedDialog) {
  el.renderRoot.querySelector<HTMLElement>("[data-split-action]")!.click();
  await el.updateComplete;
}

describe.each(["light", "dark"] as const)("till-split-joined-dialog a11y (%s theme)", (theme) => {
  async function mount() {
    setLocale("es-ES");
    return mountWidget<TillSplitJoinedDialog>(
      "till-split-joined-dialog",
      { joined, parts, name: "Long table", guestsMoveTo: () => ["Counter 3"] },
      theme,
    );
  }

  it("has no violations on a group, on the seats step", async () => {
    setLocale("es-ES");
    const inGroup = (id: string, label: string, seats: number) =>
      table(id, label, today(seats, { joinId: "g" }));
    const bar = table("bar", "Bar", today(4, { joinId: "g" }));
    const { el, host } = await mountWidget<TillSplitJoinedDialog>(
      "till-split-joined-dialog",
      {
        joined: bar,
        parts: [bar, inGroup("c3", "Counter 3", 2), inGroup("c4", "Counter 4", 6)],
        name: "Bar+Counter 3+Counter 4",
      },
      theme,
    );
    await expectNoA11yViolations(host);
    await choose(el, ["c4"]);
    await pressSplit(el);
    expect(el.shadowRoot!.querySelector("[name=seats]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("has no violations on a group with every table the guests hold ticked", async () => {
    setLocale("es-ES");
    const bar = table("bar", "Bar", today(4, { joinId: "g" }), {
      party: { ...joined.party!, tableIds: ["bar"] },
    });
    const c3 = table("c3", "Counter 3", today(2, { joinId: "g" }));
    const { el, host } = await mountWidget<TillSplitJoinedDialog>(
      "till-split-joined-dialog",
      {
        joined: bar,
        parts: [bar, c3],
        name: "Bar+Counter 3",
        strandsGuests: (ticked: readonly string[]) => ticked.includes("bar"),
      },
      theme,
    );
    await choose(el, ["bar"]);
    await pressSplit(el);
    expect(splitChoiceError(el)).toBe(t("floor.split_strands"));
    await expectNoA11yViolations(host);
  });

  it("has no violations empty, and with two chosen and Seats shown", async () => {
    const { el, host } = await mount();
    await expectNoA11yViolations(host);
    await choose(el, ["c4", "c5"]);
    await expectNoA11yViolations(host);
    await choose(el, ["c5"]);
    await pressSplit(el);
    expect(el.shadowRoot!.querySelector("[name=seats]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("has no violations with a refusal under Tables to split off", async () => {
    const { el, host } = await mount();
    await choose(el, ["c4", "c5"]);
    el.refusal = { code: "merge.member_invalid", field: "partIds" };
    await el.updateComplete;
    expect(splitChoiceError(el)).not.toBe("");
    await expectNoA11yViolations(host);
  });

  it("has no violations with the guests-move line", async () => {
    const { el, host } = await mount();
    await choose(el, ["c4", "c5"]);
    expect(el.shadowRoot!.textContent).toContain(
      t("floor.split_guests_move").replace("{table}", "Counter 3"),
    );
    await expectNoA11yViolations(host);
  });
});
