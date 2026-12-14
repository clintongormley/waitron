import { page } from "vitest/browser";
import { LiveData } from "@waitron/dashboard-kit";
import {
  cleanupWidgets,
  firstInAlertRows,
  mountWidget,
  textInAlertRows,
} from "../widgets/test-helpers.js";
import type { DashboardApi } from "../api/client.js";
import type { AlertView } from "../api/servers-api.js";
import { AlertsScreen } from "../screens/alerts-screen.js";
import { afterEach, expect, it, vi } from "vitest";
import { codeMessage } from "./codes.js";
import { setLocale } from "./t.js";
import { alertMessage } from "./alerts.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

const refusalEn =
  "A check failed and the new invoice record was not saved. This is a fault in Waitron.";
const refusalEs =
  "Una comprobación ha fallado y no se ha guardado el nuevo registro de facturación. Es un fallo de Waitron.";

it.each([
  ["en", refusalEn],
  ["en-GB", refusalEn],
  ["es", refusalEs],
  ["es-ES", refusalEs],
])("explains a fingerprint refusal in %s without exposing context", (locale, sentence) => {
  expect(codeMessage("fiscal.fingerprint_mismatch", locale)).toBe(sentence);
  expect(codeMessage("unknown.fingerprint_test", locale)).not.toBe(sentence);
  expect(codeMessage("unknown.fingerprint_test", locale)).not.toContain("unknown.");
});

it.each([
  ["en", "Invoice action refused: fingerprint check failed."],
  ["en-GB", "Invoice action refused: fingerprint check failed."],
  ["es", "Operación de factura rechazada: ha fallado la comprobación de la huella."],
  ["es-ES", "Operación de factura rechazada: ha fallado la comprobación de la huella."],
])("explains the refusal incident in %s without internal context", (locale, sentence) => {
  expect(alertMessage("fiscal.fingerprint_mismatch", { internal: "hidden" }, locale)).toBe(
    sentence,
  );
  expect(alertMessage("unknown.fingerprint_test", {}, locale)).not.toBe(sentence);
});

it.each(
  ["en-GB", "es-ES"].flatMap((locale) =>
    (["light", "dark"] as const).flatMap((theme) =>
      [390, 1280].map((width) => ({ locale, theme, width })),
    ),
  ),
)("shows the incident at $width in $locale/$theme", async ({ locale, theme, width }) => {
  await page.viewport(width, 900);
  setLocale(locale);
  history.replaceState(null, "", "/alerts");
  for (const key of ["waitron.alerts.open.table", "waitron.alerts.handled.table"]) {
    sessionStorage.removeItem(key);
    localStorage.removeItem(`${key}:columns`);
  }
  const incident: AlertView = {
    key: "incident:fingerprint",
    kind: "event",
    code: "fiscal.fingerprint_mismatch",
    params: {},
    severity: "error",
    since: "2026-10-22T09:00:00Z",
    area: "fiscal",
  };
  const api = {
    liveData: new LiveData(),
    listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [incident] }),
    listHandledAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [] }),
  } as unknown as DashboardApi;
  try {
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api }, theme);
    const table = () => el.shadowRoot!.querySelector('[data-test="open-alerts-table"]')?.shadowRoot;
    await vi.waitFor(() =>
      expect(textInAlertRows(table() ?? document.createElement("p"))).toContain(
        alertMessage(incident.code, {}),
      ),
    );
    const message = firstInAlertRows(table()!, '[part="alert-message"], [data-test="alert-item"]')!;
    expect(message.textContent).not.toContain(incident.code);
    expect(message.getBoundingClientRect().width).toBeGreaterThan(0);
    expect(el.getBoundingClientRect().right).toBeLessThanOrEqual(width);
    await page.screenshot({ path: `__screenshots__/a1003-alert-${locale}-${theme}-${width}.png` });
  } finally {
    await page.viewport(1280, 900);
  }
});
