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

it("at till width in Spanish, the Counter order's back link shows its whole word", async () => {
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
  const label = bar.shadowRoot!.querySelector<HTMLElement>(".back-label")!;
  expect(currentLocale()).toBe("es-ES");
  expect(label.textContent).toBe(t("tab.counter"));
  expect(label.clientWidth).toBeGreaterThan(0);
  expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
  const back = bar.shadowRoot!.querySelector(".back")!.getBoundingClientRect();
  const heading = bar.shadowRoot!.querySelector("h2")!.getBoundingClientRect();
  expect(back.right).toBeLessThanOrEqual(heading.left);
});
