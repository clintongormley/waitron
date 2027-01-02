import { deviceZonesFixture } from "./device-zones.js";
import { expect, vi, type Mock } from "vitest";
import { userEvent } from "vitest/browser";
import { actionSheetPart, framesRun, slidIn } from "@waitron/ui/src/test-helpers.js";
import type { TillApi } from "../src/api/client.js";
import type { TillClockState } from "../src/api/attendance-api.js";
import type { TillInfo } from "../src/api/device-session-api.js";
import type { TillApp } from "../src/till-app.js";
import "../src/till-app.js";
import { hoursView } from "./hours-fixtures.js";
import { mountWidget, type Theme } from "../src/widgets/test-helpers.js";

export function clockState(
  state: TillClockState["state"] = "out",
  id: string | null = null,
  personId = "p1",
  firstClockIn = id === null,
): TillClockState {
  return {
    personId,
    businessDay: "2026-10-14",
    state,
    lastEntryId: id,
    firstClockIn,
    shiftStart: null,
    breakStart: null,
  };
}
export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
/** Holds the next call of the mock `call` until `release`; it then answers as before, or fails with
 * `failure`. `asked` resolves once that call is made. */
export function holdNext(call: unknown, failure?: unknown) {
  const mock = call as Mock<(...args: unknown[]) => unknown>;
  const answer = mock.getMockImplementation()!;
  const asked = deferred<void>();
  const held = deferred<void>();
  mock.mockImplementationOnce(async (...args) => {
    asked.resolve();
    await held.promise;
    if (failure !== undefined) throw failure;
    return answer(...args);
  });
  return { asked: asked.promise, release: () => held.resolve() };
}
type ClockTestApi = {
  [
    K in
      | "getTill"
      | "getClockState"
      | "changeClockDepartment"
      | "clockIn"
      | "clockOut"
      | "startBreak"
      | "endBreak"
      | "logout"
      | "login"
      | "switchDeviceProfile"
      | "getTablesState"
      | "getDeviceIdentity"
      | "listDefaultZoneOffers"
      | "getHours"
      | "listMyShifts"
      | "getAttendanceInbox"
      | "getAttendanceDay"
      | "getAttendanceCommand"
      | "sendAttendanceCommand"
      | "noteTillUse"
  ]: Mock<TillApi[K]>;
};
export interface ClockAppFixture {
  el: TillApp;
  host: HTMLElement;
  api: ClockTestApi;
  info: TillInfo;
  setState(next: TillClockState): void;
  state(): TillClockState;
}
export async function clockApp(
  options: {
    state?: TillClockState;
    api?: Partial<TillApi>;
    enabled?: boolean;
    action?: boolean;
    timeoutSeconds?: number;
    theme?: Theme;
    props?: Partial<TillApp>;
  } = {},
): Promise<ClockAppFixture> {
  let state = options.state ?? clockState();
  let entries = 0;
  const info: TillInfo = {
    takeawayVat: true,
    locale: "en-GB",
    clockingAvailable: options.enabled ?? true,
    invoiceLocale: "es-ES",
    receiptLanguages: ["es-ES"],
    venueName: "Clock venue",
    venueDisplayName: "Front room",
    nif: "B10101010",
    courses: [],
    cardProvider: "none",
    activeReaders: [],
    tipsEnabled: false,
    showTipsImmediately: false,
    tipRates: ["5", "10", "15"],
    formFactor: "pos",
    capabilities: options.action === false ? [] : ["clock-in"],
    inactivityTimeoutSeconds: options.timeoutSeconds ?? null,
    startingScreen: null,
    nodeId: "node",
    servers: [],
    simplifiedInvoiceLimit: null,
    fullInvoices: false,
    themeHash: "theme",
    setupRevision: "clock",
  };
  const write = (status: TillClockState["state"]) => {
    state = clockState(status, `entry-${++entries}`, state.personId, false);
    return state;
  };
  const api = {
    getTill: vi.fn().mockResolvedValue(info),
    getContentLanguages: vi
      .fn()
      .mockResolvedValue({ defaultLanguage: "en", languages: ["en", "es"] }),
    getLocales: vi.fn().mockResolvedValue({
      locales: [
        { code: "en-GB", label: "English" },
        { code: "es-ES", label: "Spanish" },
      ],
      venueDefault: "en-GB",
      loginDefault: "en-GB",
    }),
    getDevDevices: vi.fn().mockRejectedValue({ code: "server.internal", status: 404 }),
    getDeviceIdentity: vi.fn().mockResolvedValue({
      deviceId: "clock-device",
      name: "Clock till",
      formFactor: "pos",
      kitchenScreens: [],
      profileId: "profile",
      approvedProfiles: [
        { id: "profile", name: "Clock till", formFactor: "pos" },
        { id: "other", name: "Other profile", formFactor: "pos" },
      ],
    }),
    getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [] }),
    listStaff: vi.fn().mockResolvedValue([
      { personId: "p1", displayName: "Ana" },
      { personId: "p2", displayName: "Luis" },
    ]),
    login: vi.fn().mockImplementation(async (personId: string) => {
      if (personId !== state.personId) state = clockState("out", null, personId);
      return { personId, permissions: [], locale: null };
    }),
    logout: vi.fn().mockResolvedValue(undefined),
    getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(["zone"], ["z1"])),
    listDefaultZoneOffers: vi.fn().mockResolvedValue({
      offers: [],
      menus: [],
      defaultMenuId: null,
      service: {
        open: true,
        zoneOpen: true,
        periodName: null,
        periodOccurrenceKey: null,
        keepOpen: null,
        closedZoneName: null,
      },
      context: {
        departmentName: "Restaurant",
        zoneId: "zone",
        departmentId: "department",
        serviceMode: "prepay",
      },
      zones: [],
    }),
    setServiceZone: vi.fn(),
    listWorkingOrders: vi.fn().mockResolvedValue([]),
    listCounterWaiting: vi.fn().mockResolvedValue([]),
    getStationQueue: vi.fn().mockResolvedValue({ items: [], notices: [] }),
    getTablesState: vi.fn().mockResolvedValue([]),
    listZones: vi.fn().mockResolvedValue([]),
    listStations: vi.fn().mockResolvedValue([]),
    listSentDepartmentTransfers: vi.fn().mockResolvedValue({ requests: [] }),
    listMyShifts: vi.fn().mockResolvedValue([]),
    getHours: vi
      .fn()
      .mockImplementation(async (selection) => hoursView({ personId: state.personId, selection })),
    getAttendanceInbox: vi.fn().mockImplementation(async () => ({
      personId: state.personId,
      revision: "revision",
      prompts: [],
      items: [],
      timeZone: "Europe/Madrid",
    })),
    getAttendanceDay: vi.fn().mockImplementation(async (date: string) => ({
      personId: state.personId,
      date,
      revision: "revision",
      timeZone: "Europe/Madrid",
      record: { entries: [], sessions: [], closures: [], closedPeriodImpacts: [] },
      items: [],
    })),
    getAttendanceCommand: vi.fn().mockResolvedValue(null),
    sendAttendanceCommand: vi.fn().mockImplementation(async (command) => ({
      commandId: command.commandId,
      entryIds: ["answer"],
      replayed: false,
    })),
    getClockState: vi.fn().mockImplementation(async () => state),
    changeClockDepartment: vi.fn(),
    clockIn: vi.fn().mockImplementation(async () => write("working")),
    clockOut: vi.fn().mockImplementation(async () => write("out")),
    startBreak: vi.fn().mockImplementation(async () => write("on_break")),
    endBreak: vi.fn().mockImplementation(async () => write("working")),
    switchDeviceProfile: vi.fn().mockResolvedValue({ profileId: "other", sessionEnded: false }),
    noteTillUse: vi.fn().mockResolvedValue(undefined),
  };
  Object.assign(api, options.api);
  const mounted = await mountWidget<TillApp>(
    "till-app",
    { api: api as unknown as TillApi, ...options.props },
    options.theme,
  );
  await vi.waitFor(() =>
    expect(
      mounted.el
        .shadowRoot!.querySelector("till-lock-screen")
        ?.shadowRoot?.querySelector('[data-person="p1"]'),
    ).not.toBeNull(),
  );
  return {
    ...mounted,
    api,
    info,
    setState: (next: TillClockState) => {
      state = next;
    },
    state: () => state,
  };
}
export async function signIn(el: TillApp, personId = "p1") {
  const lock = el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
    "till-lock-screen",
  )!;
  await vi.waitFor(() =>
    expect(lock.shadowRoot!.querySelector(".roster, till-numeric-pad")).not.toBeNull(),
  );
  if (lock.shadowRoot!.querySelector(`[data-person="${personId}"]`) === null) {
    await userEvent.click(lock.shadowRoot!.querySelector<HTMLElement>(".cancel")!);
    await lock.updateComplete;
  }
  await userEvent.click(
    lock.shadowRoot!.querySelector<HTMLElement>(`[data-person="${personId}"]`)!,
  );
  await lock.updateComplete;
  const pad = lock.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
    "till-numeric-pad",
  )!;
  await pad.updateComplete;
  for (let n = 0; n < 4; n++)
    await userEvent.click(pad.shadowRoot!.querySelector<HTMLElement>('[data-key="5"]')!);
  await userEvent.click(lock.shadowRoot!.querySelector<HTMLElement>(".submit")!);
}
export const clockPage = (el: TillApp) =>
  el.shadowRoot!.querySelector<HTMLElement>("till-clock-in-screen");
