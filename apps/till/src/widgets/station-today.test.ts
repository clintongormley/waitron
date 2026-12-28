import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { page } from "vitest/browser";
import { TillApi } from "../api/client.js";
import { setLocale, t } from "../i18n/t.js";
import { TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import type { TillStationToday } from "./station-today.js";
import type { TillStationTodayDialog } from "./station-today-dialog.js";
import "./station-today.js";
import { chooseApprover, shownRefusal } from "./approval-step.test-helpers.js";
beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);
const station = {
  id: "grill",
  name: "Grill",
  isDefault: false,
  active: true,
  open: true,
  byHand: null,
  sendsTo: null,
  why: "open",
} as const;
const destinations = [
  { id: "pass", name: "Pass", isDefault: true },
  { id: "bar", name: "Bar", isDefault: false },
];
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}
function refused(code: string, params: object = {}) {
  return json({ error: { code, params } }, 403);
}
async function mount(
  props: Partial<TillStationToday> = {},
  reply: (path: string, init: RequestInit) => Response | Promise<Response> = () =>
    json({ destinations, openDishCount: 0 }),
) {
  const calls: { path: string; method: string; body: unknown }[] = [];
  const fetcher = vi.fn(async (path: string | URL | Request, init?: RequestInit) => {
    calls.push({
      path: String(path),
      method: init!.method!,
      body: init?.body ? JSON.parse(String(init.body)) : null,
    });
    return reply(String(path), init!);
  });
  const { el } = await mountWidget<TillStationToday>("till-station-today", {
    api: new TillApi("", fetcher),
    station,
    stations: destinations,
    ...props,
  });
  expect(el.shadowRoot, "the station status widget renders").not.toBeNull();
  return { el, calls };
}
async function dialog(el: TillStationToday) {
  await expect.poll(() => el.shadowRoot!.querySelector("till-station-today-dialog")).not.toBeNull();
  const d = el.shadowRoot!.querySelector<TillStationTodayDialog>("till-station-today-dialog")!;
  await d.updateComplete;
  return d;
}
function act(el: TillStationToday) {
  el.shadowRoot!.querySelector<HTMLElement>("[data-action]")!.click();
}
function confirm(d: TillStationTodayDialog) {
  d.shadowRoot!.querySelector<HTMLElement>("[data-submit]")!.click();
}
it.each([
  ["open", {}, "Open", "Close for today"],
  ["open ignores an old override", { byHand: "open" }, "Open", "Close for today"],
  [
    "closed by hand",
    { open: false, byHand: "closed", why: "closed_by_hand", sendsTo: "bar" },
    "Closed for today → Bar",
    "Open for today",
  ],
  [
    "closed without an override flag",
    { open: false, why: "closed_by_hand", sendsTo: "bar" },
    "Closed for today → Bar",
    "Open for today",
  ],
  [
    "closed without a destination",
    { open: false, why: "closed_by_hand" },
    "Closed for today",
    "Open for today",
  ],
  ["default", { isDefault: true }, "Default station.", null],
  ["switched off", { active: false, open: false, why: "switched_off" }, "Switched off.", null],
])("shows the %s state and the permitted action", async (_name, changes, line, action) => {
  const { el } = await mount({
    station: { ...station, ...changes } as TillStationToday["station"],
  });
  expect(el.shadowRoot!.querySelector("[data-status]")!.textContent!.trim()).toBe(line);
  expect(el.shadowRoot!.querySelector("[data-action]")?.textContent!.trim() ?? null).toBe(action);
});
it("reads destinations and closes with the default, then reports the completed write", async () => {
  const { el, calls } = await mount({}, (_path, init) =>
    init.method === "PUT"
      ? new Response(null, { status: 204 })
      : json({ destinations, openDishCount: 0 }),
  );
  const heard: unknown[] = [];
  el.addEventListener("station-today-changed", (e) => heard.push((e as CustomEvent).detail));
  act(el);
  const d = await dialog(el);
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-action]")!.variant,
  ).toBe("secondary");
  confirm(d);
  await expect.poll(() => heard).toEqual([{ stationId: "grill" }]);
  expect(calls).toEqual([
    { path: "/api/stations/grill/today", method: "GET", body: null },
    {
      path: "/api/stations/grill/today",
      method: "PUT",
      body: { state: "closed", sendsToStationId: "pass" },
    },
  ]);
  expect(el.shadowRoot!.querySelector("till-station-today-dialog")).toBeNull();
});
it.each(["closed", "inactive"])(
  "refreshes a %s destination refusal, then focuses the field and allows another attempt",
  async (reason) => {
    let reads = 0;
    let refresh!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => (refresh = resolve));
    const { el, calls } = await mount({}, (_path, init) =>
      init.method === "PUT"
        ? refused("station.destination_invalid", { reason })
        : ++reads === 1
          ? json({ destinations, openDishCount: 0 })
          : pending,
    );
    act(el);
    const d = await dialog(el);
    d.shadowRoot!.querySelector("wt-combobox")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "bar" } }),
    );
    await d.updateComplete;
    confirm(d);
    await expect.poll(() => reads).toBe(2);
    await expect.poll(() => d.shadowRoot!.querySelector("wt-combobox")!.disabled).toBe(true);
    refresh(json({ destinations: [destinations[0]], openDishCount: 0 }));
    const field = d.shadowRoot!.querySelector("wt-combobox")!;
    await expect.poll(() => d.shadowRoot!.activeElement).toBe(field);
    expect(field.value).toBe("pass");
    expect(d.shadowRoot!.querySelector("wt-combobox")!.error).toBe(
      "That station cannot take the work now.",
    );
    confirm(d);
    await expect.poll(() => calls.filter((c) => c.method === "PUT").length).toBe(2);
    expect(calls.at(-1)!.body).toEqual({ state: "closed", sendsToStationId: "pass" });
  },
);
it.each(["pin.invalid", "pin.throttled"])(
  "asks a manager and retains the PIN step after %s",
  async (pinCode) => {
    let writes = 0;
    const { el, calls } = await mount(
      {
        station: {
          ...station,
          open: false,
          byHand: "closed",
          why: "closed_by_hand",
          sendsTo: "pass",
        },
      },
      (path, init) => {
        if (path === "/api/service-day/authorizers")
          return json([{ personId: "manager", displayName: "Ana" }]);
        if (init.method === "PUT")
          return ++writes === 1
            ? refused("authorization.not_permitted")
            : writes === 2
              ? refused(pinCode)
              : new Response(null, { status: 204 });
        return json({ destinations, openDishCount: 0 });
      },
    );
    let changed = 0;
    el.addEventListener("station-today-changed", () => changed++);
    act(el);
    await expect
      .poll(() => el.shadowRoot!.querySelector("till-supervisor-override-dialog"))
      .not.toBeNull();
    const override = el.shadowRoot!.querySelector("till-supervisor-override-dialog")!;
    await override.updateComplete;
    expect(override.shadowRoot!.querySelector("wt-dialog")!.heading).toBe("Approval needed");
    expect(override.authorizers).toEqual([{ personId: "manager", displayName: "Ana" }]);
    await chooseApprover(override, "manager");
    const enterPin = async (pin: string) => {
      const pad = override.shadowRoot!.querySelector("till-numeric-pad")!;
      for (const digit of pin) {
        pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${digit}"]`)!.click();
        await override.updateComplete;
        await pad.updateComplete;
      }
      override.shadowRoot!.querySelector<HTMLElement>(".authorize")!.click();
    };
    await enterPin("1234");
    await expect.poll(() => override.error?.code).toBe(pinCode);
    expect(changed).toBe(0);
    await override.updateComplete;
    expect(shownRefusal(override)).toContain(pinCode === "pin.invalid" ? "Wrong PIN" : "Too many");
    await enterPin("5678");
    await expect.poll(() => changed).toBe(1);
    expect(calls.filter((c) => c.method === "PUT").map((c) => c.body)).toEqual([
      { state: "open" },
      { state: "open", override: { personId: "manager", pin: "1234" } },
      { state: "open", override: { personId: "manager", pin: "5678" } },
    ]);
  },
);
it("counts the manager's wait down in the PIN prompt after too many wrong PINs", async () => {
  let writes = 0;
  const { el } = await mount(
    {
      station: {
        ...station,
        open: false,
        byHand: "closed",
        why: "closed_by_hand",
        sendsTo: "pass",
      },
    },
    (path, init) => {
      if (path === "/api/service-day/authorizers") return json(managers);
      if (init.method === "PUT")
        return ++writes === 1
          ? refused("authorization.not_permitted")
          : json({ error: { code: "pin.throttled", params: { retryAfterSeconds: 30 } } }, 429);
      return json({ destinations, openDishCount: 0 });
    },
  );
  act(el);
  const override = await pinStep(el);
  await chooseApprover(override, "manager");
  const pad = override.shadowRoot!.querySelector("till-numeric-pad")!;
  await pad.updateComplete;
  for (const digit of "1234")
    pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${digit}"]`)!.click();
  await override.updateComplete;
  override.shadowRoot!.querySelector<HTMLElement>(".authorize")!.click();
  await expect.poll(() => override.error?.code).toBe("pin.throttled");
  await override.updateComplete;
  expect(shownRefusal(override)).toContain(
    `${t("override.pin_throttled")} ${t("login.throttled").replace("{n}", "30")}`,
  );
});
it("a closed close-for-today dialog goes away, writes nothing and frees the action", async () => {
  const { el, calls } = await mount();
  act(el);
  const d = await dialog(el);
  d.dispatchEvent(new CustomEvent("close", { bubbles: true, composed: true }));
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("till-station-today-dialog")).toBeNull();
  const action = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-action]")!;
  expect([action.variant, action.disabled]).toEqual(["primary", false]);
  expect(calls.map((call) => call.method)).toEqual(["GET"]);
});
it("closing also retries its chosen destination with manager approval", async () => {
  let writes = 0;
  const { el, calls } = await mount({}, (path, init) =>
    path.endsWith("authorizers")
      ? json([{ personId: "manager", displayName: "Ana" }])
      : init.method === "PUT"
        ? ++writes === 1
          ? refused("authorization.not_permitted")
          : new Response(null, { status: 204 })
        : json({ destinations, openDishCount: 0 }),
  );
  act(el);
  const d = await dialog(el);
  confirm(d);
  await expect
    .poll(() => el.shadowRoot!.querySelector("till-supervisor-override-dialog"))
    .not.toBeNull();
  el.shadowRoot!.querySelector("till-supervisor-override-dialog")!.dispatchEvent(
    new CustomEvent("override-confirm", { detail: { personId: "manager", pin: "1234" } }),
  );
  await expect.poll(() => writes).toBe(2);
  expect(calls.at(-1)!.body).toEqual({
    state: "closed",
    sendsToStationId: "pass",
    override: { personId: "manager", pin: "1234" },
  });
});
it("a failed read shows a localized refusal and leaves the action ready to retry", async () => {
  const { el, calls } = await mount({}, () => refused("time_zone.unreadable"));
  act(el);
  await expect
    .poll(() => el.shadowRoot!.querySelector('[role="alert"]')?.textContent)
    .toContain("The venue's clock cannot be read");
  const retry = el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
  expect(retry).not.toBeNull();
  retry!.click();
  await expect.poll(() => calls.length).toBe(2);
  expect(calls[1]).toEqual(calls[0]);
  await expect.poll(() => el.shadowRoot!.querySelector("[data-first-read-retry]")).not.toBeNull();
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-action]")!.disabled,
  ).toBe(false);
  el.station = { ...station, open: false };
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector('[role="alert"]')).toBeNull();
});
it.each(["disconnect", "station switch"])(
  "ignores a late destination read after %s",
  async (mode) => {
    let resolve!: (reply: Response) => void;
    const promise = new Promise<Response>((r) => (resolve = r));
    const { el } = await mount({}, () => promise);
    act(el);
    if (mode === "disconnect") el.remove();
    else {
      el.station = { ...station, id: "bar", name: "Bar" };
      await el.updateComplete;
    }
    resolve(json({ destinations, openDishCount: 0 }));
    await promise;
    await el.updateComplete;
    await new Promise<void>((r) => requestAnimationFrame(() => r()));
    expect(el.shadowRoot!.querySelector("till-station-today-dialog")).toBeNull();
  },
);

