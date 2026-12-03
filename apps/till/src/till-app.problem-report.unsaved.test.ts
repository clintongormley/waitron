import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { leaveCoordinatorFor } from "@waitron/ui";
import { clockApp, signIn, working } from "../test/clock-app.js";
import { reportOf, openStrip, editReport, preview, data } from "../test/problem-report.js";
import { cleanupWidgets, openTillMore } from "./widgets/test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";

import { SessionActivity } from "./session-activity.js";
import { ServerRouter } from "./api/server-router.js";

const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  vi.restoreAllMocks();
  setLocale(locale);
});

it.each(["idle", "server-change", "device-revoked"] as const)(
  "%s drops the report and its draft without asking before the next person can see it",
  async (ending) => {
    const activity = new SessionActivity();
    const configured = vi.spyOn(activity, "configure");
    const router = new ServerRouter({
      origin: location.origin,
      fetchImpl: vi.fn().mockRejectedValue(new Error("Offline")),
      storage: { getItem: () => null, setItem: () => {} },
    });
    onTestFinished(() => router.stop());
    const { el, api } = await clockApp({
      enabled: false,
      props: { sessionActivity: activity, router },
    });
    await signIn(el);
    await working(el);
    const menu = await openTillMore(el.shadowRoot!.querySelector("till-shell")!, "phone");
    await userEvent.click(menu.querySelector<HTMLElement>("[data-report-problem]")!);
    const report = reportOf(el);
    const dialog = report.shadowRoot!.querySelector("wt-report-dialog")!;
    await expect.poll(() => dialog.open).toBe(true);
    await editReport(dialog, "Previous operator note");
    const previousId = data(preview(dialog)).id;
    if (ending === "idle") configured.mock.calls.at(-1)![0].onIdle();
    else if (ending === "server-change")
      router.dispatchEvent(new CustomEvent("server-changed", { detail: { from: "a", to: "b" } }));
    else {
      api.getDeviceIdentity.mockRejectedValue({ code: "device.unauthorized" });
      el.shadowRoot!.querySelector("till-shell")!.dispatchEvent(
        new CustomEvent("device-unauthorized", { bubbles: true, composed: true }),
      );
    }
    await expect
      .poll(() =>
        el.shadowRoot!.querySelector(
          ending === "device-revoked" ? "till-enrol-screen" : "till-lock-screen",
        ),
      )
      .not.toBeNull();
    await expect.poll(() => dialog.open).toBe(false);
    expect(dialog.description).toBe("");
    expect(dialog.preview).toBe("");
    expect(leaveCoordinatorFor(report)!.isDirty()).toBe(false);
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
    const fresh = await openStrip(el);
    expect(fresh.description).toBe("");
    expect(data(preview(fresh)).id).not.toBe(previousId);
  },
);
