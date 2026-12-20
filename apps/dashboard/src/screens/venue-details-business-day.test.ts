import type { WtFormActions, WtInput } from "@waitron/ui";
import { afterEach, expect, it, vi } from "vitest";
import { LiveData } from "@waitron/dashboard-kit";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { venueDetailsFixture } from "../testing/venue-details-fixture.js";
import type { DashboardApi } from "../api/client.js";
import type { BusinessDayStartInput, BusinessDayStartPreview } from "../api/venue-api.js";
import type { VenueDetailsPanel } from "./venue-details-panel.js";
import { setLocale } from "../i18n/t.js";
import "./venue-details-panel.js";

afterEach(() => {
  cleanupWidgets();
  vi.restoreAllMocks();
  setLocale("es-ES");
});
it("uses the future-start editor and keeps the scalar start out of the general form", async () => {
  const api = { getVenueDetails: async () => venueDetailsFixture() } as unknown as DashboardApi;
  const { el } = await mountWidget<VenueDetailsPanel>("dashboard-venue-details-panel", { api });
  await expect
    .poll(() => el.shadowRoot!.querySelector("dashboard-business-day-start-editor"))
    .toBeTruthy();
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=edit]")!.click();
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[name=dayCutover]")).toBeNull();
  expect(el.shadowRoot!.querySelector("dashboard-business-day-start-editor")!.model.revision).toBe(
    0,
  );
});
it("reads clock-table events passively while retaining the editor draft and a save action error", async () => {
  const liveData = new LiveData();
  let current = venueDetailsFixture();
  let foreground = 0,
    background = 0;
  const passive = {
    getVenueDetails: async () => {
      background++;
      return structuredClone(current);
    },
  };
  const api = {
    liveData,
    background: passive,
    getVenueDetails: async () => {
      foreground++;
      return current;
    },
    previewBusinessDayStart: async () => {
      throw { code: "connection.failed" };
    },
  } as unknown as DashboardApi;
  const { el } = await mountWidget<VenueDetailsPanel>("dashboard-venue-details-panel", { api });
  await expect
    .poll(() => el.shadowRoot!.querySelector("dashboard-business-day-start-editor"))
    .toBeTruthy();
  const editor = el.shadowRoot!.querySelector("dashboard-business-day-start-editor")!;
  await editor.updateComplete;
  editor.shadowRoot!.querySelector<HTMLElement>("[data-test=change]")!.click();
  await editor.updateComplete;
  const time = editor.shadowRoot!.querySelector("[name=dayCutover]")!;
  time.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "bad" }, bubbles: true, composed: true }),
  );
  await editor.updateComplete;
  current = { ...current, businessDayClock: { ...current.businessDayClock, revision: 1 } };
  liveData.invalidate([{ type: "day_cutover_changes" }]);
  await expect.poll(() => background).toBe(1);
  await expect.poll(() => editor.model.revision).toBe(1);
  expect(editor.shadowRoot!.querySelector<WtInput>("[name=dayCutover]")!.value).toBe("bad");
  expect(foreground).toBe(1);
});
it("closes the successful editor before a refresh failure and reports a read failure", async () => {
  let reads = 0;
  const initial = venueDetailsFixture();
  initial.businessDayClock.currentBusinessDay = "2026-11-01";
  const api = {
    getVenueDetails: async () => {
      if (++reads > 1) throw { code: "connection.failed" };
      return initial;
    },
  } as unknown as DashboardApi;
  const { el } = await mountWidget<VenueDetailsPanel>("dashboard-venue-details-panel", { api });
  await expect
    .poll(() => el.shadowRoot!.querySelector("dashboard-business-day-start-editor"))
    .toBeTruthy();
  const editor = el.shadowRoot!.querySelector("dashboard-business-day-start-editor")!;
  editor.dispatchEvent(
    new CustomEvent("saved", { detail: initial, bubbles: true, composed: true }),
  );
  await expect.poll(() => el.shadowRoot!.querySelector("[data-first-read-failed]")).toBeTruthy();
  expect(el.shadowRoot!.querySelector("[data-test=save]")).toBeNull();
});
function detailsAt(boxTime: number) {
  const initial = venueDetailsFixture({ timeZone: "Europe/Madrid", dayCutover: "05:00" });
  const startsAt = "2026-10-21T01:00:00.000Z";
  return {
    ...initial,
    businessDayClock: {
      clock: {
        timeZone: "Europe/Madrid",
        dayCutover: "05:00",
        cutoverChanges: [{ effectiveBusinessDay: "2026-10-21", dayCutover: "03:00" }],
      },
      revision: 1,
      ...(boxTime < Date.parse(startsAt)
        ? {
            currentBusinessDay: "2026-10-20",
            pending: {
              effectiveBusinessDay: "2026-10-21",
              dayCutover: "03:00",
              startsAt,
            },
          }
        : { currentBusinessDay: "2026-10-21", pending: null }),
    },
  };
}

