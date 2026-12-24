import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget, usePhoneFont } from "./test-helpers.js";
import { clockTime, fill, setLocale, t } from "../i18n/t.js";
import { seaBass } from "../../test/set-menu-widgets.js";
import { TillLateSendDialog } from "./late-send-dialog.js";
import { lateSendPrompt } from "./late-send-prompts.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

const dishes = [
  { quantity: "2.000", name: "Omelette", unitName: null },
  { quantity: "1.000", name: "Steak", unitName: { en: "each" }, soldInEach: true },
];

async function mount(props: Partial<TillLateSendDialog>, locale = "en-GB") {
  setLocale(locale);
  const mounted = await mountWidget<TillLateSendDialog>("till-late-send-dialog", props);
  await new Promise((resolve) => setTimeout(resolve, 0));
  return mounted;
}

const words = (node: Element | null | undefined) =>
  (node?.textContent ?? "").replace(/\s+/g, " ").trim();

const dialog = (el: TillLateSendDialog) => el.shadowRoot!.querySelector("wt-dialog")!;

/** The tag of each element in the dialog's body, before the footer. */
const body = (el: TillLateSendDialog) =>
  [...dialog(el).children]
    .filter((child) => !child.hasAttribute("slot"))
    .map((child) => child.tagName);

const rows = (el: TillLateSendDialog) =>
  [...el.shadowRoot!.querySelectorAll("li")].map((row) => words(row));

