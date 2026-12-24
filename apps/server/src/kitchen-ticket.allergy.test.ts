import { describe, expect, it } from "vitest";
import type { KitchenAllergyBlock } from "@waitron/module";
import { columnsFor, type EscSetting } from "@waitron/printing";
import { guestMenuWords, onlineLabel } from "@waitron/shared";
import {
  arrangeTicketItems,
  formatCorrectionSlip,
  formatKitchenTicket,
  formatMovedSlip,
  joinKitchenTickets,
} from "./kitchen-ticket.js";
import {
  ALLERGEN_NAMES,
  ALLERGEN_KIND_NAMES,
  extraWithAllergens,
  KITCHEN_ALLERGY_WORDS,
} from "./i18n/kitchen-allergy.js";
import { printedCommands, printedLines } from "./testing/decode-ticket.js";

const TEST_TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

const allergy: KitchenAllergyBlock = {
  sentAnyway: true,
  who: "Window guest",
  allergens: { gluten: { kinds: ["wheat"] }, milk: {} },
  note: "Separate pan",
  clashes: { milk: {} },
  labels: {
    en: { avoids: ["Cereals containing gluten (Wheat)", "Milk"], clashes: ["Milk"] },
    es: {
      avoids: [
        `${ALLERGEN_NAMES.gluten.es} (${ALLERGEN_KIND_NAMES.wheat!.es})`,
        ALLERGEN_NAMES.milk.es,
      ],
      clashes: [ALLERGEN_NAMES.milk.es],
    },
  },
};
const item = {
  qty: 1,
  name: "Grilled dish",
  modifiers: ["Extra sauce"],
  crossRefs: ["with SIDE from Fryer"],
  note: "Dish note",
  allergy,
};
const header = {
  stationName: "Grill",
  tableLabel: "Table 4",
  orderNumber: "17",
  firedAt: new Date("2026-10-20T10:00:00Z"),
};
const layouts = [
  { paperWidth: "58mm", resolution: "180dpi", dots: 360 },
  { paperWidth: "58mm", resolution: "203dpi", dots: 384 },
  { paperWidth: "80mm", resolution: "180dpi", dots: 512 },
  { paperWidth: "80mm", resolution: "203dpi", dots: 576 },
] satisfies (EscSetting & { dots: number })[];

it("names a phone guest in the ticket language", () => {
  const order = ticket("es-ES");
  order.items = [{ ...item, allergy: { ...allergy, who: "Online 3" } }];
  const text = words(printedLines(formatKitchenTicket(order, layouts[0]!, TEST_TIME_ZONE)));
  expect(text).toContain(onlineLabel.es + " 3");
});

function ticket(locale = "en-GB") {
  return { ...header, scope: "station" as const, locale, items: [item] };
}
function words(lines: string[]) {
  return lines
    .map((line) => line.trim())
    .join(" ")
    .replace(/ +/g, " ");
}
function expectArea(bytes: Uint8Array, width: number) {
  const commands = printedCommands(bytes);
  expect(commands.slice(0, 3).map((c) => [...c.bytes])).toEqual([
    [0x1b, 0x40],
    [0x1d, 0x4c, 0, 0],
    [0x1d, 0x57, width & 255, width >> 8],
  ]);
  expect(commands.filter((c) => c.name === "GS v 0").map((c) => c.widthDots)).not.toHaveLength(0);
  for (const command of commands.filter((c) => c.name === "GS v 0"))
    expect(command.widthDots).toBe(width);
  expect(commands.map((c) => c.name)).toEqual([
    "ESC @",
    "GS L",
    "GS W",
    ...commands.filter((c) => c.name === "GS v 0").map(() => "GS v 0"),
    "ESC d",
    "GS V",
  ]);
}

