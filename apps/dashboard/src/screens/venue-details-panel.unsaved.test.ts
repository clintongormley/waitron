import { LitElement, html } from "lit";
import { afterEach, expect, it } from "vitest";
import {
  LeaveController,
  type AddressLookupProvider,
  type AddressLookupResult,
  type WtInput,
} from "@waitron/ui";
import { LiveData } from "@waitron/dashboard-kit";
import type { DashboardApi } from "../api/client.js";
import type { VenueDetailWrite, VenueDetailsModel } from "../api/venue-api.js";
import { venueDetailsFixture } from "../testing/venue-details-fixture.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import "./venue-details-panel.js";
import { codeMessage } from "../i18n/codes.js";

class VenueDetailsLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  api!: DashboardApi;
  addressProvider?: AddressLookupProvider;
  readOnly = false;
  override render() {
    return html`<dashboard-venue-details-panel
        .api=${this.api}
        .readOnly=${this.readOnly}
        .addressProvider=${this.addressProvider}
      ></dashboard-venue-details-panel>
      ${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("venue-details-leave-test-app", VenueDetailsLeaveApp);
afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});
type Panel = HTMLElementTagNameMap["dashboard-venue-details-panel"];
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
async function mount(
  overrides: Partial<DashboardApi> = {},
  addressProvider?: AddressLookupProvider,
) {
  let stored = venueDetailsFixture();
  const writes: VenueDetailWrite[] = [];
  const liveData = new LiveData();
  const api = {
    liveData,
    getVenueDetails: async () => structuredClone(stored),
    patchVenueDetails: async (body: VenueDetailWrite) => {
      writes.push(structuredClone(body));
      const result = overrides.patchVenueDetails
        ? await overrides.patchVenueDetails(body)
        : { changed: true, model: { ...stored, details: { ...stored.details, ...body.changes } } };
      stored = result.model;
      return result;
    },
    ...Object.fromEntries(Object.entries(overrides).filter(([key]) => key !== "patchVenueDetails")),
  } as unknown as DashboardApi;
  const { el: app } = await mountWidget<VenueDetailsLeaveApp>("venue-details-leave-test-app", {
    api,
    addressProvider,
  });
  const panel = app.shadowRoot!.querySelector("dashboard-venue-details-panel")!;
  await expect.poll(() => panel.shadowRoot?.querySelector("[data-test=edit]")).toBeTruthy();
  click(panel, "edit");
  await panel.updateComplete;
  return { app, panel, writes, liveData };
}
function field(panel: Panel, name: string) {
  return panel.shadowRoot!.querySelector<WtInput>(`[name=${name}]`)!;
}
async function change(panel: Panel, name: string, value: string) {
  field(panel, name).dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await panel.updateComplete;
}
function click(panel: Panel, action: string) {
  panel.shadowRoot!.querySelector<HTMLElement>(`[data-test=${action}]`)!.click();
}
function unload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
function leave(app: VenueDetailsLeaveApp) {
  return app.leave.coordinator.request({ scopes: "all", reason: "navigation", proceed() {} });
}
async function choose(app: VenueDetailsLeaveApp, decision: "keep" | "discard") {
  const warning = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => warning.open).toBe(true);
  await warning.updateComplete;
  warning.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${decision}]`)!.click();
  await expect.poll(() => warning.open).toBe(false);
}

for (const [name, value, original] of [
  ["venueName", "Changed venue", " Venue "],
  ["addressLine1", "Different street", " Calle Mayor 1 "],
  ["addressLine2", "Floor 2", "   "],
  ["city", "Barcelona", "Madrid"],
  ["postalCode", "28002", " 28001 "],
] as const) {
  it(`protects a changed ${name} and exempts its normalized revert`, async () => {
    const { app, panel } = await mount();
    expect(unload()).toBe(false);
    await change(panel, name, value);
    expect(unload()).toBe(true);
    const request = leave(app);
    await choose(app, "keep");
    expect(await request).toBe("kept");
    expect(field(panel, name).value).toBe(value);
    await change(panel, name, original);
    expect(unload()).toBe(false);
    expect(await leave(app)).toBe("proceeded");
  });
}