const button = (el: TillLateSendDialog, name: "remove" | "rest" | "agreed") =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-late-${name}]`)!;

function captured(host: HTMLElement) {
  const seen = { removed: 0, rest: 0, agreed: 0, cancelled: 0 };
  const shapes: { type: string; bubbles: boolean; composed: boolean }[] = [];
  const count = (key: keyof typeof seen) => (event: Event) => {
    seen[key]++;
    shapes.push({ type: event.type, bubbles: event.bubbles, composed: event.composed });
  };
  host.addEventListener("wt-late-send-removed", count("removed"));
  host.addEventListener("wt-late-send-rest", count("rest"));
  host.addEventListener("wt-late-send-agreed", count("agreed"));
  host.addEventListener("wt-late-send-cancelled", count("cancelled"));
  return { seen, shapes };
}

describe("till-late-send-dialog", () => {
  it("registers as a custom element", () => {
    expect(customElements.get("till-late-send-dialog")).toBe(TillLateSendDialog);
  });

  it("names the ended period and lists each dish to check, in order", async () => {
    const { el } = await mount({ dishes, periodNames: ["Lunch"], purpose: "send" });
    expect(dialog(el).heading).toBe("Lunch has ended");
    expect(body(el)).toEqual(["UL"]);
    expect(words(dialog(el))).not.toContain("before sending");
    expect(rows(el)).toEqual(["Omelette × 2", "Steak"]);
    expect(words(button(el, "remove"))).toBe("Remove them");
    expect(button(el, "remove").getAttribute("variant")).toBe("secondary");
    expect(words(button(el, "agreed"))).toBe("Station agreed — send");
    expect(button(el, "agreed").getAttribute("variant")).toBe("primary");
  });

  it("puts Cancel before Remove them and Kitchen agreed in the footer", async () => {
    const { el } = await mount({ dishes, periodNames: ["Lunch"], purpose: "send" });
    const footer = [...el.shadowRoot!.querySelectorAll('[slot="footer"] wt-button')];
    expect(words(footer[0])).toBe("Cancel");
    expect(footer.slice(1)).toEqual([button(el, "remove"), button(el, "agreed")]);
  });

  it("joins two ended periods in one heading", async () => {
    const { el } = await mount({ dishes, periodNames: ["Breakfast", "Lunch"], purpose: "send" });
    expect(dialog(el).heading).toBe("Breakfast and Lunch have ended");
  });

  it("joins two ended periods in Spanish", async () => {
    const { el } = await mount(
      { dishes, periodNames: ["Breakfast", "Lunch"], purpose: "send" },
      "es-ES",
    );
    expect(dialog(el).heading).toBe("Han terminado Breakfast y Lunch");
    expect(body(el)).toEqual(["UL"]);
    expect(words(dialog(el))).not.toContain("antes de enviar");
  });

  it("uses Galician for the ended periods and actions", async () => {
    const { el } = await mount(
      { dishes, periodNames: ["Breakfast", "Lunch"], purpose: "send" },
      "gl-ES",
    );
    expect.soft(dialog(el).heading).toBe("Remataron Breakfast e Lunch");
    expect.soft(words(button(el, "remove"))).toBe("Retíraos");
    expect(words(button(el, "agreed"))).toBe("A estación acepta — enviar");
  });

  it.each(["ca-ES", "ca-ES-valencia"])("renders the ended period list in %s", async (locale) => {
    const { el } = await mount(
      { dishes, periodNames: ["Breakfast", "Lunch"], purpose: "send" },
      locale,
    );
    expect(dialog(el).heading).toBe("Han acabat Breakfast i Lunch");
  });

  it.each([
    ["en-GB", "Don't send them", "Station agreed — send"],
    ["es-ES", "No enviarlos", "La estación acepta — enviar"],
  ])(
    "offers not to send stored dishes, which it does not remove, in %s",
    async (locale, dontSend, agreed) => {
      const { el } = await mount({ dishes, periodNames: ["Lunch"], purpose: "stored" }, locale);
      expect(words(button(el, "remove"))).toBe(dontSend);
      expect(words(button(el, "agreed"))).toBe(agreed);
    },
  );

  it("says save on a Park, which stores the order without sending it", async () => {
    const { el } = await mount({ dishes, periodNames: ["Lunch"], purpose: "save" });
    expect(words(button(el, "agreed"))).toBe("Station agreed — save");
  });

  it.each([
    ["en-GB", "Don't add them", "Station agreed — send"],
    ["es-ES", "No añadirlos", "La estación acepta — enviar"],
  ])(
    "names a sent dish with the extras a change adds, and offers not to add them, in %s",
    async (locale, dontAdd, agreed) => {
      const { el } = await mount(
        {
          dishes: [{ quantity: "1.000", name: "Omelette", extras: ["Bacon", "Cheese × 2"] }],
          periodNames: ["Breakfast"],
          purpose: "extras",
        },
        locale,
      );
      expect(rows(el)).toEqual(["Omelette + Bacon, Cheese × 2"]);
      expect(words(button(el, "remove"))).toBe(dontAdd);
      expect(words(button(el, "agreed"))).toBe(agreed);
    },
  );

  it("shows a dish sold by weight with its unit", async () => {
    const { el } = await mount({
      dishes: [{ quantity: "0.320", name: "Ham", unitName: { en: "kg" }, soldInEach: false }],
      periodNames: ["Lunch"],
      purpose: "send",
    });
    expect(rows(el)).toEqual(["Ham 0.32 kg"]);
  });

  it("shows a dish of the order in Waitron's kilograms in grams", async () => {
    const ham = {
      ...seaBass,
      quantity: "0.320",
      product: { ...seaBass.product, unit: undefined, pricingUnit: "weight" as const },
    };
    const { dishes } = lateSendPrompt([ham], [], "send", vi.fn(), vi.fn());
    const { el } = await mount({ dishes, periodNames: ["Lunch"], purpose: "send" });
    expect(rows(el)).toEqual(["Sea bass 320 g"]);
  });

  it("sends each button's event once, as a bubbling, composed event", async () => {
    const { el, host } = await mount({ dishes, periodNames: ["Lunch"], purpose: "send" });
    const { seen, shapes } = captured(host);
    button(el, "remove").click();
    expect(seen).toEqual({ removed: 1, rest: 0, agreed: 0, cancelled: 0 });
    button(el, "agreed").click();
    expect(seen).toEqual({ removed: 1, rest: 0, agreed: 1, cancelled: 0 });
    expect(shapes).toEqual([
      { type: "wt-late-send-removed", bubbles: true, composed: true },
      { type: "wt-late-send-agreed", bubbles: true, composed: true },
    ]);
  });

  it.each(["Escape", "Cancel", "backdrop"])(
    "cancels via %s and keeps the dialog's own close event inside",
    async (via) => {
      const { el, host } = await mount({ dishes, periodNames: ["Lunch"], purpose: "send" });
      const { seen, shapes } = captured(host);
      const leaked = vi.fn();
      host.addEventListener("wt-close", leaked);
      const closed = new Promise((resolve) =>
        dialog(el).addEventListener("wt-close", resolve, { once: true }),
      );
      if (via === "Escape") {
        await userEvent.keyboard("{Escape}");
      } else if (via === "Cancel") {
        await page.getByRole("button", { name: "Cancel" }).click({ timeout: 500 });
      } else {
        const outside = document.createElement("span");
        outside.style.cssText = "position:fixed;top:4px;left:4px;width:8px;height:8px";
        host.append(outside);
        await userEvent.click(outside, { force: true });
        expect(dialog(el).open).toBe(false);
      }
      await closed;
      await vi.waitFor(() => expect(seen.cancelled).toBe(1));
      expect(seen).toEqual({ removed: 0, rest: 0, agreed: 0, cancelled: 1 });
      expect(shapes).toEqual([{ type: "wt-late-send-cancelled", bubbles: true, composed: true }]);
      expect(leaked).not.toHaveBeenCalled();
    },
  );

  describe("by station", () => {
    // Tokyo keeps no summer time and is neither this machine's zone nor CI's, so a time drawn in
    // the till's own zone reads differently.
    const timeZone = "Asia/Tokyo";
    const kitchenStop = Date.parse("2026-12-06T05:45:00Z");
    const kitchen = {
      stationId: "s-kitchen",
      name: "Kitchen",
      stopped: { at: kitchenStop, timeZone },
    };
    const bar = {
      stationId: "s-bar",
      name: "Bar",
      stopped: { at: Date.parse("2026-12-06T07:30:00Z"), timeZone },
    };
    const omelette = [dishes[0]!];
    const steak = [dishes[1]!];
    const groupHeadings = (el: TillLateSendDialog) =>
      [...el.shadowRoot!.querySelectorAll("h3")].map((heading) => words(heading));
    const checks = (el: TillLateSendDialog) =>
      [...el.shadowRoot!.querySelectorAll("p")].map((line) => words(line));

    it("names the one station and when it closed, in the venue's time zone, and asks it about one dish", async () => {
      expect(clockTime(kitchenStop)).not.toBe("14:45");
      const { el } = await mount({
        dishes: omelette,
        stations: [{ ...kitchen, dishes: omelette }],
        purpose: "send",
      });
      expect(dialog(el).heading).toBe("Kitchen closed at 14:45");
      expect(checks(el)).toEqual([]);
      expect(body(el)).toEqual(["UL"]);
      expect(rows(el)).toEqual(["Omelette × 2"]);
      expect(words(button(el, "remove"))).toBe("Remove it");
      expect(words(button(el, "agreed"))).toBe("Kitchen agreed — send all");
      expect(button(el, "rest")).toBeNull();
    });

    it("gives each of two stations its own heading, line and list", async () => {
      const { el } = await mount({
        dishes,
        stations: [
          { ...kitchen, dishes: omelette },
          { ...bar, dishes: steak },
        ],
        purpose: "send",
      });
      expect(dialog(el).heading).toBe("Stations closed");
      expect(groupHeadings(el)).toEqual(["Kitchen closed at 14:45", "Bar closed at 16:30"]);
      const sections = [...el.shadowRoot!.querySelectorAll("section")].map((section) => ({
        name: words(
          el.shadowRoot!.getElementById(section.getAttribute("aria-labelledby") ?? "") ?? null,
        ),
        parts: [...section.children].map((child) => child.tagName),
        dishes: [...section.querySelectorAll("li")].map((row) => words(row)),
      }));
      expect(sections).toEqual([
        {
          name: "Kitchen closed at 14:45",
          parts: ["H3", "UL"],
          dishes: ["Omelette × 2"],
        },
        {
          name: "Bar closed at 16:30",
          parts: ["H3", "UL"],
          dishes: ["Steak"],
        },
      ]);
      expect(words(button(el, "remove"))).toBe("Remove them");
      expect(words(button(el, "agreed"))).toBe("Stations agreed — send all");
    });

    it.each([
      [[{ ...kitchen, name: "Grill", dishes: omelette }], "Grill acepta — envía todo"],
      [
        [
          { ...kitchen, name: "Grill", dishes: omelette },
          { ...bar, dishes: steak },
        ],
        "As estacións aceptan — envía todo",
      ],
    ])(
      "uses the Galician command to send all through closed stations",
      async (stations, agreed) => {
        const { el } = await mount({ dishes, stations, purpose: "send" }, "gl-ES");
        expect(words(button(el, "agreed"))).toBe(agreed);
      },
    );

    it("says closed with no time when the stop is unknown, and the period for dishes no station makes", async () => {
      const { el } = await mount({
        dishes,
        stations: [
          { ...kitchen, stopped: null, dishes: omelette },
          { stationId: null, name: "Lunch", stopped: null, dishes: steak },
        ],
        purpose: "send",
      });
      expect(groupHeadings(el)).toEqual(["Kitchen closed", "Lunch has ended"]);
      expect(checks(el)).toEqual([]);
      expect(
        [...el.shadowRoot!.querySelectorAll("section")].map((section) =>
          [...section.children].map((child) => child.tagName),
        ),
      ).toEqual([
        ["H3", "UL"],
        ["H3", "UL"],
      ]);
    });

    it("names the closed zone above each station the late dishes ask, and agrees for them", async () => {
      const { el } = await mount({
        dishes,
        periodNames: ["Lunch"],
        stations: [
          { ...kitchen, dishes: omelette },
          { ...bar, dishes: steak },
        ],
        closedZone: { zoneId: "z-terrace", closedZoneName: "Terrace", closesAt: "22:00" },
        purpose: "send",
      });
      expect(dialog(el).heading).toBe("Terrace closed at 22:00");
      expect(groupHeadings(el)).toEqual(["Kitchen closed at 14:45", "Bar closed at 16:30"]);
      expect(checks(el)).toEqual(["Do it anyway?"]);
      expect(body(el)).toEqual(["SECTION", "SECTION", "P"]);
      expect(rows(el)).toEqual(["Omelette × 2", "Steak"]);
      expect(button(el, "remove")).toBeNull();
      expect(words(button(el, "agreed"))).toBe("Stations agreed — send all");
    });

    it("gives one station its own heading under the closed zone's", async () => {
      const { el } = await mount({
        dishes: omelette,
        periodNames: ["Lunch"],
        stations: [{ ...kitchen, dishes: omelette }],
        closedZone: { zoneId: "z-terrace", closedZoneName: "Terrace", closesAt: "22:00" },
        purpose: "send",
      });
      expect(dialog(el).heading).toBe("Terrace closed at 22:00");
      expect(groupHeadings(el)).toEqual(["Kitchen closed at 14:45"]);
      expect(words(button(el, "agreed"))).toBe("Kitchen agreed — send all");
    });

    it.each([
      ["one station", [{ ...kitchen, dishes }], "Kitchen agreed — save"],
      [
        "two stations",
        [
          { ...kitchen, dishes: omelette },
          { ...bar, dishes: steak },
        ],
        "Stations agreed — save",
      ],
    ])("says save on a Park with %s", async (_case, stations, agreed) => {
      const { el } = await mount({ dishes, stations, purpose: "save" });
      expect(words(button(el, "agreed"))).toBe(agreed);
    });

    it.each([
      ["ca-ES", "Kitchen d’acord — desa"],
      ["ca-ES-valencia", "Kitchen d’acord — guarda"],
    ])("names the station and offers to save in %s", async (locale, agreed) => {
      const { el } = await mount(
        {
          dishes,
          stations: [
            {
              ...kitchen,
              dishes,
              stopped: { ...kitchen.stopped, at: Date.parse("2026-12-05T16:05:00Z") },
            },
          ],
          purpose: "save",
        },
        locale,
      );
      expect(words(button(el, "agreed"))).toBe(agreed);
      expect(dialog(el).heading).toBe(
        "Kitchen ja no admet més comandes (hora\u00a0límit:\u00a001:05)",
      );
    });

    it("keeps the zone's closing time together in Catalan", async () => {
      const { el } = await mount(
        {
          dishes,
          periodNames: ["Lunch"],
          closedZone: { zoneId: "z-terrace", closedZoneName: "Terrace", closesAt: "22:00" },
        },
        "ca-ES",
      );
      expect(dialog(el).heading).toBe(
        "Terrace ja no admet més comandes (hora\u00a0límit:\u00a022:00)",
      );
    });

    it.each(["ca-ES", "ca-ES-valencia"])(
      "offers to send all to closed stations in %s",
      async (locale) => {
        const { el } = await mount(
          {
            dishes,
            stations: [
              { ...kitchen, dishes: omelette },
              { ...bar, dishes: steak },
            ],
          },
          locale,
        );
        expect(words(button(el, "agreed"))).toBe("Estacions d’acord — envia-ho tot");
      },
    );

    it.each([
      ["extras", "Don't add them"],
      ["stored", "Don't send them"],
    ] as const)("keeps the %s choice's own words", async (purpose, secondary) => {
      const { el } = await mount({ dishes, stations: [{ ...kitchen, dishes }], purpose });
      expect(words(button(el, "remove"))).toBe(secondary);
    });

    it.each([
      ["extras", "en-GB", "Kitchen agreed — send", "Stations agreed — send"],
      ["stored", "en-GB", "Kitchen agreed — send", "Stations agreed — send"],
      ["extras", "es-ES", "Kitchen acepta — enviar", "Las estaciones aceptan — enviar"],
      ["stored", "es-ES", "Kitchen acepta — enviar", "Las estaciones aceptan — enviar"],
    ] as const)(
      "never says send all for the %s choice, which has no Send the rest, in %s",
      async (purpose, locale, one, several) => {
        const single = await mount({ dishes, stations: [{ ...kitchen, dishes }], purpose }, locale);
        expect(words(button(single.el, "agreed"))).toBe(one);
        const two = await mount(
          {
            dishes,
            stations: [
              { ...kitchen, dishes: omelette },
              { ...bar, dishes: steak },
            ],
            purpose,
          },
          locale,
        );
        expect(words(button(two.el, "agreed"))).toBe(several);
      },
    );

    it("offers Send the rest only when asked to, between Remove and the agreement", async () => {
      const { el, host } = await mount({
        dishes: omelette,
        stations: [{ ...kitchen, dishes: omelette }],
        purpose: "send",
        rest: true,
      });
      const footer = [...el.shadowRoot!.querySelectorAll('[slot="footer"] wt-button')];
      expect(footer.map((each) => words(each))).toEqual([
        "Cancel",
        "Remove it",
        "Send the rest",
        "Kitchen agreed — send all",
      ]);
      expect(button(el, "rest").getAttribute("variant")).toBe("secondary");
      const { seen, shapes } = captured(host);
      button(el, "rest").click();
      expect(seen).toEqual({ removed: 0, rest: 1, agreed: 0, cancelled: 0 });
      expect(shapes).toEqual([{ type: "wt-late-send-rest", bubbles: true, composed: true }]);
    });

    it("words one station's window in Spanish", async () => {
      const { el } = await mount(
        {
          dishes: omelette,
          stations: [{ ...kitchen, dishes: omelette }],
          purpose: "send",
          rest: true,
        },
        "es-ES",
      );
      expect(dialog(el).heading).toBe(
        fill(t("late_send.station_closed_at", "es"), { station: "Kitchen", time: "14:45" }),
      );
      expect(checks(el)).toEqual([]);
      expect(body(el)).toEqual(["UL"]);
      expect(words(dialog(el))).not.toContain("antes de enviar");
      expect(words(button(el, "remove"))).toBe(t("late_send.remove_one", "es"));
      expect(words(button(el, "rest"))).toBe(t("late_send.rest", "es"));
      expect(words(button(el, "agreed"))).toBe(
        fill(t("late_send.station_agreed", "es"), { station: "Kitchen" }),
      );
    });

    it("words two stations' window in Spanish", async () => {
      const { el } = await mount(
        {
          dishes,
          stations: [
            { ...kitchen, dishes: omelette },
            { ...bar, dishes: steak },
          ],
          purpose: "save",
        },
        "es-ES",
      );
      expect(dialog(el).heading).toBe(t("late_send.stations_closed", "es"));
      expect(words(button(el, "remove"))).toBe(t("late_send.remove", "es"));
      expect(words(button(el, "agreed"))).toBe(t("late_send.stations_agreed_save", "es"));
    });
  });
});

describe("Counter check", () => {
  it("shows the supplied portion count on Remove", async () => {
    const { el } = await mount({
      dishes,
      check: { heading: "Send 5 dishes", action: "Send 5", closedCount: 3 },
    });
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
        "wt-choice-tile[data-late-remove]",
      )!.label,
    ).toBe("Remove these 3");
  });

  it("lines up the dining, allergy and closed kitchen choices on a phone", async ({
    onTestFinished,
  }) => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(390, 900);
    await usePhoneFont();
    const { el } = await mount({
      dishes,
      check: {
        heading: "Pay €12",
        action: "Pay €12",
        dining: "eat_in",
        allergy: { partyId: null, snapshot: null, dishes: [] },
      },
    });
    const tiles = el.shadowRoot!.querySelectorAll("wt-choice-tile");
    const column = tiles[1]!.getBoundingClientRect().left;
    expect(tiles[3]!.getBoundingClientRect().left).toBe(column);
    expect(tiles[5]!.getBoundingClientRect().left).toBe(column);
    await document.fonts.ready;
    const label = document.createRange();
    label.selectNodeContents(tiles[5]!.shadowRoot!.querySelector('[part="label"]')!);
    expect(label.getClientRects()).toHaveLength(1);
  });

  it("asks the dining question and warns about closed dishes on one line", async () => {
    const { el } = await mount({
      dishes,
      check: { heading: "Send 2 dishes", action: "Send 2", dining: "eat_in" },
    });
    const root = el.shadowRoot!;
    expect.soft(root.querySelector<HTMLElement>("[data-confirm]")!.offsetHeight).toBe(52);
    const headings = [...root.querySelectorAll("h3")];
    const dining = root.querySelector("wt-choice-tile")!.getBoundingClientRect();
    expect(headings[1]!.getBoundingClientRect().top - dining.bottom).toBe(16);
    expect.soft(headings.map(words)).toEqual(["Eat here or take away?", "Kitchen closed"]);
    expect.soft(getComputedStyle(headings[0]!).textTransform).toBe("uppercase");
    expect(getComputedStyle(headings[1]!.querySelector("wt-icon")!).color).toBe(
      getComputedStyle(headings[1]!).color,
    );
    const [first, second] = root.querySelectorAll("li");
    expect(first!.getBoundingClientRect().top).toBe(second!.getBoundingClientRect().top);
  });

  it("focuses an empty collection name on the first Send and waits for a correction", async () => {
    const { el } = await mount({
      dishes: [],
      check: { heading: "Send 2 dishes", action: "Send 2", askName: true },
    });
    const root = el.shadowRoot!;
    const field = root.querySelector("wt-input")!;
    const confirm = root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-confirm]")!;
    const seen = captured(el).seen;
    expect(confirm.disabled).toBe(false);
    await userEvent.click(confirm);
    expect(seen.agreed).toBe(0);
    expect(field.error).toBe("Enter a name for collection");
    expect(root.activeElement).toBe(field);
    expect(confirm.disabled).toBe(true);
    await userEvent.fill(page.getByRole("textbox"), "Jo");
    expect(field.error).toBe("");
    await userEvent.click(confirm);
    expect(seen.agreed).toBe(1);
  });

  it("requires a trimmed collection name and a separate late agreement before Pay", async () => {
    const check = {
      heading: "Pay €12",
      action: "Pay €12",
      askName: true,
      dining: "eat_in" as const,
    };
    const { el } = await mount({ dishes, check });
    const root = el.shadowRoot!;
    expect(root.querySelector("wt-step-sheet")?.open).toBe(true);
    expect(root.querySelector("wt-input")?.required).toBe(true);
    const title = document.createRange();
    title.selectNodeContents(root.querySelector("h2")!);
    expect(title.getBoundingClientRect().left).toBeCloseTo(
      root.querySelector("wt-input")!.getBoundingClientRect().left,
      0,
    );
    expect(rows(el)).toEqual(["Omelette × 2", "Steak"]);
    const confirm = root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-confirm]")!;
    const seen = captured(el).seen;
    expect(confirm.disabled).toBe(true);
    await userEvent.fill(page.getByRole("textbox"), "  Jo  ");
    await userEvent.click(page.getByRole("button", { name: "Take away" }));
    expect(confirm.disabled).toBe(true);
    await userEvent.click(page.getByRole("button", { name: "Send anyway" }));
    expect(seen.agreed).toBe(0);
    expect(confirm.disabled).toBe(false);
    await userEvent.fill(page.getByRole("textbox"), "x".repeat(41));
    await userEvent.click(confirm);
    expect(seen.agreed).toBe(0);
    expect(root.querySelector("wt-input")?.error).toBe(t("table.name_too_long"));
    await userEvent.fill(page.getByRole("textbox"), " ".repeat(3));
    expect(confirm.disabled).toBe(true);
    expect(root.querySelector("wt-input")?.error).toBe("Enter a name for collection");
    await userEvent.fill(page.getByRole("textbox"), "  Jo  ");
    await userEvent.click(confirm);
    expect(seen.agreed).toBe(1);
    expect(check).toMatchObject({ label: "Jo", dining: "takeaway" });
  });

  it("shows the slip on numbered Send and allows cancelling without an agreement", async () => {
    const { el } = await mount({
      check: { heading: "Send 2 dishes", action: "Send 2", numberedSend: true },
    });
    const seen = captured(el).seen;
    expect(words(el.shadowRoot!.querySelector("wt-step-sheet"))).toContain(
      "A number slip prints for the customer.",
    );
    expect(el.shadowRoot!.querySelector("wt-input, wt-choice-tile")).toBeNull();
    await userEvent.click(page.getByRole("button", { name: "Cancel" }));
    expect(seen).toEqual({ removed: 0, rest: 0, agreed: 0, cancelled: 1 });
  });
});
