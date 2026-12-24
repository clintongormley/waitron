import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { STATION_COLUMNS } from "../state/kitchen-columns.js";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  mountWidget,
  pageAt,
  resetPage,
  textRects,
} from "./test-helpers.js";
import { TillStationQueue } from "./station-queue.js";
import {
  allergyBlock,
  allergyNotice,
  allergyQueue,
  correctedBlock,
} from "../../test/kitchen-allergy-fixtures.js";

const locale = currentLocale();
beforeEach(async () => {
  await page.viewport(1280, 900);
});
afterEach(resetPage);
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

describe("A669 boards station", () => {
  it("names a phone guest in the station language", async () => {
    setLocale("es-ES");
    const group = allergyQueue();
    group.items[0]!.allergy = { ...allergyBlock, who: "Online 2" };
    group.heldAllergies = [{ who: "Online 1", allergens: { milk: {} } }];
    group.items = [
      { ...group.items[0]!, phase: "held", state: "queued", requestedAt: null, firedAt: null },
    ];
    const { el } = await mountWidget<TillStationQueue>("till-station-queue", { groups: [group] });
    expect(el.shadowRoot!.querySelector("[data-kitchen-allergy]")?.textContent).toContain(
      t("table.online") + " 2",
    );
    expect(el.shadowRoot!.querySelector(".table-allergy")?.textContent).toContain(
      t("table.online") + " 1",
    );
  });

  it("keeps the saved dish warning beside current guests only on fully held cards", async () => {
    const group = allergyQueue();
    const held = {
      ...group.items[0]!,
      phase: "held" as const,
      state: "queued" as const,
      requestedAt: null,
      firedAt: null,
    };
    const order = {
      ...group,
      heldAllergies: [{ who: "May", allergens: { milk: {} } }],
      items: [held],
    };
    const { el } = await mountWidget<TillStationQueue>("till-station-queue", { groups: [order] });
    const root = el.shadowRoot!;
    expect(root.querySelectorAll("[data-group-held]")).toHaveLength(1);
    expect(root.querySelector("[data-group-held]")?.textContent).toContain("Held by the waiter");
    expect(root.querySelector(".table-allergy")?.textContent).toContain("May: milk");
    expect(root.querySelector("[data-kitchen-allergy]")?.textContent).toContain(allergyBlock.who);
    el.groups = [{ ...order, items: [held, group.items[1]!] }];
    await el.updateComplete;
    expect(root.querySelector(".table-allergy")).toBeNull();
  });

  it("marks only the assigned card in a merged queue", async () => {
    const group = allergyQueue();
    const { el } = await mountWidget<TillStationQueue>("till-station-queue", {
      groups: [
        { ...group, stationId: "grill", items: [group.items[0]!] },
        {
          ...group,
          orderId: "bill-2",
          orderNumber: 13,
          stationId: "bar",
          items: [group.items[1]!],
        },
      ],
      stationNames: new Map([
        ["grill", "Grill"],
        ["bar", "Bar"],
      ]),
    });
    const ticked = el.shadowRoot!.querySelector('[data-item="ticked"]')!;
    const unticked = el.shadowRoot!.querySelector('[data-item="unticked"]')!;
    expect(
      ticked.closest(".ticket")!.querySelector(".ticket-meta > .station-tag")!.textContent,
    ).toBe("Grill");
    expect(
      unticked.closest(".ticket")!.querySelector(".ticket-meta > .station-tag")!.textContent,
    ).toBe("Bar");
    expect(ticked.closest(".ticket")!.querySelector("[data-allergy-marker]")).not.toBeNull();
    expect(unticked.closest(".ticket")!.querySelector("[data-allergy-marker]")).toBeNull();
    const meta = ticked.closest(".ticket")!.querySelector(".ticket-meta")!;
    const centres = [".station-tag", ".number", "[data-allergy-marker]"].map((selector) => {
      const rect = meta.querySelector(selector)!.getBoundingClientRect();
      return rect.y + rect.height / 2;
    });
    expect(Math.max(...centres) - Math.min(...centres)).toBeLessThan(1);
    expect(ticked.closest("[data-card]")).not.toBe(unticked.closest("[data-card]"));
  });

  it.each(["es-ES", "es-MX"])(
    "keeps the marker and captured Spanish block together in %s",
    async (language) => {
      setLocale(language);
      const { el } = await mountWidget<TillStationQueue>("till-station-queue", {
        groups: [allergyQueue()],
      });
      expect(
        el.shadowRoot!.querySelector("[data-allergy-marker]")!.getAttribute("aria-label"),
      ).toBe(t("kitchen_allergy.marker", "es"));
      const instructions = el.shadowRoot!.querySelector("[data-kitchen-allergy]");
      expect(instructions).not.toBeNull();
      expect(instructions!.textContent).toContain(allergyBlock.labels.es.avoids[0]!.toLowerCase());
    },
  );

  it("falls back to the captured English text, with no note or clash invented", async () => {
    setLocale("fr-FR");
    const group = allergyQueue();
    group.items[0]!.allergy = {
      ...allergyBlock,
      note: null,
      clashes: {},
      labels: { ...allergyBlock.labels, en: { avoids: ["Old captured label"], clashes: [] } },
    };
    const { el } = await mountWidget<TillStationQueue>("till-station-queue", {
      groups: [group],
    });
    const block = el.shadowRoot!.querySelector("[data-kitchen-allergy]");
    expect(block).not.toBeNull();
    expect(block!.textContent).toContain("For Window <guest> {allergens}");
    expect(block!.textContent).toContain("Allergies: old captured label");
    expect(block!.querySelector(".kitchen-allergy-note, .kitchen-allergy-clash")).toBeNull();
  });

  for (const language of ["en", "es"] as const)
    it(`shows frozen instructions only on the assigned dish in ${language}`, async () => {
      setLocale(language);
      const group = allergyQueue();
      const { el } = await mountWidget<TillStationQueue>("till-station-queue", {
        groups: [group],
      });
      const line = el.shadowRoot!.querySelector('[data-item="ticked"]')!;
      const instructions = line.querySelector("[data-kitchen-allergy]");
      expect(instructions).not.toBeNull();
      expect(instructions!.textContent).toContain(allergyBlock.who);
      expect(line.textContent).toContain(allergyBlock.labels[language].avoids[0]!.toLowerCase());
      expect(instructions!.querySelector(".kitchen-allergy-clash")).toBeNull();
      expect(instructions!.querySelector(".kitchen-allergy-note svg")).not.toBeNull();
      expect(line.textContent).toContain(allergyBlock.note);
      expect(line.textContent).toContain("Dish's own note");
      expect(line.querySelector("script, guest")).toBeNull();
      expect(
        el.shadowRoot!.querySelector('[data-item="unticked"] [data-kitchen-allergy]'),
      ).toBeNull();
      const markers = el.shadowRoot!.querySelectorAll("[data-allergy-marker]");
      expect(markers).toHaveLength(1);
      expect(markers[0]!.textContent).toBe(language === "es" ? "Alergia" : "Allergy");
      expect(markers[0]!.getAttribute("aria-label")).toBe(t("kitchen_allergy.marker"));
      expect(
        line.closest("[data-card]")!.querySelector(".ticket-head [data-allergy-marker]"),
      ).not.toBeNull();
      group.items[0]!.allergy = null;
      el.groups = [{ ...group }];
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("[data-allergy-marker]")).toBeNull();
    });

  it.each(["light", "dark"] as const)(
    "uses the danger token and accessible markers in %s",
    async (theme) => {
      const group = allergyQueue();
      group.items[0]!.allergy = { ...allergyBlock, sentAnyway: true };
      const { el, host } = await mountWidget<TillStationQueue>(
        "till-station-queue",
        {
          groups: [group],
          notices: [allergyNotice("changed"), allergyNotice("removed")],
        },
        theme,
      );
      const block = el.shadowRoot!.querySelector<HTMLElement>("[data-kitchen-allergy]");
      expect(block).not.toBeNull();
      host.style.setProperty("--wt-color-danger", "rgb(171, 32, 69)");
      expect(getComputedStyle(block!).color).toBe("rgb(171, 32, 69)");
      const dishBlock = el.shadowRoot!.querySelector(
        '[data-item="ticked"] [data-kitchen-allergy]',
      )!;
      expect(getComputedStyle(dishBlock).fontSize).toBe("19px");
      expect(getComputedStyle(dishBlock).fontWeight).toBe("800");
      const flag = dishBlock.querySelector(".kitchen-allergy-clash")!;
      expect(flag.textContent).toBe("Sent anyway");
      expect(getComputedStyle(flag).fontSize).toBe("16px");
      expect(getComputedStyle(flag).color).toBe("rgb(171, 32, 69)");
      expect(getComputedStyle(dishBlock.querySelector(".kitchen-allergy-note")!).color).toBe(
        getComputedStyle(el.shadowRoot!.querySelector("[data-item-customisation] [data-note]")!)
          .color,
      );
      host.style.removeProperty("--wt-color-danger");
      await expectNoA11yViolations(host);
    },
  );

  it.each([true, false])(
    "gives a finished dish's allergy and its note room above Undo with Overview %s",
    async (overview) => {
      setLocale("en");
      await pageAt(1024, 844);
      const group = allergyQueue();
      const finished = group.items[1]!;
      finished.name = "HAKE";
      finished.allergy = {
        who: "Seat 2",
        allergens: { gluten: { kinds: ["wheat"] } },
        note: "Check the sauce ingredients before plating.",
        clashes: {},
        labels: {
          en: { avoids: ["Cereals containing gluten (Wheat)"], clashes: [] },
          es: { avoids: ["Cereales que contienen gluten (Trigo)"], clashes: [] },
        },
      };
      const { el } = await mountWidget<TillStationQueue>("till-station-queue", {
        groups: [group],
        columns: {
          ...STATION_COLUMNS,
          hidden: overview ? STATION_COLUMNS.hidden : [...STATION_COLUMNS.hidden, "overview"],
        },
      });
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("[data-overview]") !== null).toBe(overview);
      const row = el.shadowRoot!.querySelector('[data-item="unticked"]')!;
      const undo = row.querySelector("[data-undo-dish]")!;
      const warning = row.querySelector("[data-kitchen-allergy]")!;
      expect(getComputedStyle(warning).fontSize).toBe("19px");
      expect(getComputedStyle(warning).fontWeight).toBe("800");

      const heading = [...warning.children[1]!.childNodes].find(
        (node) => node.nodeType === Node.TEXT_NODE,
      )!;
      expect(warning.firstElementChild!.textContent).toBe("For Seat 2");
      expect(heading.textContent).toBe("Allergies: cereals containing gluten (wheat)");
      const card = row.closest("[data-card]")!.getBoundingClientRect();
      const range = document.createRange();
      for (const word of heading.textContent!.matchAll(/\S+/g)) {
        range.setStart(heading, word.index);
        range.setEnd(heading, word.index + word[0].length);
        expect(range.getClientRects(), word[0]).toHaveLength(1);
        const bounds = range.getBoundingClientRect();
        expect(bounds.left, word[0]).toBeGreaterThanOrEqual(card.left);
        expect(bounds.right, word[0]).toBeLessThanOrEqual(card.right);
      }

      const note = warning.querySelector(".kitchen-allergy-note")!;
      expect(note.querySelector("span")!.lastChild!.textContent).toBe(
        "Check the sauce ingredients before plating.",
      );
      for (const bounds of textRects(note)) {
        expect(bounds.right).toBeLessThanOrEqual(card.right);
      }
      expect(undo.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        note.getBoundingClientRect().bottom,
      );
    },
  );

  it("shows only the correction in its notice and acknowledges the exact id by keyboard", async () => {
    setLocale("en");
    const { el } = await mountWidget<TillStationQueue>("till-station-queue", {
      groups: [allergyQueue()],
      notices: [allergyNotice("changed"), allergyNotice("removed")],
    });
    const changed = el.shadowRoot!.querySelector('[data-notice="allergy-changed"]')!;
    const removed = el.shadowRoot!.querySelector('[data-notice="allergy-removed"]')!;
    expect(changed.querySelectorAll("[data-note] > svg")).toHaveLength(2);
    expect(changed.textContent).toContain("Dish's own note");
    expect(changed.textContent!.indexOf("Dish's own note")).toBeLessThan(
      changed.textContent!.indexOf(correctedBlock.who),
    );
    const warning = changed.querySelector(".notice-kind svg[data-danger-icon]");
    expect(warning?.getBoundingClientRect().width).toBe(16);
    el.textScale = 1.3;
    await el.updateComplete;
    expect(warning?.getBoundingClientRect().width).toBeCloseTo(16 * 1.3, 1);
    expect(changed.textContent).toContain("Allergy changed");
    expect(changed.textContent).toContain(correctedBlock.who);
    expect(changed.textContent).not.toContain(allergyBlock.who);
    expect(removed.textContent).toContain("Allergy removed");
    expect(removed.querySelector("[data-kitchen-allergy]")).toBeNull();
    const ack = vi.fn();
    const advance = vi.fn();
    el.addEventListener("acknowledge-notice", ack);
    el.addEventListener("advance-item", advance);
    const button = changed
      .querySelector<HTMLElement>("wt-button")!
      .shadowRoot!.querySelector<HTMLButtonElement>("button")!;
    button.focus();
    await userEvent.keyboard("{Enter}");
    expect(ack).toHaveBeenCalledTimes(1);
    expect((ack.mock.calls[0]![0] as CustomEvent).detail).toEqual({ noticeId: "allergy-changed" });
    expect(advance).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector('[data-item="ticked"]')!.textContent).toContain(
      allergyBlock.who,
    );
  });
});
