import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { slidIn } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { chooseApprover } from "./approval-step.test-helpers.js";
import "./supervisor-override-dialog.js";
import type { TillSupervisorOverrideDialog } from "./supervisor-override-dialog.js";
import type { StaffMember } from "../api/device-session-api.js";

const authorizers: StaffMember[] = [
  { personId: "sup-1", displayName: "Responsable" },
  { personId: "adm-1", displayName: "Administradora" },
];

afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

describe.each(["light", "dark"] as const)(
  "till-supervisor-override-dialog a11y (%s theme)",
  (theme) => {
    it("names the approval sheet and its required picker, before and after selecting", async () => {
      setLocale("en-GB");
      const { el, host } = await mountWidget<TillSupervisorOverrideDialog>(
        "till-supervisor-override-dialog",
        {
          authorizers,
          sheet: { heading: "Refund approval", prompt: "Hand them the phone." },
        },
        theme,
      );
      await slidIn(el.shadowRoot!.querySelector("wt-full-screen-panel")!);
      const picker = page.getByRole("combobox", { name: /Who approves/ });
      await expectNoA11yViolations(host);
      await userEvent.click(picker);
      await userEvent.click(page.getByRole("option", { name: "Responsable" }));
      await expectNoA11yViolations(host);
    });

    it("has no violations asking an approver for their PIN", async () => {
      setLocale("es-ES");
      const { el, host } = await mountWidget<TillSupervisorOverrideDialog>(
        "till-supervisor-override-dialog",
        { authorizers },
        theme,
      );
      await chooseApprover(el, "sup-1");
      await expectNoA11yViolations(host);
    });

    it("has no violations before an approver is chosen", async () => {
      setLocale("es-ES");
      const { host } = await mountWidget<TillSupervisorOverrideDialog>(
        "till-supervisor-override-dialog",
        { authorizers },
        theme,
      );
      await expectNoA11yViolations(host);
    });

    it("has no violations in PIN mode with a retry error shown", async () => {
      setLocale("es-ES");
      const { el, host } = await mountWidget<TillSupervisorOverrideDialog>(
        "till-supervisor-override-dialog",
        { authorizers },
        theme,
      );
      await chooseApprover(el, "sup-1");
      el.error = { code: "pin.invalid", personId: "sup-1" };
      await el.updateComplete;
      await expectNoA11yViolations(host);
    });

    it("has no violations while the approver's wait counts down", async () => {
      setLocale("es-ES");
      const { el, host } = await mountWidget<TillSupervisorOverrideDialog>(
        "till-supervisor-override-dialog",
        { authorizers },
        theme,
      );
      await chooseApprover(el, "sup-1");
      el.error = { code: "pin.throttled", retryAfterSeconds: 30, personId: "sup-1" };
      await el.updateComplete;
      await expectNoA11yViolations(host);
    });

    it("has no violations in the sheet with a wrong PIN, or while the wait counts down", async () => {
      setLocale("en-GB");
      const { el, host } = await mountWidget<TillSupervisorOverrideDialog>(
        "till-supervisor-override-dialog",
        {
          authorizers,
          sheet: { heading: "Refund approval", prompt: "Hand them the phone." },
        },
        theme,
      );
      await slidIn(el.shadowRoot!.querySelector("wt-full-screen-panel")!);
      await chooseApprover(el, "sup-1");
      el.error = { code: "pin.invalid", personId: "sup-1" };
      await expect.element(page.getByRole("alert")).toMatchTextContent("Wrong PIN.");
      await expectNoA11yViolations(host);
      el.error = { code: "pin.throttled", retryAfterSeconds: 30, personId: "sup-1" };
      await expect.element(page.getByRole("alert")).toMatchTextContent("Too many wrong PINs.");
      await expectNoA11yViolations(host);
    });

    it("has no violations when nobody can approve", async () => {
      setLocale("es-ES");
      const { host } = await mountWidget<TillSupervisorOverrideDialog>(
        "till-supervisor-override-dialog",
        { authorizers: [] },
        theme,
      );
      await expectNoA11yViolations(host);
    });

    it("has no violations as a step: choosing, wrong PIN, waiting, and nobody to approve", async () => {
      setLocale("en-GB");
      const { el, host } = await mountWidget<TillSupervisorOverrideDialog>(
        "till-supervisor-override-dialog",
        { authorizers, step: true },
        theme,
      );
      await expectNoA11yViolations(host);
      await userEvent.click(page.getByRole("combobox", { name: /Who approves/ }));
      await userEvent.click(page.getByRole("option", { name: "Responsable" }));
      await expectNoA11yViolations(host);
      el.error = { code: "pin.invalid", personId: "sup-1" };
      await el.updateComplete;
      await expectNoA11yViolations(host);
      el.error = { code: "pin.throttled", retryAfterSeconds: 30, personId: "sup-1" };
      await el.updateComplete;
      await expectNoA11yViolations(host);
      el.authorizers = [];
      await el.updateComplete;
      await expectNoA11yViolations(host);
    });
  },
);