it("duplicate action presses share one read and a removed widget cannot report a late write", async () => {
  let resolveRead!: (reply: Response) => void;
  let resolveWrite!: (reply: Response) => void;
  const read = new Promise<Response>((r) => (resolveRead = r));
  const write = new Promise<Response>((r) => (resolveWrite = r));
  const { el, calls } = await mount({}, (_path, init) => (init.method === "PUT" ? write : read));
  let changed = 0;
  el.addEventListener("station-today-changed", () => changed++);
  act(el);
  act(el);
  expect(calls.length).toBe(1);
  resolveRead(json({ destinations, openDishCount: 0 }));
  const d = await dialog(el);
  confirm(d);
  confirm(d);
  expect(calls.length).toBe(2);
  el.remove();
  resolveWrite(new Response(null, { status: 204 }));
  await write;
  await new Promise<void>((r) => requestAnimationFrame(() => r()));
  expect(changed).toBe(0);
});
it("cancelling manager approval returns to the destination draft without another write", async () => {
  const { el, calls } = await mount({}, (path, init) =>
    path.endsWith("authorizers")
      ? json([{ personId: "manager", displayName: "Ana" }])
      : init.method === "PUT"
        ? refused("authorization.not_permitted")
        : json({ destinations, openDishCount: 0 }),
  );
  act(el);
  const d = await dialog(el);
  d.selected = "bar";
  await d.updateComplete;
  confirm(d);
  await expect
    .poll(() => el.shadowRoot!.querySelector("till-supervisor-override-dialog"))
    .not.toBeNull();
  el.shadowRoot!.querySelector("till-supervisor-override-dialog")!.dispatchEvent(
    new CustomEvent("override-cancel"),
  );
  await el.updateComplete;
  await d.updateComplete;
  expect(el.shadowRoot!.querySelector("till-supervisor-override-dialog")).toBeNull();
  expect(d.shadowRoot!.querySelector("wt-combobox")!.value).toBe("bar");
  expect(d.busy).toBe(false);
  expect(calls.filter((c) => c.method === "PUT").length).toBe(1);
});
it("an authorizer read failure returns a localized refusal without hiding the close draft", async () => {
  const { el } = await mount({}, (path, init) =>
    path.endsWith("authorizers")
      ? refused("time_zone.unreadable")
      : init.method === "PUT"
        ? refused("authorization.not_permitted")
        : json({ destinations, openDishCount: 0 }),
  );
  act(el);
  const d = await dialog(el);
  confirm(d);
  await expect.poll(() => d.refusal).toBe("time_zone.unreadable");
  expect(d.busy).toBe(false);
  expect(d.shadowRoot!.querySelector("wt-form-actions")!.error).toContain(
    "The venue's clock cannot be read",
  );
});

