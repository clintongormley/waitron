import { actionSheetPart } from "@waitron/ui/src/test-helpers.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { formatMoney } from "@waitron/shared";
import { cleanupWidgets, mountWidget, tokenColour } from "./test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { en, es } from "../i18n/strings.js";
import { paidWords, partyPaid, type TillTableDetailsSheet } from "./table-details-sheet.js";
import type { TableParty, TableState } from "../api/floor-api.js";
import { noOrderWarning } from "../../test/table-warning.js";
import { stubApi, tabBill } from "../../test/party-app-fixture.js";

afterEach(cleanupWidgets);
afterEach(() => setLocale("en"));
beforeEach(() => setLocale("en"));

function party(over: Partial<TableParty> = {}): TableParty {
  return {
    kitchenNote: {
      scope: { partyId: over.id ?? "p1" },
      note: null,
      revision: 0,
      ownerRevision: over.revision ?? 1,
    },
    id: "p1",
    revision: 1,
    guestCount: null,
    state: "open",
    name: null,
    displayName: "1",
    openingBillId: null,
    outstanding: "0.00",
    billCount: 1,
    tableIds: ["t1"],
    unsentDrafts: [],
    reminder: null,
    ...over,
  };
}

function table(over: Partial<TableState> & { enRoute?: number } = {}): TableState {
  return {
    id: "t1",
    label: "1",
    zoneId: "z1",
    state: "free",
    condition: "free",
    hasOpenTab: false,
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: null,
    signals: [],
    party: null,
    shortName: over.label ?? "1",
    ...over,
  };
}

const seated = { state: "open-tab" as const, condition: "held" as const, hasOpenTab: true };

async function mount(over: Partial<TillTableDetailsSheet> = {}): Promise<TillTableDetailsSheet> {
  const { el } = await mountWidget<TillTableDetailsSheet>("till-table-details-sheet", {
    table: table(),
    heading: "1",
    ...over,
  });
  return el;
}

