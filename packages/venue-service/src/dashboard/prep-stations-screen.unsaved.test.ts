import type { RetiredFallbackPrepStationsView as PrepStationsView } from "../../test/retired-routing-fixture-types.js";
import { afterEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import { LeaveController, applyTokens } from "@waitron/ui";
import { LiveData, setLocale } from "@waitron/dashboard-kit";
import type { PrepStationsApi } from "./routing-client.js";
import { PrepStationsScreen } from "./prep-stations-screen.js";
import type { StationEditor } from "./station-editor.js";
const view: PrepStationsView = {
  routing: {
    zones: [],
    categories: [
      { id: "drinks", name: "Drinks", parentId: null },
      { id: "cocktails", name: "Cocktails", parentId: "drinks" },
      { id: "food", name: "Food", parentId: null },
    ],
    products: [{ id: "bread", name: "Bread", categoryId: null }],
    periods: [],
    cells: [
      {
        row: { kind: "category", categoryId: "cocktails" },
        zoneId: null,
        target: { kind: "station", stationId: "bar" },
      },
    ],
    canMakeDefault: true,
    defaultStationId: "bar",
    stations: [{ id: "bar", name: "Bar", active: true, colour: "blue" }],
    stationTimes: [
      {
        stationId: "bar",

        status: { open: true, why: "default" },

        fallbackStationId: null,
        today: null,
        closedSendsTo: "bar",
      },
    ],
    todayEnds: { timeOfDay: "06:00", tomorrow: true },
    clockReadable: true,
  },
  stations: [
    {
      id: "bar",
      name: "Bar",
      active: true,
      colour: "blue",
      isDefault: true,
      warmAfterMinutes: 5,
      overdueAfterMinutes: 10,
      forgottenAfterMinutes: 15,
      readyWarningAfterMinutes: 3,
      showsRestOfOrder: false,
      printMovedSlips: true,
      ticketGrouping: "combined",
      printHeldWork: false,
      waitsForPass: false,
      bumpMode: "line",
      changesAfterSending: "held-or-waiting",
      whenClosedSendsTo: null,
    },
  ],
  categories: [
    { id: "drinks", name: "Drinks", parentId: null },
    { id: "cocktails", name: "Cocktails", parentId: "drinks" },
    { id: "food", name: "Food", parentId: null },
  ],
  zones: [],
  products: [{ id: "bread", name: "Bread" }],
  printers: [],
  stationPrinters: [],
  devices: [],
};

class StationLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  api!: PrepStationsApi;
  override render() {
    return html`<dashboard-prep-stations-screen .api=${this.api}></dashboard-prep-stations-screen>
      ${this.leave.render({ heading: "Unsaved changes", message: "Discard unsaved changes?", keepLabel: "Keep editing", discardLabel: "Discard changes" })}`;
  }
}
customElements.define("station-leave-test-app", StationLeaveApp);
let app: StationLeaveApp;
afterEach(() => app?.remove());
function deferred() {
  let resolve!: () => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
async function mount(
  write?: Promise<void>,
  refreshFails = false,
  liveData?: LiveData,
  loaded = view,
) {
  const writes: unknown[] = [];
  let reads = 0;
  app = document.createElement("station-leave-test-app") as StationLeaveApp;
  app.api = {
    liveData,
    readPassCoverage: async () => [],
    load: async () => {
      if (++reads > 1 && refreshFails) throw { code: "connection.failed" };
      return structuredClone(loaded);
    },
    createStation: async (body: unknown) => {
      writes.push(body);
      await write;
      return { id: "created-station" };
    },
    updateStation: async (id: string, body: unknown) => {
      writes.push({ id, body });
      await write;
    },
  } as unknown as PrepStationsApi;
  setLocale("en");
  applyTokens(app);
  document.body.append(app);
  await app.updateComplete;
  const screen = app.shadowRoot!.querySelector<PrepStationsScreen>(
    "dashboard-prep-stations-screen",
  )!;
  await expect
    .poll(() => screen.shadowRoot?.querySelector("[data-test=new-station]"))
    .not.toBeNull();
  return { screen, writes };
}
async function open(screen: PrepStationsScreen, rename: boolean) {
  const root = rename
    ? screen
        .shadowRoot!.querySelector("prep-station-table")!
        .shadowRoot!.querySelector("wt-data-table")!.shadowRoot!
    : screen.shadowRoot!;
  await expect
    .poll(() => root.querySelector(`[data-test=${rename ? "edit-bar" : "new-station"}]`))
    .not.toBeNull();
  root.querySelector<HTMLElement>(`[data-test=${rename ? "edit-bar" : "new-station"}]`)!.click();
  await screen.updateComplete;
  await screen.shadowRoot!.querySelector("prep-station-editor")!.updateComplete;
  const modal = modalIn(screen)!;
  await modal.updateComplete;
  return modal;
}
function modalIn(screen: PrepStationsScreen) {
  return (
    screen
      .shadowRoot!.querySelector("prep-station-editor")
      ?.shadowRoot?.querySelector("wt-modal") ?? null
  );
}
/** The form's `wt-close`; take it before the click that closes it. */
function closeOf(modal: HTMLElementTagNameMap["wt-modal"]) {
  return new Promise((resolve) => modal.addEventListener("wt-close", resolve, { once: true }));
}
async function field(
  modal: HTMLElementTagNameMap["wt-modal"],
  value: string,
  name = "stationName",
) {
  const input = modal.querySelector(`:is(wt-input, wt-number-stepper)[name=${name}]`)!;
  input.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  await ((modal.getRootNode() as ShadowRoot).host as HTMLElementTagNameMap["prep-station-editor"])
    .updateComplete;
  await modal.updateComplete;
}
/** Every message the form shows: each field's own, then the line above the buttons. */
function shownErrors(modal: HTMLElementTagNameMap["wt-modal"]) {
  const holders = [
    ...modal.querySelectorAll<HTMLElement & { error: string }>(
      "wt-input, wt-number-stepper, wt-colour-chooser, wt-combobox",
    ),
    modal.querySelector<HTMLElement & { error: string }>("wt-form-actions")!,
  ];
  return holders.map((holder) => holder.error).filter(Boolean);
}
function unload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
async function question() {
  await app.updateComplete;
  const q = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await q.updateComplete;
  return q;
}
async function choose(decision: "keep" | "discard") {
  const q = await question();
  expect(q.open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${decision}]`)!.click();
  await expect.poll(() => q.open).toBe(false);
}
const withPass: PrepStationsView = {
  ...view,
  stations: [...view.stations, { ...view.stations[0]!, id: "upstairs", isDefault: false }],
  printers: [{ id: "pass", name: "Pass printer", active: true, paperWidth: "80mm" }],
  stationPrinters: [
    { stationId: "bar", printerId: "pass" },
    { stationId: "upstairs", printerId: "pass" },
  ],
};
it("Add with the printers every station lists already chosen is clean and closes directly", async () => {
  const { screen } = await mount(undefined, false, undefined, withPass);
  const modal = await open(screen, false);
  expect(modal.querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox")!.values).toEqual([
    "pass",
  ]);
  expect(modal.querySelector("[data-test=save-station-edit]")!.hasAttribute("disabled")).toBe(true);
  expect(unload()).toBe(false);
  const closed = closeOf(modal);
  modal.querySelector<HTMLElement>("[slot=cancel]")!.click();
  await closed;
  await expect.poll(() => modalIn(screen)).toBeNull();
  expect((await question()).open).toBe(false);
});
for (const rename of [false, true]) {
  const label = rename ? "Edit" : "Add";
  it(`${label} left untouched stays clean when its chosen printer is deleted elsewhere`, async () => {
    const liveData = new LiveData();
    const { screen } = await mount(undefined, false, liveData, withPass);
    const modal = await open(screen, rename);
    const printers = () =>
      modal.querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox")!;
    expect(printers().values).toEqual(["pass"]);
    app.api.load = (async () =>
      structuredClone({
        ...withPass,
        printers: [],
        stationPrinters: [],
      })) as PrepStationsApi["load"];
    liveData.invalidate([{ type: "printers", id: "pass" }]);
    await expect.poll(() => printers().values).toEqual([]);
    await screen.updateComplete;
    await modal.updateComplete;
    expect(shownErrors(modal)).toEqual(["A printer you chose was deleted."]);
    expect(unload()).toBe(false);
    const closed = closeOf(modal);
    modal.querySelector<HTMLElement>("[slot=cancel]")!.click();
    await closed;
    await expect.poll(() => modalIn(screen)).toBeNull();
    expect((await question()).open).toBe(false);
  });
}
it("Add keeps a typed name as an edit when its chosen printer is deleted elsewhere", async () => {
  const liveData = new LiveData();
  const { screen } = await mount(undefined, false, liveData, withPass);
  const modal = await open(screen, false);
  await field(modal, "Grill");
  app.api.load = (async () =>
    structuredClone({ ...withPass, printers: [], stationPrinters: [] })) as PrepStationsApi["load"];
  liveData.invalidate([{ type: "printers", id: "pass" }]);
  await expect
    .poll(() => modal.querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox")!.values)
    .toEqual([]);
  expect(unload()).toBe(true);
  expect(modal.querySelector("[data-test=save-station-edit]")!.hasAttribute("disabled")).toBe(
    false,
  );
});
for (const rename of [false, true]) {
  const label = rename ? "Edit" : "Add";
  it(`${label} keeps name through native Escape and discards once without writing`, async () => {
    const { screen, writes } = await mount();
    const modal = await open(screen, rename);
    await field(modal, "Kitchen");
    expect(unload()).toBe(true);
    await userEvent.keyboard("{Escape}");
    expect((await question()).open).toBe(true);
    expect(modal.shadowRoot!.querySelector("dialog")!.open).toBe(true);
    await choose("keep");
    expect(modal.querySelector("wt-input")!.value).toBe("Kitchen");
    const closed = closeOf(modal);
    await userEvent.keyboard("{Escape}");
    await choose("discard");
    await closed;
    await expect.poll(() => modalIn(screen)).toBeNull();
    expect(writes).toEqual([]);
    expect(unload()).toBe(false);
  });
  it(`${label} clean and reverted submitted values close directly`, async () => {
    const { screen } = await mount();
    let modal = await open(screen, rename);
    let closed = closeOf(modal);
    modal.querySelector<HTMLElement>("[slot=cancel]")!.click();
    await closed;
    await expect.poll(() => modalIn(screen)).toBeNull();
    modal = await open(screen, rename);
    await field(modal, "Kitchen");
    await field(modal, rename ? " Bar " : "");
    expect(unload()).toBe(false);
    closed = closeOf(modal);
    modal.querySelector<HTMLElement>("[slot=cancel]")!.click();
    await closed;
    await expect.poll(() => modalIn(screen)).toBeNull();
    expect((await question()).open).toBe(false);
  });
  it(`${label} accepted write commits before a refused refresh`, async () => {
    const { screen, writes } = await mount(undefined, true);
    const modal = await open(screen, rename);
    await field(modal, "Kitchen");
    modal.querySelector<HTMLElement>("[data-test=save-station-edit]")!.click();
    await expect.poll(() => modalIn(screen)).toBeNull();
    expect(writes).toEqual(
      rename
        ? [{ id: "bar", body: { name: "Kitchen" } }]
        : [
            {
              name: "Kitchen",
              showsRestOfOrder: false,
              printMovedSlips: true,
              ticketGrouping: "combined",
              printHeldWork: false,
              waitsForPass: false,
              bumpMode: "line",
              changesAfterSending: "held-or-waiting",
              whenClosedSendsTo: null,
              warmAfterMinutes: 5,
              overdueAfterMinutes: 10,
              forgottenAfterMinutes: 15,
              readyWarningAfterMinutes: 3,
              colour: "red",
            },
          ],
    );
    expect(unload()).toBe(false);
  });
  it(`${label} refused write remains dirty and asks`, async () => {
    const write = deferred();
    const { screen } = await mount(write.promise);
    const modal = await open(screen, rename);
    await field(modal, "Kitchen");
    modal.querySelector<HTMLElement>("[data-test=save-station-edit]")!.click();
    write.reject({ code: "station.name_taken" });
    await expect
      .poll(() =>
        modal.querySelector<HTMLElement>("[data-test=save-station-edit]")!.hasAttribute("disabled"),
      )
      .toBe(false);
    expect(unload()).toBe(true);
    await userEvent.keyboard("{Escape}");
    await choose("keep");
    expect(modal.querySelector("wt-input")!.value).toBe("Kitchen");
  });
  it(`${label} pending write blocks cancellation and newer input stays dirty after success`, async () => {
    const write = deferred();
    const { screen } = await mount(write.promise);
    const modal = await open(screen, rename);
    await field(modal, "Kitchen");
    modal.querySelector<HTMLElement>("[data-test=save-station-edit]")!.click();
    await screen.updateComplete;
    expect(await modal.requestClose("escape")).toBe(false);
    expect((await question()).open).toBe(false);
    await field(modal, "Newer kitchen");
    write.resolve();
    await expect
      .poll(() =>
        modal.querySelector<HTMLElement>("[data-test=save-station-edit]")!.hasAttribute("disabled"),
      )
      .toBe(false);
    expect(modal.isConnected).toBe(true);
    expect(modal.querySelector("wt-input")!.value).toBe("Newer kitchen");
    expect(unload()).toBe(true);
    await userEvent.keyboard("{Escape}");
    await choose("discard");
  });
  it(`${label} disconnect aborts its pending question and unload handling`, async () => {
    const { screen } = await mount();
    const modal = await open(screen, rename);
    await field(modal, "Kitchen");
    await userEvent.keyboard("{Escape}");
    expect((await question()).open).toBe(true);
    screen.remove();
    await expect.poll(async () => (await question()).open).toBe(false);
    expect(unload()).toBe(false);
  });
}

for (const rename of [false, true])
  for (const refused of [false, true]) {
    it(`${rename ? "Edit" : "Add"} departed ${refused ? "refused" : "accepted"} write and field events cannot affect a new editor`, async () => {
      const write = deferred();
      const { screen } = await mount(write.promise);
      const old = await open(screen, rename);
      await field(old, "Kitchen");
      old.querySelector<HTMLElement>("[data-test=save-station-edit]")!.click();
      await screen.updateComplete;
      screen.remove();
      app.shadowRoot!.append(screen);
      await screen.updateComplete;
      const next = await open(screen, rename);
      await field(next, "New station draft");
      old
        .querySelector("wt-input")!
        .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Departed input" } }));
      if (refused) write.reject({ code: "station.name_taken" });
      else write.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
      await screen.updateComplete;
      expect(next.isConnected).toBe(true);
      expect(next.querySelector("[data-test=save-station-edit]")!.hasAttribute("disabled")).toBe(
        false,
      );
      expect(next.querySelector("wt-input")!.value).toBe("New station draft");
      expect(unload()).toBe(true);
      expect(shownErrors(next)).toEqual([]);
    });
  }
for (const [name, changed, reverted] of [
  ["warmAfterMinutes", "6", "5"],
  ["overdueAfterMinutes", "12", "10"],
  ["forgottenAfterMinutes", "20", "15"],
] as const) {
  it(`Add compares ${name} after its existing numeric conversion`, async () => {
    const { screen } = await mount();
    const modal = await open(screen, false);
    await field(modal, changed, name);
    expect(unload()).toBe(true);
    await userEvent.keyboard("{Escape}");
    await choose("keep");
    await field(modal, reverted, name);
    expect(unload()).toBe(false);
    expect(await modal.requestClose("escape")).toBe(true);
  });
}

for (const rename of [false, true]) {
  it(`${rename ? "Edit" : "Add"} reconnects its retained editor with a coordinated Save scope`, async () => {
    const { screen, writes } = await mount();
    const before = await open(screen, rename);
    screen.remove();
    await screen.updateComplete;
    expect(before.isConnected).toBe(false);
    app.shadowRoot!.append(screen);
    await screen.updateComplete;
    const modal = modalIn(screen)!;
    // The station editor keeps its own draft while away, but draws a new dialog on its return.
    expect(modal).not.toBe(before);
    const save = modal.querySelector<HTMLElementTagNameMap["wt-button"]>(
      "[data-test=save-station-edit]",
    )!;
    await save.updateComplete;
    expect(save.variant).toBe("secondary");
    expect(save.disabled).toBe(true);
    save.click();
    await screen.updateComplete;
    expect(writes).toEqual([]);
    await field(modal, "After reconnect");
    await save.updateComplete;
    expect(save.variant).toBe("primary");
    expect(save.disabled).toBe(false);
    await userEvent.keyboard("{Escape}");
    expect((await question()).open).toBe(true);
    await choose("keep");
    expect(modal.querySelector("wt-input")!.value).toBe("After reconnect");
    await userEvent.keyboard("{Escape}");
    await choose("discard");
    expect(writes).toEqual([]);
    expect(unload()).toBe(false);
  });
}

for (const rename of [false, true]) {
  it(`${rename ? "Edit" : "Add"} retains its dirty baseline through reconnect and quiets on undo`, async () => {
    const { screen, writes } = await mount();
    await open(screen, rename);
    const before = modalIn(screen)!;
    const original = before.querySelector("wt-input")!.value;
    await field(before, "Retained edit");
    screen.remove();
    await screen.updateComplete;
    expect(unload()).toBe(false);
    app.shadowRoot!.append(screen);
    await screen.updateComplete;
    const modal = modalIn(screen)!;
    const save = modal.querySelector<HTMLElementTagNameMap["wt-button"]>(
      "[data-test=save-station-edit]",
    )!;
    await save.updateComplete;
    expect(modal.querySelector("wt-input")!.value).toBe("Retained edit");
    expect(save.variant).toBe("primary");
    expect(save.disabled).toBe(false);
    expect(unload()).toBe(true);
    await field(modal, original);
    await save.updateComplete;
    expect(save.variant).toBe("secondary");
    expect(save.disabled).toBe(true);
    expect(unload()).toBe(false);
    modal.querySelector<HTMLElement>("[slot=cancel]")!.click();
    await screen.updateComplete;
    expect(writes).toEqual([]);
  });
}

it("Add edits the saved station when its write finishes while the screen is detached", async () => {
  const pending = deferred();
  const { screen, writes } = await mount(pending.promise);
  const adding = await open(screen, false);
  await field(adding, "Kitchen");
  adding.querySelector<HTMLElement>("[data-test=save-station-edit]")!.click();
  expect(writes).toHaveLength(1);
  screen.remove();
  await screen.updateComplete;
  pending.resolve();
  await pending.promise;
  await screen.updateComplete;
  app.shadowRoot!.append(screen);
  await screen.updateComplete;
  const modal = modalIn(screen)!;
  expect(modal.heading).toBe("Edit station");
  expect(modal.querySelector("wt-input")!.value).toBe("Kitchen");
  await field(modal, "Hot kitchen");
  modal.querySelector<HTMLElement>("[data-test=save-station-edit]")!.click();
  await expect
    .poll(() => writes[1])
    .toEqual({ id: "created-station", body: { name: "Hot kitchen" } });
});

it("Add cannot send another create when the screen returns during the first write", async () => {
  const pending = deferred();
  const { screen, writes } = await mount(pending.promise);
  const adding = await open(screen, false);
  await field(adding, "Kitchen");
  adding.querySelector<HTMLElement>("[data-test=save-station-edit]")!.click();
  expect(writes).toHaveLength(1);
  screen.remove();
  await screen.updateComplete;
  app.shadowRoot!.append(screen);
  await screen.updateComplete;
  const modal = modalIn(screen)!;
  await field(modal, "Hot kitchen");
  modal.querySelector<HTMLElement>("[data-test=save-station-edit]")!.click();
  expect(writes).toHaveLength(1);
  pending.resolve();
  await expect.poll(() => modalIn(screen)?.heading).toBe("Edit station");
  expect(modal.querySelector("wt-input")!.value).toBe("Hot kitchen");
  expect(writes).toHaveLength(1);
  modal.querySelector<HTMLElement>("[data-test=save-station-edit]")!.click();
  await expect
    .poll(() => writes[1])
    .toEqual({ id: "created-station", body: { name: "Hot kitchen" } });
});

for (const outcome of ["written", "refused"] as const) {
  it(`Edit ignores a save ${outcome} after reconnect once a newer save is sent`, async () => {
    const { screen } = await mount();
    const requests: { name: unknown; write: ReturnType<typeof deferred> }[] = [];
    app.api.updateStation = (async (_id: string, body: { name?: unknown }) => {
      const write = deferred();
      requests.push({ name: body.name, write });
      await write.promise;
    }) as PrepStationsApi["updateStation"];
    const first = await open(screen, true);
    await field(first, "First");
    first.querySelector<HTMLElement>("[data-test=save-station-edit]")!.click();
    await expect.poll(() => requests.length).toBe(1);
    screen.remove();
    await screen.updateComplete;
    app.shadowRoot!.append(screen);
    await screen.updateComplete;
    const modal = modalIn(screen)!;
    await field(modal, "Second");
    const save = modal.querySelector<HTMLElementTagNameMap["wt-button"]>(
      "[data-test=save-station-edit]",
    )!;
    save.click();
    await expect.poll(() => requests.length).toBe(2);
    expect(requests.map((request) => request.name)).toEqual(["First", "Second"]);
    await expect.poll(() => save.loading).toBe(true);
    if (outcome === "written") requests[0]!.write.resolve();
    else requests[0]!.write.reject({ code: "station.name_taken" });
    await new Promise((resolve) => setTimeout(resolve, 50));
    await screen.updateComplete;
    expect(modalIn(screen)).not.toBeNull();
    expect(save.loading).toBe(true);
    expect(modal.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input")!.error).toBe("");
    requests[1]!.write.resolve();
    await expect.poll(() => modalIn(screen)).toBeNull();
  });
}

for (const outcome of ["written", "refused"] as const) {
  it(`Edit counts a lone save ${outcome} after reconnect when no newer save was sent`, async () => {
    const { screen } = await mount();
    const requests: ReturnType<typeof deferred>[] = [];
    app.api.updateStation = (async () => {
      const write = deferred();
      requests.push(write);
      await write.promise;
    }) as PrepStationsApi["updateStation"];
    const first = await open(screen, true);
    await field(first, "First");
    first.querySelector<HTMLElement>("[data-test=save-station-edit]")!.click();
    await expect.poll(() => requests.length).toBe(1);
    screen.remove();
    await screen.updateComplete;
    app.shadowRoot!.append(screen);
    await screen.updateComplete;
    const modal = modalIn(screen)!;
    const save = modal.querySelector<HTMLElementTagNameMap["wt-button"]>(
      "[data-test=save-station-edit]",
    )!;
    if (outcome === "written") {
      requests[0]!.resolve();
      await expect.poll(() => modalIn(screen)).toBeNull();
    } else {
      requests[0]!.reject({ code: "station.name_taken" });
      await expect
        .poll(() => modal.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input")!.error)
        .not.toBe("");
      expect(modalIn(screen)).toBe(modal);
      await save.updateComplete;
      expect(save.loading).toBe(false);
    }
    expect(requests).toHaveLength(1);
  });
}

it("Edit keeps a redrawn editor open when a lone save written after reconnect finds it changed", async () => {
  const { screen } = await mount();
  const write = deferred();
  app.api.updateStation = (async () => {
    await write.promise;
  }) as PrepStationsApi["updateStation"];
  const load = app.api.load.bind(app.api);
  let loads = 0;
  app.api.load = (async () => {
    loads++;
    return load();
  }) as PrepStationsApi["load"];
  const first = await open(screen, true);
  await field(first, "First");
  first.querySelector<HTMLElement>("[data-test=save-station-edit]")!.click();
  screen.remove();
  await screen.updateComplete;
  app.shadowRoot!.append(screen);
  await screen.updateComplete;
  const modal = modalIn(screen)!;
  await field(modal, "Typed while it was sent");
  await expect.poll(() => loads).toBe(1);
  write.resolve();
  await expect.poll(() => loads).toBe(2);
  await screen.updateComplete;
  expect(modalIn(screen)).toBe(modal);
  expect(modal.querySelector("wt-input")!.value).toBe("Typed while it was sent");
  expect(unload()).toBe(true);
});

it("Add station with only its colour changed counts as unsaved, asks before closing, and keeps the colour as a string", async () => {
  const { screen, writes } = await mount();
  const modal = await open(screen, false);
  const picker = modal.querySelector("wt-colour-chooser")!;
  await picker.updateComplete;
  const tile = (colour: string) =>
    picker.shadowRoot!.querySelector<HTMLElement>(`[role=radio][data-value="${colour}"]`)!;
  expect(picker.value).toBe("red");
  expect(unload()).toBe(false);
  picker.show();
  tile("teal").click();
  await screen.updateComplete;
  await picker.updateComplete;
  expect(picker.value).toBe("teal");
  expect(tile("teal").getAttribute("aria-checked")).toBe("true");
  expect(unload()).toBe(true);
  await userEvent.keyboard("{Escape}");
  await choose("keep");
  expect(modalIn(screen)).not.toBeNull();
  await field(modal, "Grill");
  modal.querySelector<HTMLElement>("[data-test=save-station-edit]")!.click();
  await expect.poll(() => writes.length).toBe(1);
  expect((writes[0] as { colour: unknown }).colour).toBe("teal");
});

it("Add station counts picking the opened colour again as no change and closes without asking", async () => {
  const { screen, writes } = await mount();
  const modal = await open(screen, false);
  const picker = modal.querySelector("wt-colour-chooser")!;
  await picker.updateComplete;
  const pick = async (colour: string) => {
    picker.show();
    picker.shadowRoot!.querySelector<HTMLElement>(`[role=radio][data-value="${colour}"]`)!.click();
    await screen.updateComplete;
    await picker.updateComplete;
  };
  expect(picker.value).toBe("red");
  await pick("teal");
  expect(unload()).toBe(true);
  await pick("red");
  expect(picker.value).toBe("red");
  expect(unload()).toBe(false);
  const closed = closeOf(modal);
  modal.querySelector<HTMLElement>("[slot=cancel]")!.click();
  await closed;
  await expect.poll(() => modalIn(screen)).toBeNull();
  expect((await question()).open).toBe(false);
  expect(writes).toEqual([]);
});

it("A773 station policy: a refreshed station list keeps a changed switch", async () => {
  const liveData = new LiveData();
  const { screen } = await mount(undefined, false, liveData);
  let loads = 0;
  const load = app.api.load.bind(app.api);
  app.api.load = (async () => {
    loads++;
    return load();
  }) as PrepStationsApi["load"];
  await open(screen, true);
  const waits = () =>
    modalIn(screen)!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
      "wt-switch[name=waitsForPass]",
    )!;
  waits().dispatchEvent(new CustomEvent("wt-change", { detail: { checked: true } }));
  await screen.updateComplete;
  liveData.invalidate([{ type: "kitchen_stations", id: "bar" }]);
  await expect.poll(() => loads).toBe(1);
  await screen.updateComplete;
  const editor = screen.shadowRoot!.querySelector<StationEditor>("prep-station-editor")!;
  await editor.updateComplete;
  expect(waits().checked).toBe(true);
  expect(
    modalIn(screen)!.querySelector<HTMLElementTagNameMap["wt-button"]>(
      "[data-test=save-station-edit]",
    )!.disabled,
  ).toBe(false);
  expect(unload()).toBe(true);
});
