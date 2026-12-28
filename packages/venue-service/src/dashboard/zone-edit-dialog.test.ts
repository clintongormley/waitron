import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { OpeningHoursApi } from "./opening-hours-client.js";
import { clickServiceChoice } from "../testing/service-settings-fixture.js";
import {
  cleanupZoneEditors,
  mountZoneEditor,
  editZoneName,
  zoneSave,
  zoneFields,
} from "../testing/zone-edit-fixture.js";
beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupZoneEditors();
  setLocale("en");
  vi.restoreAllMocks();
});
it("shows no season sentence, hours link or floor-plan link, and reads neither", async () => {
  const hours = vi.spyOn(OpeningHoursApi.prototype, "watchOpeningHours");
  const paths: string[] = [];
  const { el } = await mountZoneEditor((async (path: string) => {
    paths.push(path);
    return { tables: [] };
  }) as DashboardRequest);
  await new Promise((resolve) => setTimeout(resolve, 50));
  await el.updateComplete;
  const root = el.shadowRoot!;
  expect(root.querySelector("[data-test=closed-week-summary]")).toBeNull();
  expect(root.querySelector("[data-test=zone-opening-hours]")).toBeNull();
  expect(root.querySelector("[data-test=zone-floor-plan]")).toBeNull();
  expect(root.querySelector("a")).toBeNull();
  expect(paths.filter((path) => path.includes("/floor-plan"))).toEqual([]);
  expect(hours).not.toHaveBeenCalled();
});
it.each([1280, 390])(
  "Save stays below the form at %i px when Pay before sending appears",
  async (width) => {
    const old = [window.innerWidth, window.innerHeight];
    try {
      await page.viewport(width, 900);
      expect(window.innerWidth).toBe(width);
      const { el } = await mountZoneEditor();
      const fields = await zoneFields(el);
      const choices = fields.shadowRoot!.querySelectorAll("wt-segmented-control");
      const last = choices[choices.length - 1]!;
      await last.updateComplete;
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      const save = zoneSave(el).getBoundingClientRect().right;
      expect(Math.abs(save - last.getBoundingClientRect().right)).toBeLessThanOrEqual(1);
      const top = zoneSave(el).getBoundingClientRect().top;
      await clickServiceChoice(choices[0]!, "table");
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("wt-switch[name=tablePayFirst]")).not.toBeNull();
      expect(zoneSave(el).getBoundingClientRect().top).toBeCloseTo(top, 0);
    } finally {
      await page.viewport(old[0]!, old[1]!);
    }
  },
);
it("keeps the counter choices through a table-service save and department refresh", async () => {
  const { el, writes } = await mountZoneEditor();
  const fields = await zoneFields(el);
  const control = (name: string) =>
    fields.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
      `[name=${name}]`,
    );
  const counterNames = () =>
    [...fields.shadowRoot!.querySelectorAll('[name="paidWhen"], [name="collectionNumber"]')].map(
      (field) => field.getAttribute("name"),
    );
  const model = structuredClone(el.model);
  model.salePolicies.zones[0]!.paidWhen = "ticket_then_pay";
  model.salePolicies.zones[0]!.collectionNumber = "numbered";
  el.model = model;
  await el.updateComplete;
  expect(counterNames()).toEqual(["paidWhen", "collectionNumber"]);
  await clickServiceChoice(control("orderStart")!, "table");
  expect(counterNames()).toEqual([]);
  await clickServiceChoice(control("orderStart")!, "counter");
  expect(control("paidWhen")!.value).toBe("ticket_then_pay");
  expect(control("collectionNumber")!.value).toBe("numbered");
  const refreshed = structuredClone(model);
  refreshed.salePolicies.departments[0]!.collectionNumber = "numbered";
  el.model = refreshed;
  await el.updateComplete;
  expect(control("orderStart")!.value).toBe("counter");
  expect(counterNames()).toEqual(["paidWhen", "collectionNumber"]);
  await clickServiceChoice(control("paidWhen")!, "prepay");
  await clickServiceChoice(control("collectionNumber")!, "none");
  await clickServiceChoice(control("orderStart")!, "table");
  expect(counterNames()).toEqual([]);
  zoneSave(el).click();
  await expect
    .poll(() => writes)
    .toEqual([
      [
        "/management-api/venue-service/zones/z1/settings",
        "PUT",
        {
          name: "Terrace",
          orderStart: "table",
          paidWhen: "ticket_then_pay",
          collectionNumber: "numbered",
        },
      ],
    ]);
});
it.each(["zone selection", "department refresh"])(
  "keeps Save in step with the counter choice after %s",
  async (change) => {
    const { el, app } = await mountZoneEditor();
    const model = structuredClone(el.model);
    model.salePolicies.zones[0]!.orderStart = change === "zone selection" ? "table" : "counter";
    model.salePolicies.departments[0]!.paidWhen = "prepay";
    el.model = model;
    await el.updateComplete;
    const root = (await zoneFields(el)).shadowRoot!;
    const start =
      root.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>("[name=orderStart]")!;
    if (change === "zone selection") await clickServiceChoice(start, "counter");
    const paid =
      root.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>("[name=paidWhen]")!;
    await clickServiceChoice(paid, "ticket_then_pay");
    expect(zoneSave(el).disabled).toBe(false);
    if (change === "zone selection") await clickServiceChoice(start, "table");
    else {
      const refreshed = structuredClone(model);
      refreshed.salePolicies.departments[0]!.paidWhen = "ticket_then_pay";
      el.model = refreshed;
      await el.updateComplete;
      expect(paid.value).toBe("ticket_then_pay");
      expect(zoneSave(el).disabled).toBe(false);
      expect(app.leave.coordinator.isDirty()).toBe(true);
      return;
    }
    expect(root.querySelector("[name=paidWhen]")).toBeNull();
    expect(zoneSave(el).disabled).toBe(true);
    expect(app.leave.coordinator.isDirty()).toBe(false);
  },
);
it("leaves room above and below the Zone editor on a tall desktop", async () => {
  const oldWidth = window.innerWidth;
  const oldHeight = window.innerHeight;
  try {
    await page.viewport(1280, 900);
    const { modal } = await mountZoneEditor();
    const dialog = modal.shadowRoot!.querySelector("dialog")!;
    const body = modal.shadowRoot!.querySelector('[part="body"]')!;
    expect(dialog.getBoundingClientRect().height).toBeLessThan(600);
    expect(body.scrollHeight).toBeLessThanOrEqual(body.clientHeight);
  } finally {
    await page.viewport(oldWidth, oldHeight);
  }
});
it("opens the selected zone with name and explicit service and two payment overrides", async () => {
  const { el, modal, writes } = await mountZoneEditor();
  expect(modal.heading).toBe("Edit zone: Terrace");
  const name = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!;
  expect(name.required).toBe(true);
  expect(name.value).toBe("Terrace");
  const fields = await zoneFields(el);
  const choices = [...fields.shadowRoot!.querySelectorAll("wt-segmented-control")];
  expect(choices.map((f) => f.name)).toEqual(["orderStart", "paidWhen", "collectionNumber"]);
  expect(choices[0]!.options.map((option) => option.value)).toEqual(["table", "counter"]);
  expect(choices.map((f) => f.value)).toEqual(["counter", "", ""]);
  await Promise.all(choices.map((choice) => choice.updateComplete));
  expect(
    choices.map((choice) =>
      choice.shadowRoot!.querySelector("[data-followed]")?.textContent?.trim(),
    ),
  ).toEqual([undefined, "Paid before preparation", "Don't print"]);
  expect(zoneSave(el).disabled).toBe(true);
  expect(zoneSave(el).variant).toBe("secondary");
  expect(writes).toEqual([]);
});
it("saves trimmed name and nullable policies in one request and closes before notifying its host", async () => {
  const { el, modal, writes } = await mountZoneEditor();
  const openWhenSaved: boolean[] = [];
  el.addEventListener("saved", () => openWhenSaved.push(modal.open));
  await editZoneName(el, "  Garden  ");
  zoneSave(el).click();
  await expect.poll(() => openWhenSaved).toEqual([false]);
  expect(writes).toEqual([
    [
      "/management-api/venue-service/zones/z1/settings",
      "PUT",
      {
        name: "Garden",
        orderStart: "counter",
        paidWhen: null,
        collectionNumber: null,
      },
    ],
  ]);
});
it("a blank name shows an inline error and disables Save until corrected", async () => {
  const { el, modal, writes } = await mountZoneEditor();
  await editZoneName(el, " ");
  zoneSave(el).shadowRoot!.querySelector<HTMLButtonElement>("button")!.focus();
  zoneSave(el).click();
  await el.updateComplete;
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!.error,
  ).toBe(EMPTY_REQUIRED);
  expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
  const name = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!;
  await expect
    .poll(() => name.shadowRoot!.activeElement)
    .toBe(name.shadowRoot!.querySelector("input"));
  expect(zoneSave(el).disabled).toBe(true);
  expect(modal.open).toBe(true);
  expect(writes).toEqual([]);
  await editZoneName(el, "Garden");
  expect(zoneSave(el).disabled).toBe(false);
});
it("a live deletion removes the dialog, releases its draft and reports the removed zone", async () => {
  const { el, app } = await mountZoneEditor();
  const gone = vi.fn();
  el.addEventListener("gone", gone);
  await editZoneName(el, "Draft");
  const view = structuredClone(el.model);
  view.zones[0]!.active = false;
  el.model = view;
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("wt-modal")).toBeNull();
  expect(app.leave.coordinator.isDirty()).toBe(false);
  expect(gone).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ detail: { zoneId: "z1" } }),
  );
});
it.each(["zone.name_taken", "management.request_invalid", "server.internal"])(
  "a %s refusal stays open and permits retry while naming any refused field",
  async (code) => {
    let calls = 0;
    const { el, modal } = await mountZoneEditor((async (_path, method = "GET") => {
      if (method === "GET") return { tables: [] };
      calls++;
      throw { code, params: { field: "paidWhen" } };
    }) as import("@waitron/dashboard-kit").DashboardRequest);
    await editZoneName(el, "Garden");
    zoneSave(el).click();
    await expect.poll(() => calls).toBe(1);
    const fields = await zoneFields(el);
    const name = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!;
    const actions = el.shadowRoot!.querySelector("wt-form-actions")!;
    await expect
      .poll(() => [name.error, fields.errors.paidWhen ?? "", actions.error])
      .toEqual([
        code === "zone.name_taken" ? "A zone with this name already exists." : "",
        code === "management.request_invalid" ? "This value was not accepted." : "",
        code === "server.internal" ? "The change could not be saved." : "",
      ]);
    expect(modal.open).toBe(true);
    expect(zoneSave(el).disabled).toBe(false);
    zoneSave(el).click();
    await expect.poll(() => calls).toBe(2);
  },
);
it("puts the counter service refusal beside Order start so it can be corrected", async () => {
  const { el, modal } = await mountZoneEditor((async (_path, method = "GET") => {
    if (method === "GET") return { tables: [] };
    throw {
      code: "zone.counter_has_tables",
      params: { field: "orderStart", zoneName: "Terrace" },
    };
  }) as import("@waitron/dashboard-kit").DashboardRequest);
  await editZoneName(el, "Garden");
  zoneSave(el).click();
  const fields = await zoneFields(el);
  await expect
    .poll(() => fields.errors.orderStart)
    .toBe("Terrace has tables, and Counter service needs a zone without tables.");
  expect(modal.open).toBe(true);
  expect(zoneSave(el).disabled).toBe(false);
});
it("an explicit value equal to the department remains explicit and choosing inheritance submits null", async () => {
  const { el, writes } = await mountZoneEditor();
  const model = structuredClone(el.model);
  model.salePolicies.zones[2]!.orderStart = "counter";
  el.model = model;
  el.zoneId = "z3";
  await el.updateComplete;
  const fields = await zoneFields(el);
  const paid =
    fields.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
      "[name=paidWhen]",
    )!;
  expect(paid.value).toBe("prepay");
  paid.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "" }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
  zoneSave(el).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes).toEqual([
    [
      "/management-api/venue-service/zones/z3/settings",
      "PUT",
      {
        name: "Same",
        orderStart: "counter",
        paidWhen: null,
        collectionNumber: "none",
      },
    ],
  ]);
});
it("a completed save for an old zone cannot close the replacement editor", async () => {
  let finish!: () => void;
  const { el } = await mountZoneEditor((async (_path, method = "GET") => {
    if (method === "GET") return { tables: [] };
    await new Promise<void>((resolve) => {
      finish = resolve;
    });
  }) as import("@waitron/dashboard-kit").DashboardRequest);
  const saved = vi.fn();
  el.addEventListener("saved", saved);
  await editZoneName(el, "Submitted");
  zoneSave(el).click();
  await expect.poll(() => !!finish).toBe(true);
  el.zoneId = "z2";
  await el.updateComplete;
  await editZoneName(el, "New draft");
  finish();
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("wt-modal")!.open).toBe(true);
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!.value,
  ).toBe("New draft");
  expect(saved).not.toHaveBeenCalled();
});
it("an old native close cannot dismiss a replacement zone", async () => {
  const { el, modal } = await mountZoneEditor();
  const closed = vi.fn();
  el.addEventListener("closed", closed);
  el.zoneId = "z2";
  await el.updateComplete;
  const next = el.shadowRoot!.querySelector("wt-modal")!;
  modal.dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
  await el.updateComplete;
  expect(next.open).toBe(true);
  expect(closed).not.toHaveBeenCalled();
});

