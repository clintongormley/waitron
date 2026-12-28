import { invalidFieldsMessage } from "@waitron/dashboard-kit";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { DashboardApi } from "../api/client.js";
import type { EmailSettingsView } from "../api/email-theme-api.js";
import "./email-settings-panel.js";
const stored: EmailSettingsView = {
  mode: "smtp",
  editable: true,
  settings: {
    server: "smtp.example.test",
    port: 465,
    encryption: "tls",
    from: "invoices@example.test",
    hasAuthentication: true,
  },
};
afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});
describe.each(["light", "dark"] as const)("email settings in %s", (theme) => {
  it.each([
    "configured",
    "unconfigured",
    "invalid-sender",
    "captured",
    "read-only",
    "initial",
    "invalid",
    "accepted",
    "refused",
    "port",
    "certificate",
    "encryption",
    "login",
    "saving",
    "read-failure",
    "remove",
    "remove-refused",
    "prepare-blank",
    "dev-stored",
    "daily-report",
  ] as const)(
    "renders accessible %s at phone and desktop widths in both languages",
    async (state) => {
      const view: EmailSettingsView =
        state === "unconfigured"
          ? { mode: "unconfigured", editable: true, settings: null }
          : state === "prepare-blank"
            ? { mode: "local_capture", editable: true, settings: null }
            : state === "captured"
              ? { mode: "local_capture", editable: false, settings: null }
              : {
                  ...stored,
                  mode:
                    state === "dev-stored"
                      ? "local_capture"
                      : state === "invalid-sender"
                        ? "unconfigured"
                        : "smtp",
                  settings:
                    state === "invalid-sender"
                      ? { ...stored.settings!, from: "a,b@example.test" }
                      : stored.settings,
                  editable: state !== "read-only",
                };
      const api = {
        getEmailSettings:
          state === "read-failure"
            ? vi.fn().mockRejectedValue({ code: "connection.failed" })
            : vi.fn().mockResolvedValue(view),
        getDailyReportSettings: async () => ({
          enabled: true,
          recipientIds: ["one"],
          revision: 1,
          recipients: [
            { id: "one", name: "Alex" },
            { id: "two", name: "Sam" },
          ],
        }),
        saveEmailSettings: vi.fn(() => new Promise<never>(() => {})),
        removeEmailSettings: vi.fn().mockRejectedValue({ code: "connection.failed" }),
        testEmailSettings: vi.fn().mockResolvedValue(
          state === "accepted"
            ? { accepted: true }
            : {
                accepted: false,
                code:
                  state === "port"
                    ? "email.test_connection_refused"
                    : state === "certificate"
                      ? "email.test_certificate_untrusted"
                      : state === "encryption"
                        ? "email.test_starttls_refused"
                        : state === "login"
                          ? "email.test_login_refused"
                          : "email.test_refused",
              },
        ),
      } as unknown as DashboardApi;
      const { el, host } = await mountWidget<
        HTMLElementTagNameMap["dashboard-email-settings-panel"]
      >(
        "dashboard-email-settings-panel",
        {
          api,
          intent: state === "prepare-blank" ? "prepare" : "live",
          canConfigureDailyReport: state === "daily-report",
        },
        theme,
      );
      await vi.waitFor(() =>
        expect(
          el.shadowRoot!.querySelector(
            state === "read-failure" ? "[role=alert]" : "[data-test=summary]",
          ),
        ).not.toBeNull(),
      );
      if (state === "daily-report") {
        const report = el.shadowRoot!.querySelector("dashboard-daily-report-mail-form")!;
        await vi.waitFor(() => expect(report.shadowRoot!.querySelector("fieldset")).not.toBeNull());
      }
      if (state === "remove" || state === "remove-refused") {
        el.shadowRoot!.querySelector<HTMLElement>("[data-test=remove]")!.click();
        await el.updateComplete;
        const dialog = el.shadowRoot!.querySelector("wt-delete-dialog")!;
        await dialog.updateComplete;
        if (state === "remove-refused") {
          dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=delete-confirm]")!.click();
          await vi.waitFor(() =>
            expect(dialog.shadowRoot!.querySelector("wt-form-actions")!.error).not.toBe(""),
          );
        }
      }
      if (
        [
          "initial",
          "invalid",
          "accepted",
          "refused",
          "port",
          "certificate",
          "encryption",
          "login",
          "saving",
        ].includes(state)
      ) {
        el.shadowRoot!.querySelector<HTMLElement>("[data-test=change]")!.click();
        await el.updateComplete;
        const form = el.shadowRoot!.querySelector("dashboard-email-settings-form")!;
        await form.updateComplete;
        if (
          ["accepted", "refused", "port", "certificate", "encryption", "login", "saving"].includes(
            state,
          )
        ) {
          for (const [field, value] of [
            ["user", "invoice-user"],
            ["password", "fixture-secret"],
          ]) {
            form
              .shadowRoot!.querySelector(`[data-test=${field}]`)!
              .dispatchEvent(
                new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
              );
          }
          await form.updateComplete;
        }
        if (state !== "initial") {
          form
            .shadowRoot!.querySelector<HTMLElement>(
              `[data-test=${state === "saving" ? "save" : "test"}]`,
            )!
            .click();
          await form.updateComplete;
          if (state === "accepted")
            await vi.waitFor(() =>
              expect(form.shadowRoot!.querySelector("[role=status]")).not.toBeNull(),
            );
          const refusedField = {
            invalid: ["user", EMPTY_REQUIRED],
            port: ["port", codeMessage("email.test_connection_refused")],
            certificate: ["server", codeMessage("email.test_certificate_untrusted")],
          } as const;
          const actions = form.shadowRoot!.querySelector("wt-form-actions")!;
          if (state === "invalid" || state === "port" || state === "certificate") {
            const [name, error] = refusedField[state];
            const field = form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
              `[data-test=${name}]`,
            )!;
            await expect.poll(() => field.error).toBe(error);
            await field.updateComplete;
            const native = field.shadowRoot!.querySelector("input")!;
            await expect.poll(() => field.shadowRoot!.activeElement).toBe(native);
            expect(native.getAttribute("aria-invalid")).toBe("true");
            expect(actions.error).toBe(state === "invalid" ? invalidFieldsMessage(2) : "");
          } else if (state === "refused" || state === "encryption" || state === "login") {
            await expect.poll(() => actions.error).not.toBe("");
          }
        }
      }
      const family = getComputedStyle(host).getPropertyValue("--wt-font-family");
      expect(family).not.toBe("");
      // Verdana is about as wide as CI's Linux system font, where the reveal button once covered
      // the password's label although macOS's narrower font fitted.
      const fonts = state === "initial" ? [family, `Verdana, ${family}`] : [family];
      try {
        for (const [locale, font] of ["en-GB", "es"].flatMap((l) => fonts.map((f) => [l, f]))) {
          setLocale(locale);
          host.style.setProperty("--wt-font-family", font);
          await el.updateComplete;
          const form = el.shadowRoot!.querySelector("dashboard-email-settings-form");
          if (form) await form.updateComplete;
          for (const width of [390, 1280]) {
            await page.viewport(width, 1100);
            expect(window.innerWidth).toBe(width);
            await expectNoA11yViolations(host);
            expect(host.scrollWidth).toBeLessThanOrEqual(width);
            if (form && state === "initial") {
              const password = form.shadowRoot!.querySelector("[data-test=password]")!;
              const native = password.shadowRoot!.querySelector("input")!;
              expect(native.getBoundingClientRect().width).toBeGreaterThanOrEqual(100);
              const label = password.shadowRoot!.querySelector("label")!;
              const range = document.createRange();
              range.selectNodeContents(label);
              const text = range.getBoundingClientRect();
              const reveal = password
                .shadowRoot!.querySelector<HTMLElement>("wt-button")!
                .getBoundingClientRect();
              expect(text.right).toBeLessThanOrEqual(reveal.left);
            }
            if (import.meta.env.VITE_A231Q_VISUAL === "1")
              await page.screenshot({
                path: `__screenshots__/a231q-dashboard-${state}-${theme}-${locale}${font === family ? "" : "-verdana"}-${width}.png`,
              });
          }
        }
      } finally {
        await page.viewport(1280, 720);
      }
    },
  );
});
