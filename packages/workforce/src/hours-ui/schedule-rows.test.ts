import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { cleanup, host } from "@waitron/ui/src/test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import { LitElement, html } from "lit";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { cdp, userEvent } from "vitest/browser";
import {
  absenceChecks,
  absenceRows,
  coverChecks,
  scheduleRowStyles,
  scheduleWindow,
  shiftRows,
  swapRows,
} from "./schedule-rows.js";
import { hoursText } from "./strings.js";

type Shift = Parameters<typeof shiftRows>[0][number];
type Swap = Parameters<typeof swapRows>[0][number];
type Absence = Parameters<typeof absenceRows>[0][number];

const timing = (day: string, from: string, to: string) => ({
  startsAt: `${day}T${from}:00Z`,
  startsOffsetMinutes: 0,
  endsAt: `${day}T${to}:00Z`,
  endsOffsetMinutes: 0,
});
/** 19:00 to 02:00 in Madrid. */
const night: Shift = {
  id: "night",
  startsAt: "2026-05-04T17:00:00Z",
  startsOffsetMinutes: 120,
  endsAt: "2026-05-05T00:00:00Z",
  endsOffsetMinutes: 120,
  description: "Bar",
};
const swap: Swap = {
  id: "swap",
  otherPersonName: "Marta",
  direction: "offered_to_me",
  status: "requested",
  paused: false,
  fromShift: timing("2026-05-08", "12:00", "20:00"),
  toShiftId: null,
  toShift: null,
};
const mine: Swap = { ...swap, id: "mine", direction: "requested_by_me" };
const absence: Absence = {
  id: "away",
  kind: "holiday",
  startsOn: "2026-06-01",
  endsOn: "2026-06-07",
  status: "requested",
};

class ScheduleRowsFixture extends LitElement {
  static override styles = [emptyReadMessageStyles, scheduleRowStyles];
  static override properties = { rows: { attribute: false } };
  declare rows: unknown;
  override render() {
    return html`${this.rows}`;
  }
}
customElements.define("schedule-rows-fixture", ScheduleRowsFixture);

async function draw(rows: unknown, theme: "light" | "dark" = "light") {
  const el = (await mountThemed(
    "<schedule-rows-fixture></schedule-rows-fixture>",
    theme,
  )) as ScheduleRowsFixture;
  el.rows = rows;
  await el.updateComplete;
  const root = el.shadowRoot!;
  const items = () => Array.from(root.querySelectorAll("li"));
  return {
    root,
    items,
    texts: () => items().map((row) => row.textContent!.replace(/\s+/g, " ").trim()),
    all: () => root.textContent!.replace(/\s+/g, " ").trim(),
  };
}
const accept = { busy: false, accept: () => {}, paused: "The rota is being changed." };
const at = (instant: string) => vi.mocked(Date.now).mockReturnValue(Date.parse(instant));

beforeEach(() => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-05-05T10:00:00Z"));
  return () => clock.mockRestore();
});
afterEach(cleanup);

describe("the shifts", () => {
  it("are read from the day before the device's own date, for 14 days from that date", async () => {
    await cdp().send("Emulation.setTimezoneOverride", { timezoneId: "Europe/Madrid" });
    onTestFinished(async () => {
      await cdp().send("Emulation.setTimezoneOverride", { timezoneId: "" });
    });
    at("2026-05-04T22:30:00Z");
    expect(scheduleWindow()).toEqual({ from: "2026-05-04", to: "2026-05-19" });
    at("2026-05-04T21:59:00Z");
    expect(scheduleWindow()).toEqual({ from: "2026-05-03", to: "2026-05-18" });
  });

  it("keep one that is still running until it ends", async () => {
    at("2026-05-04T22:30:00Z");
    expect((await draw(shiftRows([night], "en-GB"))).texts()).toEqual([
      "Mon 4 May 19:00–02:00 (+1) · Bar",
    ]);
    at("2026-05-05T00:00:00Z");
    expect((await draw(shiftRows([night], "en-GB"))).all()).toBe("No upcoming shifts.");
  });

  it("show setup and cleanup below the time", async () => {
    at("2026-05-04T10:00:00Z");
    const work = { cleanupMinutes: 60, cleanupNote: "Terrace" };
    const rows = await draw(shiftRows([{ ...night, ...work, description: null }], "en-GB"));
    expect(rows.texts()).toEqual([
      "Mon 4 May 19:00–02:00 (+1) Cleanup time 01:00–\u206002:00 · Terrace",
    ]);
  });
});