const find = (el: TillTableDetailsSheet, selector: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(selector);
const text = (el: TillTableDetailsSheet, selector: string) =>
  find(el, selector)?.textContent?.replace(/\s+/g, " ").trim();
const lines = (el: TillTableDetailsSheet) =>
  [...el.shadowRoot!.querySelectorAll(".lines > li")].map((li) =>
    li.textContent!.replace(/\s+/g, " ").trim(),
  );

describe("till-table-details-sheet", () => {
  it.each(["kitchen-note", "join"])(
    "opens the occupied table's %s action on Order",
    async (action) => {
      const choosePartyAction = vi.fn();
      const el = await mount({
        table: table({ ...seated, party: party() }),
        primary: { label: "floor.menu_open", run: () => undefined },
        actions: true,
        choosePartyAction,
      });
      const button = find(el, `[data-action="${action}"]`);
      expect(button).not.toBeNull();
      await expect.poll(() => button?.checkVisibility()).toBe(true);
      await userEvent.click(button!);
      expect(choosePartyAction).toHaveBeenCalledWith(action, "p1");
    },
  );

  it("ends the occupied Floor table's actions without a divider above Finish table", async () => {
    const el = await mount({
      table: table({ ...seated, party: party() }),
      primary: { label: "floor.menu_open", run: () => undefined },
      actions: true,
    });
    const finish = find(el, "[data-finish-table]")!;
    await expect.poll(() => finish.checkVisibility()).toBe(true);
    expect(getComputedStyle(find(el, '[data-action="join"]')!).borderBlockEndWidth).toBe("0px");
    expect(getComputedStyle(find(el, '[data-action="move"]')!).borderBlockEndWidth).toBe("1px");
  });

  it("puts the occupied Floor table menu against the bottom at till width", async () => {
    await page.viewport(1180, 900);
    try {
      const el = await mount({ table: table({ ...seated, party: party() }) });
      const root = el.shadowRoot!.querySelector("wt-row-actions")!.shadowRoot!;
      await expect.poll(() => root.querySelector("[popover]")?.matches(":popover-open")).toBe(true);
      const sheet = actionSheetPart(root, "sheet");
      await expect.poll(() => Math.round(sheet.getBoundingClientRect().bottom)).toBe(900);
      expect(actionSheetPart(root, "handle").getBoundingClientRect().height).toBeGreaterThan(0);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("calls the signed-in person's unsent order yours while still naming another person's", async () => {
    const savedAt = "2026-10-26T12:00:00.000Z";
    const el = await mount({
      personId: "clerk",
      table: table({
        ...seated,
        party: party({
          unsentDrafts: [
            {
              billId: "b1",
              billNumber: 1,
              ownerId: "clerk",
              ownerName: "Ana",
              lineCount: 2,
              savedAt,
            },
            {
              billId: "b2",
              billNumber: 2,
              ownerId: "peer",
              ownerName: "Ana",
              lineCount: 1,
              savedAt,
            },
          ],
        }),
      }),
    });
    expect(lines(el)).toEqual([
      "Bill 1 · Your unsent order: 2 items",
      "Bill 2 · Ana has an unsent order: 1 item",
    ]);
  });

  it("uses the bill amount without a draft preview when Floor shows no draft", async () => {
    const bill = { ...tabBill, total: "38.50", outstanding: "38.50" };
    const getDraftPreview = vi.fn(async () => ({
      billId: bill.workingOrderId,
      billRevision: bill.revision,
      total: "44.00",
    }));
    const savedParty = party({ outstanding: "36.50" });
    const el = await mount({
      table: table({ ...seated, party: savedParty }),
      api: stubApi({
        getPartyBills: async () => [bill],
        getDraftPreview,
      }),
    });
    await expect.poll(() => text(el, "[data-table-summary]")).toContain("€38.50");
    expect(getDraftPreview).not.toHaveBeenCalled();

    el.table = table({
      ...seated,
      party: {
        ...savedParty,
        unsentDrafts: [
          {
            billId: bill.workingOrderId,
            billNumber: 1,
            ownerId: "clerk",
            ownerName: "Cashier",
            lineCount: 1,
            savedAt: "2026-10-10T18:24:00.000Z",
          },
        ],
      },
    });
    await expect.poll(() => text(el, "[data-table-summary]")).toContain("€44.00");
    expect(getDraftPreview).toHaveBeenCalledOnce();
  });

  it("keeps the saved Floor amount when a draft price uses another bill revision", async () => {
    const bill = { ...tabBill, total: "38.50", outstanding: "38.50" };
    const getDraftPreview = vi.fn(async () => ({
      billId: bill.workingOrderId,
      billRevision: bill.revision + 1,
      total: "44.00",
    }));
    const el = await mount({
      table: table({
        ...seated,
        party: party({
          outstanding: "38.50",
          unsentDrafts: [
            {
              billId: bill.workingOrderId,
              billNumber: 1,
              ownerId: "clerk",
              ownerName: "Cashier",
              lineCount: 1,
              savedAt: "2026-10-10T18:24:00.000Z",
            },
          ],
        }),
      }),
      api: stubApi({ getPartyBills: async () => [bill], getDraftPreview }),
    });
    await vi.waitFor(() => expect(getDraftPreview).toHaveBeenCalledOnce());
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await el.updateComplete;
    expect(text(el, "[data-table-summary]")).toContain("€38.50");
  });

  it("labels Split tables… in English and Spanish", async () => {
    const long = table({
      id: "long",
      label: "Long table",
      today: {
        placement: { x: 10, y: 20, width: 6, height: 2, shape: "rect", rotation: 0 },
        seats: 10,
        fixed: false,
        takenOff: false,
        joinId: "saved-group",
        joinSeats: 10,
        zoneRevision: 0,
      },
    });
    for (const [locale, label] of [
      ["en", "Split tables…"],
      ["es-ES", "Separar mesas…"],
    ]) {
      setLocale(locale!);
      const el = await mount({ table: long, heading: "Long table", actions: true });
      expect(find(el, '[data-today-action="split-off"]')!.querySelector("wt-menu-row")!.label).toBe(
        label,
      );
    }
  });

  it("is closed with no table", async () => {
    const el = await mount({ table: null });
    expect(el.open).toBe(false);
    expect(find(el, "wt-row-actions")).toBeNull();
  });

  it("heads itself with the name it is given and shows today's seats", async () => {
    const el = await mount({
      heading: "Terrace 4 + Terrace 5",
      table: table({
        label: "Terrace 4",
        today: {
          placement: null,
          seats: 4,
          fixed: false,
          takenOff: false,
          joinId: "j1",
          joinSeats: 6,
          zoneRevision: 0,
        },
      }),
    });
    expect(text(el, "h2")).toBe("Terrace 4 + Terrace 5");
    expect(text(el, "[data-table-summary]")).toContain("6 seats");
  });

  it("says the saved name under a heading that is today's name, in English and Spanish", async () => {
    const el = await mount({ heading: "Window", savedName: "Counter 4" });
    expect(text(el, "[data-saved-name]")).toBe("Saved as Counter 4");
    expect(lines(el)).not.toContain("Saved as Counter 4");

    setLocale("es");
    el.requestUpdate();
    await el.updateComplete;
    expect(text(el, "[data-saved-name]")).toBe("Guardada como Counter 4");
  });

  it("says no saved name when it is given none", async () => {
    const el = await mount({ heading: "Table 1" });
    expect(find(el, "[data-saved-name]")).toBeNull();
  });

  it("shows the party summary and its kitchen progress", async () => {
    const el = await mount({
      heading: "4",
      table: table({
        ...seated,
        label: "4",
        pendingToServe: 6,
        readyToServe: 3,
        enRoute: 1,
        party: party({
          name: "Ana",
          displayName: "Ana",
          guestCount: 4,
          outstanding: "47.50",
          billCount: 2,
        }),
      }),
    });
    expect(text(el, "h2")).toBe("4 · Ana");
    expect(text(el, "[data-table-summary]")).toBe("4 guests · €47.50 · 2 bills");
    expect(text(el, "[data-kitchen]")).toBe("3 to serve · 3 ready");
  });

  it("leaves out the party's name when it is the heading or staff gave none", async () => {
    const named = await mount({
      heading: "Ana",
      table: table({ ...seated, label: "4", party: party({ name: "Ana", displayName: "Ana" }) }),
    });
    expect(text(named, "h2")).toBe("Ana");

    const unnamed = await mount({
      heading: "4 + 5",
      table: table({ ...seated, label: "4", party: party({ name: null, displayName: "4, 5" }) }),
    });
    expect(text(unnamed, "h2")).toBe("4 + 5");
  });

  it("leaves out the ready count while a station's ready chip shows", async () => {
    const el = await mount({
      table: table({
        ...seated,
        pendingToServe: 3,
        readyToServe: 2,
        party: party({ outstanding: "5.00" }),
        signals: [
          {
            kind: "ready",
            byStation: [
              {
                stationId: "s1",
                stationName: "Kitchen",
                count: 2,
                oldestReadyAt: null,
                readyWarningAfterMinutes: 3,
              },
            ],
          },
        ],
      }),
    });
    expect(text(el, "[data-kitchen]")).toBe("1 to serve");
    expect(find(el, "[data-chip='ready']")).not.toBeNull();
    expect(text(el, "[data-table-summary]")).toBe("€5.00 · 1 bill");
  });

  it("says one ready dish in the singular, as the pin does", async () => {
    setLocale("es");
    const el = await mount({
      table: table({ ...seated, pendingToServe: 2, readyToServe: 1, party: party() }),
    });
    expect(text(el, "[data-kitchen]")).toBe("1 por servir · 1 listo");
    el.table = table({ ...seated, pendingToServe: 3, readyToServe: 2, enRoute: 1, party: party() });
    await el.updateComplete;
    expect(text(el, "[data-kitchen]")).toBe(
      `1 ${es["floor.to_serve"]} · ${es["table.flash_ready"].replace("{n}", "2")}`,
    );
    setLocale("en");
    el.table = table({ ...seated, pendingToServe: 2, readyToServe: 1, party: party() });
    await el.updateComplete;
    expect(text(el, "[data-kitchen]")).toBe("1 to serve · 1 ready");
  });

  describe.each(["en", "es"] as const)("A773 no dispatch state (%s)", (locale) => {
    const strings = locale === "en" ? en : es;

    it("keeps every ready dish when the server omits dispatch, including after Serve and Undo", async () => {
      setLocale(locale);
      const shown = table({
        ...seated,
        pendingToServe: 6,
        readyToServe: 3,
        party: party(),
      });
      Reflect.deleteProperty(shown, "enRoute");
      const el = await mount({ table: shown });
      const initial = `3 ${strings["floor.to_serve"]} · ${strings["table.flash_ready"].replace("{n}", "3")}`;
      expect(text(el, "[data-kitchen]")).toBe(initial);

      el.table = { ...shown, pendingToServe: 4, readyToServe: 1 };
      await el.updateComplete;
      expect(text(el, "[data-kitchen]")).toBe(
        `3 ${strings["floor.to_serve"]} · ${strings["table.flash_ready_one"]}`,
      );

      el.table = { ...shown };
      await el.updateComplete;
      expect(text(el, "[data-kitchen]")).toBe(initial);
    });

    it("does not subtract or display legacy dispatch beside a station's ready chip", async () => {
      setLocale(locale);
      const el = await mount({
        table: table({
          ...seated,
          pendingToServe: 6,
          readyToServe: 3,
          enRoute: 2,
          party: party(),
          signals: [
            {
              kind: "ready",
              byStation: [
                {
                  stationId: "s1",
                  stationName: "Kitchen",
                  count: 3,
                  oldestReadyAt: null,
                  readyWarningAfterMinutes: 3,
                },
              ],
            },
          ],
        }),
      });
      expect(text(el, "[data-kitchen]")).toBe(`3 ${strings["floor.to_serve"]}`);
      expect(text(el, "[data-chip='ready']")).toBe(
        strings["signal.ready_at"].replace("{station}", "Kitchen").replace("{n}", "3"),
      );
    });

    it("never invents an in-transit dish from a legacy dispatch count", async () => {
      setLocale(locale);
      const el = await mount({
        table: table({ ...seated, pendingToServe: 1, enRoute: 2, party: party() }),
      });
      expect(text(el, "[data-kitchen]")).toBe(`1 ${strings["floor.to_serve"]}`);
      expect(find(el, "[data-chip='ready']")).toBeNull();
    });
  });

  it("keeps a zero-balance party with an open tab off the paid list", async () => {
    const el = await mount({ table: table({ ...seated, hasOpenTab: true, party: party() }) });
    expect(partyPaid(el.table!)).toBe(false);
  });

  it("says Paid when the party owes nothing", async () => {
    const el = await mount({
      table: table({ ...seated, hasOpenTab: false, party: party({ outstanding: "0.00" }) }),
    });
    expect(partyPaid(el.table!)).toBe(true);
    expect(paidWords(el.table!)).toBe("Paid");
  });

  it("says Deferred payment when the party owes nothing and a bill was closed that way", async () => {
    const el = await mount({
      table: table({
        ...seated,
        hasOpenTab: false,
        hasDeferredBill: true,
        party: party({ outstanding: "0.00" }),
      }),
    });
    expect(paidWords(el.table!)).toBe("Deferred payment");
  });

  it("says Time to fire when the held group is due, and not before", async () => {
    const due = Date.parse("2026-10-10T12:00:00Z");
    const held = table({
      ...seated,
      party: party({
        outstanding: "5.00",
        reminder: { groupId: "g1", dueAt: "2026-10-10T12:00:00Z" },
      }),
    });
    const el = await mount({ table: held, now: due - 1000 });
    expect(find(el, "[data-fire-due]")).toBeNull();

    el.now = due;
    await el.updateComplete;
    expect(text(el, "[data-fire-due]")).toBe("Time to fire");
  });

  it("shows the unsent orders", async () => {
    const el = await mount({
      table: table({
        ...seated,
        party: party({
          outstanding: "5.00",
          unsentDrafts: [
            {
              billId: "bill-1",
              billNumber: 1,
              ownerId: "p-luis",
              ownerName: "Luis",
              lineCount: 2,
              savedAt: "2026-10-26T12:00:00.000Z",
            },
          ],
        }),
      }),
    });
    expect(text(el, "[data-unsent]")).toBe("Bill 1 · Luis has an unsent order: 2 items");
  });

  it("A803 bill names: an unsent order on a bill stored with no number reads «Bill» and never null", async () => {
    const el = await mount({
      table: table({
        ...seated,
        party: party({
          outstanding: "5.00",
          unsentDrafts: [
            {
              billId: "bill-1",
              billNumber: null,
              ownerId: "p-luis",
              ownerName: "Luis",
              lineCount: 2,
              savedAt: "2026-10-26T12:00:00.000Z",
            },
          ],
        }),
      }),
    });
    expect(text(el, "[data-unsent]")).toBe("Bill · Luis has an unsent order: 2 items");
  });

  it("keeps every bill/editor pair visible in the expanded detail alongside independent service signals", async () => {
    const el = await mount({
      table: table({
        ...seated,
        pendingToServe: 3,
        readyToServe: 1,
        party: party({
          billCount: 2,
          unsentDrafts: [
            {
              billId: "b1",
              billNumber: 1,
              ownerId: "p-luis",
              ownerName: "Luis",
              lineCount: 2,
              savedAt: "2026-10-26T12:00:00.000Z",
            },
            {
              billId: "b2",
              billNumber: 2,
              ownerId: "p-luis",
              ownerName: "Luis",
              lineCount: 1,
              savedAt: "2026-10-26T12:00:00.000Z",
            },
          ],
          reminder: { groupId: "g1", dueAt: "2026-10-10T11:00:00Z" },
        }),
      }),
      now: Date.parse("2026-10-10T12:00:00Z"),
    });
    expect(
      [...el.shadowRoot!.querySelectorAll("[data-unsent]")].map((li) =>
        li.textContent!.replace(/\s+/g, " ").trim(),
      ),
    ).toEqual([
      "Bill 1 · Luis has an unsent order: 2 items",
      "Bill 2 · Luis has an unsent order: 1 item",
    ]);
    expect(text(el, "[data-kitchen]")).toBe("2 to serve · 1 ready");
    expect(text(el, "[data-fire-due]")).toBe("Time to fire");
  });

  it.each([360, 390])(
    "keeps a long bill editor name inside the expanded phone detail at %i px",
    async (width) => {
      await page.viewport(width, 900);
      try {
        const el = await mount({
          table: table({
            ...seated,
            party: party({
              unsentDrafts: [
                {
                  billId: "b1",
                  billNumber: 1,
                  ownerId: "p-alexandradelrosariodelasmercedesfernandezfernandez",
                  ownerName: "AlexandradelRosariodelasMercedesFernandezFernandez",
                  lineCount: 2,
                  savedAt: "2026-10-26T12:00:00.000Z",
                },
                {
                  billId: "b2",
                  billNumber: 2,
                  ownerId: "p-luis",
                  ownerName: "Luis",
                  lineCount: 1,
                  savedAt: "2026-10-26T12:00:00.000Z",
                },
              ],
            }),
          }),
        });
        await expect.element(page.getByRole("dialog"), { timeout: 2000 }).toBeVisible();
        const box = page.getByRole("dialog").element().getBoundingClientRect();
        for (const mark of el.shadowRoot!.querySelectorAll<HTMLElement>("[data-unsent]")) {
          const range = document.createRange();
          range.selectNodeContents(mark);
          const bounds = range.getBoundingClientRect();
          expect(bounds.left).toBeGreaterThanOrEqual(box.left);
          expect(bounds.right).toBeLessThanOrEqual(box.right);
        }
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      } finally {
        await page.viewport(1280, 900);
      }
    },
  );

  it("shows the signal chips, the booking and a delivery", async () => {
    const el = await mount({
      table: table({
        state: "delivery-pending",
        pendingDeliveries: 2,
        nextReservation: { time: "20:30" },
        signals: [{ kind: "bill_requested", requestedAt: "2026-10-10T12:00:00Z" }],
      }),
    });
    expect(find(el, "[data-chip='bill-requested']")).not.toBeNull();
    expect(text(el, "[data-reserved]")).toBe("Reserved 20:30");
    expect(text(el, "[data-delivery]")).toBe("2 to deliver");
  });

  it("lists the chips most urgent first", async () => {
    const el = await mount({
      table: table({
        ...seated,
        party: party(),
        signals: [
          {
            kind: "ready",
            byStation: [
              {
                stationId: "s1",
                stationName: "Kitchen",
                count: 1,
                oldestReadyAt: null,
                readyWarningAfterMinutes: 3,
              },
            ],
          },
          { kind: "bill_requested", requestedAt: "2026-10-10T12:00:00Z" },
        ],
      }),
    });
    const chips = [...el.shadowRoot!.querySelectorAll("[data-chip]")];
    expect(chips.map((chip) => chip.getAttribute("data-chip"))).toEqual([
      "ready",
      "bill-requested",
    ]);
  });

  it("spaces the chips from the last line as the lines are spaced", async () => {
    const el = await mount({
      table: table({
        pendingDeliveries: 1,
        signals: [{ kind: "bill_requested", requestedAt: "2026-10-10T12:00:00Z" }],
      }),
    });
    await expect.element(page.getByRole("dialog"), { timeout: 2000 }).toBeVisible();
    const list = find(el, ".lines")!;
    const last = list.lastElementChild!.getBoundingClientRect();
    const chips = find(el, ".chips")!.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(list).rowGap);
    expect(gap).toBeGreaterThan(0);
    expect(chips.top - last.bottom).toBeCloseTo(gap);
  });

  it("with no lines, draws no list and puts no space above the chips", async () => {
    const el = await mount({
      table: table({
        today: {
          placement: null,
          seats: null,
          fixed: false,
          takenOff: false,
          joinId: null,
          joinSeats: null,
          zoneRevision: 0,
        },
        signals: [{ kind: "bill_requested", requestedAt: "2026-10-10T12:00:00Z" }],
      }),
    });
    expect(find(el, ".lines")).toBeNull();
    expect(getComputedStyle(find(el, ".chips")!).marginTop).toBe("0px");
  });

  it("aligns the swatch with the table name and spans the sheet with each action row", async () => {
    const el = await mount({
      table: table({ ...seated, party: party() }),
      actions: true,
      primary: { label: "floor.menu_open", run() {} },
    });
    await vi.waitFor(() => expect(find(el, ".table-menu-primary")!.checkVisibility()).toBe(true));
    const primary = find(el, ".table-menu-primary")!;
    const button = primary.shadowRoot!.querySelector("button")!;
    expect(getComputedStyle(button).borderRadius).toBe("8px");
    const box = (selector: string) => find(el, selector)!.getBoundingClientRect();
    expect(box(".table-menu-swatch").top).toBeCloseTo(box("h2").top);
    const surface = actionSheetPart(find(el, "wt-row-actions")!.shadowRoot!);
    const sheetBounds = surface.getBoundingClientRect();
    const rowBounds = box("[data-action=guests]");
    const line = surface.clientLeft;
    expect(rowBounds.left - line).toBeCloseTo(sheetBounds.left);
    expect(rowBounds.right + line).toBeCloseTo(sheetBounds.right);
    expect(getComputedStyle(surface).backgroundColor).toBe(
      tokenColour(el.shadowRoot!, "--wt-color-surface"),
    );
  });

  describe("the order warning", () => {
    const now = Date.parse("2026-10-22T20:05:00.000Z");
    const warned = table({
      ...seated,
      party: party(),
      signals: [noOrderWarning("2026-10-22T20:00:00.000Z"), { kind: "long_wait", band: "warm" }],
    });

    it("draws a single warning with its elapsed time and action beside the other chips", async () => {
      const el = await mount({ table: warned, canAnswerWarnings: true, now });
      const bands = el.shadowRoot!.querySelectorAll("[data-table-warning-band]");
      expect(bands).toHaveLength(1);
      const [band] = bands;
      expect(band!.firstElementChild!.textContent!.trim()).toBe("Take the order · 5 min ago");
      expect(text(el, "[data-warning-snooze]")).toBe(en["floor.snooze_warning"]);
      expect(find(el, '[data-chip="table-warning"]')).toBeNull();
      expect(find(el, '.chips [data-chip="long-wait"]')).not.toBeNull();
    });

    it("opens with focus on the sheet so Enter does not snooze the warning", async () => {
      const el = await mount({ table: warned, canAnswerWarnings: true, now });
      const menu = find(el, "wt-row-actions")!;
      const surface = actionSheetPart(menu.shadowRoot!, "sheet");
      const snooze = vi.fn();
      el.addEventListener("table-warning-answer", snooze);
      await expect.element(page.getByRole("dialog"), { timeout: 2000 }).toBeVisible();
      await userEvent.keyboard("{Enter}");
      expect(snooze).not.toHaveBeenCalled();
      expect(surface.matches(":focus")).toBe(true);
    });

    it("puts the quiet-table warning and its Snooze on their own strip beneath Forgotten", async () => {
      const el = await mount({
        table: {
          ...warned,
          timingBand: "forgotten",
          signals: [
            { kind: "quiet_table", dueAt: "2026-10-22T20:00:00.000Z" },
            { kind: "long_wait", band: "forgotten" },
          ],
        },
        canAnswerWarnings: true,
        now,
      });
      const bands = [...el.shadowRoot!.querySelectorAll("[data-table-warning-band]")];
      expect(
        bands.map((strip) => [
          strip.firstElementChild?.textContent?.trim(),
          strip.querySelector("wt-button")?.textContent?.trim() ?? null,
        ]),
      ).toEqual([
        ["Forgotten", null],
        ["Check the table · 5 min", "Snooze 5 min"],
      ]);
      expect(find(el, '[data-chip="table-warning"]')).toBeNull();
      expect(find(el, '[data-chip="long-wait"]')).toBeNull();

      el.table = { ...el.table!, readyToServe: 1 };
      await el.updateComplete;
      expect(text(el, '[data-chip="long-wait"]')).toBe("Forgotten");
    });

    it("keeps the Late chip only when the strip does not already say Late", async () => {
      const overdue = { kind: "long_wait", band: "overdue" } as const;
      const table = { ...warned, timingBand: "overdue" as const, signals: [overdue] };
      const el = await mount({
        table: {
          ...table,
          signals: [overdue, { kind: "quiet_table", dueAt: "2026-10-22T20:00:00.000Z" }],
        },
        canAnswerWarnings: true,
        now,
      });
      const bands = [...el.shadowRoot!.querySelectorAll("[data-table-warning-band]")];
      expect(bands.map((strip) => strip.firstElementChild?.textContent?.trim())).toEqual([
        "Late",
        "Check the table · 5 min",
      ]);
      expect(find(el, '[data-chip="long-wait"]')).toBeNull();

      el.table = table;
      await el.updateComplete;
      expect(find(el, "[data-table-warning-band]")).toBeNull();
      expect(text(el, '[data-chip="long-wait"]')).toBe("Late");
    });

    it("shows the warning to a device that cannot answer it", async () => {
      const el = await mount({ table: warned, canAnswerWarnings: false, now });
      expect(find(el, "[data-warning-snooze]")).toBeNull();
      const band = find(el, "[data-table-warning-band]")!;
      expect(band.textContent!.trim()).toBe("Take the order · 5 min ago");
      expect(band.dataset.fill).toBe("warning");
    });
  });

  it("says Free for a free table with nothing on it", async () => {
    const el = await mount({ table: table() });
    expect(text(el, "[data-table-summary]")).toBe("Free");
    expect(find(el, "[data-mark-cleared]")).toBeNull();
  });

  it("keeps chips outside the list of jobs", async () => {
    const el = await mount({ table: table({ signals: [{ kind: "long_wait", band: "warm" }] }) });
    expect(lines(el)).toEqual([]);
    const chip = find(el, "[data-chip='long-wait']")!;
    expect(chip.textContent!.trim()).toBe("Food on its way");
    expect(getComputedStyle(chip).borderTopColor).toBe(
      tokenColour(el.shadowRoot!, "--wt-color-text-muted"),
    );
  });

  it("says a table needs clearing, not that it is free", async () => {
    const el = await mount({ table: table({ condition: "needs_clearing" }) });
    expect(text(el, "[data-table-summary]")).toBe("Needs clearing");
  });

  it("reads Spanish", async () => {
    setLocale("es-ES");
    const el = await mount({
      table: table({ ...seated, party: party({ outstanding: "47.50" }) }),
    });
    expect(text(el, "[data-table-summary]")).toBe(
      `${formatMoney("47.50", "es-ES")} · 1 cuenta`.replace(/\s+/g, " "),
    );
  });
});

for (const theme of ["light", "dark"] as const) {
  it(`paints the details' Bill requested chip purple in ${theme}`, async () => {
    const { el, host } = await mountWidget<TillTableDetailsSheet>(
      "till-table-details-sheet",
      {
        table: table({
          signals: [{ kind: "bill_requested", requestedAt: "2026-10-10T12:00:00Z" }],
        }),
        heading: "Table 9",
      },
      theme,
    );
    const chip = el.shadowRoot!.querySelector("[data-chip='bill-requested']")!;
    const control = document.createElement("span");
    control.style.backgroundColor = "var(--wt-color-table-bill)";
    control.style.color = "var(--wt-color-on-table-bill)";
    host.appendChild(control);
    expect(getComputedStyle(chip).backgroundColor).toBe(getComputedStyle(control).backgroundColor);
    expect(getComputedStyle(chip).color).toBe(getComputedStyle(control).color);
  });
}
