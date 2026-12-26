import { LitElement, html } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { TableCodesProvider, TableOrderingMode } from "@waitron/dashboard-kit";
import { LeaveController, UrlStateController } from "@waitron/ui";
import { t } from "../i18n/t.js";
import { dashboardPath } from "../navigation.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { zone } from "./table-codes-page.test-helpers.js";

const PAGE = "/ways-to-order/way/tables";
const ZONE = `${PAGE}/zone/terrace`;
let mode: TableOrderingMode = "off";
const provider = {
  watch: (publish: Parameters<TableCodesProvider["watch"]>[0]) => {
    publish({ address: "ready", zones: [zone("Terrace", { mode })] });
    return () => {};
  },
  watchSettings: (publish: Parameters<TableCodesProvider["watchSettings"]>[0]) => {
    publish({
      limits: { dishes: 40, cents: 40000, revision: 0 },
      payment: { phonePayment: false, card: true, email: true, revision: 0 },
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
afterEach(() => {
  cleanupWidgets();
  mode = "off";
});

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
    const table = codes.shadowRoot!.querySelector("wt-data-table")!;
    await userEvent.click(table.shadowRoot!.querySelector("tbody a")!);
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

it("asks before opening a zone while the limits are unsaved", async () => {
  mode = "once_seated";
  history.replaceState(null, "", PAGE);
  const { el } = await mountWidget<TableCodesHost>("table-codes-leave-host", {});
  const codes = el.shadowRoot!.querySelector("dashboard-table-codes-page")!.shadowRoot!;
  const dishes = () =>
    codes
      .querySelector("dashboard-table-codes-limits-card")
      ?.shadowRoot!.querySelector("wt-number-stepper");
  const editor = () => codes.querySelector("dashboard-table-codes-zone-dialog");
  const warning = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  const openZone = () =>
    userEvent.click(codes.querySelector("wt-data-table")!.shadowRoot!.querySelector("tbody a")!);
  const increase = () => dishes()?.shadowRoot!.querySelector("[data-step='1']");
  await expect.poll(increase).toBeTruthy();
  await userEvent.click(increase()!);

  await openZone();
  await expect.poll(() => warning.open).toBe(true);
  await userEvent.click(warning.shadowRoot!.querySelector("[data-choice=keep]")!);
  await expect.poll(() => warning.open).toBe(false);
  expect(editor()).toBeNull();
  expect(dishes()!.value).toBe("41");

  await openZone();
  await expect.poll(() => warning.open).toBe(true);
  await userEvent.click(warning.shadowRoot!.querySelector("[data-choice=discard]")!);
  await expect.poll(editor).toBeTruthy();
  expect(dishes()!.value).toBe("40");
});
