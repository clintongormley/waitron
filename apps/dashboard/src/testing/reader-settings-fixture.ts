import { expect } from "vitest";
import { page } from "vitest/browser";
import type { ReaderRow } from "../api/payments-api.js";
import { t } from "../i18n/t.js";
import { deep, mountReceiptApp } from "./department-receipt-app-fixture.js";
export const reader: ReaderRow = {
  id: "r1",
  provider: "test",
  name: "Counter",
  active: true,
  canEnable: true,
  printsOwnSlipAutomatically: false,
  profiles: [],
  usedBy: [],
};
export function readerResponses(readers: ReaderRow[] = [reader]): Record<string, unknown> {
  return {
    "/management-api/payments/providers": [{ providerId: "test", state: "connected" }],
    "/management-api/payments/readers": readers,
    "/management-api/payments/reader-holders": [],
  };
}
export async function mountReaderApp(
  options: Parameters<typeof mountReceiptApp>[0] & { readers?: ReaderRow[] } = {},
) {
  // The readers table draws phone rows at 48 rem wide or less; the browser opens narrower than that.
  await page.viewport(1280, 900);
  const answers = readerResponses(options.readers);
  return mountReceiptApp({
    path: "/payments",
    permissions: ["hardware.manage"],
    modules: [],
    ...options,
    respond(path, init) {
      return (
        options.respond?.(path, init) ??
        (path in answers || path.endsWith("/status")
          ? Promise.resolve(
              new Response(
                JSON.stringify(answers[path] ?? { online: true, pairingStatus: "paired" }),
              ),
            )
          : undefined)
      );
    },
  });
}
export const readerScreen = (app: Awaited<ReturnType<typeof mountReaderApp>>["app"]) =>
  deep(
    app.shadowRoot!,
    "dashboard-payments-screen",
  ) as HTMLElementTagNameMap["dashboard-payments-screen"];
export async function readyReaderEditor(app: Awaited<ReturnType<typeof mountReaderApp>>["app"]) {
  const screen = readerScreen(app);
  await expect.poll(() => screen.shadowRoot!.querySelector("[name=reader-name]")).toBeTruthy();
  const loading = t("payments.reader_status_loading");
  const statuses = () => [
    ...(screen
      .shadowRoot!.querySelector("wt-data-table")
      ?.shadowRoot?.querySelectorAll("[data-test^=reader-status-]") ?? []),
  ];
  await expect
    .poll(() => statuses().length > 0 && statuses().every((cell) => cell.textContent !== loading))
    .toBe(true);
  return screen.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-dialog"]>(
    "[data-test=reader-editor]",
  )!;
}
