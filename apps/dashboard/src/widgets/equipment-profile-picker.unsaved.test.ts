import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { LitElement, html } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LeaveController, type WtDialog } from "@waitron/ui";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import "./equipment-profile-picker.js";

class EquipmentProfilesApp extends LitElement {
  readonly leave = new LeaveController(this);
  readonly save = vi.fn().mockRejectedValueOnce({ code: "management.request_invalid" });
  readonly assignment = {
    kind: "reader",
    name: "Restored card reader",
    load: async () => [{ id: "till", name: "Till", eligible: true }],
    save: this.save,
  };

  override render() {
    return html`<dashboard-equipment-profile-picker .assignment=${this.assignment}>
      </dashboard-equipment-profile-picker>
      ${this.leave.render({
        heading: "Unsaved changes",
        message: "Discard your changes?",
        keepLabel: "Keep editing",
        discardLabel: "Discard changes",
      })}`;
  }
}
customElements.define("test-equipment-profiles-app", EquipmentProfilesApp);
afterEach(cleanupWidgets);

it("retries a refused profile load and explains an empty choice list", async () => {
  const load = vi
    .fn()
    .mockRejectedValueOnce({ code: "management.request_invalid" })
    .mockResolvedValueOnce([]);
  const save = vi.fn();
  const { el } = await mountWidget<HTMLElementTagNameMap["dashboard-equipment-profile-picker"]>(
    "dashboard-equipment-profile-picker",
    { assignment: { kind: "reader", name: "Restored card reader", load, save } },
  );
  const actions = () => el.shadowRoot!.querySelector("wt-form-actions")!;
  await expect
    .poll(() =>
      el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")?.textContent?.trim(),
    )
    .toBe(`${t("device_profiles.load_failed")} ${codeMessage("management.request_invalid")}`);
  expect(actions().error).toBe("");
  const retry = el.shadowRoot!.querySelector("[data-first-read-retry]")!;
  expect(retry.textContent?.trim()).toBe(readStateCopy(currentLocale()).retry);
  await userEvent.click(retry);
  expect(save).not.toHaveBeenCalled();
  await expect
    .poll(() => el.shadowRoot!.querySelector("wt-card .empty-read-message")?.textContent)
    .toContain(t("equipment_profiles.empty"));
  expect(actions().error).toBe("");
  expect(actions().querySelector('[data-test="save-equipment-profiles"]')).toHaveProperty(
    "disabled",
    false,
  );
});

it("keeps changed ticks after a refusal and protects them until a retry succeeds", async () => {
  const { el } = await mountWidget<EquipmentProfilesApp>("test-equipment-profiles-app", {});
  const picker = el.shadowRoot!.querySelector("dashboard-equipment-profile-picker")!;
  const tick = () => picker.shadowRoot?.querySelector<HTMLInputElement>("input");
  await expect.poll(() => tick()).toBeTruthy();
  expect(tick()!.checked).toBe(false);
  await userEvent.click(tick()!);
  const canLeave = () => window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
  expect(canLeave()).toBe(false);
  const dialog = picker.shadowRoot!.querySelector<WtDialog>("wt-dialog")!;
  const save = picker.shadowRoot!.querySelector<HTMLElement>(
    "[data-test=save-equipment-profiles]",
  )!;
  save.click();
  await expect.poll(() => el.save.mock.calls).toEqual([[["till"]]]);
  await expect.poll(() => picker.shadowRoot!.querySelector("wt-form-actions")!.error).not.toBe("");
  expect(tick()!.checked).toBe(true);

  const escape = dialog.requestClose("navigation");
  const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => question.open).toBe(true);
  await question.updateComplete;
  question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  expect(await escape).toBe(false);
  expect(tick()!.checked).toBe(true);

  const closed = new Promise((resolve) =>
    dialog.addEventListener("wt-close", resolve, { once: true }),
  );
  save.click();
  await closed;
  expect(canLeave()).toBe(true);
  expect(el.save.mock.calls).toEqual([[["till"]], [["till"]]]);
});

it("saves only the profiles left ticked for a new receipt printer", async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  const { el } = await mountWidget<HTMLElementTagNameMap["dashboard-equipment-profile-picker"]>(
    "dashboard-equipment-profile-picker",
    {
      assignment: {
        kind: "receipt",
        name: "Bar printer",
        selectEligible: true,
        load: async () => [
          { id: "bar", name: "Bar", eligible: true },
          { id: "counter", name: "Counter", eligible: true },
          { id: "expo", name: "Expediter", eligible: false },
        ],
        save,
      },
    },
  );
  const root = el.shadowRoot!;
  const tick = (id: string) => root.querySelector<HTMLInputElement>(`#equipment-profile-${id}`)!;
  await expect.poll(() => tick("counter")?.checked).toBe(true);
  expect(tick("bar").checked).toBe(true);
  expect(tick("expo").checked).toBe(false);
  expect(tick("expo").disabled).toBe(true);
  const profiles = page.getByRole("group", { name: t("device_profiles.title") });
  await expect
    .element(profiles.getByRole("checkbox", { name: "Expediter" }), { timeout: 1_000 })
    .toHaveAccessibleDescription(t("equipment_profiles.reader_unavailable"));
  await userEvent.click(tick("counter"));
  expect(tick("counter").checked).toBe(false);
  const closed = new Promise((resolve) =>
    el.addEventListener("equipment-profiles-closed", resolve, { once: true }),
  );
  await userEvent.click(root.querySelector("[data-test=save-equipment-profiles]")!);
  await closed;
  expect(save).toHaveBeenCalledExactlyOnceWith(["bar"]);
});