it("being hidden ends an unchanged edit and keeps a changed one", async () => {
  const { panel } = await mount();
  await change(panel, "addressLine1", "Different street");
  panel.dispatchEvent(new Event("venue-settings-hidden"));
  await panel.updateComplete;
  expect(field(panel, "addressLine1").value).toBe("Different street");
  expect(unload()).toBe(true);
  await change(panel, "addressLine1", " Calle Mayor 1 ");
  panel.dispatchEvent(new Event("venue-settings-hidden"));
  await panel.updateComplete;
  expect(panel.shadowRoot!.querySelector("wt-input")).toBeNull();
  expect(panel.shadowRoot!.querySelector("[data-test=edit]")).not.toBeNull();
  expect(unload()).toBe(false);
});
it("page discard restores the opening values in a retained editor", async () => {
  const { app, panel } = await mount();
  await change(panel, "addressLine1", "Different street");
  const request = leave(app);
  await choose(app, "discard");
  expect(await request).toBe("proceeded");
  await panel.updateComplete;
  expect(
    field(panel, "addressLine1").shadowRoot!.querySelector<HTMLInputElement>("input")!.value,
  ).toBe("Calle Mayor 1");
  expect(unload()).toBe(false);
});
const MADRID: AddressLookupResult = {
  lines: ["Calle Mayor 2"],
  locality: "Madrid",
  administrativeAreaCode: "28",
  postalCode: "28013",
  countryCode: "ES",
};
it("a chosen address from the address search counts as an unsaved change", async () => {
  const { panel } = await mount({}, { suggest: async () => [], resolve: async () => MADRID });
  expect(unload()).toBe(false);
  panel.shadowRoot!.querySelector("wt-address-lookup")!.dispatchEvent(
    new CustomEvent("wt-address-chosen", {
      detail: { address: MADRID },
      bubbles: true,
      composed: true,
    }),
  );
  await panel.updateComplete;
  expect(field(panel, "addressLine1").value).toBe("Calle Mayor 2");
  expect(unload()).toBe(true);
});
it("page discard drops a chosen address still on its way", async () => {
  const answers: ((address: AddressLookupResult) => void)[] = [];
  const { app, panel } = await mount(
    {},
    {
      suggest: async () => [{ id: "s1", label: "Calle Mayor 2" }],
      resolve: () => new Promise((resolve) => answers.push(resolve)),
    },
  );
  const search = panel.shadowRoot!.querySelector("wt-address-lookup")!;
  search.delay = 0;
  const input = search.shadowRoot!.querySelector("input")!;
  input.value = "Calle Mayor";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await expect.poll(() => search.shadowRoot!.querySelectorAll('[role="option"]').length).toBe(1);
  search.shadowRoot!.querySelector<HTMLElement>('[role="option"]')!.click();
  await change(panel, "venueName", "Changed venue");
  const request = leave(app);
  await choose(app, "discard");
  expect(await request).toBe("proceeded");
  answers[0]!(MADRID);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await panel.updateComplete;
  expect(field(panel, "addressLine1").value).toBe("Calle Mayor 1");
  expect(unload()).toBe(false);
});
it("an accepted write clears protection before a failed refresh", async () => {
  let reads = 0;
  const { panel, writes, app } = await mount({
    getVenueDetails: async () => {
      if (++reads > 1) throw { code: "connection.failed" };
      return venueDetailsFixture();
    },
  });
  await change(panel, "addressLine1", "Different street");
  click(panel, "save");
  await expect.poll(() => panel.shadowRoot!.querySelector("[data-first-read-failed]")).toBeTruthy();
  expect(writes).toEqual([
    { changes: { addressLine1: "Different street" }, expected: venueDetailsFixture().details },
  ]);
  expect(panel.shadowRoot!.querySelector("wt-input")).toBeNull();
  expect(unload()).toBe(false);
  expect(await leave(app)).toBe("proceeded");
});
it("a refused write keeps the submitted values protected", async () => {
  const { app, panel } = await mount({
    patchVenueDetails: async () => {
      throw { code: "venue.detail_changed" };
    },
  });
  await change(panel, "addressLine1", "Different street");
  click(panel, "save");
  await expect.poll(() => panel.shadowRoot!.querySelector("wt-form-actions")?.error).toBeTruthy();
  expect(unload()).toBe(true);
  const request = leave(app);
  await choose(app, "keep");
  expect(await request).toBe("kept");
  expect(field(panel, "addressLine1").value).toBe("Different street");
});
it("a save refused because the value changed elsewhere keeps the draft, and Cancel then Edit shows the newer value", async () => {
  setLocale("en-GB");
  const newer = venueDetailsFixture({ addressLine1: "Their street" });
  let reads = 0;
  let refuse = true;
  const { app, panel, writes } = await mount({
    getVenueDetails: async () => (++reads === 1 ? venueDetailsFixture() : newer),
    patchVenueDetails: async (body) => {
      if (refuse) throw { code: "venue.detail_changed", params: { field: "addressLine1" } };
      return { changed: true, model: { ...newer, details: { ...newer.details, ...body.changes } } };
    },
  });
  const refused = { value: "My street", error: "This value changed in another session." };
  const street = () => {
    const { value, error } = field(panel, "addressLine1");
    return { value, error };
  };
  await change(panel, "addressLine1", "My street");
  click(panel, "save");
  await expect.poll(street).toEqual(refused);
  await expect.poll(() => reads).toBe(2);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await panel.updateComplete;
  expect(street()).toEqual(refused);

  click(panel, "save");
  await expect.poll(() => writes.length).toBe(2);
  await expect.poll(street).toEqual(refused);
  expect(writes[1]!.expected).toEqual(venueDetailsFixture().details);

  click(panel, "cancel");
  expect(app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  await expect.poll(() => panel.shadowRoot!.querySelector("form")).toBeNull();
  click(panel, "edit");
  await panel.updateComplete;
  expect(street()).toEqual({ value: "Their street", error: "" });

  refuse = false;
  await change(panel, "addressLine1", "My street");
  click(panel, "save");
  await expect.poll(() => writes.length).toBe(3);
  expect(writes[2]).toEqual({
    changes: { addressLine1: "My street" },
    expected: newer.details,
  });
});
it.each(["connection.failed", "server.internal"])(
  "a read that fails with %s after that refusal leaves the refusal and the draft",
  async (code) => {
    setLocale("en-GB");
    let reads = 0;
    const { panel } = await mount({
      getVenueDetails: async () => {
        if (++reads > 1) throw { code };
        return venueDetailsFixture();
      },
      patchVenueDetails: async () => {
        throw { code: "venue.detail_changed", params: { field: "addressLine1" } };
      },
    });
    await change(panel, "addressLine1", "My street");
    click(panel, "save");
    await expect.poll(() => reads).toBe(2);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await panel.updateComplete;
    expect(field(panel, "addressLine1").value).toBe("My street");
    expect(field(panel, "addressLine1").error).toBe("This value changed in another session.");
    expect(panel.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("1 field is not valid.");
    click(panel, "cancel");
    await expect
      .poll(() => panel.shadowRoot!.querySelector("[data-first-read-failed]"))
      .toBeTruthy();
  },
);
it("that refusal arriving after a page discard still brings the newer value", async () => {
  const write = deferred<{ changed: boolean; model: VenueDetailsModel }>();
  let reads = 0;
  const { app, panel } = await mount({
    getVenueDetails: async () =>
      venueDetailsFixture(++reads === 1 ? {} : { addressLine1: "Their street" }),
    patchVenueDetails: async () => write.promise,
  });
  await change(panel, "addressLine1", "My street");
  click(panel, "save");
  await panel.updateComplete;
  const discarded = leave(app);
  await choose(app, "discard");
  expect(await discarded).toBe("proceeded");
  write.reject({ code: "venue.detail_changed", params: { field: "addressLine1" } });
  await expect.poll(() => reads).toBe(2);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await panel.updateComplete;
  expect(field(panel, "addressLine1").error).toBe("");
  click(panel, "cancel");
  await expect
    .poll(() =>
      panel.shadowRoot!.querySelector("[data-test=saved-addressLine1]")?.textContent?.trim(),
    )
    .toBe("Their street");
});
it("that refusal arriving after the panel was removed reads nothing", async () => {
  const write = deferred<{ changed: boolean; model: VenueDetailsModel }>();
  let reads = 0;
  const { panel, liveData } = await mount({
    getVenueDetails: async () => {
      reads += 1;
      return venueDetailsFixture();
    },
    patchVenueDetails: async () => write.promise,
  });
  await change(panel, "addressLine1", "My street");
  click(panel, "save");
  await panel.updateComplete;
  panel.remove();
  write.reject({ code: "venue.detail_changed", params: { field: "addressLine1" } });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(reads).toBe(1);
  expect(liveData.interests).toEqual([]);
});
for (const code of [
  "venue.detail_locked",
  "venue.detail_invalid",
  "venue.detail_read_only",
  "connection.failed",
] as const) {
  for (const fieldError of [false, true]) {
    it(`${code} ${fieldError ? "field" : "form"} refusal preserves the venue draft until Discard`, async () => {
      const { app, panel, writes } = await mount({
        patchVenueDetails: async () => {
          throw { code, params: fieldError ? { field: "addressLine1" } : undefined };
        },
      });
      await change(panel, "addressLine1", "Different street");
      click(panel, "save");
      const expected =
        code === "venue.detail_locked" || code === "venue.detail_read_only"
          ? t("venue_details.read_only")
          : code === "venue.detail_invalid"
            ? t("venue_details.invalid")
            : codeMessage(code);
      await expect
        .poll(() =>
          fieldError
            ? field(panel, "addressLine1").error
            : panel.shadowRoot!.querySelector("wt-form-actions")?.error,
        )
        .toBe(expected);
      expect(field(panel, "addressLine1").value).toBe("Different street");
      expect(unload()).toBe(true);
      expect(writes).toEqual([
        { changes: { addressLine1: "Different street" }, expected: venueDetailsFixture().details },
      ]);
      click(panel, "cancel");
      expect(app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
      await expect.poll(() => panel.shadowRoot!.querySelector("wt-input")).toBeNull();
      expect(unload()).toBe(false);
    });
  }
}
it("live values do not reset the opening baseline, and disconnect invalidates a question", async () => {
  const model = venueDetailsFixture();
  let current: VenueDetailsModel = model;
  const { app, panel, liveData } = await mount({ getVenueDetails: async () => current });
  await change(panel, "addressLine1", "Different street");
  current = venueDetailsFixture({ addressLine1: "Live street" });
  liveData.invalidate([{ type: "settings.business_day" }]);
  const request = leave(app);
  await expect.poll(() => app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(true);
  panel.remove();
  expect(await request).toBe("stale");
  expect(unload()).toBe(false);
  app.shadowRoot!.prepend(panel);
  await panel.updateComplete;
  expect(unload()).toBe(true);
  const discarded = leave(app);
  await choose(app, "discard");
  expect(await discarded).toBe("proceeded");
  await panel.updateComplete;
  expect(field(panel, "addressLine1").value).toBe("Calle Mayor 1");
});
it("a pending write keeps Cancel disabled across a reconnect, and its completion closes the draft it sent", async () => {
  const write = deferred<{ changed: boolean; model: VenueDetailsModel }>();
  const { panel } = await mount({ patchVenueDetails: async () => write.promise });
  await change(panel, "addressLine1", "Different street");
  click(panel, "save");
  await panel.updateComplete;
  expect(panel.shadowRoot!.querySelector("[data-test=cancel]")!.hasAttribute("disabled")).toBe(
    true,
  );
  panel.remove();
  document.querySelector("venue-details-leave-test-app")!.shadowRoot!.prepend(panel);
  await panel.updateComplete;
  write.resolve({
    changed: true,
    model: venueDetailsFixture({ addressLine1: "Different street" }),
  });
  await expect.poll(() => panel.shadowRoot!.querySelector("[data-test=edit]")).toBeTruthy();
  expect(panel.shadowRoot!.querySelector("form")).toBeNull();
  expect(
    panel.shadowRoot!.querySelector("[data-test=saved-addressLine1]")?.textContent?.trim(),
  ).toBe("Different street");
  expect(unload()).toBe(false);
});

it("a detached input cannot edit a replacement opening", async () => {
  const { panel } = await mount();
  const old = field(panel, "addressLine1");
  click(panel, "cancel");
  await panel.updateComplete;
  click(panel, "edit");
  await panel.updateComplete;
  old.dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value: "Stale street" },
      bubbles: true,
      composed: true,
    }),
  );
  await panel.updateComplete;
  expect(field(panel, "addressLine1").value).toBe("Calle Mayor 1");
  expect(unload()).toBe(false);
});

