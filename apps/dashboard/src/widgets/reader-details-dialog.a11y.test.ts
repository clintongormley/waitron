import { afterEach, expect, it } from "vitest";
import type { ReaderStatusView } from "../api/payments-api.js";
import { setLocale } from "../i18n/t.js";
import type { ReaderStatusKey } from "./reader-status.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import "./reader-details-dialog.js";

type Dialog = HTMLElementTagNameMap["dashboard-reader-details-dialog"];

const STATUS: ReaderStatusView = {
  printsOwnSlipAutomatically: false,
  online: true,
  connection: "btle",
  firmwareVersion: "3.3.24.0",
  lastSeenAt: "2026-12-04T23:14:00.000Z",
  model: "solo",
  serial: "110012345678",
};

const states: { statusKey: ReaderStatusKey; carried: boolean }[] = [
  { statusKey: "unknown", carried: false },
  { statusKey: "online", carried: true },
  { statusKey: "loading", carried: false },
  { statusKey: "timed_out", carried: false },
];
const cases = states.flatMap((state) =>
  (["light", "dark"] as const).flatMap((mode) =>
    ["en-GB", "es-ES"].map((locale) => ({ ...state, mode, locale })),
  ),
);

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

it.each(cases)(
  "card reader Details dialog, $statusKey, $locale / $mode",
  async ({ statusKey, carried, mode, locale }) => {
    setLocale(locale);
    const { el, host } = await mountWidget<Dialog>(
      "dashboard-reader-details-dialog",
      {
        open: true,
        name: "Counter reader",
        provider: "SumUp",
        statusKey,
        status: statusKey === "timed_out" ? null : STATUS,
        holder: carried ? { deviceId: "d2", deviceName: "Mobile 2", personName: "Ana" } : null,
      },
      mode,
    );
    const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
    await expect.poll(() => dialog.open).toBe(true);
    expect(el.shadowRoot!.querySelectorAll("dt").length).toBeGreaterThan(0);
    await expectNoA11yViolations(host);
  },
);
