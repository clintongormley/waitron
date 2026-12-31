import { afterEach, expect, it } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import { DashboardApi } from "../api/client.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import type { CloudServicesScreen } from "./cloud-services-screen.js";
import "./cloud-services-screen.js";

const previousLocale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(previousLocale);
});

const shared = { organisationName: "Shared group" };
const connecting = (legalBusinessName?: string) => ({
  state: "awaiting_local",
  requestId: "11111111-1111-4111-8111-111111111111",
  ...shared,
  legalBusinessName,
});
const reconnecting = (legalBusinessName?: string) => ({
  state: "not_connected",
  replacementEligible: true,
  replacement: {
    state: "awaiting_owner",
    oldInstallationId: "old-installation",
    ...shared,
    legalBusinessName,
  },
});

async function open(status: object) {
  const api = new DashboardApi("", async () =>
    Response.json({ configured: true, isPrimary: true, code: "", ...status }),
  );
  const mounted = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
    api,
  });
  const root = mounted.el.shadowRoot!;
  await expect.poll(() => root.querySelector("dl, #confirm")).not.toBeNull();
  const texts = (tag: string) =>
    [...root.querySelectorAll(`dl ${tag}`)].map((node) => node.textContent!.trim());
  return { ...mounted, root, rows: () => texts("dt").map((dt, i) => [dt, texts("dd")[i]]) };
}

it("asks the person connecting to check the business and the venue", async () => {
  setLocale("en");
  const { root, rows, host } = await open({
    ...connecting("Sol Hostelería SL"),
    venueName: "Bar Sol",
  });
  expect(rows()).toEqual([
    ["Business", "Sol Hostelería SL"],
    ["Venue", "Bar Sol"],
  ]);
  expect(root.textContent).toContain("Check the business and venue before connecting.");
  expect(root.textContent).not.toContain("Shared group");
  await expectNoA11yViolations(host);
});

it("shows the business and the venue of a restored box waiting to reconnect", async () => {
  setLocale("es");
  const { root, rows } = await open({
    ...reconnecting("Sol Hostelería SL"),
    venueName: "Bar Sol",
  });
  expect(rows().slice(1)).toEqual([
    ["Negocio", "Sol Hostelería SL"],
    ["Local", "Bar Sol"],
  ]);
  expect(rows()[0]![1]).toBe("old-installation");
  expect(root.textContent).not.toContain("Shared group");
});

it.each([
  ["connecting", connecting, 0],
  ["reconnecting", reconnecting, 1],
] as const)("leaves out a missing name while %s", async (_case, status, before) => {
  setLocale("en");
  const noVenue = await open(status("Sol Hostelería SL"));
  expect(noVenue.rows().slice(before)).toEqual([["Business", "Sol Hostelería SL"]]);
  cleanupWidgets();
  const noBusiness = await open({ ...status(), venueName: "Bar Sol" });
  expect(noBusiness.rows().slice(before)).toEqual([["Venue", "Bar Sol"]]);
});
