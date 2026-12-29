import "../src/till-app.js";
import { cash, wholeCard, stubApi, flush, lock, resetBillPayDrafts } from "./bill-pay-app.js";
import { afterEach, beforeEach, expect, vi, type Mock } from "vitest";
import { BUILD_CHANGED_EVENT } from "@waitron/diagnostics";
import { cleanupWidgets, mountWidget } from "../src/widgets/test-helpers.js";
import type { TillApp } from "../src/till-app.js";
import { setLocale } from "../src/i18n/t.js";
import type { TillApi } from "../src/api/client.js";
import type { BillPaymentAsk, BillPaymentRequest } from "../src/api/payments-api.js";
import { usePressClock } from "../src/widgets/early-press.test-helpers.js";

usePressClock();

export let api: TillApi;

export function setApi(overrides: Record<string, unknown>) {
  api = stubApi(overrides);
}

export async function mountApp(overrides: Record<string, unknown> = {}, theme?: "light" | "dark") {
  const { smallScreen = false, ...apiOverrides } = overrides;
  setApi(apiOverrides);
  return mountWidget<TillApp>("till-app", { api, smallScreen: smallScreen === true }, theme);
}

export const sent = (): BillPaymentRequest[] =>
  vi.mocked(api.takeBillPayment).mock.calls.map(([, request]) => request);

/** A card figure for the whole bill asks nothing on Pay; the cash pays a share, so the
 * confirmation opens to ask about the payer's own receipt. */
export const cashShareOfWholeCard = () =>
  vi.fn(async (_id: string, ask: BillPaymentAsk) =>
    ask.method === "cash" ? cash("40.00", "10.00") : wholeCard,
  );

/** Pay for items' preview of `applied` in cash, with `change`. */
export const itemsPreview = (applied: string, change: string) => ({
  total: applied,
  applied,
  tip: "0.00",
  change,
});

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);

export function idleActivity(): Record<
  "configure" | "noteInteraction" | "reacquire" | "start" | "stop",
  Mock
> {
  return {
    configure: vi.fn(),
    noteInteraction: vi.fn(),
    reacquire: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  };
}

export async function signOutIdle(
  el: TillApp,
  activity: ReturnType<typeof idleActivity>,
): Promise<void> {
  const config = activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void };
  config.onIdle();
  await flush(el);
  expect(lock(el)).not.toBeNull();
}

export function buildChanged(): void {
  window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
}

export function unloadGuarded(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

export function updateBar(el: TillApp): HTMLElement | null {
  return el.shadowRoot!.querySelector("wt-banner[data-test=update-bar]");
}

export const acme = {
  taxId: "B12345678",
  legalName: "Acme SL",
  address: "1 Main Street, 28013 Madrid, Madrid",
  countryCode: "ES",
};
