import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanupWidgets,
  expectActionsSideBySide,
  expectActionsStacked,
  expectNoA11yViolations,
  mountWidget,
  pageAt,
  resetPage,
  sizeActionsAsTheTill,
  usePhoneFont,
} from "./test-helpers.js";
import { setLocale } from "../i18n/t.js";
import "./late-send-dialog.js";
import "./station-choice-dialog.js";
import type { TillStationChoiceDialog } from "./station-choice-dialog.js";
import type { TillLateSendDialog } from "./late-send-dialog.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

const dishes = [
  { quantity: "2.000", name: "Omelette", unitName: null },
  { quantity: "0.320", name: "Ham", unitName: { en: "kg" }, soldInEach: false },
];

describe.each(["light", "dark"] as const)("till-late-send-dialog a11y (%s theme)", (theme) => {
  it.each<[string, TillLateSendDialog["periodNames"], TillLateSendDialog["purpose"]]>([
    ["one period", ["Lunch"], "send"],
    ["two periods", ["Breakfast", "Lunch"], "send"],
    ["two periods, park", ["Breakfast", "Lunch"], "save"],
    ["stored dishes", ["Lunch"], "stored"],
  ])("has no violations with %s", async (_state, periodNames, purpose) => {
    setLocale("es-ES");
    const { host } = await mountWidget<TillLateSendDialog>(
      "till-late-send-dialog",
      { dishes, periodNames, purpose },
      theme,
    );
    await expectNoA11yViolations(host);
  });
});

const stations: TillLateSendDialog["stations"] = [
  {
    stationId: "s-kitchen",
    name: "Kitchen",
    stopped: { at: Date.UTC(2026, 11, 6, 13, 45), timeZone: "Europe/Madrid" },
    dishes: [dishes[0]!],
  },
  { stationId: "s-bar", name: "Bar", stopped: null, dishes: [dishes[1]!] },
];