describe("the swaps", () => {
  const started = timing("2026-05-05", "09:00", "17:00");

  it("stay until the manager decides, then until the shift starts", async () => {
    const rows = await draw(
      swapRows(
        (["requested", "accepted", "approved", "rejected"] as const).flatMap((status) => [
          { ...mine, id: `${status}-to-come`, status },
          { ...mine, id: `${status}-started`, status, fromShift: started },
          {
            ...mine,
            id: `${status}-return-to-come`,
            status,
            fromShift: started,
            toShiftId: "back",
            toShift: swap.fromShift,
          },
        ]),
        "en-GB",
        accept,
      ),
    );
    expect(rows.items().map((row) => row.dataset.swap)).toEqual([
      "requested-to-come",
      "requested-started",
      "requested-return-to-come",
      "accepted-to-come",
      "accepted-started",
      "accepted-return-to-come",
      "approved-to-come",
      "approved-return-to-come",
      "rejected-to-come",
      "rejected-return-to-come",
    ]);
  });

  it("put the offers to answer first and keep the order of the rest", async () => {
    const rows = await draw(
      swapRows(
        [
          mine,
          { ...swap, id: "answered", status: "accepted" },
          swap,
          { ...mine, id: "older" },
          { ...swap, id: "older-offer" },
        ],
        "en-GB",
        accept,
      ),
    );
    expect(rows.items().map((row) => row.dataset.swap)).toEqual([
      "swap",
      "older-offer",
      "mine",
      "answered",
      "older",
    ]);
  });

  it("always say who asked and how it stands", async () => {
    const rows = await draw(
      swapRows(
        (["requested", "accepted", "approved", "rejected"] as const).map((status) => ({
          ...mine,
          status,
        })),
        "en-GB",
        accept,
      ),
    );
    expect(rows.texts()).toEqual(
      ["Requested", "Accepted", "Approved", "Declined"].map(
        (status) => `Marta · Requested by me · ${status} Fri 8 May 12:00–20:00`,
      ),
    );
  });

  it("offer Accept only on a colleague's open offer whose shifts are still to come", async () => {
    const taken = vi.fn();
    const rows = await draw(
      swapRows(
        [
          swap,
          { ...swap, id: "started", fromShift: started },
          { ...swap, id: "return-started", toShiftId: "back", toShift: started },
          { ...swap, id: "paused", paused: true },
          { ...swap, id: "answered", status: "accepted" },
          mine,
        ],
        "en-GB",
        { ...accept, accept: taken },
      ),
    );
    const buttons = rows.items().flatMap((row) => Array.from(row.querySelectorAll("wt-button")));
    expect(buttons.map((button) => button.closest("li")!.dataset.swap)).toEqual(["swap"]);
    expect(buttons[0]!.textContent!.trim()).toBe("Accept");
    buttons[0]!.click();
    expect(taken).toHaveBeenCalledExactlyOnceWith("swap");
  });

  it("keep the focused Accept on its own offer when a newer one arrives above it", async () => {
    const taken = vi.fn();
    const rowsFor = (...swaps: Swap[]) => swapRows(swaps, "en-GB", { ...accept, accept: taken });
    const rows = await draw(rowsFor(swap));
    rows.items()[0]!.querySelector("wt-button")!.focus();
    const fixture = rows.root.host as ScheduleRowsFixture;
    fixture.rows = rowsFor({ ...swap, id: "newer" }, swap);
    await fixture.updateComplete;
    expect(rows.items().map((row) => row.dataset.swap)).toEqual(["newer", "swap"]);
    expect(rows.root.activeElement?.closest("li")?.dataset.swap).toBe("swap");
    await userEvent.keyboard("{Enter}");
    expect(taken).toHaveBeenCalledExactlyOnceWith("swap");
  });

  it("hold Accept while another action is being sent", async () => {
    const rows = await draw(swapRows([swap], "en-GB", { ...accept, busy: true }));
    expect(rows.items()[0]!.querySelector("wt-button")!.disabled).toBe(true);
  });

  it("show the return shift, a missing time, a rota being changed and a reason", async () => {
    const back = { toShiftId: "back", toShift: timing("2026-05-09", "09:00", "17:00") };
    const rows = await draw(
      swapRows(
        [
          { ...mine, ...back },
          { ...mine, fromShift: null },
          { ...mine, ...back, fromShift: null, toShift: null, paused: true },
          { ...mine, status: "rejected", declineReason: "Cover needed" },
        ],
        "en-GB",
        accept,
      ),
    );
    expect(rows.texts().map((text) => text.replace(/^Marta · Requested by me · \w+ /, ""))).toEqual(
      [
        "Fri 8 May 12:00–20:00 Return shift: Sat 9 May 09:00–17:00",
        "Shift time unavailable",
        "The rota is being changed.",
        "Fri 8 May 12:00–20:00 “Cover needed”",
      ],
    );
  });
});

describe("the time off", () => {
  it("shows its kind, dates and status, with what changed", async () => {
    const rows = await draw(
      absenceRows(
        [
          absence,
          { ...absence, kind: "sick_leave", status: "approved", previousEndsOn: "2026-06-10" },
          { ...absence, kind: "leave", status: "rejected", declineReason: "Fully booked" },
          { ...absence, kind: "unpaid", status: "cancelled" },
        ],
        "en-GB",
      ),
    );
    expect(rows.texts().map((text) => text.replaceAll("\u2060", ""))).toEqual([
      "Holiday · 1 – 7 Jun 2026 Requested",
      "Sick leave · 1 – 7 Jun 2026 Approved Before the change: 1 – 10 Jun 2026",
      "Leave · 1 – 7 Jun 2026 Declined “Fully booked”",
      "Unpaid leave · 1 – 7 Jun 2026 Cancelled",
    ]);
  });
});

