import { clickServiceChoice } from "../testing/service-settings-fixture.js";
import { departmentSave, selectDepartmentTab } from "../testing/department-edit-fixture.js";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import { applyTokens, LeaveController } from "@waitron/ui";
import { setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { VenueServiceApi, type DepartmentSettingsInput, type VenueServiceView } from "./client.js";
import { VenueOperationsLoader } from "./venue-operations-loader.js";
import { zonesModel } from "../testing/department-zones-fixture.js";
import type { ServiceSettingsValue } from "./service-settings-fields.js";

customElements.define("a10-policy-loader", class extends VenueOperationsLoader {});
class PolicyApp extends LitElement {
  readonly leave = new LeaveController(this);
  override render() {
    return html`<a10-policy-loader></a10-policy-loader>${this.leave.render({
        heading: "Unsaved changes",
        message: "Discard unsaved changes?",
        keepLabel: "Keep editing",
        discardLabel: "Discard changes",
      })}`;
  }
}
customElements.define("a10-policy-app", PolicyApp);
const initialUrl = location.href;
let app: PolicyApp;
afterEach(() => {
  app?.remove();
  vi.restoreAllMocks();
  history.replaceState(null, "", initialUrl);
  setLocale("en");
});

async function mount() {
  setLocale("en");
  history.replaceState(null, "", "/venue-operations/department/d1");
  const stored: VenueServiceView = structuredClone(zonesModel);
  stored.departments = [stored.departments[0]!];
  stored.zones = [stored.zones[0]!, stored.zones[1]!];
  stored.salePolicies.zones = [stored.salePolicies.zones[0]!, stored.salePolicies.zones[1]!];
  stored.zones[1]!.serviceMode = "prepay";
  stored.salePolicies.zones[1] = {
    ...structuredClone(stored.salePolicies.zones[0]!),
    zoneId: "z2",
  };
  const writes: { path: string; method: string; body: unknown }[] = [];
  const api = new VenueServiceApi((async (path, method = "GET", body) => {
    if (method === "GET")
      return structuredClone(path === "/management-api/venue-service" ? stored : stored.floorZones);
    writes.push({ path, method, body: structuredClone(body) });
    if (path === "/management-api/venue-service/departments/d1/settings") {
      const { zones, ...department } = body as DepartmentSettingsInput;
      Object.assign(stored.salePolicies.departments[0]!, department);
      for (const zone of zones ?? [])
        Object.assign(
          stored.salePolicies.zones.find((row) => row.zoneId === zone.id)!,
          zone,
        );
      return structuredClone(stored);
    } else throw new Error(`Unexpected write: ${method} ${path}`);
  }) as DashboardRequest);
  app = document.createElement("a10-policy-app") as PolicyApp;
  applyTokens(app);
  document.body.append(app);
  await app.updateComplete;
  const loader = app.shadowRoot!.querySelector("a10-policy-loader")! as VenueOperationsLoader;
  loader.api = api;
  await expect
    .poll(() => loader.shadowRoot?.querySelector("venue-departments-shell"))
    .not.toBeNull();
  const shell = loader.shadowRoot!.querySelector("venue-departments-shell")!;
  await expect.poll(() => shell.model?.departments[0]?.id).toBe("d1");
  await shell.updateComplete;
  const page = shell.shadowRoot!.querySelector("department-page")!;
  await page.updateComplete;
  const settings = page.shadowRoot!.querySelector("department-settings")!;
  await settings.updateComplete;
  return { shell, settings, writes };
}

async function pick(
  fields: HTMLElementTagNameMap["dashboard-service-settings-fields"],
  name: keyof ServiceSettingsValue,
  value: string,
) {
  await fields.updateComplete;
  const combo = fields.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
    `wt-segmented-control[name=${name}]`,
  );
  if (combo) {
    await clickServiceChoice(combo, value);
  } else {
    const control = fields.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
      `[name=${name}]`,
    )!;
    await control.updateComplete;
    await userEvent.click(
      page.elementLocator(control.shadowRoot!.querySelector<HTMLInputElement>("input")!),
    );
  }
}

