import "./guest-email-form.js";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { createLeaveCoordinator } from "@waitron/ui-core/unsaved-changes";
import { cleanupWidgets, mountWidget, openDisclosure } from "./test-helpers.js";
import { fill, setLocale } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import type { GuestEmailForm } from "./guest-email-form.js";

afterEach(cleanupWidgets);

it("keeps a failed save until discard and identifies invalid pasted text", async ({
  onTestFinished,
}) => {
  setLocale("en-GB");
  const leave = createLeaveCoordinator(async () => "discard", window);
  const answer = (event: Event) => (event as CustomEvent).detail.accept(leave);
  document.body.addEventListener("wt-leave-coordinator", answer);
  onTestFinished(() => {
    document.body.removeEventListener("wt-leave-coordinator", answer);
    leave.dispose();
  });
  const { el } = await mountWidget<GuestEmailForm>("dashboard-guest-email-form", {
    api: {
      getGuestEmailSettings: async () => ({
        content: { languages: ["en"], defaultLanguage: "en" },
        receiptLocales: ["es-ES"],
        ready: { en: "Come now" },
        receipt: {},
        revision: 1,
      }),
      saveGuestEmailSettings: async () => {
        throw { code: "settings.out_of_date" };
      },
    } as unknown as DashboardApi,
  });
  const root = el.shadowRoot!;
  await vi.waitFor(() => expect(root.querySelector("wt-disclosure")).not.toBeNull());
  await openDisclosure(root.querySelector("wt-disclosure")!);
  const field = root.querySelector("wt-textarea")!;
  expect(field.closest("[role=group]")?.getAttribute("aria-label")).toBe("Order ready");
  const input = field.shadowRoot!.querySelector("textarea")!;
  const actions = root.querySelector("wt-form-actions")!;
  input.value = "Come {venue} now";
  input.setSelectionRange(12, 12);
  input.dispatchEvent(new Event("input"));
  await el.updateComplete;
  expect(input.selectionStart).toBe("Come {venue name}".length);
  await userEvent.fill(input, "Bar\nnow");
  expect(field.error).toBe("Message contains a line break.");
  await userEvent.fill(input, "Bar\tnow");
  expect(field.error).not.toBe("");
  await userEvent.fill(input, "Come {Order nmber}");
  expect(field.error).toBe(fill("email.guest.unknown", { name: "{Order nmber}" }));
  await userEvent.fill(input, "Come {Order number}");
  expect(field.error).toBe("");
  await userEvent.click(actions.querySelector("wt-button")!.shadowRoot!.querySelector("button")!);
  await vi.waitFor(() => expect(actions.error).toBe("These settings changed elsewhere."));
  expect(leave.isDirty()).toBe(true);
  await leave.request({ scopes: "all", reason: "navigation", proceed: () => {} });
  await el.updateComplete;
  expect(field.value).toBe("Come now");
  expect(actions.error).toBe("");
});
