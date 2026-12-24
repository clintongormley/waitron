import { LitElement, html } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { TableCodesProvider } from "@waitron/dashboard-kit";
import { LeaveController, UrlStateController } from "@waitron/ui";
import { t } from "../i18n/t.js";
import { dashboardPath } from "../navigation.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import "./table-codes-page.js";

const PAGE = "/ways-to-order/way/tables";
const ZONE = `${PAGE}/zone/terrace`;
const provider = {
  watch: (publish: Parameters<TableCodesProvider["watch"]>[0]) => {
    publish({
      address: "ready",
      zones: [
        {
          id: "terrace",
          name: "Terrace",
          departmentName: "Restaurant",
          mode: "off",
          paidBeforeSending: false,
          tableCount: 8,
          hours: [],
          settingsHref: "/venue-operations",
          floorPlanHref: "/floor-plan",
        },
      ],
    });
    return () => {};
  },
  save: vi.fn(async () => {}),
} as unknown as TableCodesProvider;

class TableCodesHost extends LitElement {
  readonly leave = new LeaveController(this);
  readonly url = new UrlStateController(this, () => this.requestUpdate(), {
    ...dashboardPath,
    leave: {
      isDirty: () => this.leave.coordinator.isDirty(),
      request: (proceed) =>
        this.leave.coordinator.request({ scopes: "all", reason: "navigation", proceed }),
    },
  });
  override render() {
    return html`${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}<dashboard-table-codes-page
        .provider=${provider}
        .address=${this.url}
        .zoneId=${this.url.read("orderingZone")}
      ></dashboard-table-codes-page>`;
  }
}
customElements.define("table-codes-leave-host", TableCodesHost);
afterEach(cleanupWidgets);

it("asks before Escape or the browser's Back drops a choice, and Cancel saves nothing", async () => {
  history.replaceState(null, "", PAGE);
  const { el } = await mountWidget<TableCodesHost>("table-codes-leave-host", {});
  const codes = el.shadowRoot!.querySelector("dashboard-table-codes-page")!;
  const editor = () =>
    codes.shadowRoot!.querySelector("dashboard-table-codes-zone-dialog")?.shadowRoot;
  const choice = () => editor()?.querySelector("wt-segmented-control");
  const warning = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  const answer = async (choice: "keep" | "discard") => {
    await expect.poll(() => warning.open).toBe(true);
    await userEvent.click(warning.shadowRoot!.querySelector(`[data-choice=${choice}]`)!);
    await expect.poll(() => warning.open).toBe(false);
  };
  const change = async () => {
    await el.url.write({ orderingZone: "terrace" });
    await expect.poll(() => choice()?.value).toBe("off");
    await userEvent.click(choice()!.shadowRoot!.querySelector("button[value=once_seated]")!);
    expect(choice()!.value).toBe("once_seated");
  };

  await change();
  for (const leave of [() => userEvent.keyboard("{Escape}"), () => history.back()]) {
    await leave();
    await answer("keep");
    expect(choice()?.value).toBe("once_seated");
    await expect.poll(() => location.pathname).toBe(ZONE);
  }
  history.back();
  await answer("discard");
  await expect.poll(() => location.pathname).toBe(PAGE);
  await expect.poll(choice).toBeFalsy();

  await change();
  await userEvent.click(editor()!.querySelector("wt-button[slot=cancel]")!);
  await expect.poll(() => location.pathname).toBe(PAGE);
  expect(warning.open).toBe(false);
  await expect.poll(choice).toBeFalsy();
  expect(provider.save).not.toHaveBeenCalled();
});
