import { afterEach, beforeEach, expect, it } from "vitest";
import { emit, flush, lock, resetBillPayDrafts, stubApi } from "../test/bill-pay-app.js";
import {
  cleanupWidgets,
  mountWidget,
  pageAt,
  resetPage,
  startCounterBasket,
} from "./widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import type { TillApp } from "./till-app.js";
import type { TillApi } from "./api/client.js";
import "./till-app.js";

beforeEach(async () => {
  await pageAt(1024, 768);
  setLocale("es-ES");
  resetBillPayDrafts();
});
afterEach(async () => {
  cleanupWidgets();
  setLocale("en");
  await resetPage();
});

it("at till width in Spanish, the Counter house names the zone and brings back the list controls", async () => {
  const api = stubApi();
  const { el } = await mountWidget<TillApp>("till-app", { api: api as unknown as TillApi });
  await flush(el);
  emit(lock(el), "logged-in", {
    personId: "p1",
    displayName: "Alex",
    permissions: [],
    locale: "es-ES",
  });
  await flush(el);
  await startCounterBasket(el);
  await flush(el);

  const counter = el.shadowRoot!.querySelector("till-counter-screen")!;
  const basket = counter.shadowRoot!.querySelector("till-basket")!;
  const bar = basket.shadowRoot!.querySelector("wt-top-bar")!;
  await bar.updateComplete;
  const shell = el.shadowRoot!.querySelector("till-shell")!;
  expect(currentLocale()).toBe("es-ES");
  expect(counter.zoneName).not.toBe("");
  const home = bar.shadowRoot!.querySelector<HTMLElement>(".back wt-button")!;
  expect(home.querySelector('wt-icon[name="home"]')).toBeVisible();
  expect(home.getAttribute("aria-label")).toBe(counter.zoneName);
  expect(bar.shadowRoot!.querySelector(".back-label")).toBeNull();
  expect(counter.shadowRoot!.querySelector("#counter-title")!.textContent!.trim()).toBe(
    t("counter.floor_new"),
  );
  expect(shell.shadowRoot!.querySelector("[data-floor-bar]")).toBeVisible();
  expect(home.getBoundingClientRect().right).toBeLessThanOrEqual(
    bar.shadowRoot!.querySelector("h2")!.getBoundingClientRect().left,
  );
  home.click();
  await flush(el);
  expect(counter.shadowRoot!.querySelector("till-counter-floor")).toBeVisible();
  expect(shell.shadowRoot!.querySelector('[data-test="more-menu"]')).toBeVisible();
});
