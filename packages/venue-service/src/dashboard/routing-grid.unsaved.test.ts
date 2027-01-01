import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import type { RetiredFallbackPrepStationsView as PrepStationsView } from "../../test/retired-routing-fixture-types.js";
import { afterEach, describe, expect, it } from "vitest";
import { LitElement, html } from "lit";
import { LeaveController, applyTokens } from "@waitron/ui";
import { setLocale } from "@waitron/dashboard-kit";
import type { PrepStationsApi } from "./routing-client.js";
import { PrepStationsScreen } from "./prep-stations-screen.js";
const view: PrepStationsView = {
  routing: {
    zones: [{ id: "terrace", name: "Terrace", departmentId: null }],
    categories: [
      { id: "drinks", name: "Drinks", parentId: null },
      { id: "food", name: "Food", parentId: null },
    ],
    products: [{ id: "bread", name: "Bread", categoryId: "food" }],
    periods: [],
    cells: [
      {
        row: { kind: "category", categoryId: "drinks" },
        zoneId: null,
        target: { kind: "station", stationId: "bar" },
      },
    ],
    canMakeDefault: true,
    defaultStationId: "bar",
    stations: [
      { id: "bar", name: "Bar", active: true, colour: "blue" },
      { id: "kitchen", name: "Kitchen", active: true, colour: "orange" },
    ],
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
    { id: "food", name: "Food", parentId: null },
  ],
  zones: [{ id: "terrace", name: "Terrace" }],
  products: [{ id: "bread", name: "Bread" }],
  printers: [],
  stationPrinters: [],
  devices: [],
};

class CellLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  api!: PrepStationsApi;
  override render() {
    return html`<dashboard-prep-stations-screen .api=${this.api}></dashboard-prep-stations-screen>
      ${this.leave.render({ heading: "Unsaved changes", message: "Discard unsaved changes?", keepLabel: "Keep editing", discardLabel: "Discard changes" })}`;
  }
}
customElements.define("routing-cell-leave-test-app", CellLeaveApp);
let app: CellLeaveApp;
afterEach(() => {
  app?.remove();
  history.replaceState(null, "", "/");
});
function deferred() {
  let resolve!: () => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
/** `refresh` holds every read after the first until it settles; a rejected one fails them. */
async function mount(write?: Promise<void>, refresh?: Promise<void>) {
  history.replaceState(null, "", "/prep-stations/view/routing");
  const writes: unknown[] = [];
  let reads = 0;
  app = document.createElement("routing-cell-leave-test-app") as CellLeaveApp;
  app.api = {
    load: async () => {
      if (++reads > 1 && refresh) await refresh;
      return structuredClone(view);
    },
    readPassCoverage: async () => [],
    setCell: async (address: unknown, target: unknown) => {
      writes.push({ address, target });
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
  await expect.poll(() => screen.shadowRoot?.querySelector("venue-routing-grid")).not.toBeNull();
  return { screen, writes, reads: () => reads };
}
type Grid = HTMLElement & { updateComplete: Promise<unknown> };
const grid = (screen: PrepStationsScreen) =>
  screen.shadowRoot!.querySelector<Grid>("venue-routing-grid")!;
const cellOf = (screen: PrepStationsScreen, row: string, zone: string) =>
  grid(screen).shadowRoot!.querySelector<HTMLElement>(
    `td[data-row="${row}"][data-zone="${zone}"]`,
  )!;
const cellError = (screen: PrepStationsScreen, row: string, zone: string) =>
  cellOf(screen, row, zone).querySelector('[data-test="cell-error"]')?.textContent!.trim() ?? "";
const editorOf = (screen: PrepStationsScreen) =>
  grid(screen).shadowRoot!.querySelector<HTMLElementTagNameMap["routing-cell-editor"]>(
    "routing-cell-editor",
  );
async function shown(screen: PrepStationsScreen, row: string, zone: string) {
  await screen.updateComplete;
  await grid(screen).updateComplete;
  return cellOf(screen, row, zone).querySelector<HTMLElement>('a[data-test="routing-cell"]')!
    .dataset.target;
}
/** Opens the cell's editor, picks `label` for any other time and saves. */
async function choose(
  screen: PrepStationsScreen,
  row: string,
  zone: string,
  label: string,
  save = true,
) {
  await grid(screen).updateComplete;
  cellOf(screen, row, zone).querySelector<HTMLElement>('a[data-test="routing-cell"]')!.click();
  await grid(screen).updateComplete;
  const editor = editorOf(screen)!;
  await editor.updateComplete;
  const box = editor.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
    'wt-combobox[name="target"]',
  )!;
  const option = box.options.find((o) => o.label === label)!;
  box.dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value: option.value },
      bubbles: true,
      composed: true,
    }),
  );
  await editor.updateComplete;
  if (save) editor.shadowRoot!.querySelector<HTMLElement>('[data-test="save-cell"]')!.click();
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
function changeTab(screen: PrepStationsScreen, value: string) {
  screen
    .shadowRoot!.querySelector("wt-tabs")!
    .dispatchEvent(new CustomEvent("wt-tab-change", { detail: { value } }));
}
const tab = (screen: PrepStationsScreen) =>
  screen.shadowRoot!.querySelector<HTMLElement & { value: string }>("wt-tabs")!.value;