it("separates table and Counter warnings even when the same guests clash", () => {
  const guests = [
    { who: "May", clashes: { milk: {} }, labels: { en: ["Milk"], es: [ALLERGEN_NAMES.milk.es] } },
  ];
  const items = [true, false].map((forTable) => ({ ...item, allergy: { forTable, guests } }));
  expect(arrangeTicketItems(items, "combined")).toHaveLength(2);
  const text = words(
    printedLines(formatKitchenTicket({ ...ticket(), items }, layouts[0]!, TEST_TIME_ZONE)),
  );
  expect(text.match(/FOR THE TABLE/g)).toHaveLength(1);
  expect(text.match(/ALLERGIES: May: MILK/g)).toHaveLength(2);
});

describe.each(layouts)("A669 paper $paperWidth $resolution", (layout) => {
  it("prints the guest block after dish details and before the next dish", () => {
    const bytes = formatKitchenTicket(
      { ...ticket(), items: [item, { qty: 1, name: "Plain dish" }] },
      layout,
      TEST_TIME_ZONE,
    );
    const lines = printedLines(bytes);
    const text = words(lines);
    expect(text).toContain("!!! ALLERGY ON THIS TICKET !!!");
    expect(text).toContain("*** FOR Window guest ***");
    expect(text).toContain("ALLERGIES: CEREALS CONTAINING GLUTEN (WHEAT), MILK");
    expect(text).toContain("Separate pan");
    expect(text).toContain("!! SENT ANYWAY");
    expect(text.indexOf("Dish note")).toBeLessThan(text.indexOf("*** FOR"));
    expect(text.indexOf("Separate pan")).toBeLessThan(text.indexOf("Plain dish"));
    expect(text.match(/\*\*\* FOR/g)).toHaveLength(1);
    expect(lines.every((line) => line.length <= columnsFor(layout.paperWidth))).toBe(true);
    expectArea(bytes, layout.dots);
  });

  it("selects captured Spanish labels for regional Spanish and English for other locales", () => {
    for (const locale of ["es-ES", "es-MX", "fr-FR"]) {
      const text = words(printedLines(formatKitchenTicket(ticket(locale), layout, TEST_TIME_ZONE)));
      if (locale.startsWith("es")) {
        expect(text).toContain(KITCHEN_ALLERGY_WORDS.es.ticketHeading);
        expect(text).toContain(
          KITCHEN_ALLERGY_WORDS.es.guestHeading.replace("{who}", "Window guest"),
        );
        expect(text).toContain(allergy.labels.es.avoids.join(", ").toUpperCase());
        expect(text).toContain(KITCHEN_ALLERGY_WORDS.es.clash);
      } else {
        expect(text).toContain("!!! ALLERGY ON THIS TICKET !!!");
        expect(text).toContain("ALLERGIES: CEREALS CONTAINING GLUTEN (WHEAT), MILK");
      }
    }
  });

  it("does not mark a reference to an allergic dish at another station", () => {
    const own = { ...item, allergy: null };
    const bytes = formatKitchenTicket(
      {
        ...ticket(),
        items: [own],
        alsoOnOrder: {
          locale: "en-GB",
          items: [{ qty: 1, name: "Other dish", stationName: "Fryer", held: false }],
        },
      },
      layout,
      TEST_TIME_ZONE,
    );
    expect(words(printedLines(bytes))).not.toContain("ALLERGY");
    expectArea(bytes, layout.dots);
  });

  it("marks multi-station, reprint, HOLD, FIRE and moved paper using the same original block", () => {
    const multi = {
      ...header,
      locale: "en-GB",
      scope: "stations" as const,
      stations: [
        { stationName: "Grill", items: [item] },
        { stationName: "Bar", items: [{ qty: 1, name: "Water" }] },
      ],
    };
    const payloads = [
      formatKitchenTicket(multi, layout, TEST_TIME_ZONE),
      ...[
        { reprintedAt: new Date(2026, 7, 17, 15, 20) },
        { mark: "HOLD" as const },
        { mark: "FIRE" as const },
      ].map((flags) => formatKitchenTicket({ ...ticket(), ...flags }, layout, TEST_TIME_ZONE)),
      formatMovedSlip(
        {
          stationName: "Grill",
          fromNumber: "17",
          fromText: "Table 4",
          toText: "Table 5",
          at: header.firedAt.toISOString(),
          items: [item],
          held: [{ group: 2, items: [item] }],
          locale: "en-GB",
        },
        layout,
        TEST_TIME_ZONE,
      ),
    ];
    for (const bytes of payloads) {
      expect(words(printedLines(bytes))).toContain("!!! ALLERGY ON THIS TICKET !!!");
      expect(words(printedLines(bytes))).toContain("*** FOR Window guest ***");
      expectArea(bytes, layout.dots);
    }
    const joined = joinKitchenTickets(payloads[2]!, payloads[3]!);
    expect(words(printedLines(joined)).match(/\*\*\* FOR/g)).toHaveLength(2);
    expect(printedCommands(joined).filter((c) => c.name === "GS V")).toHaveLength(1);
  });

  it("prints only the replacement on changed slips and no original block on removal", () => {
    const next = { ...allergy, who: "Door guest", note: "New pan" };
    for (const locale of ["en-GB", "es-ES"]) {
      for (const removed of [false, true]) {
        const change = removed
          ? { kind: "ALLERGY REMOVED" as const, allergyBlock: null, locale }
          : { kind: "ALLERGY CHANGED" as const, allergyBlock: next, locale };
        const bytes = formatCorrectionSlip(
          {
            ...change,
            stationName: "Grill",
            tableLabel: "Table 4",
            orderNumber: "17",
            at: header.firedAt.toISOString(),
            item,
          },
          layout,
          TEST_TIME_ZONE,
        );
        const text = words(printedLines(bytes));
        expect(text).toContain(
          locale.startsWith("es")
            ? `*** ${removed ? KITCHEN_ALLERGY_WORDS.es.removed : KITCHEN_ALLERGY_WORDS.es.changed} ***`
            : removed
              ? "*** ALLERGY REMOVED ***"
              : "*** ALLERGY CHANGED ***",
        );
        expect(text).not.toContain("Window guest");
        expect(text).not.toContain("Separate pan");
        if (removed) expect(text).not.toContain("Door guest");
        else expect(text).toContain("Door guest");
        expectArea(bytes, layout.dots);
      }
    }
  });

  it("sanitises control characters before wrapping while retaining literal HTML and dollar text", () => {
    const malicious = {
      ...allergy,
      who: "A\u001bp\u0000\u0001\u0002\u0010\u0014\u0000\u0001\u0002\u007f\u0085B <b>$</b>",
      note: "First\r\n\u009fsecond <script>$</script>",
    };
    const bytes = formatKitchenTicket(
      { ...ticket(), items: [{ ...item, allergy: malicious }] },
      layout,
      TEST_TIME_ZONE,
    );
    const text = words(printedLines(bytes));
    expect(text).toContain("*** FOR A p B <b>$</b> ***");
    expect(text).toContain("First second <script>$</script>");
    expectArea(bytes, layout.dots);
  });
});