describe.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"])(
  "in %s",
  (locale) => {
    const text = (key: Parameters<typeof hoursText>[1]) => hoursText(locale, key);

    it("says each list is empty, inside what the screen puts round it", async () => {
      const boxed = (message: string) => html`<div class="box">${emptyReadMessage(message)}</div>`;
      const { root } = await draw([
        shiftRows([], locale, boxed),
        swapRows([], locale, accept, boxed),
        absenceRows([], locale, boxed),
      ]);
      const said = Array.from(
        root.querySelectorAll(".box [role=status]"),
        (box) => box.textContent,
      );
      expect(said).toEqual([
        text("schedule.shifts_empty"),
        text("schedule.swaps_empty"),
        text("schedule.absences_empty"),
      ]);
      for (const sentence of said) expect(sentence).toMatch(/\.$/);
    });

    it("names each status of a swap and of time off", async () => {
      const swaps = (["requested", "accepted", "approved", "rejected"] as const).map((status) => ({
        ...mine,
        status,
      }));
      const away = (["requested", "approved", "rejected", "cancelled"] as const).map((status) => ({
        ...absence,
        status,
      }));
      const rows = await draw([swapRows(swaps, locale, accept), absenceRows(away, locale)]);
      expect(
        rows.items().map((row) => row.querySelector(".meta")!.textContent!.replace(/\s+/g, " ")),
      ).toEqual([
        ...(
          [
            "schedule.swap_requested",
            "schedule.swap_accepted",
            "attendance.approved",
            "attendance.declined",
          ] as const
        ).map((key) => `${text("schedule.requested_by_me")} · ${text(key)}`),
        text("schedule.absence_requested"),
        text("schedule.absence_approved"),
        text("schedule.absence_declined"),
        text("hours.cancelled_leave"),
      ]);
    });
  },
);

it.each([
  [
    "en",
    "Offered to me",
    "Requested by me",
    ["Requested", "Accepted", "Approved", "Declined"],
    "Declined",
  ],
  [
    "es",
    "Me lo ofrecen",
    "Lo pido yo",
    ["Solicitado", "Aceptado", "Aprobado", "Rechazado"],
    "Rechazada",
  ],
  [
    "eu-ES",
    "Niri eskainita",
    "Nik eskatuta",
    ["Eskatuta", "Lankideak onartuta", "Onartuta", "Baztertuta"],
    "Baztertuta",
  ],
])(
  "words a swap's direction and status, and declined time off, in %s",
  async (locale, offered, asked, said, declined) => {
    const swaps = (["requested", "accepted", "approved", "rejected"] as const).map((status) => ({
      ...swap,
      status,
    }));
    const rows = await draw([
      swapRows([...swaps, { ...mine, status: "rejected" }], locale, accept),
      absenceRows([{ ...absence, status: "rejected" }], locale),
    ]);
    expect(
      rows.items().map((row) => row.querySelector(".meta")!.textContent!.replace(/\s+/g, " ")),
    ).toEqual([
      ...said.map((status) => `${offered} · ${status}`),
      `${asked} · ${said[3]}`,
      declined,
    ]);
  },
);

describe("the forms' checks", () => {
  it("name the empty fields of an offer", () => {
    expect(Object.keys(coverChecks({ fromShiftId: "", toPersonId: "" }))).toEqual([
      "fromShiftId",
      "toPersonId",
    ]);
    expect(coverChecks({ fromShiftId: "s", toPersonId: "p" })).toEqual({});
  });

  it("name the empty dates of time off and a last day before the first", () => {
    const keys = (startsOn: string, endsOn: string) =>
      Object.keys(absenceChecks({ startsOn, endsOn }, "en-GB"));
    expect(keys("", "")).toEqual(["startsOn", "endsOn"]);
    expect(keys("", "2026-06-01")).toEqual(["startsOn"]);
    expect(keys("2026-06-01", "2026-06-01")).toEqual([]);
    const backwards = { startsOn: "2026-06-02", endsOn: "2026-06-01" };
    expect(absenceChecks(backwards, "en-GB")).toEqual({ endsOn: "Must be on or after From." });
  });
});

describe.each(["light", "dark"] as const)("accessibility in %s", (theme) => {
  it("every kind of row, and the empty lists", async () => {
    at("2026-05-04T22:30:00Z");
    await draw(
      html`${shiftRows([night], "en-GB")}
      ${swapRows(
        [
          swap,
          { ...mine, paused: true },
          { ...mine, status: "rejected", declineReason: "Cover needed" },
        ],
        "en-GB",
        accept,
      )}
      ${absenceRows([{ ...absence, status: "approved", previousEndsOn: "2026-06-10" }], "en-GB")}
      ${shiftRows([], "en-GB")} ${swapRows([], "en-GB", accept)} ${absenceRows([], "en-GB")}`,
      theme,
    );
    await expectNoA11yViolations(host);
  });
});
