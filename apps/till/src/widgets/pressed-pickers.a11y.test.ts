import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { TillApi } from "../api/client.js";
import type { Station } from "../api/kitchen-api.js";
import type { TillProduct } from "../api/menu-api.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { WorkingOrderStore } from "../state/working-order.js";
import type { TillStationScreen } from "../screens/till-station-screen.js";
import type { TillTenderPay } from "./tender-pay.js";
import { deepActive } from "../../test/cash-pay.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import "../screens/till-station-screen.js";
import "./tender-pay.js";
import { pastEarlyPress, usePressClock } from "./early-press.test-helpers.js";

usePressClock();

const originalLocale = currentLocale();
const stations: Station[] = ["Kitchen", "Bar"].map((name, index) => ({
  id: `st-${index + 1}`,
  name,
  displayOrder: index,
  isDefault: index === 0,
  active: true,
  open: true,
  byHand: null,
  sendsTo: null,
  why: index === 0 ? "default" : "open",
}));
const coffee: TillProduct = {
  id: "coffee",
  name: "Coffee",
  customerName: { es: "Coffee for the customer" },
  pricingUnit: "each",
  unitPrice: "1.50",
  category: null,
  allergens: null,
};

afterEach(async () => {
  cleanupWidgets();
  setLocale(originalLocale);
  await page.viewport(1280, 768);
});

for (const locale of ["en", "es"]) {
  for (const theme of ["light", "dark"] as const) {
    describe(`${locale} ${theme}`, () => {
      for (const width of [390, 1280]) {
        it(`station picker exposes the selected radio at ${width}`, async () => {
          setLocale(locale);
          await page.viewport(width, 900);
          expect(window.innerWidth).toBe(width);
          const api = {
            listStations: vi.fn().mockResolvedValue(stations),
            getDeviceIdentity: vi.fn().mockResolvedValue({
              deviceId: "dev-1",
              formFactor: "till",
              name: "Till",
              kitchenScreens: [
                {
                  kind: "station",
                  available: true,
                  stations: stations.map(({ id, name }) => ({ id, name, available: true })),
                  zones: null,
                },
              ],
            }),
            getStationQueue: vi.fn().mockResolvedValue({ items: [], notices: [] }),
          } as unknown as TillApi;
          const { el, host } = await mountWidget<TillStationScreen>(
            "till-station-screen",
            { api },
            theme,
          );
          const picker = page
            .elementLocator(el)
            .getByRole("radiogroup", { name: t("station.pick") });
          await expect.poll(() => picker.getByRole("radio").elements()).toHaveLength(2);
          const first = picker
            .getByRole("radio", { name: stations[0]!.name })
            .element() as HTMLButtonElement;
          const second = picker.getByRole("radio", { name: stations[1]!.name }).element();
          expect(first.getAttribute("aria-checked")).toBe("true");
          expect(second.getAttribute("aria-checked")).toBe("false");
          await expectNoA11yViolations(host);
          await userEvent.click(second);
          await vi.waitFor(() => expect(second.getAttribute("aria-checked")).toBe("true"));
          expect(first.getAttribute("aria-checked")).toBe("false");
          first.focus();
          await userEvent.keyboard("{Enter}");
          await vi.waitFor(() => expect(first.getAttribute("aria-checked")).toBe("true"));
          expect(second.getAttribute("aria-checked")).toBe("false");
          await expectNoA11yViolations(host);
          await page.screenshot({
            path: `../../__screenshots__/a608/${locale}-${theme}-${width}-station.png`,
          });
        });

        it(`demo reader offers keyboard-accessible outcomes at ${width}`, async () => {
          setLocale(locale);
          await page.viewport(width, 900);
          expect(window.innerWidth).toBe(width);
          const store = new WorkingOrderStore();
          store.addProduct(coffee, "2");
          const { el, host } = await mountWidget<TillTenderPay>(
            "till-tender-pay",
            { store, cardProvider: "simulator" },
            theme,
          );
          pastEarlyPress();
          await userEvent.click(el.shadowRoot!.querySelector(".pay-card")!);
          const screen = page.elementLocator(el);
          const cancel = screen.getByRole("button", { name: t("bill_pay.cancel_reader") });
          await expect.poll(deepActive).toBe(cancel.element());
          await expectNoA11yViolations(host);
          for (const choice of ["captured", "declined", "attempting"] as const) {
            await userEvent.keyboard("{Tab}");
            const button = screen.getByRole("button", { name: t(`card.simulation_${choice}`) });
            await expect.poll(deepActive).toBe(button.element());
          }
        });
      }
    });
  }
}
