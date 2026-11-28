import { LiveData } from "@waitron/dashboard-kit";
import { LeaveController } from "@waitron/ui";
import { LitElement, html } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { DashboardApi } from "../api/client.js";
import type { VenueLanguages } from "../api/venue-api.js";
import { t } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import "./venue-languages-panel.js";

class LanguageLeaveHost extends LitElement {
  readonly leave = new LeaveController(this);
  api!: DashboardApi;

  override render() {
    return html` <dashboard-venue-languages-panel
        .api=${this.api}
      ></dashboard-venue-languages-panel>
      ${this.leave.render({
        heading: t("unsaved.heading"),
        message: t("unsaved.message"),
        keepLabel: t("unsaved.keep"),
        discardLabel: t("unsaved.discard"),
      })}`;
  }
}
customElements.define("language-leave-host", LanguageLeaveHost);
afterEach(cleanupWidgets);

it("asks before leaving a changed Languages window and discards without saving", async () => {
  const model: VenueLanguages = {
    content: { defaultLanguage: "es", languages: ["es", "en"] },
    contentRules: { required: ["es"], official: ["es"] },
    requiredNote: null,
    kitchenLanguage: "es",
    kitchenLanguages: ["en", "es"],
  };
  const putVenueLanguages = vi.fn();
  const api = {
    liveData: new LiveData(),
    getVenueLanguages: async () => model,
    putVenueLanguages,
  } as unknown as DashboardApi;
  const { el: host } = await mountWidget<LanguageLeaveHost>("language-leave-host", { api });
  const panel = host.shadowRoot!.querySelector("dashboard-venue-languages-panel")!;
  const edit = () => panel.shadowRoot!.querySelector<HTMLElement>("[data-test=edit]");
  await expect.poll(edit).toBeTruthy();
  const displayedMain = () =>
    panel.shadowRoot!.querySelector("[data-test=main-language]")!.textContent;
  const initialMain = displayedMain();
  await userEvent.click(edit()!);
  const field =
    panel.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "[name=defaultLanguage]",
    )!;
  field.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "en" } }));
  await panel.updateComplete;

  const proceed = vi.fn();
  const leave = () =>
    host.leave.coordinator.request({ scopes: "all", reason: "navigation", proceed });
  const warning = () => host.shadowRoot!.querySelector("wt-unsaved-changes")!;
  let outcome = leave();
  await expect.poll(() => warning().open).toBe(true);
  await userEvent.click(warning().shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!);
  expect(await outcome).toBe("kept");
  expect(field.value).toBe("en");
  expect(proceed).not.toHaveBeenCalled();

  outcome = leave();
  await expect.poll(() => warning().open).toBe(true);
  await userEvent.click(warning().shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!);
  expect(await outcome).toBe("proceeded");
  await expect.poll(() => panel.shadowRoot!.querySelector("wt-modal")).toBeNull();
  expect(proceed).toHaveBeenCalledOnce();
  expect(displayedMain()).toBe(initialMain);
  expect(putVenueLanguages).not.toHaveBeenCalled();
});