it("gives up reading the managers at the time limit and shows the read's refusal", async () => {
  let asked!: () => void;
  const managersAsked = new Promise<void>((resolve) => (asked = resolve));
  const { el } = await mount({}, (path, init) => {
    if (!path.endsWith("authorizers"))
      return init.method === "PUT"
        ? refused("authorization.not_permitted")
        : json({ destinations, openDishCount: 0 });
    asked();
    return new Promise((_resolve, reject) =>
      init.signal?.addEventListener("abort", () =>
        reject(new DOMException("aborted", "AbortError")),
      ),
    );
  });
  const read = vi.spyOn(el.api!, "serviceDayAuthorizers");
  act(el);
  const d = await dialog(el);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    confirm(d);
    await managersAsked;
    await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1);
    await el.updateComplete;
    await d.updateComplete;
    expect(read).toHaveBeenCalledOnce();
    expect(d.busy).toBe(true);

    await vi.advanceTimersByTimeAsync(1);
    await el.updateComplete;
    await d.updateComplete;

    expect(d.busy).toBe(false);
    expect(d.refusal).toBe("network.error");
    expect(el.shadowRoot!.querySelector("till-supervisor-override-dialog")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

const managers = [{ personId: "manager", displayName: "Ana" }];
async function pinStep(el: TillStationToday) {
  await expect
    .poll(() => el.shadowRoot!.querySelector("till-supervisor-override-dialog"))
    .not.toBeNull();
  const pin = el.shadowRoot!.querySelector("till-supervisor-override-dialog")!;
  await pin.updateComplete;
  expect(pin.authorizers).toEqual(managers);
  return pin;
}
it.each(["open", "closed"] as const)(
  "device %s requires a manager before its first write",
  async (state) => {
    const { el, calls } = await mount(
      {
        deviceMode: true,
        chip: { colour: "red", count: "0", work: "0 dishes to make", closed: "Grill · Closed" },
        station: { ...station, open: state === "closed" },
      },
      (_path, init) =>
        init.method === "PUT"
          ? new Response(null, { status: 204 })
          : json({ destinations, authorizers: managers, openDishCount: 0 }),
    );
    let changed = 0;
    el.addEventListener("station-today-changed", () => changed++);
    const menu = el.shadowRoot!.querySelector("wt-row-actions");
    expect(menu?.label).toBe(state === "closed" ? "Grill 0 dishes to make" : "Grill · Closed");
    menu!.show();
    expect(menu!.querySelector("p")?.textContent?.trim()).toBe(
      state === "closed" ? "Open · 0 dishes to make" : "Closed for today",
    );
    expect(menu!.querySelector("wt-menu-row")?.label).toBe(
      state === "closed" ? "Close for today" : "Open for today",
    );
    act(el);
    if (state === "closed") confirm(await dialog(el));
    const pin = await pinStep(el);
    expect(calls).toEqual([
      { path: "/api/device/stations/grill/today", method: "GET", body: null },
    ]);
    pin.dispatchEvent(
      new CustomEvent("override-confirm", { detail: { personId: "manager", pin: "1234" } }),
    );
    await expect.poll(() => changed).toBe(1);
    expect(calls.at(-1)).toEqual({
      path: "/api/device/stations/grill/today",
      method: "PUT",
      body: {
        state,
        ...(state === "closed" ? { sendsToStationId: "pass" } : {}),
        authorizer: { personId: "manager", pin: "1234" },
      },
    });
  },
);
it.each(["pin.invalid", "pin.throttled"])(
  "device retains its PIN and destination after %s",
  async (code) => {
    let writes = 0;
    const { el, calls } = await mount({ deviceMode: true }, (_path, init) =>
      init.method === "PUT"
        ? ++writes === 1
          ? refused(code)
          : new Response(null, { status: 204 })
        : json({ destinations, authorizers: managers, openDishCount: 0 }),
    );
    act(el);
    const close = await dialog(el);
    close
      .shadowRoot!.querySelector("wt-combobox")!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "bar" } }));
    await close.updateComplete;
    confirm(close);
    const pin = await pinStep(el);
    pin.dispatchEvent(
      new CustomEvent("override-confirm", { detail: { personId: "manager", pin: "1234" } }),
    );
    await expect.poll(() => pin.error?.code).toBe(code);
    expect(el.shadowRoot!.querySelector("till-station-today-dialog")).toBe(close);
    expect(close.shadowRoot!.querySelector("wt-combobox")!.value).toBe("bar");
    pin.dispatchEvent(
      new CustomEvent("override-confirm", { detail: { personId: "manager", pin: "5678" } }),
    );
    await expect
      .poll(() => el.shadowRoot!.querySelector("till-supervisor-override-dialog"))
      .toBeNull();
    expect(calls.filter((c) => c.method === "PUT").map((c) => c.body)).toEqual([
      {
        state: "closed",
        sendsToStationId: "bar",
        authorizer: { personId: "manager", pin: "1234" },
      },
      {
        state: "closed",
        sendsToStationId: "bar",
        authorizer: { personId: "manager", pin: "5678" },
      },
    ]);
  },
);
it("device forbidden-station read shows its sentence and permits retry", async () => {
  const { el, calls } = await mount({ deviceMode: true }, () =>
    refused("device.forbidden_station"),
  );
  act(el);
  await expect
    .poll(() => el.shadowRoot!.querySelector('[role="alert"]')?.textContent)
    .toContain("This device cannot use that station");
  expect(calls[0]!.path).toBe("/api/device/stations/grill/today");
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-action]")!.disabled,
  ).toBe(false);
});
it("cancelling a device opening PIN writes nothing and the next press asks again", async () => {
  const { el, calls } = await mount(
    { deviceMode: true, station: { ...station, open: false } },
    () => json({ destinations, authorizers: managers, openDishCount: 0 }),
  );
  act(el);
  (await pinStep(el)).dispatchEvent(new CustomEvent("override-cancel"));
  await el.updateComplete;
  expect(calls.filter((c) => c.method === "PUT")).toEqual([]);
  act(el);
  await pinStep(el);
  expect(calls.map((c) => c.path)).toEqual([
    "/api/device/stations/grill/today",
    "/api/device/stations/grill/today",
  ]);
});