it.each([
  ["paidWhen", "ticket_then_pay", "Paid at collection", "prepay", "Paid before preparation"],
  ["collectionNumber", "numbered", "Print", "none", "Don't print"],
] as const)(
  "a saved department %s reaches a following zone, while a saved override stays explicit",
  async (field, changed, changedLabel, override, overrideLabel) => {
    const { shell, settings, writes } = await mount();
    const service = settings.shadowRoot!.querySelector("dashboard-service-settings-fields")!;
    await selectDepartmentTab(settings, "service");
    await pick(service, field, changed);
    await expect.poll(() => service.value[field]).toBe(changed);
    await settings.updateComplete;
    departmentSave(settings).click();
    await expect.poll(() => shell.model.salePolicies.departments[0]![field]).toBe(changed);
    await expect.poll(() => shell.getAttribute("aria-busy")).toBe("false");
    const write = (zones?: unknown[]) => ({
      path: "/management-api/venue-service/departments/d1/settings",
      method: "PUT",
      body: {
        name: "Restaurant",
        tradingName: "Casa",
        paidWhen: "prepay",
        collectionNumber: "none",
        [field]: changed,
        ...(zones ? { zones } : {}),
      },
    });
    expect(writes).toEqual([write()]);
    const terrace = {
      id: "z1",
      name: "Terrace",
      orderStart: "counter",
      paidWhen: null,
      collectionNumber: null,
    };
    const openZone = async () => {
      await expect.poll(() => shell.shadowRoot!.querySelector("departments-list")).not.toBeNull();
      const list = shell.shadowRoot!.querySelector("departments-list")!;
      list.dispatchEvent(new CustomEvent("open-department", { detail: { departmentId: "d1" } }));
      await expect.poll(() => shell.shadowRoot!.querySelector("department-page")).not.toBeNull();
      const current = shell
        .shadowRoot!.querySelector("department-page")!
        .shadowRoot!.querySelector("department-settings")!;
      await selectDepartmentTab(current, "service");
      const row = [...current.shadowRoot!.querySelectorAll("wt-disclosure")].find(
        (item) => item.heading === "Terrace",
      )!;
      row.open = true;
      await row.updateComplete;
      return { current, fields: row.querySelector("dashboard-service-settings-fields")! };
    };
    let { current, fields } = await openZone();
    const control = () =>
      fields.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
        `[name=${field}]`,
      )!;
    const ring = () => control().shadowRoot!.querySelector("[data-followed]");
    await control().updateComplete;
    expect(ring()?.textContent?.trim()).toBe(changedLabel);
    expect(control().value).toBe("");
    expect(departmentSave(current).disabled).toBe(true);
    await pick(fields, field, override);
    await current.updateComplete;
    departmentSave(current).click();
    await expect.poll(() => shell.model.salePolicies.zones[0]![field]).toBe(override);
    await expect.poll(() => shell.getAttribute("aria-busy")).toBe("false");
    expect(writes[1]).toEqual(write([{ ...terrace, [field]: override }]));
    ({ current, fields } = await openZone());
    expect(control().value).toBe(override);
    await control().updateComplete;
    expect(control().shadowRoot!.querySelector('[aria-checked="true"]')?.textContent?.trim()).toBe(
      overrideLabel,
    );
    expect(ring()).toBeNull();
    await pick(fields, field, "");
    await current.updateComplete;
    departmentSave(current).click();
    await expect.poll(() => shell.model.salePolicies.zones[0]![field]).toBeNull();
    await expect.poll(() => shell.getAttribute("aria-busy")).toBe("false");
    ({ fields } = await openZone());
    expect(writes[2]).toEqual(write([terrace]));
    expect(control().value).toBe("");
    await control().updateComplete;
    expect(ring()?.textContent?.trim()).toBe(changedLabel);
    expect(app.leave.coordinator.isDirty()).toBe(false);
    expect(writes).toHaveLength(3);
  },
);
