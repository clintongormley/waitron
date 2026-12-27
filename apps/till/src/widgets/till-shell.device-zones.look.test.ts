import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, menuOpen, mountWidget } from "./test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import type { TillShell } from "./till-shell.js";
import type { TillFloorScreen } from "../screens/till-floor-screen.js";
import type { TableState } from "../api/floor-api.js";
import { table } from "../../test/allergy-app-fixture.js";
import "../till-app.js";
import "./till-shell.js";
import "../screens/till-floor-screen.js";

const originalLocale = currentLocale();
const originalWidth = innerWidth,
  originalHeight = innerHeight;
afterEach(async () => {
  cleanupWidgets();
  setLocale(originalLocale);
  await page.viewport(originalWidth, originalHeight);
});

// Page padding can keep the bar under 800 px when the window reaches the wide breakpoint.
it.each([
  [800, 1280, 2],
  [844, 390, 24],
])(
  "keeps the Counter Tables button compact and aligned at %i × %i with %i px page padding",
  async (width, height, sidePadding) => {
    await page.viewport(width, height);
    const { el, host } = await mountWidget<TillShell>("till-shell", {
      activeScreen: "counter",
      counterZones: [{ id: "bar", name: "Downstairs bar" }],
      selectedCounterZoneId: "bar",
    });
    host.style.paddingInline = `${sidePadding}px`;
    await vi.waitFor(() => {
      const footer = el.shadowRoot!.querySelector("[data-floor-bar]")!.getBoundingClientRect();
      const tables = el
        .shadowRoot!.querySelector("[data-floor-bar] > button")!
        .getBoundingClientRect();
      expect(tables.width).toBe(width < height ? 93 : 98);
      expect(footer.right - tables.left).toBe(width < height ? 384 : 404);
    });
  },
);

it("frosts the page to both sides of the window at 1024 × 768, its panels kept to the page's padding", async () => {
  await page.viewport(1024, 768);
  const { el, host } = await mountWidget<TillShell>("till-shell", {
    activeScreen: "counter",
    operatorName: "Ana",
    counterZones: [{ id: "bar", name: "Downstairs bar" }],
    selectedCounterZoneId: "bar",
  });
  host.style.setProperty("--wt-page-padding", "24px");
  {
    const selector = ".floor-menu";
    const menu = el.shadowRoot!.querySelector(`[data-floor-bar] ${selector}`)!;
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    const popup = menu.shadowRoot!.querySelector("[popover]")!;
    await vi.waitFor(() => expect(popup.matches(":popover-open")).toBe(true));
    const { left, width } = getComputedStyle(popup, "::before");
    expect([left, width], selector).toEqual(["0px", "1024px"]);
    expect(getComputedStyle(popup).paddingInline, selector).toBe("24px");
    await userEvent.keyboard("{Escape}");
  }
});

for (const locale of ["en-GB", "es-ES"]) {
  for (const theme of ["light", "dark"] as const) {
    for (const width of [390, 1280]) {
      it(`Tables and Floor bottom bar fit ${locale}/${theme}/${width}`, async () => {
        setLocale(locale);
        await page.viewport(width, 844);
        expect(innerWidth).toBe(width);
        const { el } = await mountWidget<TillShell>(
          "till-shell",
          {
            activeScreen: "floor",
            operatorName: "Ana",
            counterZones: [
              { id: "bar", name: locale === "en-GB" ? "Bar" : "Barra" },
              { id: "shop", name: "Deli" },
            ],
            selectedCounterZoneId: "bar",
          },
          theme,
        );
        const floor = document.createElement("till-floor-screen") as TillFloorScreen;
        Object.assign(floor, {
          canChangeToday: true,
          zones: [
            {
              id: "room",
              name: locale === "en-GB" ? "Dining room" : "Comedor",
              displayOrder: 0,
              active: true,
              closed: false,
              closesAt: null,
              hasPlan: true,
              layoutSetName: null,
              layoutDue: null,
              serviceMode: "table_tab",
            },
            {
              id: "garden",
              name: locale === "en-GB" ? "Outside terrace" : "Terraza exterior",
              displayOrder: 1,
              active: true,
              closed: false,
              closesAt: null,
              hasPlan: true,
              layoutSetName: null,
              layoutDue: null,
              serviceMode: "table_tab",
            },
          ],
          tables: [
            {
              id: "table",
              label: "1",
              shortName: "1",
              zoneId: "room",
              state: "free",
              condition: "free",
              hasOpenTab: false,
              pendingDeliveries: 0,
              pendingToServe: 0,
              readyToServe: 0,
              timingBand: "fresh",
              nextReservation: null,
              signals: [],
              party: null,
              today: {
                placement: { x: 2, y: 3, width: 8, height: 8, shape: "rect", rotation: 0 },
                seats: 4,
                fixed: false,
                takenOff: false,
                joinId: null,
                joinSeats: null,
                zoneRevision: 0,
              },
            } satisfies TableState,
          ],
        });
        el.appendChild(floor);
        await floor.updateComplete;
        const footer = () => el.shadowRoot!.querySelector<HTMLElement>("[data-floor-bar]");
        await vi.waitFor(() => expect(footer()).not.toBeNull());
        const actions = footer()!.querySelector('wt-row-actions[data-test="more-menu"]')!;
        expect(footer()!.querySelector("[data-view-toggle]")).toBeNull();
        expect(floor.shadowRoot!.querySelector("wt-floor-map")).not.toBeNull();
        await page
          .getByRole("button", { name: actions.getAttribute("label")!, exact: true })
          .click();
        const popupOpen = () => menuOpen(actions);
        expect(popupOpen()).toBe(true);
        await userEvent.keyboard("{Escape}");
        expect(popupOpen()).toBe(false);
        const tables = footer()!.querySelector("button")!;
        const controlRow = footer()!.getBoundingClientRect();
        expect(controlRow.right).toBeLessThanOrEqual(width);
        expect(controlRow.top).toBeGreaterThan(floor.getBoundingClientRect().top);
        expect(actions.getBoundingClientRect().width).toBe(tables.getBoundingClientRect().width);
        if (width >= 800) expect(tables.getBoundingClientRect().width).toBe(98);
        const mid = (element: Element) => {
          const { top, height } = element.getBoundingClientRect();
          return top + height / 2;
        };
        expect(Math.abs(mid(actions) - mid(tables))).toBeLessThan(1);
        await page.screenshot({
          path: `__screenshots__/a740-zones/floor-${locale}-${theme}-${width}.png`,
        });
      });
    }
  }
}

