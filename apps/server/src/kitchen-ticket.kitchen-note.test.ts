import { kitchenTicketWords } from "./i18n/kitchen-ticket.js";
import { describe, expect, it } from "vitest";
import type { EscSetting } from "@waitron/printing";
import {
  formatCorrectionSlip,
  formatKitchenNoteChangeSlip,
  formatKitchenTicket,
  formatMovedSlip,
} from "./kitchen-ticket.js";
import type { KitchenTicketStation } from "./kitchen-ticket.js";
import { printedLines } from "./testing/decode-ticket.js";

const spanish = kitchenTicketWords("es");

const TEST_TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

describe.each([
  { paperWidth: "58mm", resolution: "203dpi" },
  { paperWidth: "80mm", resolution: "203dpi" },
] satisfies EscSetting[])("whole-order kitchen instructions on $paperWidth paper", (layout) => {
  const item = { qty: 1, name: "Burger", note: "No onions" };
  const head = {
    locale: "en-GB",
    tableLabel: "Table 2",
    orderNumber: "17",
    firedAt: new Date("2026-10-16T10:00:00Z"),
  };

  it.each([
    { locale: "en-GB", heading: "For the station: Train 14:30" },
    { locale: "es-ES", heading: `${spanish.forKitchen}Train 14:30` },
  ])(
    "prints the $locale heading above dishes on station, combined, HOLD, FIRE and reprint tickets",
    ({ locale, heading }) => {
      for (const flags of [
        {},
        { mark: "HOLD" as const },
        { mark: "FIRE" as const },
        { reprintedAt: new Date(2026, 7, 17, 15, 20) },
      ]) {
        for (const body of [
          { locale: "en-GB", scope: "station" as const, stationName: "Grill", items: [item] },
          {
            locale: "en-GB",
            scope: "stations" as const,
            stations: [
              { stationName: "Grill", items: [item] },
              { stationName: "Bar", items: [{ qty: 1, name: "Coffee" }] },
            ],
          },
        ]) {
          const lines = printedLines(
            formatKitchenTicket(
              { ...head, ...body, ...flags, kitchenNote: { text: "Train 14:30", locale } },
              layout,
              TEST_TIME_ZONE,
            ),
          );
          expect(lines).toContain(heading);
          expect(lines.indexOf(heading)).toBeLessThan(lines.indexOf("Burger × 1"));
          expect(lines).toContain("  * No onions");
        }
      }
    },
  );

  it("removes control commands from the whole-order heading without losing its text", () => {
    const lines = printedLines(
      formatKitchenTicket(
        {
          ...head,
          scope: "station",
          stationName: "Grill",
          items: [item],
          kitchenNote: { text: "  Train\u001b\u001d\r\n\u008514:30  ", locale: "en-GB" },
        },
        layout,
        TEST_TIME_ZONE,
      ),
    );
    expect(lines).toContain("For the station: Train 14:30");
    expect(lines).toContain("Burger × 1");
  });

  it("prints the effective heading on MOVED and ordinary correction slips", () => {
    const kitchenNote = { text: "Train 14:30", locale: "en-GB" };
    const moved = printedLines(
      formatMovedSlip(
        {
          stationName: "Grill",
          fromNumber: "17",
          fromText: "Table 1",
          toText: "Table 2",
          at: head.firedAt.toISOString(),
          items: [item],
          held: [],
          locale: "en-GB",
          kitchenNote,
        },
        layout,
        TEST_TIME_ZONE,
      ),
    );
    const corrected = printedLines(
      formatCorrectionSlip(
        {
          locale: "en-GB",
          kind: "VOID",
          stationName: "Grill",
          tableLabel: "Table 2",
          orderNumber: "17",
          at: head.firedAt.toISOString(),
          item,
          kitchenNote,
        },
        layout,
        TEST_TIME_ZONE,
      ),
    );
    for (const lines of [moved, corrected]) {
      expect(lines).toContain("For the station: Train 14:30");
      expect(lines.indexOf("For the station: Train 14:30")).toBeLessThan(
        lines.indexOf("Burger × 1"),
      );
    }
  });

  it.each([
    {
      locale: "en-GB",
      changed: "STATION NOTE CHANGED",
      removedHeading: "STATION NOTE REMOVED",
      current: "For the station: New time",
      before: "Was: Old time",
      removed: "Note for the station removed",
    },
    {
      locale: "es-ES",
      changed: spanish.noteChanged,
      removedHeading: spanish.noteRemoved,
      current: `${spanish.forKitchen}New time`,
      before: "Antes: Old time",
      removed: spanish.noteRemovedBody,
    },
  ])(
    "prints a $locale note edit or removal separately from the dish note",
    ({ locale, changed, removedHeading, current, before, removed }) => {
      for (const after of ["New time", null]) {
        const lines = printedLines(
          formatKitchenNoteChangeSlip(
            {
              locale,
              stations: [{ stationName: "Grill", items: [item] }],
              tableLabel: "Table 2",
              orderNumber: "17",
              at: head.firedAt.toISOString(),
              orderNoteChange: { before: "Old time", after },
            },
            layout,
            TEST_TIME_ZONE,
          ),
        );
        expect(lines.slice(0, 2).join(" ")).toContain(after === null ? removedHeading : changed);
        expect(lines.join(" ")).toContain(after === null ? removed : current);
        expect(lines).toContain(before);
        expect(lines).toContain("  * No onions");
      }
    },
  );

  describe("A807 the slip for a kitchen-note change", () => {
    const sentAt = new Date(2026, 9, 16, 10, 0).toISOString();
    const slip = (
      stations: KitchenTicketStation[],
      locale = "en-GB",
      after: string | null = "New time",
    ) =>
      printedLines(
        formatKitchenNoteChangeSlip(
          {
            locale,
            stations,
            tableLabel: "Table 2",
            orderNumber: "17",
            at: sentAt,
            orderNoteChange: { before: "Old time", after },
          },
          layout,
          TEST_TIME_ZONE,
        ),
      );
    const narrow = layout.paperWidth === "58mm";
    const singleDish = [
      {
        locale: "en-GB",
        after: "New time",
        head: ["*** STATION NOTE CHANGED ***"],
        body: ["For the station: New time", "Was: Old time"],
      },
      {
        locale: "en-GB",
        after: null,
        head: ["*** STATION NOTE REMOVED ***"],
        body: ["Note for the station removed", "Was: Old time"],
      },
      {
        locale: "es-ES",
        after: "New time",
        head: narrow
          ? [
              `*** ${spanish.noteChanged.slice(0, spanish.noteChanged.lastIndexOf(" "))}`,
              `${spanish.noteChanged.split(" ").at(-1)} ***`,
            ]
          : [`*** ${spanish.noteChanged} ***`],
        body: [`${spanish.forKitchen}New time`, "Antes: Old time"],
      },
      {
        locale: "es-ES",
        after: null,
        head: narrow
          ? [
              `*** ${spanish.noteRemoved.slice(0, spanish.noteRemoved.lastIndexOf(" "))}`,
              `${spanish.noteRemoved.split(" ").at(-1)} ***`,
            ]
          : [`*** ${spanish.noteRemoved} ***`],
        body: narrow
          ? [
              spanish.noteRemovedBody.slice(0, spanish.noteRemovedBody.lastIndexOf(" ")),
              spanish.noteRemovedBody.split(" ").at(-1)!,
              "Antes: Old time",
            ]
          : [spanish.noteRemovedBody, "Antes: Old time"],
      },
    ];

    it.each(singleDish)(
      "prints one station's single dish in the same lines as the single-dish slip ($locale, after $after)",
      ({ locale, after, head, body }) => {
        const { order } = kitchenTicketWords(locale);
        const top = [
          ...head,
          ...(narrow
            ? [`Table 2 · ${order} 17`.padEnd(25) + "10:00", "Grill"]
            : [`Table 2 · ${order} 17 · Grill`.padEnd(37) + "10:00"]),
          ...body,
        ];
        expect(
          slip(
            [{ stationName: "Grill", items: [{ qty: 2, name: "Burger", note: "No onions" }] }],
            locale,
            after,
          ),
        ).toEqual([...top, "Burger × 2", "  * No onions", ""]);
        expect(
          slip(
            [
              {
                stationName: "Grill",
                items: [{ qty: 2, name: "Burger", note: "No onions", group: 3 }],
              },
            ],
            locale,
            after,
          ),
        ).toEqual([
          ...top,
          `${kitchenTicketWords(locale).group} 3`,
          "Burger × 2",
          "  * No onions",
          "",
        ]);
      },
    );

    it("lists two stations' dishes under each station's name", () => {
      const lines = slip([
        { stationName: "Grill", items: [{ qty: 2, name: "Burger", note: "No onions" }] },
        { stationName: "Pastry", items: [{ qty: 1, name: "Flan" }] },
      ]);
      expect(lines[1]).toBe("Table 2 · Order 17".padEnd(narrow ? 25 : 37) + "10:00");
      expect(lines.slice(lines.indexOf("Was: Old time"))).toEqual([
        "Was: Old time",
        "Grill",
        "Burger × 2",
        "  * No onions",
        "Pastry",
        "Flan × 1",
        "",
      ]);
    });

    it("names a shared group once, and heads a second group", () => {
      const shared = slip([
        {
          stationName: "Grill",
          items: [
            { qty: 1, name: "Burger", group: 1 },
            { qty: 1, name: "Flan", group: 1 },
          ],
        },
      ]);
      expect(shared.slice(shared.indexOf("Was: Old time"))).toEqual([
        "Was: Old time",
        "GROUP 1",
        "Burger × 1",
        "Flan × 1",
        "",
      ]);
      const two = slip([
        {
          stationName: "Grill",
          items: [
            { qty: 1, name: "Burger", group: 1 },
            { qty: 1, name: "Flan", group: 2 },
          ],
        },
      ]);
      expect(two.slice(two.indexOf("Was: Old time"))).toEqual([
        "Was: Old time",
        "GROUP 1",
        "Burger × 1",
        "GROUP 2",
        "Flan × 1",
        "",
      ]);
    });
  });
});