it("re-reads passively at the waiting change's moment and then shows the new start, with no active read", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(new Date("2026-10-21T00:59:50.000Z"));
  let active = 0,
    passive = 0;
  const api = {
    liveData: new LiveData(),
    getVenueDetails: async () => {
      active++;
      return detailsAt(Date.now());
    },
    background: {
      getVenueDetails: async () => {
        passive++;
        return detailsAt(Date.now());
      },
    },
  } as unknown as DashboardApi;
  try {
    const { el } = await mountWidget<VenueDetailsPanel>("dashboard-venue-details-panel", { api });
    await vi.advanceTimersByTimeAsync(0);
    await el.updateComplete;
    const editor = el.shadowRoot!.querySelector("dashboard-business-day-start-editor")!;
    await editor.updateComplete;
    const read = (sel: string) =>
      [...editor.shadowRoot!.querySelectorAll(sel)].map((n) => n.textContent!.trim());
    expect(read("[data-test=saved-dayCutover]")).toEqual(["05:00"]);
    expect(read("[data-test=new-start-value]")).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(passive).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    vi.useRealTimers();
    await expect.poll(() => passive).toBe(1);
    await expect.poll(() => read("[data-test=saved-dayCutover]")).toEqual(["03:00"]);
    expect(read("[data-test=new-start-value]")).toEqual([]);
    expect(active).toBe(1);
  } finally {
    vi.useRealTimers();
  }
});

it("keeps the Venue details read refreshing while live updates are connected", async () => {
  vi.useFakeTimers({
    toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
  vi.setSystemTime(new Date("2026-10-21T00:59:50.000Z"));
  const liveData = new LiveData();
  liveData.setConnected(true);
  const snapshot = () => detailsAt(Date.now() - 10_000);
  const active = vi.fn(async () => snapshot());
  const passive = vi.fn(async () => snapshot());
  const api = {
    liveData,
    getVenueDetails: active,
    background: { getVenueDetails: passive },
  } as unknown as DashboardApi;
  try {
    const { el } = await mountWidget<VenueDetailsPanel>("dashboard-venue-details-panel", { api });
    await vi.advanceTimersByTimeAsync(10_001);
    const editor = el.shadowRoot!.querySelector("dashboard-business-day-start-editor")!;
    const waiting = () => editor.shadowRoot!.querySelector("[data-test=saved-new-start]");
    expect(passive).toHaveBeenCalledTimes(2);
    expect(waiting()).toBeTruthy();
    await vi.advanceTimersByTimeAsync(49_998);
    expect(waiting()).toBeTruthy();
    await vi.advanceTimersByTimeAsync(1);
    expect(waiting()).toBeNull();
    expect(
      editor.shadowRoot!.querySelector("[data-test=saved-dayCutover]")?.textContent?.trim(),
    ).toBe("03:00");
    expect(active).toHaveBeenCalledTimes(1);
  } finally {
    cleanupWidgets();
    vi.useRealTimers();
  }
});

it("a real child save closes before the parent refresh fails and cannot submit twice", async () => {
  let reads = 0,
    writes = 0;
  const initial = venueDetailsFixture();
  initial.businessDayClock.currentBusinessDay = "2026-11-01";
  const api = {
    getVenueDetails: async () => {
      if (++reads > 1) throw { code: "connection.failed" };
      return initial;
    },
    previewBusinessDayStart: async () => ({
      revision: 0,
      previousDay: {
        businessDay: "2026-11-03",
        dayCutover: "05:00",
        startAt: "2026-11-03T04:00:00Z",
        endAt: "2026-11-04T02:00:00Z",
      },
      effectiveDay: {
        businessDay: "2026-11-04",
        dayCutover: "03:00",
        startAt: "2026-11-04T02:00:00Z",
        endAt: "2026-11-05T02:00:00Z",
      },
      conflicts: [],
      conflictCount: 0,
      unlistedCount: 0,
      backupDeadlines: { archive: null, cloud: null },
    }),
    putBusinessDayStart: async () => {
      writes++;
      return { changed: true, model: initial };
    },
  } as unknown as DashboardApi;
  const { el } = await mountWidget<VenueDetailsPanel>("dashboard-venue-details-panel", { api });
  await expect
    .poll(() => el.shadowRoot!.querySelector("dashboard-business-day-start-editor"))
    .toBeTruthy();
  const editor = el.shadowRoot!.querySelector("dashboard-business-day-start-editor")!;
  await editor.updateComplete;
  editor.shadowRoot!.querySelector<HTMLElement>("[data-test=change]")!.click();
  await editor.updateComplete;
  for (const [name, value] of [["dayCutover", "03:00"]]) {
    editor
      .shadowRoot!.querySelector(`[name=${name}]`)!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );
    await editor.updateComplete;
  }
  const save =
    editor.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=save]")!;
  await expect.poll(() => save.disabled).toBe(false);
  expect(editor.shadowRoot!.querySelector("[data-test=acknowledge]")).toBeNull();
  save.click();
  await expect.poll(() => el.shadowRoot!.querySelector("[data-first-read-failed]")).toBeTruthy();
  expect(writes).toBe(1);
  expect(editor.shadowRoot!.querySelector("wt-input")).toBeNull();
  expect(editor.shadowRoot!.querySelector("[data-test=save]")).toBeNull();
});

