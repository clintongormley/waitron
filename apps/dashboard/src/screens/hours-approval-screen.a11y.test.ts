import { afterEach, describe, expect, it } from "vitest";
import { createRequest } from "@waitron/dashboard-kit";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { HoursApprovalScreen } from "./hours-approval-screen.js";

afterEach(cleanupWidgets);
describe.each(["light", "dark"] as const)("attendance queue in %s", (theme) => {
  it.each(["en-GB", "es-ES"])(
    "empty, loading, refused and missing-time proposal in %s",
    async (language) => {
      const locale = currentLocale();
      setLocale(language);
      try {
        for (const state of ["empty", "loading", "refused", "proposal"]) {
          let release!: () => void;
          const waiting = new Promise<void>((resolve) => {
            release = resolve;
          });
          const request = createRequest({
            fetchImpl: async (path) => {
              if (state === "loading") await waiting;
              if (state === "refused")
                return Response.json({ error: { code: "permission.denied" } }, { status: 403 });
              if (path.endsWith("/lookups"))
                return Response.json({
                  viewer: { personId: "manager", canSelfApprove: false },
                  people: [{ personId: "worker", displayName: "Ana Worker" }],
                });
              if (path.endsWith("/queue")) return Response.json({ items: [], finishedDays: [] });
              return Response.json({
                personId: "worker",
                date: "2026-10-14",
                timeZone: "Europe/Madrid",
                revision: "revision",
                items: [],
                record: { entries: [], sessions: [], closures: [], closedPeriodImpacts: [] },
              });
            },
          });
          const { el, host } = await mountWidget<HoursApprovalScreen>(
            "dashboard-hours-approval-screen",
            { request },
            theme,
          );
          try {
            const queue = el.shadowRoot!.querySelector("workforce-hours-approval-queue")!;
            if (state === "refused") await expect.poll(() => queue.readError).not.toBe("");
            else if (state !== "loading")
              await expect
                .poll(
                  () =>
                    el.shadowRoot!.querySelector<HTMLElement & { options: unknown[] }>(
                      "[name=attendancePerson]",
                    )!.options.length,
                )
                .toBe(1);
            if (state === "proposal") {
              const picker = el.shadowRoot!.querySelector<
                HTMLElement & { options: { value: string }[] }
              >("[name=attendancePerson]")!;
              picker.dispatchEvent(
                new CustomEvent("wt-change", { detail: { value: picker.options[0]!.value } }),
              );
              el.shadowRoot!.querySelector("[name=attendanceDay]")!.dispatchEvent(
                new CustomEvent("wt-change", { detail: { value: "2026-10-14" } }),
              );
              await el.updateComplete;
              el.shadowRoot!.querySelector<HTMLElement>("[data-open-day]")!.click();
              const editor = el.shadowRoot!.querySelector(
                "workforce-attendance-correction-dialog",
              )!;
              await expect.poll(() => editor.open).toBe(true);
              await editor.updateComplete;
              expect(editor.shadowRoot!.querySelector("wt-top-bar")?.heading).toBeTruthy();
              [...editor.shadowRoot!.querySelectorAll<HTMLElement>("wt-button.shift-action")]
                .at(-1)!
                .click();
              await editor.updateComplete;
              expect(
                editor.shadowRoot!.querySelectorAll('wt-input[type="time"]').length,
              ).toBeGreaterThanOrEqual(2);
              expect(editor.open).toBe(true);
            }
            await expectNoA11yViolations(host);
          } finally {
            release();
            host.remove();
          }
        }
      } finally {
        setLocale(locale);
      }
    },
  );
});