it.each([
  ["ca-ES", "CIVADA"],
  ["ca-ES-valencia", "AVENA"],
])("prints the regional clash from the recorded codes in %s", (locale, oats) => {
  const withOats = {
    ...allergy,
    allergens: { ...allergy.allergens, gluten: { kinds: ["wheat", "oats"] } },
  } satisfies KitchenAllergyBlock;
  const text = words(
    printedLines(
      formatKitchenTicket(
        { ...ticket(locale), items: [{ ...item, allergy: withOats }] },
        layouts[0]!,
        TEST_TIME_ZONE,
      ),
    ),
  );
  expect(text).toContain(`CEREALS QUE CONTINGUIN GLUTEN (BLAT, ${oats}), LLET`);
  expect(text).toContain(KITCHEN_ALLERGY_WORDS.ca.clash);
});

it("prints the Galician milk warning from the recorded allergen code", () => {
  const text = words(
    printedLines(formatKitchenTicket(ticket("gl-ES"), layouts[0]!, TEST_TIME_ZONE)),
  );
  const milk = guestMenuWords("gl-ES", "en").text.milk!.toLocaleUpperCase("gl-ES");
  expect(text).toContain(milk);
  expect(text).toContain(KITCHEN_ALLERGY_WORDS.gl.clash);
});

