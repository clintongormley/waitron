import { kitchenTicketWords } from "./i18n/kitchen-ticket.js";
import { kitchenPresentationName } from "@waitron/menu";
import { describe, expect, it } from "vitest";

import { FEED_BEFORE_CUT, columnsFor, type EscSetting } from "@waitron/printing";
import {
  arrangeTicketItems,
  crossRefText,
  formatCorrectionSlip,
  formatKitchenNoteChangeSlip,
  formatKitchenTicket,
  formatMovedSlip,
  joinKitchenTickets,
  movedPlaceText,
} from "./kitchen-ticket.js";
import type { KitchenTicket, KitchenTicketItem, MovedSlip } from "./kitchen-ticket.js";
import {
  commandNames,
  decodeTicket,
  printedCommands,
  printedLines,
} from "./testing/decode-ticket.js";
import { KITCHEN_LATE_SEND_WORDS } from "./i18n/kitchen-late-send.js";

const TEST_TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

// Reads the printed text back from the images each line is drawn as; the final three bytes are always
// the full cut, GS V 0 (0x1D 0x56 0x00).
const CUT_BYTES = [0x1d, 0x56, 0x00];
/** ESC d n — the shared feed before every cut, so the tear-off clears the print head. */
const FEED_THEN_CUT = [0x1b, 0x64, FEED_BEFORE_CUT, ...CUT_BYTES];
const KITCHEN_80: EscSetting = { paperWidth: "80mm", resolution: "180dpi" };
const KITCHEN_58: EscSetting = { paperWidth: "58mm", resolution: "180dpi" };

describe("crossRefText", () => {
  it.each([
    ["en-GB", "with CHIPS from Fryer", "for BURG at Grill", "for WATER, no preparation"],
    ["es-ES", "con CHIPS de Fryer", "para BURG en Grill", "para WATER, sin preparación"],
    ["fr-FR", "with CHIPS from Fryer", "for BURG at Grill", "for WATER, no preparation"],
  ])("words both references for %s", (locale, withText, forText, unpreparedText) => {
    expect(crossRefText({ kind: "with", name: "CHIPS", stationName: "Fryer" }, locale)).toBe(
      withText,
    );
    expect(crossRefText({ kind: "for", name: "BURG", stationName: "Grill" }, locale)).toBe(forText);
    expect(crossRefText({ kind: "for", name: "WATER", stationName: null }, locale)).toBe(
      unpreparedText,
    );
  });
});