it("detached Cancel and Save controls cannot act on a replacement draft", async () => {
  const { app, panel, writes } = await mount();
  const oldCancel = panel.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!;
  const oldSave = panel.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!;
  click(panel, "cancel");
  await panel.updateComplete;
  click(panel, "edit");
  await panel.updateComplete;
  await change(panel, "addressLine1", "Different street");
  oldSave.click();
  await panel.updateComplete;
  expect(writes).toEqual([]);
  oldCancel.click();
  await app.updateComplete;
  await panel.updateComplete;
  expect(app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  expect(field(panel, "addressLine1").value).toBe("Different street");
  expect(unload()).toBe(true);
});

it.each(["succeeds", "is refused"] as const)(
  "a save answer that %s after a page discard leaves the restored draft alone",
  async (outcome) => {
    const write = deferred<{ changed: boolean; model: VenueDetailsModel }>();
    const { app, panel } = await mount({ patchVenueDetails: async () => write.promise });
    await change(panel, "addressLine1", "Different street");
    click(panel, "save");
    await panel.updateComplete;
    const discarded = leave(app);
    await choose(app, "discard");
    expect(await discarded).toBe("proceeded");
    await panel.updateComplete;
    if (outcome === "succeeds")
      write.resolve({
        changed: true,
        model: venueDetailsFixture({ addressLine1: "Different street" }),
      });
    else write.reject({ code: "venue.detail_locked", params: { field: "addressLine1" } });
    await write.promise.catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    await panel.updateComplete;
    expect(field(panel, "addressLine1").value).toBe("Calle Mayor 1");
    expect(field(panel, "addressLine1").error).toBe("");
    expect(panel.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
    expect(
      panel.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-test=cancel]")!
        .disabled,
    ).toBe(false);
  },
);

it("drops an edited draft when the panel becomes read-only and reopens cleanly", async () => {
  const { app, panel, writes } = await mount();
  await change(panel, "addressLine1", "Discard this street");
  expect(unload()).toBe(true);
  app.readOnly = true;
  app.requestUpdate();
  await app.updateComplete;
  await panel.updateComplete;
  expect(unload()).toBe(false);
  expect(await leave(app)).toBe("proceeded");
  expect(panel.shadowRoot!.querySelector("wt-input")).toBeNull();
  expect(writes).toEqual([]);
  app.readOnly = false;
  app.requestUpdate();
  await app.updateComplete;
  await panel.updateComplete;
  expect(panel.shadowRoot!.querySelector("[data-test=edit]")).not.toBeNull();
  click(panel, "edit");
  await panel.updateComplete;
  expect(field(panel, "addressLine1").value).toBe("Calle Mayor 1");
  expect(unload()).toBe(false);
});