it("device refreshes refused destinations through its own route and asks for a fresh PIN", async () => {
  let reads = 0;
  const { el, calls } = await mount({ deviceMode: true }, (_path, init) =>
    init.method === "PUT"
      ? refused("station.destination_invalid")
      : json({
          destinations: ++reads === 1 ? destinations : [destinations[0]],
          authorizers: managers,
        }),
  );
  act(el);
  const close = await dialog(el);
  close
    .shadowRoot!.querySelector("wt-combobox")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "bar" } }));
  await close.updateComplete;
  confirm(close);
  (await pinStep(el)).dispatchEvent(
    new CustomEvent("override-confirm", { detail: { personId: "manager", pin: "1234" } }),
  );
  await expect.poll(() => reads).toBe(2);
  await close.updateComplete;
  expect(close.shadowRoot!.querySelector("wt-combobox")!.value).toBe("pass");
  expect(close.refusal).toBe("station.destination_invalid");
  confirm(close);
  await pinStep(el);
  expect(calls.filter((c) => c.method === "PUT")).toHaveLength(1);
  expect(calls.map((c) => c.path)).toEqual([
    "/api/device/stations/grill/today",
    "/api/device/stations/grill/today",
    "/api/device/stations/grill/today",
  ]);
});
it.each(["disconnect", "station switch"])(
  "device opening ignores a late manager read after %s",
  async (mode) => {
    let resolve!: (reply: Response) => void;
    const pending = new Promise<Response>((r) => {
      resolve = r;
    });
    const { el, calls } = await mount(
      { deviceMode: true, station: { ...station, open: false } },
      () => pending,
    );
    act(el);
    if (mode === "disconnect") el.remove();
    else {
      el.station = { ...station, id: "bar" };
      await el.updateComplete;
    }
    resolve(json({ destinations, authorizers: managers, openDishCount: 0 }));
    await pending;
    await el.updateComplete;
    await new Promise<void>((r) => requestAnimationFrame(() => r()));
    expect(el.shadowRoot!.querySelector("till-supervisor-override-dialog")).toBeNull();
    expect(calls.filter((c) => c.method === "PUT")).toEqual([]);
  },
);