it("a deleted zone shows no fields, and switching to a surviving zone shows its own", async () => {
  const { el } = await mountZoneEditor();
  el.model!.zones[0]!.active = false;
  el.model = structuredClone(el.model!);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("dashboard-service-settings-fields")).toBeNull();
  el.zoneId = "z2";
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("dashboard-service-settings-fields")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("wt-modal")!.heading).toBe("Edit zone: Bar");
});
it("a pending save visibly reports loading, disables duplicate Save and Cancel, then clears loading", async () => {
  let finish!: () => void;
  let writes = 0;
  const { el, modal } = await mountZoneEditor((async (_path, method = "GET") => {
    if (method === "GET") return { tables: [] };
    writes++;
    await new Promise<void>((resolve) => {
      finish = resolve;
    });
  }) as import("@waitron/dashboard-kit").DashboardRequest);
  await editZoneName(el, "Submitted");
  zoneSave(el).click();
  await expect.poll(() => !!finish).toBe(true);
  expect(zoneSave(el).loading).toBe(true);
  expect(zoneSave(el).disabled).toBe(true);
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>('[slot="cancel"]')!.disabled,
  ).toBe(true);
  zoneSave(el).click();
  expect(writes).toBe(1);
  finish();
  await expect.poll(() => modal.open).toBe(false);
  expect(zoneSave(el).loading).toBe(false);
});
it("a clean live snapshot adopts the zone name and raw policies, without a save", async () => {
  const { el, writes } = await mountZoneEditor();
  const view = structuredClone(el.model);
  view.zones[0]!.name = "Live terrace";
  view.salePolicies.zones[0]!.orderStart = null;
  el.model = view;
  await el.updateComplete;
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!.value,
  ).toBe("Live terrace");
  const fields = await zoneFields(el);
  expect(fields.value).toMatchObject({ orderStart: "table" });
  expect(zoneSave(el).disabled).toBe(true);
  expect(writes).toEqual([]);
});
it("a parent removed while this zone is dirty closes the editor and releases its scope", async () => {
  const { el, app } = await mountZoneEditor();
  const gone = vi.fn();
  el.addEventListener("gone", gone);
  await editZoneName(el, "Draft");
  el.model = { ...el.model, departments: el.model.departments.filter((row) => row.id !== "d1") };
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("wt-modal")).toBeNull();
  expect(app.leave.coordinator.isDirty()).toBe(false);
  expect(gone.mock.calls.map(([event]) => (event as CustomEvent).detail)).toEqual([
    { zoneId: "z1" },
  ]);
});
it("changed policy events stay inside the editor and an explicit policy saves with the name", async () => {
  const { el, app, writes } = await mountZoneEditor();
  const outside = vi.fn();
  app.addEventListener("service-settings-change", outside);
  const fields = await zoneFields(el);
  fields.dispatchEvent(
    new CustomEvent("service-settings-change", {
      detail: { value: { ...fields.value, paidWhen: "ticket_then_pay" } },
      bubbles: true,
      composed: true,
    }),
  );
  await el.updateComplete;
  zoneSave(el).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes).toEqual([
    [
      "/management-api/venue-service/zones/z1/settings",
      "PUT",
      {
        name: "Terrace",
        orderStart: "counter",
        paidWhen: "ticket_then_pay",
        collectionNumber: null,
      },
    ],
  ]);
  expect(outside).not.toHaveBeenCalled();
});

