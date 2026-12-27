import { afterEach, expect, it, onTestFinished } from "vitest";
import { DashboardApi } from "../api/client.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { CloudServicesScreen } from "./cloud-services-screen.js";
import "./cloud-services-screen.js";

afterEach(cleanupWidgets);

it.each([
  ["remote-access", "remote-off-confirm", "disconnect"],
  ["stop-access", "confirm-stop", "gateway"],
  ["remote-access", "remote-off-confirm", "interrupted"],
  ["stop-access", "confirm-stop", "refused"],
])("reports only what is known after %s from outside (%s, %s)", async (row, confirm, reply) => {
  const previous = currentLocale();
  onTestFinished(() => setLocale(previous));
  setLocale("en");
  const api = new DashboardApi("", async (url) => {
    if (url.endsWith("/status"))
      return Response.json({
        state: "complete",
        configured: true,
        isPrimary: true,
        isRemote: true,
        remoteAccessEnabled: true,
        installation: { state: "active", revision: 1, services: [] },
      });
    if (url.endsWith("/remote-access") || url.endsWith("/revoke")) {
      if (reply === "disconnect") throw new TypeError("Lost connection");
      if (reply === "interrupted")
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.error(new TypeError("Connection closed during reply"));
            },
          }),
        );
      if (reply === "gateway") return new Response("Bad gateway", { status: 502 });
      return Response.json({ error: { code: "cloud.busy" } }, { status: 409 });
    }
    return Response.json(null);
  });
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  const root = el.shadowRoot!;
  await expect.poll(() => root.getElementById(row)).not.toBeNull();
  if (row === "stop-access") {
    const more = root.querySelector("wt-disclosure")!;
    more.open = true;
    await more.updateComplete;
  }
  root.getElementById(row)!.shadowRoot!.querySelector("button")!.click();
  await el.updateComplete;
  const button = root.getElementById(confirm)!;
  const warning = button.closest("wt-modal")!.getAttribute("description");
  button.click();
  await expect
    .poll(() => root.querySelector("[data-test=cloud-error]")?.textContent?.trim())
    .toBe(reply === "refused" ? codeMessage("cloud.busy") : "The connection has closed.");
  expect(warning).toContain("This page will lose its connection.");
});