describe("a pending routing cell choice", () => {
  it("Save commits before a failed refresh", async () => {
    const refresh = deferred();
    const { screen, writes, reads } = await mount(undefined, refresh.promise);
    await choose(screen, "c:drinks", "terrace", "Kitchen");
    expect(screen.blocksNavigation()).toBeInstanceOf(Promise);
    await expect.poll(reads).toBe(2);
    await expect.poll(() => screen.blocksNavigation()).toBe(false);
    expect(writes).toEqual([
      {
        address: { row: { kind: "category", categoryId: "drinks" }, zoneId: "terrace" },
        target: { kind: "station", stationId: "kitchen" },
      },
    ]);
    // The refresh is still open: the written choice is saved, so nothing asks.
    expect(screen.shadowRoot!.querySelector("[data-test=routing-preview]")).toBeNull();
    await expect.poll(() => editorOf(screen)).toBeNull();
    expect(unload()).toBe(false);
    let left = false;
    await app.leave.coordinator.request({
      scopes: "all",
      reason: "navigation",
      proceed: () => {
        left = true;
      },
    });
    expect(left).toBe(true);
    changeTab(screen, "stations");
    await expect.poll(() => tab(screen)).toBe("stations");
    expect((await question()).open).toBe(false);
    changeTab(screen, "routing");
    await expect.poll(() => tab(screen)).toBe("routing");

    refresh.reject({ code: "connection.failed" });
    await expect
      .poll(() => screen.shadowRoot!.textContent)
      .toContain(readStateCopy("en").unreachable);
    // The write succeeded, so the cell keeps showing it until a read replaces the model.
    expect(await shown(screen, "c:drinks", "terrace")).toBe("station:kitchen");
    expect(unload()).toBe(false);
    changeTab(screen, "stations");
    await expect.poll(() => tab(screen)).toBe("stations");
    expect((await question()).open).toBe(false);
    expect(writes).toHaveLength(1);
  });

  for (const refused of [false, true]) {
    it(`a departed ${refused ? "refusal" : "save"} cannot change a replacement editor`, async () => {
      const write = deferred();
      const { screen, writes } = await mount(write.promise);
      await choose(screen, "c:drinks", "terrace", "Kitchen");
      await expect.poll(() => writes.length).toBe(1);
      screen.remove();
      app.shadowRoot!.append(screen);
      await screen.updateComplete;
      expect(screen.shadowRoot!.querySelector("[data-test=routing-preview]")).toBeNull();
      await choose(screen, "c:food", "every", "Kitchen", false);
      if (refused) write.reject({ code: "route.station_inactive" });
      else write.resolve();
      await new Promise<void>((done) => requestAnimationFrame(() => done()));
      await screen.updateComplete;
      expect(editorOf(screen)?.dirty).toBe(true);
      expect(cellError(screen, "c:drinks", "terrace")).toBe("");
      expect(grid(screen).shadowRoot!.textContent).not.toContain("This station is disabled");
      expect(writes).toHaveLength(1);
    });
  }
});