it("fits all eight tables and shows a one-line Spanish hint when zoomed on landscape Floor", async () => {
  setLocale("es-ES");
  await page.viewport(700, 390);
  const { el } = await mountWidget<TillShell>("till-shell", {
    activeScreen: "floor",
    formFactor: "phone-portrait",
    operatorName: "Ana",
  });
  el.style.position = "fixed";
  el.style.inset = "24px";
  el.style.height = "auto";
  el.style.setProperty("--wt-page-padding", "24px");
  const floor = document.createElement("till-floor-screen");
  floor.zones = [
    {
      id: "z1",
      name: "Dining room",
      displayOrder: 0,
      active: true,
      closed: false,
      hasPlan: true,
      layoutSetName: "Dinner",
      serviceMode: "table_tab",
      closesAt: null,
      layoutDue: null,
    },
  ];
  floor.tables = Array.from({ length: 8 }, (_, index) => ({
    ...table(`t${index + 1}`, String(index + 1), null),
    today: {
      placement: {
        x: (index % 2) * 4,
        y: index < 6 ? Math.floor(index / 2) * 3 : 13,
        width: 2,
        height: 2,
        shape: index === 0 ? "round" : "rect",
        rotation: 0,
      },
      seats: 4,
      fixed: false,
      takenOff: false,
      joinId: null,
      joinSeats: null,
      zoneRevision: 0,
    },
  }));
  el.append(floor);
  await floor.updateComplete;
  const host = floor.shadowRoot!.querySelector("wt-floor-map")!;
  await vi.waitFor(() => expect(host.tableOpener("t1")).not.toBeNull());
  const area = host.getBoundingClientRect();
  const drawn = [...host.shadowRoot!.querySelectorAll('[part="shape"]')];
  expect(drawn).toHaveLength(8);
  expect(drawn.every((shape) => shape.getBoundingClientRect().bottom < area.bottom)).toBe(true);
  expect(host.shadowRoot!.querySelector(".pan-hint")).toBeNull();
  host.dispatchEvent(
    new WheelEvent("wheel", {
      ctrlKey: true,
      deltaY: -110,
      clientX: area.x + area.width / 2,
      clientY: area.y,
    }),
  );
  await vi.waitFor(() => {
    const map = floor.shadowRoot!.querySelector("wt-floor-map")!.shadowRoot!;
    const plan = map.querySelector(".plan")!.getBoundingClientRect();
    const hint = map.querySelector(".pan-hint");
    expect(hint).not.toBeNull();
    const hintBox = hint!.getBoundingClientRect();
    const visible = Array.from(map.querySelectorAll('[part="shape"]'), (shape) =>
      shape.getBoundingClientRect(),
    ).filter(
      (box) =>
        box.left >= plan.left &&
        box.right <= plan.right &&
        box.top >= plan.top &&
        box.bottom <= plan.bottom,
    );
    expect(visible.length).toBeGreaterThanOrEqual(6);
    for (const box of visible) {
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      expect(
        hintBox.right <= box.left ||
          hintBox.left >= box.right ||
          hintBox.bottom <= box.top ||
          hintBox.top >= box.bottom,
      ).toBe(true);
    }
    const text = document.createRange();
    text.selectNodeContents(hint!);
    expect(text.getClientRects()).toHaveLength(1);
    expect(hint!.textContent!.trim().length).toBeLessThanOrEqual(23);
  });
});