describe("formatKitchenTicket", () => {
  it.each([
    ["en-GB", "From Bar"],
    ["es-ES", "Viene de Bar"],
  ])("prints the origin after the time for %s", (locale, origin) => {
    const lines = printedLines(
      formatKitchenTicket(
        {
          locale: "en-GB",
          scope: "station",
          stationName: "Grill",
          tableLabel: "Table 4",
          orderNumber: "A-17",
          firedAt: new Date(2026, 7, 17, 14, 30),
          items: [{ qty: 1, name: "Steak" }],
          from: { stationName: "Bar", locale },
          mark: "HOLD",
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines).toEqual([
      "*** HOLD ***",
      "Table 4 · Order A-17 · Grill".padEnd(37) + "14:30",
      origin,
      "Steak × 1",
      "",
    ]);
  });

  it("keeps a long table number with its name and puts the time on the next line", () => {
    const ticket: KitchenTicket = {
      locale: "en-GB",
      scope: "station",
      stationName: "Grill",
      tableLabel: "Upstairs dining terrace 12",
      orderNumber: "419",
      firedAt: new Date(2026, 7, 17, 14, 30),
      items: [],
    };
    expect(printedLines(formatKitchenTicket(ticket, KITCHEN_58, TEST_TIME_ZONE))).toEqual([
      "Upstairs dining terrace 12",
      "Order 419 · Grill".padEnd(25) + "14:30",
      "",
    ]);
  });

  it("prints the origin on a combined ticket", () => {
    const lines = printedLines(
      formatKitchenTicket(
        {
          locale: "en-GB",
          scope: "stations",
          tableLabel: "Table 4",
          orderNumber: "A-17",
          firedAt: new Date(2026, 7, 17, 14, 30),
          stations: [{ stationName: "Grill", items: [{ qty: 1, name: "Steak" }] }],
          from: { stationName: "Bar", locale: "en-GB" },
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines).toEqual([
      "Table 4 · Order A-17".padEnd(37) + "14:30",
      "From Bar",
      "Grill",
      "Steak × 1",
      "",
    ]);
  });
  describe("station scope", () => {
    it("prints a modifier, cross-reference, then note beneath the dish", () => {
      const paper = decodeTicket(
        formatKitchenTicket(
          {
            locale: "en-GB",
            scope: "station",
            stationName: "Grill",
            tableLabel: "Table 1",
            orderNumber: "A-1",
            firedAt: new Date(2026, 7, 17, 9, 5),
            items: [
              {
                qty: 1,
                name: "BURG",
                modifiers: ["Cheese"],
                crossRefs: ["with CHIPS from Fryer"],
                note: "well done",
              },
            ],
          },
          KITCHEN_80,
          TEST_TIME_ZONE,
        ),
      );
      expect(
        printedLines(
          formatKitchenTicket(
            {
              locale: "en-GB",
              scope: "station",
              stationName: "Grill",
              tableLabel: "Table 1",
              orderNumber: "A-1",
              firedAt: new Date(2026, 7, 17, 9, 5),
              items: [
                {
                  qty: 1,
                  name: "BURG",
                  modifiers: ["Cheese"],
                  crossRefs: ["with CHIPS from Fryer"],
                  note: "well done",
                },
              ],
            },
            KITCHEN_80,
            TEST_TIME_ZONE,
          ),
        ),
      ).toEqual(
        expect.arrayContaining(["  + Cheese", "  > with CHIPS from Fryer", "  * well done"]),
      );
      expect(paper.indexOf("+ Cheese")).toBeLessThan(paper.indexOf("> with CHIPS from Fryer"));
      expect(paper.indexOf("> with CHIPS from Fryer")).toBeLessThan(paper.indexOf("* well done"));
    });
    it("prints the station name, table/order/time, each qty × name line, and ends in a cut", () => {
      const bytes = formatKitchenTicket(
        {
          locale: "en-GB",
          scope: "station",
          stationName: "Kitchen",
          tableLabel: "Table 4",
          orderNumber: "A-17",
          firedAt: new Date(2026, 7, 17, 14, 30),
          items: [
            { qty: 2, name: "Steak" },
            { qty: 1, name: "Chips" },
          ],
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      );

      const text = decodeTicket(bytes);
      expect(text).toContain("Kitchen");
      expect(text).toContain("Table 4");
      expect(text).toContain("A-17");
      expect(text).toContain("14:30");
      expect(text).toContain("Steak × 2");
      expect(text).toContain("Chips × 1");

      // Ends with the shared feed then the full-cut command.
      expect([...bytes.slice(-FEED_THEN_CUT.length)]).toEqual(FEED_THEN_CUT);
    });

    it("zero-pads a single-digit hour and minute to local HH:MM", () => {
      const text = decodeTicket(
        formatKitchenTicket(
          {
            locale: "en-GB",
            scope: "station",
            stationName: "Kitchen",
            tableLabel: "Table 1",
            orderNumber: "A-1",
            firedAt: new Date(2026, 7, 17, 9, 5),
            items: [{ qty: 1, name: "Coffee" }],
          },
          KITCHEN_80,
          TEST_TIME_ZONE,
        ),
      );
      expect(text).toContain("09:05");
    });

    it("prints a snapshotted unit beside a fractional quantity", () => {
      const text = decodeTicket(
        formatKitchenTicket(
          {
            locale: "en-GB",
            scope: "station",
            stationName: "Kitchen",
            tableLabel: "Table 1",
            orderNumber: "A-1",
            firedAt: new Date(2026, 7, 17, 9, 5),
            items: [{ qty: "0.375", unit: "kg", name: "Ham", printedAsSold: true }],
          },
          KITCHEN_80,
          TEST_TIME_ZONE,
        ),
      );
      expect(text).toContain("Ham 0.375 kg");
    });

    it.each([
      ["es-ES", "Hake", "Hake 0,35 kg", "Octopus 0,25 kg"],
      ["en-GB", "Fish", "Fish 0.35 kg", "Octopus 0.25 kg"],
    ])(
      "writes a weighed dish and the other-station list with the %s decimal mark",
      (locale, dish, dishLine, otherLine) => {
        const lines = printedLines(
          formatKitchenTicket(
            {
              locale,
              scope: "station",
              stationName: "Kitchen",
              tableLabel: "Table 1",
              orderNumber: "A-1",
              firedAt: new Date(2026, 7, 17, 9, 5),
              items: [
                { qty: "0.350", unit: "kg", name: dish },
                { qty: "2.000", unit: "kg", name: "Whole", printedAsSold: true },
              ],
              alsoOnOrder: {
                locale,
                items: [
                  { qty: "0.250", unit: "kg", name: "Octopus", stationName: "Grill", held: false },
                ],
              },
            },
            KITCHEN_80,
            TEST_TIME_ZONE,
          ),
        );
        expect(lines).toContain(dishLine);
        expect(lines).toContain("Whole 2 kg");
        expect(lines).toContain(`${otherLine} — Grill`);
      },
    );

    it("prints the note as an indented sub-line beneath the dish", () => {
      const text = decodeTicket(
        formatKitchenTicket(
          {
            locale: "en-GB",
            scope: "station",
            stationName: "Kitchen",
            tableLabel: "Table 4",
            orderNumber: "A-17",
            firedAt: new Date(2026, 7, 17, 14, 30),
            items: [
              {
                qty: 1,
                name: "Steak",
                note: "no salt",
                modifiers: ["Large"],
              },
            ],
          },
          KITCHEN_80,
          TEST_TIME_ZONE,
        ),
      );
      const lines = text.split("\n");
      const dish = lines.findIndex((l) => l.includes("Steak × 1"));
      expect(dish).toBeGreaterThanOrEqual(0);
      // The modifiers sit directly beneath the dish, and the free-text note prints as its own
      // indented sub-line after them, distinct from a `+ modifier`.
      expect(lines[dish + 1]).toBe("  + Large");
      expect(lines[dish + 2]).toBe("  * no salt");
    });

    it("sanitizes a free-text note with a newline so it prints on ONE ticket line", () => {
      const text = decodeTicket(
        formatKitchenTicket(
          {
            locale: "en-GB",
            scope: "station",
            stationName: "Kitchen",
            tableLabel: "Table 4",
            orderNumber: "A-17",
            firedAt: new Date(2026, 7, 17, 14, 30),
            items: [{ qty: 1, name: "Steak", note: "no salt\nwell done" }],
          },
          KITCHEN_80,
          TEST_TIME_ZONE,
        ),
      );
      const lines = text.split("\n");
      expect(lines).toContain("  * no salt well done");
      expect(lines.filter((l) => l.includes("* "))).toHaveLength(1);
    });

    it("prints a plain dish (no note) byte-for-byte as before", () => {
      const withExtras = formatKitchenTicket(
        {
          locale: "en-GB",
          scope: "station",
          stationName: "Kitchen",
          tableLabel: "Table 4",
          orderNumber: "A-17",
          firedAt: new Date(2026, 7, 17, 14, 30),
          items: [{ qty: 1, name: "Chips", note: undefined }],
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      );
      const plain = formatKitchenTicket(
        {
          locale: "en-GB",
          scope: "station",
          stationName: "Kitchen",
          tableLabel: "Table 4",
          orderNumber: "A-17",
          firedAt: new Date(2026, 7, 17, 14, 30),
          items: [{ qty: 1, name: "Chips" }],
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      );
      expect([...withExtras]).toEqual([...plain]);
    });

    it("does not crash on a zero-item station ticket, and still ends in a cut", () => {
      const bytes = formatKitchenTicket(
        {
          locale: "en-GB",
          scope: "station",
          stationName: "Kitchen",
          tableLabel: "Table 4",
          orderNumber: "A-17",
          firedAt: new Date(2026, 7, 17, 14, 30),
          items: [],
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      );
      expect(decodeTicket(bytes)).toContain("Kitchen");
      expect([...bytes.slice(-CUT_BYTES.length)]).toEqual(CUT_BYTES);
    });
  });

  describe("several stations' scope", () => {
    it("prints the table, order and time, and groups items under each station sub-header in order", () => {
      const bytes = formatKitchenTicket(
        {
          locale: "en-GB",
          scope: "stations",
          tableLabel: "Table 4",
          orderNumber: "A-17",
          firedAt: new Date(2026, 7, 17, 14, 30),
          stations: [
            { stationName: "Kitchen", items: [{ qty: 2, name: "Steak" }] },
            { stationName: "Grill", items: [{ qty: 1, name: "Chips" }] },
          ],
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      );

      const text = decodeTicket(bytes);
      expect(text.split("\n")[0]).toMatch(/^Table 4 · Order A-17 +14:30$/);
      expect(text).toContain("Table 4");
      expect(text).toContain("A-17");
      expect(text).toContain("14:30");

      const body = text.slice(text.indexOf("14:30"));
      // Each station's item appears UNDER that station's sub-header...
      expect(body.indexOf("Kitchen")).toBeGreaterThanOrEqual(0);
      expect(body.indexOf("Kitchen")).toBeLessThan(body.indexOf("Steak × 2"));
      expect(body.indexOf("Grill")).toBeLessThan(body.indexOf("Chips × 1"));

      // ...and the stations appear in the order they were passed, with the first station's item
      // grouped before the second station begins (not floating past its own header).
      expect(body.indexOf("Kitchen")).toBeLessThan(body.indexOf("Grill"));
      expect(body.indexOf("Steak × 2")).toBeLessThan(body.indexOf("Grill"));

      expect([...bytes.slice(-CUT_BYTES.length)]).toEqual(CUT_BYTES);
    });
  });
});

describe("one ticket for several stations sharing a printer", () => {
  it("names each station in its own section, then the rest of the order", () => {
    const lines = printedLines(
      formatKitchenTicket(
        {
          locale: "en-GB",
          scope: "stations",
          stations: [
            { stationName: "Grill", items: [{ qty: 2, name: "Steak" }] },
            { stationName: "Pastry", items: [{ qty: 1, name: "Tart" }] },
          ],
          tableLabel: "Table 4",
          orderNumber: "A-17",
          firedAt: new Date(2026, 7, 17, 14, 30),
          alsoOnOrder: {
            locale: "en-GB",
            items: [{ qty: 1, name: "Salad", stationName: "Cold", held: false }],
          },
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines).toEqual([
      "Table 4 · Order A-17".padEnd(37) + "14:30",
      "Grill",
      "Steak × 2",
      "Pastry",
      "Tart × 1",
      "-- Also on this order --",
      "Salad × 1 — Cold",
      "",
    ]);
  });
});

describe("joinKitchenTickets", () => {
  const ticket = (mark: "HOLD" | undefined, name: string): Uint8Array =>
    formatKitchenTicket(
      {
        locale: "en-GB",
        reprintedAt: new Date(2026, 7, 17, 15, 20),
        mark,
        scope: "station",
        stationName: "Grill",
        tableLabel: "Table 4",
        orderNumber: "A-17",
        firedAt: new Date(2026, 7, 17, 14, 30),
        items: [{ qty: 1, name }],
      },
      KITCHEN_80,
      TEST_TIME_ZONE,
    );

  it("prints both tickets on one paper, with one start and one feed and cut at its end", () => {
    const joined = joinKitchenTickets(ticket(undefined, "Steak"), ticket("HOLD", "Tart"));
    const commands = commandNames(joined);
    expect(commands.filter((name) => name === "ESC @")).toHaveLength(1);
    expect(commands.filter((name) => name === "ESC d")).toHaveLength(1);
    expect(commands.filter((name) => name === "GS V")).toHaveLength(1);
    expect([...joined.slice(-FEED_THEN_CUT.length)]).toEqual(FEED_THEN_CUT);
    expect(printedLines(joined)).toEqual([
      "*** REPRINT 15:20 ***",
      "Table 4 · Order A-17 · Grill".padEnd(37) + "14:30",
      "Steak × 1",
      "*** REPRINT 15:20 ***",
      "*** HOLD ***",
      "Table 4 · Order A-17 · Grill".padEnd(37) + "14:30",
      "Tart × 1",
      "",
    ]);
  });

  it("refuses bytes that are not two whole tickets", () => {
    const whole = ticket(undefined, "Steak");
    expect(() => joinKitchenTickets(whole.slice(0, -1), whole)).toThrow(RangeError);
    expect(() => joinKitchenTickets(whole, whole.slice(2))).toThrow(RangeError);
  });
});

describe("the rest of the order on a station's ticket", () => {
  const stationTicket = {
    locale: "en-GB",
    scope: "station" as const,
    stationName: "Pantry",
    tableLabel: "Table 4",
    orderNumber: "A-17",
    firedAt: new Date(2026, 7, 17, 14, 30),
    items: [{ qty: 1, name: "Fish" }],
  };

  it("prints each other station's item after this station's work, in the given order", () => {
    const lines = printedLines(
      formatKitchenTicket(
        {
          ...stationTicket,
          alsoOnOrder: {
            locale: "en-GB",
            items: [
              { qty: 2, name: "Burger", stationName: "Grill", held: false },
              { qty: 1, name: "Chips", stationName: "Fryer", held: true },
            ],
          },
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    const own = lines.indexOf("Fish × 1");
    const burger = lines.indexOf("Burger × 2 — Grill");
    expect(lines.slice(own + 1, burger).join(" ")).toBe("-- Also on this order --");
    expect(lines.slice(burger)).toEqual(["Burger × 2 — Grill", "Chips × 1 — Fryer (on hold)", ""]);
  });

  it.each([
    ["es-ES", "-- También en este pedido --", "(en espera)"],
    ["fr-FR", "-- Also on this order --", "(on hold)"],
  ])("uses the expected wording for %s", (locale, heading, held) => {
    const lines = printedLines(
      formatKitchenTicket(
        {
          ...stationTicket,
          alsoOnOrder: {
            locale,
            items: [{ qty: 1, name: "Burger", stationName: "Grill", held: true }],
          },
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    const own = lines.indexOf("Fish × 1");
    const burger = lines.indexOf(`Burger × 1 — Grill ${held}`);
    expect(lines.slice(own + 1, burger).join(" ")).toBe(heading);
    expect(lines.slice(burger)).toEqual([`Burger × 1 — Grill ${held}`, ""]);
  });

  it("prints a unit between the quantity and kitchen name", () => {
    const lines = printedLines(
      formatKitchenTicket(
        {
          ...stationTicket,
          alsoOnOrder: {
            locale: "en",
            items: [{ qty: "0.350", unit: "kg", name: "Steak", stationName: "Grill", held: false }],
          },
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines).toContain("Steak 0.35 kg — Grill");
  });

  it("omits the heading when there are no other items", () => {
    const without = formatKitchenTicket(stationTicket, KITCHEN_80, TEST_TIME_ZONE);
    const withEmpty = formatKitchenTicket(
      { ...stationTicket, alsoOnOrder: { locale: "en", items: [] } },
      KITCHEN_80,
      TEST_TIME_ZONE,
    );
    expect([...withEmpty]).toEqual([...without]);
  });

  it("continues a long counted dish four characters in, its count beside the last word", () => {
    const lines = printedLines(
      formatKitchenTicket(
        {
          ...stationTicket,
          items: [{ qty: 2, name: "Extra long marinated steak with peppers and onions" }],
        },
        KITCHEN_58,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines.slice(-4)).toEqual([
      "Extra long marinated steak",
      "    with peppers and",
      "    onions × 2",
      "",
    ]);
  });

  it("continues a long other-station item four characters in, its weight beside the last word", () => {
    const lines = printedLines(
      formatKitchenTicket(
        {
          ...stationTicket,
          alsoOnOrder: {
            locale: "en",
            items: [
              {
                qty: "0.350",
                unit: "kg",
                name: "Extra long marinated steak with peppers",
                stationName: "Grill",
                held: false,
              },
            ],
          },
        },
        KITCHEN_58,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines.slice(-4)).toEqual([
      "Extra long marinated steak",
      "    with peppers 0.35 kg —",
      "    Grill",
      "",
    ]);
  });
});

describe("formatCorrectionSlip", () => {
  it.each([
    ["en-GB", "Grill", "*** MOVED TO GRILL ***", "Order A-17"],
    ["es-ES", "Grill", "*** PASADO A GRILL ***", "Pedido A-17"],
  ])("prints the destination and old station for %s", (locale, toStation, header, orderLine) => {
    const lines = printedLines(
      formatCorrectionSlip(
        {
          kind: "TO STATION",
          toStation,
          locale,
          stationName: "Bar",
          tableLabel: "Table 4",
          orderNumber: "A-17",
          at: new Date(2026, 7, 17, 14, 30).toISOString(),
          item: { qty: 1, name: "Steak" },
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines).toEqual([
      header,
      `Table 4 · ${orderLine} · Bar`.padEnd(37) + "14:30",
      "Steak × 1",
      "",
    ]);
  });
  it("prints a CANCELLED header, station, table, order, time, and the item via emitItem, ending in a cut", () => {
    const bytes = formatCorrectionSlip(
      {
        locale: "en-GB",
        kind: "VOID",
        stationName: "Kitchen",
        tableLabel: "Table 6",
        orderNumber: "A-12",
        at: new Date(2026, 7, 17, 14, 30).toISOString(),
        item: { qty: 2, name: "Tiramisu", modifiers: ["extra cream × 2"] },
      },
      KITCHEN_80,
      TEST_TIME_ZONE,
    );

    const text = decodeTicket(bytes);
    expect(text).toContain("*** CANCELLED ***");
    expect(text).toContain("Kitchen");
    expect(text).toContain("Table 6");
    expect(text).toContain("A-12");
    expect(text).toContain("14:30");
    expect(text).toContain("Tiramisu × 2");
    expect(text).toContain("  + extra cream × 2");

    expect([...bytes.slice(-CUT_BYTES.length)]).toEqual(CUT_BYTES);
  });

  it("prints a RECALLED header for a recalled slip", () => {
    const text = decodeTicket(
      formatCorrectionSlip(
        {
          locale: "en-GB",
          kind: "RECALLED",
          stationName: "Grill",
          tableLabel: "Table 2",
          orderNumber: "A-5",
          at: new Date(2026, 7, 17, 9, 5).toISOString(),
          item: { qty: 1, name: "Chips" },
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(text).toContain("*** RECALLED ***");
    expect(text).not.toContain("*** CANCELLED ***");
    expect(text).toContain("09:05");
  });

  it("omits the table line entirely when tableLabel is null", () => {
    const text = decodeTicket(
      formatCorrectionSlip(
        {
          locale: "en-GB",
          kind: "VOID",
          stationName: "Kitchen",
          tableLabel: null,
          orderNumber: "A-9",
          at: new Date(2026, 7, 17, 12, 0).toISOString(),
          item: { qty: 1, name: "Coffee" },
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(text).toContain("*** CANCELLED ***");
    expect(text).toContain("A-9");
    expect(text).not.toContain("Table");
  });
});

describe("formatMovedSlip", () => {
  const sameNumberNoName: MovedSlip = {
    stationName: "Grill",
    fromNumber: "28",
    fromText: "Table 91",
    toText: "Table 91",
    at: new Date(2026, 9, 14, 13, 24).toISOString(),
    items: [{ qty: "1.000", name: "BURG" }],
    held: [],
    locale: "en-GB",
  };
  const slip: MovedSlip = { ...sameNumberNoName, toNumber: "27", partyName: "Ann" };

  it("prints the English slip at 80 mm: header, order line with the new number and the party, From, To, time, dishes", () => {
    const bytes = formatMovedSlip(slip, KITCHEN_80, TEST_TIME_ZONE);
    expect(printedLines(bytes)).toEqual([
      "*** MOVED ***",
      "Order 28 -> 27 · Ann · Grill".padEnd(37) + "13:24",
      "From: Table 91 · To: Table 91",
      "BURG × 1",
      "",
    ]);
    expect([...bytes.slice(-FEED_THEN_CUT.length)]).toEqual(FEED_THEN_CUT);
  });

  it("prints the Spanish words at 58 mm", () => {
    expect(
      printedLines(formatMovedSlip({ ...slip, locale: "es-ES" }, KITCHEN_58, TEST_TIME_ZONE)),
    ).toEqual([
      "*** MOVIDO ***",
      "Pedido 28 -> 27 · Ann    13:24",
      "Grill",
      "De: Table 91 · A: Table 91",
      "BURG × 1",
      "",
    ]);
  });

  it("prints the order number alone when it did not change and the party has no name", () => {
    const lines = printedLines(
      formatMovedSlip(
        { ...sameNumberNoName, fromNumber: "26", fromText: "Party", toText: "Party 2" },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines.slice(0, 3)).toEqual([
      "*** MOVED ***",
      "Order 26 · Grill".padEnd(37) + "13:24",
      "From: Party · To: Party 2",
    ]);
  });

  it.each([
    ["en-GB", ["From: Birthday for grandma", "      Robertson", "To:   Table 6, Table 9"]],
    ["es-ES", ["De: Birthday for grandma", "    Robertson", "A:  Table 6, Table 9"]],
  ])("wraps a long From name under itself at 58 mm for %s", (locale, expected) => {
    const lines = printedLines(
      formatMovedSlip(
        { ...slip, locale, fromText: "Birthday for grandma Robertson", toText: "Table 6, Table 9" },
        KITCHEN_58,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines.slice(3, 6)).toEqual(expected);
  });

  it("keeps a long party name whole at 58 mm", () => {
    const lines = printedLines(
      formatMovedSlip(
        {
          ...sameNumberNoName,
          fromNumber: "7",
          partyName: "Birthday for the grandmother",
          locale: "es-ES",
        },
        KITCHEN_58,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines.slice(1, 5)).toEqual([
      "Pedido 7".padEnd(25) + "13:24",
      "Birthday for the grandmother",
      "Grill",
      "De: Table 91 · A: Table 91",
    ]);
  });

  it("lists held dishes after the fired ones under HOLD, each group under its GROUP line", () => {
    const lines = printedLines(
      formatMovedSlip(
        {
          ...slip,
          locale: "es-ES",
          held: [
            { group: 2, items: [{ qty: "1.000", name: "STEAK" }] },
            { group: 3, items: [{ qty: "2.000", name: "FLAN", note: "no cream" }] },
          ],
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines[1]).toMatch(/ 13:24$/);
    expect(lines.slice(3)).toEqual([
      "BURG × 1",
      kitchenTicketWords("es").hold,
      `${kitchenTicketWords("es").group} 2`,
      "STEAK × 1",
      `${kitchenTicketWords("es").group} 3`,
      "FLAN × 2",
      "  * no cream",
      "",
    ]);
  });

  it("starts the dishes with HOLD when every dish is held", () => {
    const lines = printedLines(
      formatMovedSlip(
        { ...slip, items: [], held: [{ group: 1, items: [{ qty: "1.000", name: "STEAK" }] }] },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines[1]).toMatch(/ 13:24$/);
    expect(lines.slice(3)).toEqual(["HOLD", "GROUP 1", "STEAK × 1", ""]);
  });

  it("prints the place text the caller gives, such as the counter", () => {
    const lines = printedLines(
      formatMovedSlip(
        { ...slip, fromText: "Table 43", toText: "(counter)" },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines[2]).toBe("From: Table 43 · To: (counter)");
  });

  it("heads each group's run of fired dishes with GROUP n when they span groups", () => {
    const lines = printedLines(
      formatMovedSlip(
        {
          ...slip,
          items: [
            { qty: "1.000", name: "BURG", group: 1 },
            { qty: "2.000", name: "CHIPS", group: 1 },
            { qty: "1.000", name: "STEAK", group: 2 },
          ],
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines[1]).toMatch(/ 13:24$/);
    expect(lines.slice(3)).toEqual([
      "GROUP 1",
      "BURG × 1",
      "CHIPS × 2",
      "GROUP 2",
      "STEAK × 1",
      "",
    ]);
  });

  it("prints no GROUP line when every fired dish is in one group", () => {
    const lines = printedLines(
      formatMovedSlip(
        {
          ...slip,
          items: [
            { qty: "1.000", name: "BURG", group: 1 },
            { qty: "2.000", name: "CHIPS", group: 1 },
          ],
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines[1]).toMatch(/ 13:24$/);
    expect(lines.slice(3)).toEqual(["BURG × 1", "CHIPS × 2", ""]);
  });
});

describe("movedPlaceText", () => {
  it.each([
    ["en-GB", "(counter)"],
    ["es-ES", "(mostrador)"],
  ])("words a counter order for %s", (locale, expected) => {
    expect(movedPlaceText({ counter: true, names: [] }, locale)).toBe(expected);
  });

  it("joins an order's place names as its tickets name them", () => {
    expect(movedPlaceText({ counter: false, names: ["Table 6", "Table 9"] }, "es-ES")).toBe(
      "Table 6, Table 9",
    );
    expect(movedPlaceText({ counter: false, names: ["Ann's party"] }, "en-GB")).toBe("Ann's party");
  });
});

describe("kitchen paper layout", () => {
  const ticket: KitchenTicket = {
    locale: "en-GB",
    scope: "station",
    stationName: "Kitchen",
    tableLabel: "Table 4",
    orderNumber: "A-17",
    firedAt: new Date(2026, 7, 17, 14, 30),
    items: [
      {
        qty: 2,
        name: "Dry-aged beef rib from the wood fire",
        modifiers: ["Large", "Wild mushroom sauce with black truffle"],
        note: "no salt and the roast potatoes served on the side please",
      },
    ],
  };

  it.each([KITCHEN_80, KITCHEN_58])(
    "keeps every line within the $paperWidth column count, with its continuation lines indented",
    (layout) => {
      const lines = printedLines(formatKitchenTicket(ticket, layout, TEST_TIME_ZONE));
      const columns = columnsFor(layout.paperWidth);
      for (const line of lines) expect(line.length, line).toBeLessThanOrEqual(columns);
      expect(lines).toContain("  + Large");
    },
  );

  it("wraps item, modifier and note lines at 30 columns with their indents", () => {
    const lines = printedLines(formatKitchenTicket(ticket, KITCHEN_58, TEST_TIME_ZONE));
    const first = lines.indexOf("Dry-aged beef rib from the");
    expect(first).toBeGreaterThan(0);
    expect(lines.slice(first)).toEqual([
      "Dry-aged beef rib from the",
      "    wood fire × 2",
      "  + Large",
      "  + Wild mushroom sauce with",
      "    black truffle",
      "  * no salt and the roast",
      "    potatoes served on the",
      "    side please",
      "",
    ]);
  });

  it.each([
    [KITCHEN_58, 360],
    [{ paperWidth: "58mm", resolution: "203dpi" } as const, 384],
    [KITCHEN_80, 512],
    [{ paperWidth: "80mm", resolution: "203dpi" } as const, 576],
  ] as const)(
    "draws every line as an image as wide as $paperWidth at the layout's resolution, selecting no character table",
    (layout, widthDots) => {
      const commands = printedCommands(
        formatKitchenTicket(
          { ...ticket, items: [{ qty: 1, name: "Café" }] },
          layout,
          TEST_TIME_ZONE,
        ),
      );
      const names = commands.map((command) => command.name);
      expect(names.slice(0, 4)).toEqual(["ESC @", "GS L", "GS W", "GS v 0"]);
      expect(names).not.toContain("ESC t");
      expect(names).not.toContain("FS .");
      expect(names).not.toContain("text");
      const lines = commands.filter((command) => command.text !== undefined);
      for (const line of lines) expect(line.widthDots).toBe(widthDots);
      expect(lines.map((line) => line.text)).toContain("Café × 1");
    },
  );

  it("wraps a correction slip to the layout too", () => {
    const lines = printedLines(
      formatCorrectionSlip(
        {
          locale: "en-GB",
          kind: "VOID",
          stationName: "Kitchen",
          tableLabel: null,
          orderNumber: "A-17",
          at: "2026-08-17T12:30:00.000Z",
          item: ticket.items[0]!,
        },
        KITCHEN_58,
        TEST_TIME_ZONE,
      ),
    );
    for (const line of lines) expect(line.length, line).toBeLessThanOrEqual(30);
    expect(lines).toContain("  + Wild mushroom sauce with");
  });
});

describe("a note made only of control characters", () => {
  it("prints no note sub-line, leaving the dish exactly as a dish with no note", () => {
    const ticket = (note?: string) =>
      formatKitchenTicket(
        {
          locale: "en-GB",
          scope: "station",
          stationName: "Kitchen",
          tableLabel: "Table 4",
          orderNumber: "A-17",
          firedAt: new Date(2026, 7, 17, 14, 30),
          items: [{ qty: 1, name: "Steak", ...(note === undefined ? {} : { note }) }],
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      );
    expect([...ticket("\r\n\t\u0007")]).toEqual([...ticket()]);
  });
});

describe("the reprint mark and a party's group numbers", () => {
  const at = new Date(2026, 7, 17, 14, 30);
  const station = (items: KitchenTicketItem[]) =>
    ({
      locale: "en-GB",
      scope: "station",
      stationName: "Kitchen",
      tableLabel: "Table 4",
      orderNumber: "A-17",
      firedAt: at,
      items,
    }) as const;

  // Fails if a reprint prints as a fresh fire, the mark moves off the first line, or the
  // reprint time replaces the send time.
  it("opens a reprint with its reprint time and keeps the send time", () => {
    const items = [{ qty: 2, name: "Steak" }];
    const plain = printedLines(formatKitchenTicket(station(items), KITCHEN_80, TEST_TIME_ZONE));
    const again = printedLines(
      formatKitchenTicket(
        { ...station(items), reprintedAt: new Date(2026, 7, 17, 15, 20) },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(plain[0]).toMatch(/ 14:30$/);
    expect(again).toEqual(["*** REPRINT 15:20 ***", ...plain]);
  });

  // Fails if a group's fire ticket stops naming its group under the header.
  it("names the one group a ticket carries under the header", () => {
    const lines = printedLines(
      formatKitchenTicket(
        station([
          { qty: 2, name: "Steak", group: 2 },
          { qty: 1, name: "Fish", group: 2 },
        ]),
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines).toEqual([
      "Table 4 · Order A-17 · Kitchen".padEnd(37) + "14:30",
      "GROUP 2",
      "Steak × 2",
      "Fish × 1",
      "",
    ]);
  });

  // Fails if items of several groups print as one run, or group-less items gain a heading.
  it("heads each group's items when a ticket spans groups, group-less items first with none", () => {
    const lines = printedLines(
      formatKitchenTicket(
        station([
          { qty: 1, name: "Bread" },
          { qty: 2, name: "Beer", group: 1 },
          { qty: 4, name: "Croquettes", group: 2 },
          { qty: 1, name: "Olives", group: 2 },
        ]),
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines).toEqual([
      "Table 4 · Order A-17 · Kitchen".padEnd(37) + "14:30",
      "Bread × 1",
      "GROUP 1",
      "Beer × 2",
      "GROUP 2",
      "Croquettes × 4",
      "Olives × 1",
      "",
    ]);
  });

  it("prints no group line for a ticket with no group, as before", () => {
    const lines = printedLines(
      formatKitchenTicket(station([{ qty: 1, name: "Chips" }]), KITCHEN_80, TEST_TIME_ZONE),
    );
    expect(lines).toEqual(["Table 4 · Order A-17 · Kitchen".padEnd(37) + "14:30", "Chips × 1", ""]);
  });

  it("names a combined ticket's one group once under the header, and heads each group within a station otherwise", () => {
    const pass = (
      stations: { stationName: string; items: { qty: number; name: string; group?: number }[] }[],
    ) =>
      printedLines(
        formatKitchenTicket(
          {
            locale: "en-GB",
            scope: "stations",
            tableLabel: "Table 4",
            orderNumber: "A-17",
            firedAt: at,
            stations,
          },
          KITCHEN_80,
          TEST_TIME_ZONE,
        ),
      );
    expect(
      pass([
        { stationName: "Bar", items: [{ qty: 2, name: "Beer", group: 3 }] },
        { stationName: "Kitchen", items: [{ qty: 1, name: "Steak", group: 3 }] },
      ]),
    ).toEqual([
      "Table 4 · Order A-17".padEnd(37) + "14:30",
      "GROUP 3",
      "Bar",
      "Beer × 2",
      "Kitchen",
      "Steak × 1",
      "",
    ]);
    expect(
      pass([
        { stationName: "Bar", items: [{ qty: 2, name: "Beer", group: 1 }] },
        {
          stationName: "Kitchen",
          items: [
            { qty: 4, name: "Croquettes", group: 2 },
            { qty: 1, name: "Steak", group: 4 },
          ],
        },
      ]),
    ).toEqual([
      "Table 4 · Order A-17".padEnd(37) + "14:30",
      "Bar",
      "GROUP 1",
      "Beer × 2",
      "Kitchen",
      "GROUP 2",
      "Croquettes × 4",
      "GROUP 4",
      "Steak × 1",
      "",
    ]);
  });
});

describe("arrangeTicketItems (D14)", () => {
  it("keeps different cross-references separate and merges identical ones", () => {
    const fryer: KitchenTicketItem = { qty: 1, name: "BURG", crossRefs: ["with CHIPS from Fryer"] };
    const kitchen: KitchenTicketItem = {
      qty: 1,
      name: "BURG",
      crossRefs: ["with CHIPS from Kitchen"],
    };
    const plain: KitchenTicketItem = { qty: 1, name: "BURG" };
    expect(arrangeTicketItems([fryer, kitchen], "combined")).toHaveLength(2);
    expect(arrangeTicketItems([fryer, plain], "combined")).toHaveLength(2);
    expect(arrangeTicketItems([fryer, { ...fryer }], "combined")).toEqual([
      { ...fryer, qty: "2.000" },
    ]);
  });
  const burger = { qty: "1.000", name: "Burger", modifiers: ["Cheese"] };

  // Fails if identical entries stop merging, or the quantities are not added.
  it("combined: merges entries that would print identically into one, adding the quantities", () => {
    expect(
      arrangeTicketItems(
        [burger, { ...burger, qty: "2.000" }, { ...burger, note: "no onion" }, { ...burger }],
        "combined",
      ),
    ).toEqual([
      { ...burger, qty: "4.000" },
      { ...burger, note: "no onion" },
    ]);
  });

  // Fails if entries that print differently are merged.
  it("combined: keeps apart entries differing in modifiers, their order, unit, note or group", () => {
    const items = [
      burger,
      { ...burger, modifiers: ["Bacon"] },
      { ...burger, modifiers: ["Cheese", "Bacon"] },
      { ...burger, modifiers: ["Bacon", "Cheese"] },
      { ...burger, unit: "kg", printedAsSold: true },
      { ...burger, note: "rare" },
      { ...burger, group: 2 },
    ];
    expect(arrangeTicketItems(items, "combined")).toEqual(items);
  });

  // Fails if two non-whole quantities are added together, or whole-number ones stop merging.
  it("combined: prints each non-whole quantity on its own, still merging whole-number ones", () => {
    const hake = { qty: "0.350", name: "Hake" };
    expect(arrangeTicketItems([hake, burger, { ...hake }, burger], "combined")).toEqual([
      hake,
      { ...burger, qty: "2.000" },
      hake,
    ]);
  });

  // Fails if the merge compares the note as typed rather than as it prints.
  it("combined: merges entries whose notes print the same once cleaned", () => {
    expect(
      arrangeTicketItems(
        [
          burger,
          { ...burger, note: "" },
          { ...burger, note: "\n\t" },
          { ...burger, note: " rare\n" },
          { ...burger, note: "rare" },
        ],
        "combined",
      ),
    ).toEqual([
      { ...burger, qty: "3.000" },
      { ...burger, note: " rare\n", qty: "2.000" },
    ]);
  });

  // Fails if a whole-number quantity is not split, or a non-whole one is.
  it("separate: splits a whole-number quantity into entries of one, never a non-whole quantity", () => {
    expect(
      arrangeTicketItems(
        [
          { ...burger, qty: "3.000" },
          { ...burger, name: "Hake", qty: "0.350" },
        ],
        "separate",
      ),
    ).toEqual([
      { ...burger, qty: "1.000" },
      { ...burger, qty: "1.000" },
      { ...burger, qty: "1.000" },
      { ...burger, name: "Hake", qty: "0.350" },
    ]);
  });

  // Fails if a `printedAsSold` entry whose quantity happens to be whole is merged or split like a
  // count.
  it("prints an entry printed as sold as it is, under combined and separate alike", () => {
    const hake = { qty: "350.000", unit: "g", name: "Hake", printedAsSold: true };
    expect(arrangeTicketItems([hake, burger, { ...hake }, burger], "combined")).toEqual([
      hake,
      { ...burger, qty: "2.000" },
      hake,
    ]);
    expect(arrangeTicketItems([hake, { ...burger, qty: "2.000" }], "separate")).toEqual([
      hake,
      { ...burger, qty: "1.000" },
      { ...burger, qty: "1.000" },
    ]);
  });

  it("separate: never splits a quantity of one-and-a-half, and leaves separate lines separate", () => {
    const items = [{ ...burger, qty: "1.500" }, burger, burger];
    expect(arrangeTicketItems(items, "separate")).toEqual(items);
  });
});

describe("advance HOLD tickets, FIRE slips and HOLD corrections", () => {
  const at = new Date(2026, 7, 17, 14, 30);
  const station = (items: KitchenTicketItem[]) =>
    ({
      locale: "en-GB",
      scope: "station",
      stationName: "Kitchen",
      tableLabel: "Table 4",
      orderNumber: "A-17",
      firedAt: at,
      items,
    }) as const;
  const slip = {
    locale: "en-GB",
    stationName: "Kitchen",
    tableLabel: "Table 4",
    orderNumber: "A-17",
    at: at.toISOString(),
  };

  // Fails if a HOLD or FIRE ticket loses its mark, or the mark moves off the first line.
  it.each(["HOLD", "FIRE"] as const)(
    "opens a %s ticket with its mark and prints the rest as the fire ticket would",
    (mark) => {
      const items = [
        { qty: 2, name: "Steak", group: 4 },
        { qty: 1, name: "Fish", group: 4 },
      ];
      const plain = printedLines(formatKitchenTicket(station(items), KITCHEN_80, TEST_TIME_ZONE));
      const marked = printedLines(
        formatKitchenTicket({ ...station(items), mark }, KITCHEN_80, TEST_TIME_ZONE),
      );
      expect(marked).toEqual([`*** ${mark} ***`, ...plain]);
      expect(plain[1]).toBe("GROUP 4");
    },
  );

  it("marks a ticket for several stations too", () => {
    const lines = printedLines(
      formatKitchenTicket(
        {
          locale: "en-GB",
          scope: "stations",
          mark: "HOLD",
          tableLabel: "Table 4",
          orderNumber: "A-17",
          firedAt: at,
          stations: [{ stationName: "Kitchen", items: [{ qty: 1, name: "Fish", group: 4 }] }],
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines).toEqual([
      "*** HOLD ***",
      "Table 4 · Order A-17".padEnd(37) + "14:30",
      "GROUP 4",
      "Kitchen",
      "Fish × 1",
      "",
    ]);
  });

  // Fails if a HOLD correction drops its word or its group, or reads like a plain ticket line.
  it.each([
    ["added", "ADD: Steak × 1"],
    ["removed", "CANCEL: Steak × 1"],
  ] as const)("prints a HOLD correction for work %s with its word and group", (direction, row) => {
    const lines = printedLines(
      formatCorrectionSlip(
        {
          ...slip,
          kind: "HOLD CHANGED",
          direction,
          item: { qty: 1, name: "Steak", group: 4, modifiers: ["Pepper"], note: "rare" },
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines).toEqual([
      "*** HOLD CHANGED ***",
      "Table 4 · Order A-17 · Kitchen".padEnd(37) + "14:30",
      "GROUP 4",
      row,
      "  + Pepper",
      "  * rare",
      "",
    ]);
  });

  it("cancels the Fire and keeps the dish on hold in the kitchen language", () => {
    const lines = printedLines(
      formatCorrectionSlip(
        { ...slip, locale: "es-ES", kind: "FIRE CANCELLED", item: { qty: 1, name: "Fish" } },
        KITCHEN_58,
        TEST_TIME_ZONE,
      ),
    );
    const words = kitchenTicketWords("es");
    expect(
      lines
        .slice(
          0,
          lines.findIndex((line) => line.startsWith("Table 4")),
        )
        .join(" "),
    ).toBe(`*** ${words.fireCancelled} · ${words.hold} ***`);
    expect(lines).toContain("Fish × 1");
  });

  it("prints a HOLD cancellation with its group and no word before the dish", () => {
    const lines = printedLines(
      formatCorrectionSlip(
        { ...slip, kind: "HOLD CANCELLED", item: { qty: 1, name: "Fish", group: 4 } },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines).toEqual([
      "*** HOLD LIFTED ***",
      "Table 4 · Order A-17 · Kitchen".padEnd(37) + "14:30",
      "GROUP 4",
      "Fish × 1",
      "",
    ]);
  });

  it("continues a line that starts with a word four characters in, its count beside the last word", () => {
    const lines = printedLines(
      formatCorrectionSlip(
        {
          ...slip,
          kind: "HOLD CHANGED",
          direction: "removed",
          item: { qty: 1, name: "Steak with a very long kitchen name indeed", group: 4 },
        },
        KITCHEN_58,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines.slice(4)).toEqual([
      "CANCEL: Steak with a very long",
      "    kitchen name indeed × 1",
      "",
    ]);
  });

  it.each([
    ["added", "ADD: Ham 200 g"],
    ["removed", "CANCEL: Ham 200 g"],
  ] as const)("says in a word that a weight was %s on a held dish", (direction, row) => {
    const lines = printedLines(
      formatCorrectionSlip(
        {
          ...slip,
          kind: "HOLD CHANGED",
          direction,
          item: { qty: "0.200", unit: "kg", hardwareUnit: "kg", name: "Ham" },
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines.slice(-2)).toEqual([row, ""]);
  });
});

describe("a slip for an extra taken off a dish the kitchen has (B11g)", () => {
  const at = new Date(2026, 7, 17, 14, 30);
  const slip = {
    stationName: "Kitchen",
    tableLabel: "Table 4",
    orderNumber: "A-17",
    at: at.toISOString(),
  };
  const burger: KitchenTicketItem = {
    qty: "1.000",
    name: "BURG",
    modifiers: ["Fries", "Salad × 2"],
    note: "well done",
  };

  // Fails if the slip loses the dish as it stands, the extra to take off, or the English words.
  it("prints CHANGED, the dish with the extras it keeps, then the extra to take off", () => {
    const lines = printedLines(
      formatCorrectionSlip(
        {
          ...slip,
          kind: "EXTRA CANCELLED",
          held: false,
          cancelledExtra: "Gherkins",
          locale: "en-GB",
          item: burger,
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines).toEqual([
      "*** CHANGED ***",
      "Table 4 · Order A-17 · Kitchen".padEnd(37) + "14:30",
      "BURG × 1",
      "  + Fries",
      "  + Salad × 2",
      "  * well done",
      "  CANCEL: Gherkins",
      "",
    ]);
  });

  it("prints HOLD CHANGED with the group for held work on a HOLD ticket", () => {
    const lines = printedLines(
      formatCorrectionSlip(
        {
          ...slip,
          kind: "EXTRA CANCELLED",
          held: true,
          cancelledExtra: "Gherkins",
          locale: "en-GB",
          item: { ...burger, note: undefined, group: 2 },
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines).toEqual([
      "*** HOLD CHANGED ***",
      "Table 4 · Order A-17 · Kitchen".padEnd(37) + "14:30",
      "GROUP 2",
      "BURG × 1",
      "  + Fries",
      "  + Salad × 2",
      "  CANCEL: Gherkins",
      "",
    ]);
  });

  it.each([
    [false, "*** CAMBIADO ***"],
    [true, `*** ${kitchenTicketWords("es").holdChanged} ***`],
  ])(
    "prints its words in Spanish for a server whose language is Spanish (held: %s)",
    (held, head) => {
      const lines = printedLines(
        formatCorrectionSlip(
          {
            ...slip,
            kind: "EXTRA CANCELLED",
            held,
            cancelledExtra: "Pickles",
            locale: "es-ES",
            item: { qty: "1.000", name: "BURG" },
          },
          KITCHEN_80,
          TEST_TIME_ZONE,
        ),
      );
      expect(lines[0]).toBe(head);
      expect(lines).toContain("  QUITAR: Pickles");
      expect(lines.join("\n")).not.toContain("CANCEL");
    },
  );

  it("prints its words in English for a server in any other language", () => {
    const lines = printedLines(
      formatCorrectionSlip(
        {
          ...slip,
          kind: "EXTRA CANCELLED",
          held: false,
          cancelledExtra: "Cornichons",
          locale: "fr-FR",
          item: { qty: "1.000", name: "BURG" },
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines[0]).toBe("*** CHANGED ***");
    expect(lines).toContain("  CANCEL: Cornichons");
  });

  it("wraps the extra to take off under its text on narrow paper", () => {
    const bytes = formatCorrectionSlip(
      {
        ...slip,
        kind: "EXTRA CANCELLED",
        held: false,
        cancelledExtra: "Jalapeños en vinagre con eneldo",
        locale: "es-ES",
        item: { qty: "1.000", name: "BURG" },
      },
      KITCHEN_58,
      TEST_TIME_ZONE,
    );
    const lines = printedLines(bytes);
    for (const line of lines) expect(line.length, line).toBeLessThanOrEqual(30);
    expect(lines.slice(-3)).toEqual(["  QUITAR: Jalapeños en vinagre", "          con eneldo", ""]);
  });
});

it.each([KITCHEN_58, KITCHEN_80])("wraps a complete kitchen pair on $paperWidth", (printer) => {
  const name = kitchenPresentationName({
    name: "Staff gin",
    kitchenName: "SEAGRAMS GIN SPECIAL RESERVE OF THE HOUSE",
    variantName: "Single",
    variantKitchenName: "SINGLE WITH ICE AND A SLICE OF LIME",
  });
  const lines = printedLines(
    formatKitchenTicket(
      {
        locale: "en-GB",
        scope: "station",
        stationName: "BAR",
        tableLabel: "Table 4",
        orderNumber: "17",
        firedAt: new Date(2026, 9, 7, 12, 0),
        items: [{ qty: 1, name }],
      },
      printer,
      TEST_TIME_ZONE,
    ),
  );
  for (const line of lines)
    expect(line.length, line).toBeLessThanOrEqual(columnsFor(printer.paperWidth));
  expect(lines.map((line) => line.trim()).join(" ")).toContain(
    "SEAGRAMS GIN SPECIAL RESERVE OF THE HOUSE (SINGLE WITH ICE AND A SLICE OF LIME)",
  );
});

describe("a kitchen ticket for a named party", () => {
  const unnamed: KitchenTicket = {
    locale: "en-GB",
    scope: "station",
    stationName: "Grill",
    tableLabel: "Table 4",
    orderNumber: "5",
    firedAt: new Date(2026, 9, 14, 13, 24),
    items: [{ qty: 1, name: "BURG" }],
  };

  it("prints the order line as Order N · name in English at 80 mm", () => {
    expect(
      printedLines(
        formatKitchenTicket(
          { ...unnamed, party: { name: "Ann", locale: "en-GB" } },
          KITCHEN_80,
          TEST_TIME_ZONE,
        ),
      ),
    ).toEqual(["Table 4 · Order 5 · Ann · Grill".padEnd(37) + "13:24", "BURG × 1", ""]);
  });

  it("prints the Spanish order word at 58 mm", () => {
    expect(
      printedLines(
        formatKitchenTicket(
          { ...unnamed, party: { name: "Ann", locale: "es-ES" } },
          KITCHEN_58,
          TEST_TIME_ZONE,
        ),
      ),
    ).toEqual(["Table 4 · Pedido 5 · Ann 13:24", "Grill", "BURG × 1", ""]);
  });

  it("keeps a long name whole at 58 mm, as a MOVED slip does", () => {
    const party = { name: "Birthday for the grandmother", locale: "es-ES" };
    const ticket = printedLines(
      formatKitchenTicket({ ...unnamed, orderNumber: "7", party }, KITCHEN_58, TEST_TIME_ZONE),
    );
    expect(ticket.slice(0, 3)).toEqual([
      "Table 4 · Pedido 7".padEnd(25) + "13:24",
      "Birthday for the grandmother",
      "Grill",
    ]);
    const slip = printedLines(
      formatMovedSlip(
        {
          stationName: "Grill",
          fromNumber: "7",
          partyName: party.name,
          fromText: "Table 4",
          toText: "Table 4",
          at: unnamed.firedAt.toISOString(),
          items: [],
          held: [],
          locale: party.locale,
        },
        KITCHEN_58,
        TEST_TIME_ZONE,
      ),
    );
    expect(slip.slice(2, 4)).toEqual(ticket.slice(1, 3));
  });

  it("prints the name on a ticket for several stations, under the reprint and HOLD marks", () => {
    expect(
      printedLines(
        formatKitchenTicket(
          {
            locale: "en-GB",
            scope: "stations",
            reprintedAt: new Date(2026, 7, 17, 13, 40),
            mark: "HOLD",
            tableLabel: "Table 4",
            orderNumber: "5",
            firedAt: unnamed.firedAt,
            stations: [
              { stationName: "Kitchen", items: [{ qty: 2, name: "Steak" }] },
              { stationName: "Grill", items: [{ qty: 1, name: "Chips" }] },
            ],
            party: { name: "Ann", locale: "en-GB" },
          },
          KITCHEN_80,
          TEST_TIME_ZONE,
        ),
      ),
    ).toEqual([
      "*** REPRINT 13:40 ***",
      "*** HOLD ***",
      "Table 4 · Order 5 · Ann".padEnd(37) + "13:24",
      "Kitchen",
      "Steak × 2",
      "Grill",
      "Chips × 1",
      "",
    ]);
  });

  it("prints the name on a station ticket under the FIRE mark", () => {
    expect(
      printedLines(
        formatKitchenTicket(
          { ...unnamed, mark: "FIRE", party: { name: "Ann", locale: "en-GB" } },
          KITCHEN_80,
          TEST_TIME_ZONE,
        ),
      ).slice(0, 2),
    ).toEqual(["*** FIRE ***", "Table 4 · Order 5 · Ann · Grill".padEnd(37) + "13:24"]);
  });

  it("prints the order word and number when the party has no name", () => {
    const bytes = formatKitchenTicket(unnamed, KITCHEN_80, TEST_TIME_ZONE);
    expect(printedLines(bytes)).toEqual([
      "Table 4 · Order 5 · Grill".padEnd(37) + "13:24",
      "BURG × 1",
      "",
    ]);
    expect(
      formatKitchenTicket({ ...unnamed, party: undefined }, KITCHEN_80, TEST_TIME_ZONE),
    ).toEqual(bytes);
  });
});

describe("a dish sent after its period", () => {
  const at = new Date(2026, 7, 17, 14, 30);
  const ticket = (items: KitchenTicketItem[], locale = "en-GB"): KitchenTicket => ({
    locale,
    scope: "station",
    stationName: "Kitchen",
    tableLabel: "Table 4",
    orderNumber: "A-17",
    firedAt: at,
    items,
  });
  const banner = (language: "en" | "es") =>
    `** ${KITCHEN_LATE_SEND_WORDS[language].mark.toLocaleUpperCase(language)} **`;

  it.each([
    ["80mm", KITCHEN_80],
    ["58mm", KITCHEN_58],
  ])(
    "prints the mark once above a run of marked dishes and not above an unmarked one on %s",
    (_width, layout) => {
      const lines = printedLines(
        formatKitchenTicket(
          ticket([
            { qty: 1, name: "Steak", afterPeriod: "Lunch" },
            { qty: 2, name: "Fish", afterPeriod: "Lunch" },
            { qty: 1, name: "Chips" },
          ]),
          layout,
          TEST_TIME_ZONE,
        ),
      );
      expect(banner("en")).toBe("** AFTER LAST ORDERS — AGREED **");
      expect(lines).toEqual([
        ...(layout.paperWidth === "58mm"
          ? ["Table 4 · Order A-17     14:30", "Kitchen"]
          : ["Table 4 · Order A-17 · Kitchen".padEnd(37) + "14:30"]),
        ...(layout.paperWidth === "58mm"
          ? ["** AFTER LAST ORDERS —", "AGREED **"]
          : ["** AFTER LAST ORDERS — AGREED **"]),
        "Steak × 1",
        "Fish × 2",
        "-".repeat(layout.paperWidth === "58mm" ? 30 : 42),
        "Chips × 1",
        "",
      ]);
    },
  );

  it("prints one mark above consecutive dishes of two periods with the same mark", () => {
    const lines = printedLines(
      formatKitchenTicket(
        ticket([
          { qty: 1, name: "Steak", afterPeriod: "Lunch" },
          { qty: 1, name: "Cava", afterPeriod: "Brunch" },
          { qty: 1, name: "Flan", afterPeriod: "Brunch", afterPeriodUnasked: true },
        ]),
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines).toEqual([
      "Table 4 · Order A-17 · Kitchen".padEnd(37) + "14:30",
      "** AFTER LAST ORDERS — AGREED **",
      "Steak × 1",
      "Cava × 1",
      "** AFTER LAST ORDERS **",
      "Flan × 1",
      "",
    ]);
  });

  it("prints the mark in the ticket's language", () => {
    const lines = printedLines(
      formatKitchenTicket(
        ticket([{ qty: 1, name: "Steak", afterPeriod: "Lunch" }], "es-ES"),
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines).toEqual([
      "Table 4 · Pedido A-17 · Kitchen".padEnd(37) + "14:30",
      banner("es"),
      "Steak × 1",
      "",
    ]);
  });

  it.each([
    ["en-GB", "** AFTER LAST ORDERS **"],
    ["es-ES", "** TRAS LOS ÚLTIMOS PEDIDOS **"],
  ])(
    "prints a dish sent without asking anyone under its own mark, without agreed, in %s",
    (locale, unasked) => {
      const lines = printedLines(
        formatKitchenTicket(
          ticket(
            [
              { qty: 1, name: "Steak", afterPeriod: "Lunch" },
              { qty: 1, name: "Fish", afterPeriod: "Lunch", afterPeriodUnasked: true },
              { qty: 1, name: "Chips", afterPeriod: "Lunch", afterPeriodUnasked: true },
            ],
            locale,
          ),
          KITCHEN_80,
          TEST_TIME_ZONE,
        ),
      );
      expect(lines).toEqual([
        `Table 4 · ${kitchenTicketWords(locale).order} A-17 · Kitchen`.padEnd(37) + "14:30",
        banner(locale === "es-ES" ? "es" : "en"),
        "Steak × 1",
        unasked,
        "Fish × 1",
        "Chips × 1",
        "",
      ]);
    },
  );

  it("does not merge an agreed dish with the same dish sent without asking when combined", () => {
    const agreed: KitchenTicketItem = { qty: "1.000", name: "Steak", afterPeriod: "Lunch" };
    const unasked: KitchenTicketItem = { ...agreed, afterPeriodUnasked: true };
    const lines = printedLines(
      formatKitchenTicket(
        ticket(arrangeTicketItems([agreed, unasked, agreed, unasked], "combined")),
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines.slice(1)).toEqual([
      "** AFTER LAST ORDERS — AGREED **",
      "Steak × 2",
      "** AFTER LAST ORDERS **",
      "Steak × 2",
      "",
    ]);
  });

  it("wraps the agreed mark on 58 mm paper", () => {
    const lines = printedLines(
      formatKitchenTicket(
        ticket([{ qty: 1, name: "Steak", afterPeriod: "Lunch" }]),
        KITCHEN_58,
        TEST_TIME_ZONE,
      ),
    );
    expect(columnsFor("58mm")).toBe(30);
    const markLines = lines.slice(2, -2);
    expect(markLines.length).toBeGreaterThan(1);
    for (const line of markLines) expect(line.length).toBeLessThanOrEqual(30);
    expect(markLines.join(" ")).toBe(banner("en"));
    expect(lines.at(-2)).toBe("Steak × 1");
  });

  it("keeps a marked and an unmarked identical dish apart when combined", () => {
    const omelette: KitchenTicketItem = { qty: "1.000", name: "Omelette" };
    expect(
      arrangeTicketItems(
        [
          omelette,
          { ...omelette, afterPeriod: "Lunch" },
          { ...omelette },
          { ...omelette, afterPeriod: "Lunch" },
        ],
        "combined",
      ),
    ).toEqual([
      { ...omelette, qty: "2.000" },
      { ...omelette, afterPeriod: "Lunch", qty: "2.000" },
    ]);
  });

  it("combines identical marked dishes of different periods under one mark", () => {
    const steak: KitchenTicketItem = { qty: "1.000", name: "Steak", afterPeriod: "Lunch" };
    const items = arrangeTicketItems(
      [
        steak,
        { ...steak, afterPeriod: "Brunch" },
        { ...steak, afterPeriodUnasked: true },
        { ...steak, afterPeriod: "Brunch", afterPeriodUnasked: true },
      ],
      "combined",
    );
    expect(items).toEqual([
      { ...steak, qty: "2.000" },
      { ...steak, afterPeriodUnasked: true, qty: "2.000" },
    ]);
    expect(
      printedLines(formatKitchenTicket(ticket(items), KITCHEN_80, TEST_TIME_ZONE)).slice(1),
    ).toEqual([
      "** AFTER LAST ORDERS — AGREED **",
      "Steak × 2",
      "** AFTER LAST ORDERS **",
      "Steak × 2",
      "",
    ]);
  });

  it("prints no mark on a MOVED slip, fired or held", () => {
    const lines = printedLines(
      formatMovedSlip(
        {
          stationName: "Grill",
          fromNumber: "28",
          fromText: "Table 91",
          toText: "Table 92",
          at: at.toISOString(),
          items: [{ qty: 1, name: "Steak", afterPeriod: "Lunch" }],
          held: [{ group: 2, items: [{ qty: 1, name: "Fish", group: 2, afterPeriod: "Lunch" }] }],
          locale: "en-GB",
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines).toEqual([
      "*** MOVED ***",
      "Order 28 · Grill".padEnd(37) + "14:30",
      "From: Table 91 · To: Table 92",
      "Steak × 1",
      "HOLD",
      "GROUP 2",
      "Fish × 1",
      "",
    ]);
  });

  it("prints the mark again after each group heading", () => {
    const lines = printedLines(
      formatKitchenTicket(
        ticket([
          { qty: 1, name: "Steak", group: 1, afterPeriod: "Lunch" },
          { qty: 1, name: "Fish", group: 2, afterPeriod: "Lunch" },
        ]),
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines).toEqual([
      "Table 4 · Order A-17 · Kitchen".padEnd(37) + "14:30",
      "GROUP 1",
      "** AFTER LAST ORDERS — AGREED **",
      "Steak × 1",
      "GROUP 2",
      "** AFTER LAST ORDERS — AGREED **",
      "Fish × 1",
      "",
    ]);
  });
});

describe("A773 fire paper: group headings name their dishes' courses", () => {
  const at = new Date(2026, 7, 17, 14, 30);
  const starters = { name: "Starters", order: 1 };
  const mains = { name: "Mains", order: 2 };
  const desserts = { name: "Desserts", order: 4 };
  const drinks = { name: "Drinks", order: 5 };
  const station = (items: KitchenTicketItem[], locale = "en-GB"): KitchenTicket => ({
    locale,
    scope: "station",
    stationName: "Grill",
    tableLabel: "Table 4",
    orderNumber: "A-17",
    firedAt: at,
    items,
  });
  const shared = (
    stations: { stationName: string; items: KitchenTicketItem[] }[],
  ): KitchenTicket => ({
    locale: "en-GB",
    scope: "stations",
    stations,
    tableLabel: "Table 4",
    orderNumber: "A-17",
    firedAt: at,
  });
  const lines = (ticket: KitchenTicket) =>
    printedLines(formatKitchenTicket(ticket, KITCHEN_80, TEST_TIME_ZONE));

  it("A773 fire paper: a group heading names its dishes' course", () => {
    const items = [
      { qty: 2, name: "Steak", group: 3, course: mains },
      { qty: 1, name: "Fish", group: 3, course: mains },
    ];
    expect(lines(station(items))).toEqual([
      "Table 4 · Order A-17 · Grill".padEnd(37) + "14:30",
      "GROUP 3 · MAINS",
      "Steak × 2",
      "Fish × 1",
      "",
    ]);
    expect(lines(station(items, "es-ES"))).toContain(`${kitchenTicketWords("es").group} 3 · MAINS`);
  });

  it("A773 fire paper: two courses list in course order, once each", () => {
    const heading = lines(
      station([
        { qty: 1, name: "Steak", group: 3, course: mains },
        { qty: 1, name: "Soup", group: 3, course: starters },
        { qty: 1, name: "Fish", group: 3, course: mains },
      ]),
    )[1];
    expect(heading).toBe("GROUP 3 · STARTERS, MAINS");
  });

  it("A773 fire paper: a dish with no course adds nothing", () => {
    expect(
      lines(
        station([
          { qty: 1, name: "Bread", group: 4 },
          { qty: 1, name: "Flan", group: 4, course: desserts },
        ]),
      )[1],
    ).toBe("GROUP 4 · DESSERTS");
    expect(
      lines(
        station([
          { qty: 1, name: "Bread", group: 4 },
          { qty: 1, name: "Flan", group: 4 },
        ]),
      )[1],
    ).toBe("GROUP 4");
  });

  it("A773 fire paper: the origin tables stay beside the number", () => {
    expect(
      lines(
        station([
          { qty: 1, name: "Steak", group: 1, groupLabel: "Terrace 4, Terrace 9", course: mains },
        ]),
      )[1],
    ).toBe("GROUP 1 · Terrace 4, Terrace 9 · MAINS");
  });

  it("A773 fire paper: a ticket spanning groups heads each with its own courses", () => {
    expect(
      lines(
        station([
          { qty: 1, name: "Soup", group: 3, course: starters },
          { qty: 1, name: "Steak", group: 4, course: mains },
        ]),
      ),
    ).toEqual([
      "Table 4 · Order A-17 · Grill".padEnd(37) + "14:30",
      "GROUP 3 · STARTERS",
      "Soup × 1",
      "GROUP 4 · MAINS",
      "Steak × 1",
      "",
    ]);
  });

  it("A773 fire paper: a shared-printer ticket names every course its one group has", () => {
    expect(
      lines(
        shared([
          { stationName: "Grill", items: [{ qty: 1, name: "Steak", group: 2, course: mains }] },
          { stationName: "Bar", items: [{ qty: 2, name: "Beer", group: 2, course: drinks }] },
        ]),
      ),
    ).toEqual([
      "Table 4 · Order A-17".padEnd(37) + "14:30",
      "GROUP 2 · MAINS, DRINKS",
      "Grill",
      "Steak × 1",
      "Bar",
      "Beer × 2",
      "",
    ]);
  });

  it("A773 fire paper: on a shared ticket spanning groups, each section's heading names its own dishes' courses", () => {
    expect(
      lines(
        shared([
          {
            stationName: "Grill",
            items: [
              { qty: 1, name: "Steak", group: 3, course: mains },
              { qty: 1, name: "Flan", group: 4, course: desserts },
            ],
          },
          { stationName: "Bar", items: [{ qty: 2, name: "Beer", group: 3, course: drinks }] },
        ]),
      ),
    ).toEqual([
      "Table 4 · Order A-17".padEnd(37) + "14:30",
      "Grill",
      "GROUP 3 · MAINS",
      "Steak × 1",
      "GROUP 4 · DESSERTS",
      "Flan × 1",
      "Bar",
      "GROUP 3 · DRINKS",
      "Beer × 2",
      "",
    ]);
  });

  it("A773 fire paper: two dishes alike but for their course do not merge", () => {
    const arranged = arrangeTicketItems(
      [
        { qty: 1, name: "Steak", group: 3, course: starters },
        { qty: 1, name: "Steak", group: 3, course: mains },
      ],
      "combined",
    );
    expect(arranged).toHaveLength(2);
    expect(lines(station(arranged)).slice(1)).toEqual([
      "GROUP 3 · STARTERS, MAINS",
      "Steak × 1",
      "Steak × 1",
      "",
    ]);
  });

  it("A773 fire paper: correction, kitchen-note and MOVED slips name the course", () => {
    const correction = printedLines(
      formatCorrectionSlip(
        {
          kind: "VOID",
          locale: "en-GB",
          stationName: "Grill",
          tableLabel: "Table 4",
          orderNumber: "A-17",
          at: at.toISOString(),
          item: { qty: 1, name: "Steak", group: 2, course: mains },
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(correction).toContain("GROUP 2 · MAINS");

    const note = printedLines(
      formatKitchenNoteChangeSlip(
        {
          locale: "en-GB",
          stations: [
            { stationName: "Grill", items: [{ qty: 1, name: "Steak", group: 2, course: mains }] },
          ],
          tableLabel: "Table 4",
          orderNumber: "A-17",
          at: at.toISOString(),
          orderNoteChange: { before: "Old", after: "New" },
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(note).toContain("GROUP 2 · MAINS");

    const moved = printedLines(
      formatMovedSlip(
        {
          stationName: "Grill",
          fromNumber: "28",
          fromText: "Table 91",
          toText: "Table 92",
          at: at.toISOString(),
          items: [
            { qty: "1.000", name: "SOUP", group: 1, course: starters },
            { qty: "1.000", name: "STEAK", group: 2, course: mains },
          ],
          held: [{ group: 3, items: [{ qty: "1.000", name: "FLAN", group: 3, course: desserts }] }],
          locale: "en-GB",
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(moved[1]).toMatch(/ 14:30$/);
    expect(moved.slice(3)).toEqual([
      "GROUP 1 · STARTERS",
      "SOUP × 1",
      "GROUP 2 · MAINS",
      "STEAK × 1",
      "HOLD",
      "GROUP 3 · DESSERTS",
      "FLAN × 1",
      "",
    ]);
  });

  it("A773 fire paper: every group run, the last included, names all its dishes' courses", () => {
    const cheese = { name: "Cheese", order: 3 };
    expect(
      lines(
        station([
          { qty: 1, name: "Soup", group: 3, course: starters },
          { qty: 1, name: "Steak", group: 3, course: mains },
          { qty: 1, name: "Flan", group: 4, course: desserts },
          { qty: 1, name: "Manchego", group: 4, course: cheese },
        ]),
      ).filter((line) => line.startsWith("GROUP")),
    ).toEqual(["GROUP 3 · STARTERS, MAINS", "GROUP 4 · CHEESE, DESSERTS"]);
  });

  it("A773 fire paper: courses of equal order list by name", () => {
    expect(
      lines(
        station([
          { qty: 1, name: "Steak", group: 3, course: { name: "Mains", order: 0 } },
          { qty: 1, name: "Soup", group: 3, course: { name: "Starters", order: 0 } },
          { qty: 1, name: "Beer", group: 3, course: { name: "Drinks", order: 0 } },
        ]),
      )[1],
    ).toBe("GROUP 3 · DRINKS, MAINS, STARTERS");
  });

  it("A773 fire paper: a kitchen-note slip's one heading names every station's courses", () => {
    const note = printedLines(
      formatKitchenNoteChangeSlip(
        {
          locale: "en-GB",
          stations: [
            { stationName: "Grill", items: [{ qty: 1, name: "Steak", group: 2, course: mains }] },
            { stationName: "Bar", items: [{ qty: 2, name: "Beer", group: 2, course: drinks }] },
          ],
          tableLabel: "Table 4",
          orderNumber: "A-17",
          at: at.toISOString(),
          orderNoteChange: { before: "Old", after: "New" },
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(note.filter((line) => line.startsWith("GROUP"))).toEqual(["GROUP 2 · MAINS, DRINKS"]);
  });
});

describe("A773 fire paper: Goes with the stations holding dishes for the pass", () => {
  const at = new Date(2026, 7, 17, 14, 30);
  const desserts = { name: "Desserts", order: 4 };
  const ticket = (
    items: KitchenTicketItem[],
    locale = "en-GB",
    mark?: "HOLD" | "FIRE",
  ): KitchenTicket => ({
    locale,
    ...(mark === undefined ? {} : { mark }),
    scope: "station",
    stationName: "Bar",
    tableLabel: "Table 4",
    orderNumber: "A-17",
    firedAt: at,
    items,
  });
  const lines = (t: KitchenTicket) =>
    printedLines(formatKitchenTicket(t, KITCHEN_80, TEST_TIME_ZONE));

  it("A773 fire paper: the cue prints once under its group's heading", () => {
    const flagged: KitchenTicketItem[] = [
      { qty: 2, name: "Moscatel", group: 4, course: desserts, goesWith: ["Grill", "Pastry"] },
      { qty: 1, name: "Cava", group: 4, course: desserts, goesWith: ["Grill", "Pastry"] },
    ];
    expect(lines(ticket(flagged))).toEqual([
      "Table 4 · Order A-17 · Bar".padEnd(37) + "14:30",
      "GROUP 4 · DESSERTS",
      "Goes with Grill and Pastry",
      "Moscatel × 2",
      "Cava × 1",
      "",
    ]);
    expect(lines(ticket(flagged, "es-ES")).slice(1, 3)).toEqual([
      `${kitchenTicketWords("es").group} 4 · DESSERTS`,
      "Sale con Grill y Pastry",
    ]);

    const spanning = lines(
      ticket([
        { qty: 1, name: "Lager", group: 3 },
        { qty: 2, name: "Moscatel", group: 4, course: desserts, goesWith: ["Grill"] },
      ]),
    );
    expect(spanning.slice(1)).toEqual([
      "GROUP 3",
      "Lager × 1",
      "GROUP 4 · DESSERTS",
      "Goes with Grill",
      "Moscatel × 2",
      "",
    ]);

    const cues = (printed: string[]) => printed.filter((text) => text.startsWith("Goes with"));
    expect(cues(lines(ticket([{ qty: 2, name: "Moscatel", group: 4, course: desserts }])))).toEqual(
      [],
    );
    expect(lines(ticket(flagged, "en-GB", "HOLD"))).toContain("Goes with Grill and Pastry");

    const slip = printedLines(
      formatCorrectionSlip(
        {
          kind: "VOID",
          locale: "en-GB",
          stationName: "Bar",
          tableLabel: "Table 4",
          orderNumber: "A-17",
          at: at.toISOString(),
          item: flagged[0]!,
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(slip).toContain("GROUP 4 · DESSERTS");
    expect(cues(slip)).toEqual([]);
  });

  it("A773 fire paper: a heading over flagged and unflagged dishes prints the cue once and keeps them apart", () => {
    const arranged = arrangeTicketItems(
      [
        { qty: 1, name: "Moscatel", group: 4, course: desserts, goesWith: ["Grill"] },
        { qty: 1, name: "Moscatel", group: 4, course: desserts },
      ],
      "combined",
    );
    expect(arranged).toHaveLength(2);
    expect(
      arrangeTicketItems(
        [
          { qty: 1, name: "Moscatel", group: 4, course: desserts, goesWith: ["Grill"] },
          { qty: 1, name: "Moscatel", group: 4, course: desserts, goesWith: ["Grill", "Pastry"] },
        ],
        "combined",
      ),
    ).toHaveLength(2);
    expect(lines(ticket(arranged)).slice(1)).toEqual([
      "GROUP 4 · DESSERTS",
      "Goes with Grill",
      "Moscatel × 1",
      "Moscatel × 1",
      "",
    ]);
  });

  it("A773 fire paper: a station's name prints as written, whatever it holds", () => {
    const printed = lines(
      ticket([{ qty: 1, name: "Cava", group: 4, course: desserts, goesWith: ["Bar $& $$"] }]),
    );
    expect(printed.filter((text) => text.startsWith("Goes with"))).toEqual(["Goes with Bar $& $$"]);
  });

  const onPaper = (t: KitchenTicket, paper: EscSetting) =>
    printedLines(formatKitchenTicket(t, paper, TEST_TIME_ZONE));
  const moscatel: KitchenTicketItem = {
    qty: 2,
    name: "Moscatel",
    group: 4,
    course: desserts,
    goesWith: ["Grill"],
  };
  const grillAndBar = (bar: KitchenTicketItem[], locale: string): KitchenTicket => ({
    locale,
    scope: "stations",
    tableLabel: "Table 4",
    orderNumber: "A-17",
    firedAt: at,
    stations: [
      { stationName: "Grill", items: [{ qty: 1, name: "Burger", group: 4, course: desserts }] },
      { stationName: "Bar", items: bar },
    ],
  });

  it("A773 fire paper: one station prints its cue under the group heading; a shared printer prints it only in the section whose dishes go with another", () => {
    const cue = (locale: string) =>
      kitchenTicketWords(locale).goesWith.replace("{stations}", () => "Grill");
    for (const paper of [KITCHEN_80, KITCHEN_58])
      for (const locale of ["en", "es"]) {
        const heading = `${kitchenTicketWords(locale).group} 4 · DESSERTS`;
        expect(
          onPaper(ticket([moscatel], locale), paper).slice(paper === KITCHEN_58 ? 2 : 1),
        ).toEqual([heading, cue(locale), "Moscatel × 2", ""]);
        expect(onPaper(grillAndBar([moscatel], locale), paper)).toEqual([
          `Table 4 · ${kitchenTicketWords(locale).order} A-17`.padEnd(
            columnsFor(paper.paperWidth) - 5,
          ) + "14:30",
          heading,
          "Grill",
          "Burger × 1",
          "Bar",
          cue(locale),
          "Moscatel × 2",
          "",
        ]);
      }
  });

  it("A773 fire paper: a wrapped cue takes words down so no later line holds only one station's name or part of it, unless they cannot fit", () => {
    const cueLines = (stations: string[], locale: string, paper: EscSetting) => {
      const printed = onPaper(ticket([{ ...moscatel, goesWith: stations }], locale), paper);
      return printed.slice(paper === KITCHEN_58 ? 3 : 2, printed.indexOf("Moscatel × 2"));
    };
    const five = ["Grill", "Fryer", "Pastry", "Wok", "Griddle"];
    expect(cueLines(five, "en", KITCHEN_80)).toEqual([
      "Goes with Grill, Fryer, Pastry, Wok,",
      "and Griddle",
    ]);
    expect(cueLines(five, "es", KITCHEN_80)).toEqual([
      "Sale con Grill, Fryer, Pastry, Wok",
      "y Griddle",
    ]);
    expect(cueLines(["Grill", "Fryer", "Pastry", "Cold Kitchen"], "en", KITCHEN_80)).toEqual([
      "Goes with Grill, Fryer, Pastry,",
      "and Cold Kitchen",
    ]);
    expect(cueLines(["Grill", "Fryer", "Griddle"], "en", KITCHEN_58)).toEqual([
      "Goes with Grill, Fryer,",
      "and Griddle",
    ]);
    expect(cueLines(["Grill", "Fryer", "Griddle"], "es", KITCHEN_58)).toEqual([
      "Sale con Grill, Fryer",
      "y Griddle",
    ]);
    expect(cueLines(["Grill", "Fryer", "Pastry", "Wok", "Griddle,"], "en", KITCHEN_80)).toEqual([
      "Goes with Grill, Fryer, Pastry, Wok,",
      "and Griddle,",
    ]);
    expect(
      cueLines(["Grill", "Fryer", "Kitchen Pass Corner", "Rotisserie", "Bar"], "en", KITCHEN_58),
    ).toEqual(["Goes with Grill,", "Fryer, Kitchen Pass Corner,", "Rotisserie, and Bar"]);
    expect(
      onPaper(
        grillAndBar([{ ...moscatel, goesWith: ["Grill", "Fryer", "Griddle"] }], "en"),
        KITCHEN_58,
      ),
    ).toEqual([
      "Table 4 · Order A-17".padEnd(25) + "14:30",
      "GROUP 4 · DESSERTS",
      "Grill",
      "Burger × 1",
      "Bar",
      "Goes with Grill, Fryer,",
      "and Griddle",
      "Moscatel × 2",
      "",
    ]);
    expect(cueLines(["Wood Fired Oven Corner Station"], "en", KITCHEN_58)).toEqual([
      "Goes with Wood Fired Oven",
      "Corner Station",
    ]);
  });
});

describe("a takeaway order's kitchen paper", () => {
  const firedAt = new Date(2026, 7, 17, 14, 30);
  const base: KitchenTicket = {
    locale: "en-GB",
    scope: "station",
    stationName: "Grill",
    tableLabel: "",
    orderNumber: "A-17",
    firedAt,
    items: [{ qty: 1, name: "Steak" }],
  };
  const tickets: [string, Partial<KitchenTicket>][] = [
    ["the first ticket", {}],
    ["a FIRE ticket", { mark: "FIRE" }],
    ["a HOLD ticket", { mark: "HOLD" }],
    ["a reprint", { reprintedAt: new Date(2026, 7, 17, 15, 20) }],
  ];

  // Fails if any kind of ticket loses the takeaway line, or an eat-in ticket gains it.
  it.each(tickets)("prints TAKE AWAY on %s, and nothing on an eat-in one", (_, extra) => {
    const eatIn = printedLines(
      formatKitchenTicket({ ...base, ...extra } as KitchenTicket, KITCHEN_80, TEST_TIME_ZONE),
    );
    const takeaway = printedLines(
      formatKitchenTicket(
        { ...base, ...extra, takeAway: true } as KitchenTicket,
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(eatIn).not.toContain("*** TAKE AWAY ***");
    const at = eatIn.findIndex((line) => line.startsWith("Order A-17"));
    expect(takeaway).toEqual([...eatIn.slice(0, at), "*** TAKE AWAY ***", ...eatIn.slice(at)]);
  });

  it("prints the ticket language's words", () => {
    const lines = printedLines(
      formatKitchenTicket({ ...base, locale: "es-ES", takeAway: true }, KITCHEN_80, TEST_TIME_ZONE),
    );
    expect(lines[0]).toBe("*** PARA LLEVAR ***");
  });

  it("prints TAKE AWAY on a ticket for several stations", () => {
    const lines = printedLines(
      formatKitchenTicket(
        {
          locale: "en-GB",
          scope: "stations",
          tableLabel: "",
          orderNumber: "A-17",
          firedAt,
          stations: [{ stationName: "Grill", items: [{ qty: 1, name: "Steak" }] }],
          takeAway: true,
        },
        KITCHEN_80,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines[0]).toBe("*** TAKE AWAY ***");
  });

  const allergyBlock = {
    who: "Ann",
    allergens: {},
    note: null,
    clashes: {},
    labels: { en: { avoids: ["Gluten"], clashes: [] }, es: { avoids: ["Gluten"], clashes: [] } },
  };
  const slips: [string, Record<string, unknown>][] = [
    ["VOID", { kind: "VOID" }],
    ["RECALLED", { kind: "RECALLED" }],
    ["HOLD CHANGED", { kind: "HOLD CHANGED", direction: "added" }],
    ["HOLD CANCELLED", { kind: "HOLD CANCELLED" }],
    ["FIRE CANCELLED", { kind: "FIRE CANCELLED" }],
    ["TO STATION", { kind: "TO STATION", toStation: "Bar" }],
    ["EXTRA CANCELLED", { kind: "EXTRA CANCELLED", held: false, cancelledExtra: "Cheese" }],
    ["ALLERGY CHANGED", { kind: "ALLERGY CHANGED", allergyBlock }],
    ["ALLERGY REMOVED", { kind: "ALLERGY REMOVED", allergyBlock: null }],
  ];

  // Fails if a MOVED slip of a takeaway order loses the takeaway line, or an eat-in one gains it.
  it("prints TAKE AWAY under a MOVED slip's heading, and nothing on an eat-in one", () => {
    const moved: MovedSlip = {
      stationName: "Grill",
      fromNumber: "28",
      fromText: "(counter)",
      toText: "T5",
      at: firedAt.toISOString(),
      items: [{ qty: 1, name: "BURG" }],
      held: [],
      locale: "en-GB",
    };
    const eatIn = printedLines(formatMovedSlip(moved, KITCHEN_80, TEST_TIME_ZONE));
    const takeaway = printedLines(
      formatMovedSlip({ ...moved, takeAway: true }, KITCHEN_80, TEST_TIME_ZONE),
    );
    expect(eatIn[0]).toBe("*** MOVED ***");
    expect(eatIn).not.toContain("*** TAKE AWAY ***");
    expect(takeaway).toEqual([eatIn[0], "*** TAKE AWAY ***", ...eatIn.slice(1)]);
  });

  // Fails if a note-change slip of a takeaway order loses the takeaway line, or an eat-in one
  // gains it.
  it("prints TAKE AWAY under a note-change slip's heading, and nothing on an eat-in one", () => {
    const slip = {
      locale: "es-ES",
      stations: [{ stationName: "Grill", items: [{ qty: 1, name: "Steak" }] }],
      tableLabel: null,
      orderNumber: "A-17",
      at: firedAt.toISOString(),
      orderNoteChange: { before: "Old", after: "New" },
    };
    const eatIn = printedLines(formatKitchenNoteChangeSlip(slip, KITCHEN_80, TEST_TIME_ZONE));
    const takeaway = printedLines(
      formatKitchenNoteChangeSlip({ ...slip, takeAway: true }, KITCHEN_80, TEST_TIME_ZONE),
    );
    expect(eatIn).not.toContain("*** PARA LLEVAR ***");
    expect(takeaway).toEqual([eatIn[0], "*** PARA LLEVAR ***", ...eatIn.slice(1)]);
  });

  // Fails if any correction slip kind loses the takeaway line, or an eat-in slip gains it.
  it.each(slips)("prints TAKE AWAY on a %s slip, and nothing on an eat-in one", (_, kind) => {
    const slip = {
      ...kind,
      locale: "en-GB",
      stationName: "Grill",
      tableLabel: null,
      orderNumber: "A-17",
      at: firedAt.toISOString(),
      item: { qty: 1, name: "Steak" },
    } as Parameters<typeof formatCorrectionSlip>[0];
    const eatIn = printedLines(formatCorrectionSlip(slip, KITCHEN_80, TEST_TIME_ZONE));
    const takeaway = printedLines(
      formatCorrectionSlip({ ...slip, takeAway: true }, KITCHEN_80, TEST_TIME_ZONE),
    );
    expect(eatIn).not.toContain("*** TAKE AWAY ***");
    expect(takeaway).toEqual([eatIn[0], "*** TAKE AWAY ***", ...eatIn.slice(1)]);
  });
});
