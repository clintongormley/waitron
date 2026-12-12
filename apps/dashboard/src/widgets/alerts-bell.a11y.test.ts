import { afterEach, describe, it } from "vitest";
import { registerIcons } from "@waitron/ui";
import { DASHBOARD_ICONS } from "../icons.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import type { AlertView } from "../api/servers-api.js";
import "./alerts-bell.js";
import type { AlertsBell } from "./alerts-bell.js";

registerIcons(DASHBOARD_ICONS);
afterEach(cleanupWidgets);

const alerts: AlertView[] = [
  {
    key: "incident:1",
    kind: "event",
    code: "fiscal.registro_rechazado",
    params: { mensaje: "NIF", codigo: 4102, registroId: "record/open" },
    severity: "error",
    since: "2026-09-14T12:00:00.000Z",
    area: "fiscal",
  },
  {
    key: "fiscal.filing_cases_open",
    kind: "ongoing",
    code: "fiscal.filing_cases_open",
    params: { count: 1, registroId: "record/open", openCaseRecordIds: ["record/open"] },
    severity: "error",
    since: null,
    area: "fiscal",
    screen: "fiscal-filing",
  },
  {
    key: "backup.disabled:local",
    kind: "ongoing",
    code: "backup.disabled",
    params: {},
    severity: "warning",
    since: null,
    area: "backup",
    screen: "backup",
  },
  {
    key: "notice:local",
    kind: "ongoing",
    code: "backup.disabled",
    params: {},
    severity: "notice",
    since: "2026-09-14T12:00:00.000Z",
    area: "backup",
    screen: "backup",
  },
];

describe.each(["light", "dark"] as const)("dashboard-alerts-bell a11y (%s theme)", (theme) => {
  it("closed and open with alerts", async () => {
    const { el, host } = await mountWidget<AlertsBell>(
      "dashboard-alerts-bell",
      { alerts, canOpen: () => true },
      theme,
    );
    await expectNoA11yViolations(host);
    el.open();
    await expectNoA11yViolations(host);
  });

  it("opens with an empty list, an action error or a failed read", async () => {
    const { el, host } = await mountWidget<AlertsBell>(
      "dashboard-alerts-bell",
      { alerts: [] },
      theme,
    );
    el.open();
    await expectNoA11yViolations(host);
    el.error = "alert.not_found";
    await el.updateComplete;
    await expectNoA11yViolations(host);
    el.error = null;
    el.readError = { code: "server.internal" };
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });
});