it("device permission refusal refreshes its managers without a session request", async () => {
  let reads = 0;
  const newManager = [{ personId: "other", displayName: "Luis" }];
  const { el, calls } = await mount(
    { deviceMode: true, station: { ...station, open: false } },
    (path, init) =>
      path === "/api/service-day/authorizers"
        ? json(newManager)
        : init.method === "PUT"
          ? refused("authorization.not_permitted")
          : json({ destinations, authorizers: ++reads === 1 ? managers : newManager }),
  );
  act(el);
  (await pinStep(el)).dispatchEvent(
    new CustomEvent("override-confirm", { detail: { personId: "manager", pin: "1234" } }),
  );
  await expect
    .poll(() => el.shadowRoot!.querySelector("till-supervisor-override-dialog")?.authorizers)
    .toEqual(newManager);
  expect(calls.map((c) => c.path)).toEqual([
    "/api/device/stations/grill/today",
    "/api/device/stations/grill/today",
    "/api/device/stations/grill/today",
  ]);
});

/** A handheld whose station read waits until its limit aborts it; `asked` settles once it is sent. */
function stalledDeviceRead(nth: number) {
  let reads = 0;
  let asked!: () => void;
  const sent = new Promise<void>((resolve) => (asked = resolve));
  const reply = (_path: string, init: RequestInit) => {
    if (init.method === "PUT") return refused("authorization.not_permitted");
    if (++reads < nth) return json({ destinations, authorizers: managers, openDishCount: 0 });
    asked();
    return new Promise<Response>((_resolve, reject) =>
      init.signal?.addEventListener("abort", () =>
        reject(new DOMException("aborted", "AbortError")),
      ),
    );
  };
  return { reply, sent };
}