describe.each(["light", "dark"] as const)(
  "till-late-send-dialog by station a11y (%s theme)",
  (theme) => {
    it.each([
      ["one station", stations.slice(0, 1)],
      ["two stations", stations],
    ])("has no violations with %s and Send the rest", async (_state, shown) => {
      setLocale("es-ES");
      const { host, el } = await mountWidget<TillLateSendDialog>(
        "till-late-send-dialog",
        { dishes, stations: shown, purpose: "send", rest: true },
        theme,
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(el.shadowRoot!.querySelectorAll("[data-late-rest]")).toHaveLength(1);
      await expectNoA11yViolations(host);
    });
  },
);

describe.each(["light", "dark"] as const)(
  "till-late-send-dialog in a closed zone by station a11y (%s theme)",
  (theme) => {
    it.each([
      ["one station", stations.slice(0, 1)],
      ["two stations", stations],
    ])("has no violations with %s", async (_state, shown) => {
      setLocale("es-ES");
      const { host, el } = await mountWidget<TillLateSendDialog>(
        "till-late-send-dialog",
        {
          dishes,
          periodNames: ["Lunch"],
          stations: shown,
          closedZone: { zoneId: "z-terrace", closedZoneName: "Terraza", closesAt: "22:00" },
          purpose: "send",
        },
        theme,
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(el.shadowRoot!.querySelectorAll("section h3")).toHaveLength(shown.length);
      await expectNoA11yViolations(host);
    });
  },
);

describe("till-late-send-dialog's stations for a screen reader", () => {
  it("labels each station's list with its own heading", async () => {
    const { el } = await mountWidget<TillLateSendDialog>("till-late-send-dialog", {
      dishes,
      stations,
      purpose: "send",
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const labelled = [...el.shadowRoot!.querySelectorAll("section")].map((section) => {
      const heading = el.shadowRoot!.getElementById(section.getAttribute("aria-labelledby")!)!;
      return [heading.tagName, heading.textContent!.trim(), section.querySelectorAll("li").length];
    });
    expect(labelled).toEqual([
      ["H3", expect.stringMatching(/^Kitchen closed at \d\d:\d\d$/), 1],
      ["H3", "Bar closed", 1],
    ]);
  });
});

describe("till-late-send-dialog's buttons by width", () => {
  afterEach(resetPage);

  const tops = async (width: number) => {
    await pageAt(width, 844);
    const { el } = await mountWidget<TillLateSendDialog>("till-late-send-dialog", {
      dishes,
      stations,
      purpose: "send",
      rest: true,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    return [...el.shadowRoot!.querySelectorAll<HTMLElement>('[slot="footer"] wt-button')].map(
      (button) => {
        const box = button.getBoundingClientRect();
        return {
          top: Math.round(box.top),
          left: box.left,
          right: box.right,
          agreed: button.hasAttribute("data-late-agreed"),
        };
      },
    );
  };

  it("stacks the four buttons on a 390px phone, Cancel on top and the agreement at the bottom, each across the window", async () => {
    const boxes = await tops(390);
    expect(boxes).toHaveLength(4);
    for (const [index, box] of boxes.entries()) {
      if (index > 0) expect(box.top).toBeGreaterThan(boxes[index - 1]!.top);
      expect(box.left).toBe(boxes[0]!.left);
      expect(box.right).toBe(boxes[0]!.right);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(390);
    }
    expect(boxes.map((box) => box.agreed)).toEqual([false, false, false, true]);
  });

  it.each([
    [390, expectActionsStacked],
    [1280, expectActionsSideBySide],
  ] as const)(
    "at %i px puts Cancel first on the shared row, at the left",
    async (width, expectActions) => {
      await usePhoneFont();
      await pageAt(width, 844);
      const { el } = await mountWidget<TillLateSendDialog>("till-late-send-dialog", {
        dishes,
        stations,
        purpose: "send",
        rest: true,
      });
      sizeActionsAsTheTill(el);
      const row = el.shadowRoot!.querySelector('wt-form-actions[slot="footer"]')!;
      expect(row).not.toBeNull();
      await vi.waitFor(
        () =>
          expectActions(row, [
            "Cancel",
            "Remove them",
            "Send the rest",
            "Stations agreed — send all",
          ]),
        5_000,
      );
      expect(row.querySelector('[slot="cancel"]')).toBe(row.querySelector("wt-button"));
    },
  );

  it("keeps them on one row on a wide screen", async () => {
    const boxes = await tops(1280);
    expect(new Set(boxes.map((box) => box.top)).size).toBe(1);
  });
});

describe("till-late-send-dialog on a 390px phone", () => {
  afterEach(resetPage);

  it.each(["send", "save"] as const)(
    "keeps each footer button inside the screen (%s)",
    async (purpose) => {
      await pageAt(390, 844);
      setLocale("es-ES");
      const { el } = await mountWidget<TillLateSendDialog>("till-late-send-dialog", {
        dishes,
        periodNames: ["Breakfast", "Lunch"],
        purpose,
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
      const buttons = [
        ...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-late-remove], [data-late-agreed]"),
      ];
      expect(buttons).toHaveLength(2);
      expect(window.innerWidth).toBe(390);
      for (const button of buttons) {
        const box = button.getBoundingClientRect();
        expect(box.width).toBeGreaterThan(0);
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(window.innerWidth);
      }
    },
  );
});

describe("till-late-send-dialog's width on a 390px phone", () => {
  afterEach(resetPage);

  const windowWidth = (el: HTMLElement) =>
    el
      .shadowRoot!.querySelector("wt-dialog")!
      .shadowRoot!.querySelector("dialog")!
      .getBoundingClientRect().width;

  it("is as wide as the till's station choice window, whatever its words", async () => {
    await pageAt(390, 844);
    const { el: choice } = await mountWidget<TillStationChoiceDialog>(
      "till-station-choice-dialog",
      { dishName: "Omelette", stations: [] },
    );
    const house = windowWidth(choice);
    cleanupWidgets();
    const { el } = await mountWidget<TillLateSendDialog>("till-late-send-dialog", {
      dishes: [dishes[0]!],
      stations: stations.slice(0, 1),
      purpose: "send",
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(house).toBeGreaterThan(300);
    expect(windowWidth(el)).toBeCloseTo(house, 0);
  });
});