describe("A669 paper grouping", () => {
  it("keeps otherwise identical portions apart and marks only the one sent anyway", () => {
    const unconfirmed = { ...allergy };
    delete unconfirmed.sentAnyway;
    const items = arrangeTicketItems([item, { ...item, allergy: unconfirmed }], "combined");
    expect(items).toHaveLength(2);
    const text = words(
      printedLines(formatKitchenTicket({ ...ticket(), items }, layouts[0]!, TEST_TIME_ZONE)),
    );
    expect(text.match(/SENT ANYWAY/g)).toHaveLength(1);
  });
  it("does not combine portions with different regional warnings", () => {
    const other = { ...item, allergy: { ...allergy, clashes: { eggs: {} } } };
    expect(arrangeTicketItems([item, other], "combined", "ca-ES")).toHaveLength(2);
  });
  it("keeps different guests, notes, kinds, captured names and clashes separate", () => {
    for (const different of [
      { ...allergy, who: "Door guest" },
      { ...allergy, note: "Clean gloves" },
      {
        ...allergy,
        labels: {
          ...allergy.labels,
          en: { ...allergy.labels.en, avoids: ["Cereals containing gluten (Rye)", "Milk"] },
        },
      },
      {
        ...allergy,
        labels: {
          ...allergy.labels,
          es: { ...allergy.labels.es, avoids: ["Changed dictionary label"] },
        },
      },
      { ...allergy, labels: { ...allergy.labels, en: { ...allergy.labels.en, clashes: [] } } },
      null,
    ]) {
      expect(arrangeTicketItems([item, { ...item, allergy: different }], "combined")).toHaveLength(
        2,
      );
    }
    expect(
      arrangeTicketItems([item, { ...item, allergy: structuredClone(allergy) }], "combined"),
    ).toEqual([{ ...item, qty: "2.000" }]);
    expect(arrangeTicketItems([{ ...item, qty: 2 }], "separate")).toEqual([
      { ...item, qty: "1.000" },
      { ...item, qty: "1.000" },
    ]);
    const portions = [
      { ...item, qty: "0.350", unit: "kg", printedAsSold: true },
      { ...item, qty: "0.350", unit: "kg", printedAsSold: true },
    ];
    expect(arrangeTicketItems(portions, "combined")).toEqual(portions);
    expect(arrangeTicketItems(portions, "separate")).toEqual(portions);
  });
});