it.each(["en", "es"])(
  "a late zone name clash does not mark newer native input in %s",
  async (locale) => {
    setLocale(locale);
    let reject!: (error: unknown) => void;
    const writes: unknown[][] = [];
    const { el, modal } = await mountZoneEditor((async (path, method = "GET", body) => {
      if (method === "GET") return { tables: [] };
      writes.push([path, method, body]);
      await new Promise<void>((_resolve, refuse) => {
        reject = refuse;
      });
    }) as import("@waitron/dashboard-kit").DashboardRequest);
    const change = async (value: string) => {
      await editZoneName(el, value);
    };
    await change("Reserved");
    zoneSave(el).click();
    await expect.poll(() => writes.length).toBe(1);
    await change("Available now");
    reject({ code: "zone.name_taken", params: { name: "Reserved" } });
    await expect.poll(() => zoneSave(el).disabled).toBe(false);
    const name = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!;
    await name.updateComplete;
    expect(name.error).toBe("");
    expect(name.shadowRoot!.querySelector("input")!.value).toBe("Available now");
    expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
    expect(el.shadowRoot!.querySelector("[data-test=enable-name-clash]")).toBeNull();
    expect(modal.open).toBe(true);
    expect(zoneSave(el).variant).toBe("primary");
    expect(writes).toHaveLength(1);
    expect((writes[0]![2] as { name: string }).name).toBe("Reserved");
  },
);

it("opening another zone resets a previous validation attempt", async () => {
  const { el } = await mountZoneEditor();
  await editZoneName(el, " ");
  zoneSave(el).click();
  await el.updateComplete;
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!.error,
  ).not.toBe("");
  el.zoneId = "z2";
  await el.updateComplete;
  await editZoneName(el, " ");
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!.error,
  ).toBe("");
});
