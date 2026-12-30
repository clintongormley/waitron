import { ApprovalDecline } from "./approval-decline.js";
import { LitElement, html, render } from "lit";
import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LeaveController } from "@waitron/ui";
import { createRequest } from "@waitron/dashboard-kit";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { t } from "../i18n/t.js";
import "./hours-approval-screen.js";

class AttendanceManagerLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  readonly request = createRequest({
    fetchImpl: async (path) => {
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
  override render() {
    return html`<dashboard-hours-approval-screen
        .request=${this.request}
      ></dashboard-hours-approval-screen
      >${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("attendance-manager-leave-test-app", AttendanceManagerLeaveApp);
afterEach(cleanupWidgets);
it("navigation and Escape use the app's leave choice for the manager's edited proposal", async () => {
  const { el: app } = await mountWidget<AttendanceManagerLeaveApp>(
    "attendance-manager-leave-test-app",
    {},
  );
  const screen = app.shadowRoot!.querySelector("dashboard-hours-approval-screen")!;
  await expect
    .poll(
      () =>
        screen.shadowRoot!.querySelector<HTMLElement & { options: unknown[] }>(
          "[name=attendancePerson]",
        )!.options.length,
    )
    .toBe(1);
  const picker = screen.shadowRoot!.querySelector<HTMLElement & { options: { value: string }[] }>(
    "[name=attendancePerson]",
  )!;
  picker.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: picker.options[0]!.value } }),
  );
  screen
    .shadowRoot!.querySelector("[name=attendanceDay]")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "2026-10-14" } }));
  await screen.updateComplete;
  await userEvent.click(screen.shadowRoot!.querySelector<HTMLElement>("[data-open-day]")!);
  const form = screen.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!;
  await expect.poll(() => form.open).toBe(true);
  await form.updateComplete;
  const reason = form.shadowRoot!.querySelector("wt-textarea")!;
  await reason.updateComplete;
  await userEvent.fill(
    page.elementLocator(reason.shadowRoot!.querySelector("textarea")!),
    "Forgot the whole shift",
  );
  await form.updateComplete;
  let proceeded = false;
  const leaving = app.leave.coordinator.request({
    scopes: "all",
    reason: "navigation",
    proceed: () => {
      proceeded = true;
    },
  });
  await app.updateComplete;
  const choice = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await choice.updateComplete;
  expect(choice.open).toBe(true);
  await userEvent.click(choice.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!);
  expect(await leaving).toBe("kept");
  expect(proceeded).toBe(false);
  expect(reason.value).toBe("Forgot the whole shift");
  await userEvent.keyboard("{Escape}");
  await app.updateComplete;
  await choice.updateComplete;
  expect(choice.open).toBe(true);
  const closed = new Promise((resolve) =>
    form.addEventListener("correction-cancel", resolve, { once: true }),
  );
  await userEvent.click(choice.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!);
  await closed;
  expect(form.open).toBe(false);
  await userEvent.click(screen.shadowRoot!.querySelector<HTMLElement>("[data-open-day]")!);
  await expect.poll(() => form.open).toBe(true);
  await form.updateComplete;
  expect(form.shadowRoot!.querySelector("wt-textarea")!.value).toBe("");
});

it("Escape asks before losing a decline reason and Keep retains it", async () => {
  const { el: app } = await mountWidget<AttendanceManagerLeaveApp>(
    "attendance-manager-leave-test-app",
    {},
  );
  const screen = app.shadowRoot!.querySelector("dashboard-hours-approval-screen")!;
  const decline = new ApprovalDecline(screen);
  const host = document.createElement("div");
  screen.shadowRoot!.append(host);
  decline.ask("hours-1", "Decline?", "Monday", "Reason", () => {});
  render(decline.render(), host);
  const field = host.querySelector("wt-textarea")!;
  await field.updateComplete;
  await userEvent.fill(
    page.elementLocator(field.shadowRoot!.querySelector("textarea")!),
    "No cover",
  );
  await userEvent.keyboard("{Escape}");
  await app.updateComplete;
  const choice = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await choice.updateComplete;
  expect(choice.open).toBe(true);
  await userEvent.click(choice.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!);
  expect(field.value).toBe("No cover");
  expect(host.querySelector("wt-modal")?.open).toBe(true);
});