describe("A1517-3 a dish's own allergens on paper", () => {
  const layout = layouts[0]!;
  const dish = {
    qty: 1,
    name: "Burger",
    modifiers: ["Extra sauce"],
    note: "No onion",
    contains: ["Milk", "Nuts (Walnuts)"],
  };
  const lines = (items: object[], locale = "en-GB", paper = layout) =>
    printedLines(
      formatKitchenTicket(
        { ...header, scope: "station", locale, items: items as (typeof item)[] },
        paper,
        TEST_TIME_ZONE,
      ),
    );

  it("prints Contains after the note and before the guest block, in English and Spanish", () => {
    for (const [locale, line] of [
      ["en-GB", "  Contains: Milk, Nuts (Walnuts)"],
      [
        "es-ES",
        `  ${KITCHEN_ALLERGY_WORDS.es.contains.replace("{allergens}", "Milk, Nuts (Walnuts)")}`,
      ],
    ] as const) {
      const printed = lines(
        [
          { ...dish, allergy },
          { qty: 1, name: "Plain dish" },
        ],
        locale,
        layouts[2]!,
      );
      const at = printed.indexOf(line);
      expect(at).toBeGreaterThan(printed.findIndex((l) => l.includes("No onion")));
      expect(at).toBeLessThan(printed.findIndex((l) => l.includes("Window guest")));
      const prefixes = [KITCHEN_ALLERGY_WORDS.en, KITCHEN_ALLERGY_WORDS.es].map(
        (words) => words.contains.split("{allergens}")[0]!,
      );
      expect(printed.filter((l) => prefixes.some((prefix) => l.includes(prefix)))).toEqual([line]);
    }
  });

  it("wraps a long list with its continuation under the first allergen name", () => {
    const contains = [
      "Cereals containing gluten (Wheat, Rye)",
      "Milk",
      "Nuts (Walnuts, Almonds)",
      "Sulphur dioxide and sulphites",
    ];
    const printed = lines([{ qty: 1, name: "Burger", contains }]);
    const first = printed.findIndex((l) => l.startsWith("  Contains: "));
    const block = [printed[first]!];
    for (const line of printed.slice(first + 1)) {
      if (!line.startsWith(" ".repeat(12))) break;
      block.push(line);
    }
    expect(block.length).toBeGreaterThan(1);
    for (const line of block.slice(1)) expect(line).toMatch(/^ {12}\S/);
    expect(block.every((l) => l.length <= columnsFor(layout.paperWidth))).toBe(true);
    expect(words(block)).toBe(`Contains: ${contains.join(", ")}`);
  });

  it("guard (passes before A1517-3): no contains, or an empty one, prints no line", () => {
    for (const contains of [undefined, []]) {
      const printed = lines([{ qty: 1, name: "Burger", contains }]);
      expect(printed.some((l) => /Contains/.test(l))).toBe(false);
    }
  });

  it("guard (passes before A1517-3): a declaration without a guest block raises no allergy heading", () => {
    const text = words(lines([dish]));
    expect(text).not.toContain("ALLERGY");
  });

  it("does not merge entries that differ only in their declaration", () => {
    expect(arrangeTicketItems([dish, { ...dish, contains: ["Milk"] }], "combined")).toHaveLength(2);
    expect(arrangeTicketItems([dish, { ...dish, contains: undefined }], "combined")).toHaveLength(
      2,
    );
  });

  it("guard (passes before A1517-3): identical declarations still merge", () => {
    expect(
      arrangeTicketItems([dish, { ...dish, contains: [...dish.contains] }], "combined"),
    ).toEqual([{ ...dish, qty: "2.000" }]);
  });

  it("words an extra's own allergens in English and Spanish", () => {
    expect(extraWithAllergens("White sauce", ["Milk", "Eggs"], "en")).toBe(
      "White sauce - contains Milk, Eggs",
    );
    const milkEggs = `${ALLERGEN_NAMES.milk.es}, ${ALLERGEN_NAMES.eggs.es}`;
    expect(
      extraWithAllergens("White sauce", [ALLERGEN_NAMES.milk.es, ALLERGEN_NAMES.eggs.es], "es"),
    ).toBe(
      KITCHEN_ALLERGY_WORDS.es.extraContains
        .replace("{extra}", "White sauce")
        .replace("{allergens}", milkEggs),
    );
    expect(KITCHEN_ALLERGY_WORDS.es.extraContains).not.toBe(KITCHEN_ALLERGY_WORDS.en.extraContains);
    expect(KITCHEN_ALLERGY_WORDS.es.contains).not.toBe(KITCHEN_ALLERGY_WORDS.en.contains);
    expect(KITCHEN_ALLERGY_WORDS.en.contains).toBe("Contains: {allergens}");
  });
});