it("device opening gives up reading its managers at the time limit and shows the refusal", async () => {
  const { reply, sent } = stalledDeviceRead(1);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const { el } = await mount({ deviceMode: true, station: { ...station, open: false } }, reply);
    const action = () =>
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-action]")!;
    act(el);
    await sent;
    await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1);
    await el.updateComplete;
    expect(action().disabled).toBe(true);
    expect(el.shadowRoot!.querySelector('[role="alert"]')).toBeNull();

    await vi.advanceTimersByTimeAsync(1);
    await el.updateComplete;

    expect(action().disabled).toBe(false);
    expect(
      el.shadowRoot!.querySelector('wt-banner[variant="floating-dismissible"][role="alert"]')!
        .textContent,
    ).toBe("The managers could not be loaded.");
    expect(el.shadowRoot!.querySelector("till-supervisor-override-dialog")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("till station read gives up at the time limit and frees the action", async () => {
  let asked!: () => void;
  const sent = new Promise<void>((resolve) => (asked = resolve));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const { el } = await mount({}, (_path, init) => {
      asked();
      return new Promise<Response>((_resolve, reject) =>
        init.signal?.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError")),
        ),
      );
    });
    const action = () =>
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-action]")!;
    act(el);
    await sent;
    await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1);
    await el.updateComplete;
    expect(action().disabled).toBe(true);
    expect(el.shadowRoot!.querySelector('[role="alert"]')).toBeNull();

    await vi.advanceTimersByTimeAsync(1);
    await el.updateComplete;

    expect(action().disabled).toBe(false);
    expect(el.shadowRoot!.querySelector('[role="alert"]')!.textContent?.trim()).toBe(
      "The destinations could not be loaded.",
    );
    expect(el.shadowRoot!.querySelector("till-station-today-dialog")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("device permission refusal gives up re-reading its managers at the time limit", async () => {
  const { reply, sent } = stalledDeviceRead(2);
  const { el, calls } = await mount(
    { deviceMode: true, station: { ...station, open: false } },
    reply,
  );
  act(el);
  const pin = await pinStep(el);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    pin.dispatchEvent(
      new CustomEvent("override-confirm", { detail: { personId: "manager", pin: "1234" } }),
    );
    await sent;
    await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector('[role="alert"]')).toBeNull();

    await vi.advanceTimersByTimeAsync(1);
    await el.updateComplete;

    expect(el.shadowRoot!.querySelector('[role="alert"]')!.textContent).toBe(
      "The managers could not be loaded.",
    );
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});