const CLOCK_CHANGED = "The business-day start has changed.";
async function openOnSharedClock() {
  setLocale("en-GB");
  const server = { revision: 0, dayCutover: "05:00", refuseAlways: false, changeOnRead: false };
  const counts = { previews: 0, passiveReads: 0 };
  const writes: BusinessDayStartInput[] = [];
  const details = () => {
    const model = venueDetailsFixture({ dayCutover: server.dayCutover });
    return {
      ...model,
      businessDayClock: { ...model.businessDayClock, revision: server.revision },
    };
  };
  const check = (revision: number) => {
    if (server.refuseAlways || revision !== server.revision)
      throw { code: "venue.business_day_changed" };
  };
  const api = {
    liveData: new LiveData(),
    getVenueDetails: async () => details(),
    background: {
      getVenueDetails: async () => {
        counts.passiveReads++;
        // Without a timer turn, an endless loop would hang the page instead of failing a count.
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (server.changeOnRead) server.revision++;
        return details();
      },
    },
    previewBusinessDayStart: async (input: {
      dayCutover: string;
      expectedClockRevision: number;
    }): Promise<BusinessDayStartPreview> => {
      counts.previews++;
      check(input.expectedClockRevision);
      return {
        revision: server.revision,
        previousDay: {
          businessDay: "2026-10-06",
          dayCutover: server.dayCutover,
          startAt: "2026-10-06T03:00:00.000Z",
          endAt: "2026-10-07T01:00:00.000Z",
        },
        effectiveDay: {
          businessDay: "2026-10-07",
          dayCutover: input.dayCutover,
          startAt: "2026-10-07T01:00:00.000Z",
          endAt: "2026-10-08T01:00:00.000Z",
        },
        conflicts: [],
        conflictCount: 0,
        unlistedCount: 0,
        backupDeadlines: { archive: null, cloud: null },
      };
    },
    putBusinessDayStart: async (input: BusinessDayStartInput) => {
      writes.push(input);
      check(input.expectedClockRevision);
      return { changed: true, model: details() };
    },
  } as unknown as DashboardApi;
  const { el } = await mountWidget<VenueDetailsPanel>("dashboard-venue-details-panel", { api });
  const find = () => el.shadowRoot!.querySelector("dashboard-business-day-start-editor");
  await expect.poll(find).toBeTruthy();
  const editor = find()!;
  await editor.updateComplete;
  const q = <T extends HTMLElement>(sel: string) => editor.shadowRoot!.querySelector<T>(sel);
  const press = async (action: string) => {
    q(`[data-test=${action}]`)!.click();
    await editor.updateComplete;
  };
  const field = () => q<WtInput>("[name=dayCutover]");
  const type = async (value: string) => {
    field()!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
    );
    await editor.updateComplete;
  };
  const save = () => q<HTMLElementTagNameMap["wt-button"]>("[data-test=save]");
  const refusals = () =>
    [
      field()?.error,
      q<WtFormActions>("wt-form-actions")?.error,
      ...[...editor.shadowRoot!.querySelectorAll("[role=alert]")].map((n) => n.textContent?.trim()),
    ].filter(Boolean);
  const reopen = async () => {
    await press("cancel");
    await expect.poll(field).toBeNull();
    await press("change");
  };
  const settle = async () => {
    for (let turn = 0; turn < 20; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      await editor.updateComplete;
    }
  };
  return { server, counts, writes, editor, press, field, type, save, refusals, reopen, settle };
}