export async function pageButton(el: TillApp, selector: string) {
  const surface = () =>
    clockPage(el) ??
    (selector === "[data-cancel]"
      ? el.shadowRoot!.querySelector<HTMLElement>("workforce-attendance-questions")
      : null);
  await vi.waitFor(() => expect(surface()).not.toBeNull());
  await userEvent.click(surface()!.shadowRoot!.querySelector<HTMLElement>(selector)!);
}
export function clockOutSheet(el: HTMLElement) {
  return el.shadowRoot!.querySelector("till-clock-out-sheet");
}

export async function clockOutButton(el: HTMLElement, selector: string): Promise<HTMLElement> {
  return vi.waitFor(() => {
    const button = clockOutSheet(el)?.shadowRoot?.querySelector<HTMLElement>(selector);
    expect(button).toBeTruthy();
    return button!;
  });
}

export async function shellAction(el: TillApp, selector: string) {
  const shell = el.shadowRoot!.querySelector("till-shell")!;
  const button = shell.shadowRoot!.querySelector<HTMLElement>(selector)!;
  expect(button).not.toBeNull();
  const menu = button.closest("wt-row-actions")!;
  await (menu as unknown as { updateComplete: Promise<unknown> }).updateComplete;
  await userEvent.click(menu.shadowRoot!.querySelector("button")!);
  if (framesRun()) await slidIn(actionSheetPart(menu.shadowRoot!));
  await userEvent.click(button);
}
export async function working(el: TillApp) {
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-shell")).not.toBeNull());
}
/** Presses Clock in on the sign-in prompt once the sign-in's question read has settled, and waits
 * for Check your times. */
export async function askAtClockIn(f: ClockAppFixture) {
  await vi.waitFor(() => expect(f.api.getAttendanceInbox).toHaveBeenCalled());
  await Promise.allSettled(f.api.getAttendanceInbox.mock.results.map(({ value }) => value));
  await vi.waitFor(() =>
    expect(
      clockPage(f.el)?.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-button"]>(
        "[data-clock-in]",
      )?.disabled,
    ).toBe(false),
  );
  await pageButton(f.el, "[data-clock-in]");
  await vi.waitFor(() =>
    expect(f.el.shadowRoot!.querySelector("workforce-attendance-questions")).not.toBeNull(),
  );
}