it.each(["answer", "refusal"])(
  "ignores an old %s after reconnecting the same widget",
  async (reply) => {
    let finish!: (response: Response) => void;
    let count = 0;
    const { el, calls } = await mount({}, () =>
      ++count === 1
        ? new Promise((resolve) => (finish = resolve))
        : json({ destinations, openDishCount: 0 }),
    );
    const read = vi.spyOn(el.api!, "stationToday");
    act(el);
    await expect.poll(() => typeof finish).toBe("function");
    const parent = el.parentElement!;
    el.remove();
    parent.append(el);
    await el.updateComplete;
    finish(
      reply === "answer"
        ? json({ destinations, openDishCount: 0 })
        : refused("time_zone.unreadable"),
    );
    await Promise.allSettled([read.mock.results[0]!.value]);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("till-station-today-dialog")).toBeNull();
    expect(el.shadowRoot!.querySelector('[role="alert"]')).toBeNull();
    act(el);
    await dialog(el);
    expect(calls).toHaveLength(2);
  },
);

describe.each(["en", "es"] as const)(
  "current station states without schedule wording in %s",
  (locale) => {
    it.each([
      [{ byHand: "open" }, "Open", "Abierta"],
      [
        { open: false, byHand: null, why: "closed_by_hand", sendsTo: "bar" },
        "Closed for today → Bar",
        "Cerrada por hoy → Bar",
      ],
      [{ open: false, byHand: null, why: "closed_by_hand" }, "Closed for today", "Cerrada por hoy"],
    ] as const)("renders %j as a current state", async (changes, english, spanish) => {
      setLocale(locale);
      try {
        const { el } = await mount({ station: { ...station, ...changes } });
        expect(el.shadowRoot!.querySelector("[data-status]")!.textContent!.trim()).toBe(
          locale === "en" ? english : spanish,
        );
      } finally {
        setLocale("en");
      }
    });
  },
);

it.each([
  ["en", "light", 1280],
  ["en", "dark", 1280],
  ["es", "light", 1280],
  ["es", "dark", 1280],
  ["en", "light", 390],
  ["en", "dark", 390],
  ["es", "light", 390],
  ["es", "dark", 390],
] as const)("looks at station status in %s %s at %i", async (locale, theme, width) => {
  const previous = { width: innerWidth, height: innerHeight };
  try {
    await page.viewport(width, 700);
    setLocale(locale);
    for (const changes of [
      {},
      { open: false, byHand: "closed", why: "closed_by_hand", sendsTo: "bar" },
      { open: false, byHand: "closed", why: "closed_by_hand" },
      { isDefault: true, why: "default" },
      { active: false, open: false, why: "switched_off" },
    ] as const) {
      const { el } = await mountWidget<TillStationToday>(
        "till-station-today",
        {
          station: { ...station, ...changes },
          stations: destinations,
        },
        theme,
      );
      const line = el.shadowRoot!.querySelector<HTMLElement>(".line")!;
      expect(line.getBoundingClientRect().right).toBeLessThanOrEqual(width);
      expect(el.shadowRoot!.querySelector("[data-status]")!.textContent).not.toMatch(
        /outside|horario/,
      );
    }
    await page.screenshot({
      path: `__screenshots__/station-status-${locale}-${theme}-${width}.png`,
    });
  } finally {
    setLocale("en");
    await page.viewport(previous.width, previous.height);
  }
});

