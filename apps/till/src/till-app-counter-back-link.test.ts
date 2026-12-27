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

it("at till width in Spanish, Tables on the bar leaves the Counter order", async () => {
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
  expect(bar.shadowRoot!.querySelector(".back wt-button")).toBeVisible();
  const home = shell.shadowRoot!.querySelector<HTMLButtonElement>("[data-floor-bar] > button")!;
  expect(home.textContent!.trim()).toBe(t("tab.floor"));
  expect(bar.shadowRoot!.querySelector(".back-label")).toBeNull();
  expect(counter.shadowRoot!.querySelector("#counter-title")!.textContent!.trim()).toBe(
    t("counter.floor_new"),
  );
  expect(shell.shadowRoot!.querySelector("[data-floor-bar]")).toBeVisible();
  expect(home).toBeVisible();
  home.click();
  await flush(el);
  expect(el.shadowRoot!.querySelector("till-floor-screen")).toBeVisible();
  expect(shell.shadowRoot!.querySelector('[data-test="more-menu"]')).toBeVisible();
});