it("reads the new start after a refused Save, so Cancel and reopening lets the next Save through", async () => {
  const { server, counts, writes, editor, press, field, type, save, refusals, reopen } =
    await openOnSharedClock();
  await press("change");
  await type("03:00");
  await expect.poll(() => save()!.disabled).toBe(false);
  Object.assign(server, { revision: 1, dayCutover: "04:00" });
  await press("save");
  await expect.poll(refusals).toEqual([CLOCK_CHANGED]);
  await expect.poll(() => editor.model.revision).toBe(1);
  await editor.updateComplete;
  expect(refusals()).toEqual([CLOCK_CHANGED]);
  expect(field()!.value).toBe("03:00");
  await reopen();
  expect(field()!.value).toBe("04:00");
  expect(refusals()).toEqual([]);
  await type("03:00");
  await expect.poll(() => save()!.disabled).toBe(false);
  expect(counts.passiveReads).toBe(1);
  await press("save");
  await expect.poll(field).toBeNull();
  expect(writes.map((write) => write.expectedClockRevision)).toEqual([0, 1]);
});
it("reads the new start after a refused preview, so Cancel and reopening lets a Save through", async () => {
  const { server, counts, writes, editor, press, field, type, save, refusals, reopen } =
    await openOnSharedClock();
  await press("change");
  Object.assign(server, { revision: 1, dayCutover: "04:00" });
  await type("03:00");
  await expect.poll(refusals).toEqual([CLOCK_CHANGED]);
  await expect.poll(() => editor.model.revision).toBe(1);
  await editor.updateComplete;
  expect(refusals()).toEqual([CLOCK_CHANGED]);
  expect(field()!.value).toBe("03:00");
  await reopen();
  expect(field()!.value).toBe("04:00");
  expect(refusals()).toEqual([]);
  await type("03:00");
  await expect.poll(() => save()!.disabled).toBe(false);
  expect(counts.passiveReads).toBe(1);
  await press("save");
  await expect.poll(field).toBeNull();
  expect(writes.map((write) => write.expectedClockRevision)).toEqual([1]);
});
it.each([
  ["the same start", false],
  ["a newer start each time", true],
])(
  "reads once for each refusal while the server keeps refusing and answers %s",
  async (_answer, changeOnRead) => {
    const { server, counts, writes, press, field, type, save, refusals, reopen, settle } =
      await openOnSharedClock();
    server.changeOnRead = changeOnRead;
    await press("change");
    await type("03:00");
    await expect.poll(() => save()!.disabled).toBe(false);
    server.refuseAlways = true;
    await press("save");
    await settle();
    expect(writes).toHaveLength(1);
    expect(counts).toEqual({ previews: 1, passiveReads: 1 });
    expect(refusals()).toEqual([CLOCK_CHANGED]);
    expect(field()!.value).toBe("03:00");
    await reopen();
    await type("03:00");
    await settle();
    expect(counts).toEqual({ previews: 2, passiveReads: 2 });
    expect(refusals()).toEqual([
      changeOnRead ? CLOCK_CHANGED : `The clock preview could not be loaded. ${CLOCK_CHANGED}`,
    ]);
    expect(field()!.value).toBe("03:00");
    expect(writes).toHaveLength(1);
  },
);