it.each([false, true])(
  "mode device=%s carries the disposition through manager approval and retry",
  async (deviceMode) => {
    let writes = 0;
    const { el, calls } = await mount({ deviceMode }, (path, init) => {
      if (path.endsWith("authorizers")) return json(managers);
      if (init.method === "PUT")
        return ++writes === 1
          ? refused("authorization.not_permitted")
          : new Response(null, { status: 204 });
      return json({
        destinations,
        openDishCount: 2,
        ...(deviceMode ? { authorizers: managers } : {}),
      });
    });
    act(el);
    const d = await dialog(el);
    expect(d.shadowRoot!.textContent).toContain("2 unfinished dishes");
    const choice = d.shadowRoot!.querySelector('wt-combobox[name="openDishes"]');
    expect(choice).not.toBeNull();
    confirm(d);
    expect(calls.filter((c) => c.method === "PUT")).toEqual([]);
    choice!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "send" } }));
    await d.updateComplete;
    confirm(d);
    let pin = await pinStep(el);
    const originalPeople = pin.authorizers;
    pin.dispatchEvent(
      new CustomEvent("override-confirm", { detail: { personId: "manager", pin: "1234" } }),
    );
    if (deviceMode) {
      await expect.poll(() => pin.authorizers).not.toBe(originalPeople);
      await el.updateComplete;
      pin = await pinStep(el);
      pin.dispatchEvent(
        new CustomEvent("override-confirm", { detail: { personId: "manager", pin: "1234" } }),
      );
    }
    await expect.poll(() => writes).toBe(2);
    expect(calls.filter((c) => c.method === "PUT").map((c) => c.body)).toEqual([
      {
        state: "closed",
        sendsToStationId: "pass",
        openDishes: "send",
        ...(deviceMode ? { authorizer: { personId: "manager", pin: "1234" } } : {}),
      },
      {
        state: "closed",
        sendsToStationId: "pass",
        openDishes: "send",
        ...(deviceMode
          ? { authorizer: { personId: "manager", pin: "1234" } }
          : { override: { personId: "manager", pin: "1234" } }),
      },
    ]);
  },
);

it("refreshes dishes that arrived after the closing read and asks before retrying", async () => {
  let reads = 0;
  let writes = 0;
  const { el, calls } = await mount({}, (_path, init) => {
    if (init.method === "GET") return json({ destinations, openDishCount: ++reads === 1 ? 0 : 1 });
    return ++writes === 1
      ? json(
          { error: { code: "management.request_invalid", params: { field: "openDishes" } } },
          400,
        )
      : new Response(null, { status: 204 });
  });
  act(el);
  const d = await dialog(el);
  confirm(d);
  await expect.poll(() => reads).toBe(2);
  await d.updateComplete;
  const choice = d.shadowRoot!.querySelector('wt-combobox[name="openDishes"]');
  expect(choice).not.toBeNull();
  expect(d.shadowRoot!.textContent).toContain("1 unfinished dish");
  const submit = d.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-submit]")!;
  expect(submit.disabled).toBe(false);
  confirm(d);
  await d.updateComplete;
  expect(submit.disabled).toBe(true);
  expect(choice).toHaveProperty("invalid", true);
  expect(writes).toBe(1);
  choice!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "leave" } }));
  await d.updateComplete;
  confirm(d);
  await expect.poll(() => writes).toBe(2);
  expect(calls.at(-1)!.body).toEqual({
    state: "closed",
    sendsToStationId: "pass",
    openDishes: "leave",
  });
});

it("the default chip shows zero without a menu", async () => {
  const { el } = await mount({
    station: { ...station, isDefault: true },
    chip: { colour: "red", count: "0", work: "0 dishes to make", closed: "Grill · Closed" },
  });
  expect(el.shadowRoot!.querySelector(".chip")?.textContent?.replace(/\s+/g, "")).toBe("Grill0");
  expect(el.shadowRoot!.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe(
    "Grill 0 dishes to make",
  );
  const { el: other } = await mount({ chip: el.chip });
  const trigger = other
    .shadowRoot!.querySelector("wt-row-actions")!
    .shadowRoot!.querySelector("button")!;
  const shape = (node: Element) => {
    const style = getComputedStyle(node);
    return [style.borderRadius, style.paddingInlineStart, style.fontSize, style.minHeight];
  };
  expect(shape(el.shadowRoot!.querySelector(".chip")!)).toEqual(shape(trigger));
  expect(el.shadowRoot!.querySelector("wt-row-actions")).toBeNull();
});
