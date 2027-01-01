import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { setLocale } from "@waitron/dashboard-kit";
import type { DeleteImpact } from "@waitron/shared";
import {
  allowedImpact,
  deferred,
  mountDelete,
  openDelete,
  view,
} from "../../test/service-delete-test-helpers.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";
const button = (dialog: HTMLElementTagNameMap["wt-delete-dialog"], kind = "confirm") =>
  dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    kind === "retry" ? "[data-first-read-retry]" : `[data-test="delete-${kind}"]`,
  )!;
async function ready(dialog: HTMLElementTagNameMap["wt-delete-dialog"]) {
  await expect.poll(() => dialog.loading).toBe(false);
  await dialog.updateComplete;
}
it("permanent delete cannot confirm a pending or failed read and retries it", async () => {
  const read = deferred<DeleteImpact>();
  const next = deferred<DeleteImpact>();
  const { screen, api } = await mountDelete({
    getDepartmentDeleteImpact: vi
      .fn()
      .mockReturnValueOnce(read.promise)
      .mockReturnValue(next.promise),
  });
  const dialog = await openDelete(screen);
  dialog.dispatchEvent(new CustomEvent("wt-delete-confirm", { detail: { id: "d1" } }));
  expect(api.deleteDepartment).not.toHaveBeenCalled();
  read.reject({ code: "connection.failed" });
  await expect
    .poll(() =>
      dialog
        .shadowRoot!.querySelector('[data-stage="unreachable"] [role="alert"]')
        ?.textContent?.trim(),
    )
    .toBe("Can't reach the box.");
  button(dialog, "retry").click();
  await expect.poll(() => dialog.loading).toBe(true);
  next.resolve(allowedImpact);
  await ready(dialog);
  expect(dialog.readError).toBe("");
  expect(button(dialog).disabled).toBe(false);
});
it("permanent delete rejects an impact for another target", async () => {
  const { screen, api } = await mountDelete({
    getDepartmentDeleteImpact: vi
      .fn()
      .mockResolvedValue({ ...allowedImpact, target: { id: "other", name: "Other" } }),
  });
  const dialog = await openDelete(screen);
  await expect.poll(() => dialog.readError).not.toBe("");
  expect(button(dialog).disabled).toBe(true);
  expect(api.deleteDepartment).not.toHaveBeenCalled();
});
it("permanent delete sends only the captured id once and prevents pending dismissal", async () => {
  const write = deferred<DeleteImpact>();
  const { screen, api } = await mountDelete({
    deleteDepartment: vi.fn().mockReturnValue(write.promise),
  });
  const dialog = await openDelete(screen);
  await ready(dialog);
  button(dialog).click();
  dialog.dispatchEvent(new CustomEvent("wt-delete-confirm", { detail: { id: "d1" } }));
  dialog.dispatchEvent(new CustomEvent("wt-close"));
  await screen.updateComplete;
  expect(api.deleteDepartment).toHaveBeenCalledExactlyOnceWith("d1");
  expect(screen.shadowRoot!.querySelector("wt-delete-dialog")).toBe(dialog);
  expect(await dialog.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel")).toBe(false);
  write.resolve(allowedImpact);
  await expect.poll(() => screen.shadowRoot!.querySelector("wt-delete-dialog")).toBeNull();
});
it("permanent delete keeps independent action and read errors, recovering only the read", async () => {
  const read = vi.fn().mockResolvedValue(allowedImpact);
  const { screen } = await mountDelete({
    getDepartmentDeleteImpact: read,
    deleteDepartment: vi.fn().mockRejectedValue({ code: "connection.failed" }),
  });
  const dialog = await openDelete(screen);
  await ready(dialog);
  button(dialog).click();
  await expect.poll(() => dialog.actionError).not.toBe("");
  read.mockRejectedValueOnce({ code: "connection.failed" });
  dialog.dispatchEvent(new CustomEvent("wt-delete-retry"));
  await expect.poll(() => dialog.readError).not.toBe("");
  button(dialog, "retry").click();
  await expect.poll(() => dialog.readError).toBe("");
  expect(dialog.actionError).not.toBe("");
  expect(button(dialog).disabled).toBe(false);
});
it("permanent delete refreshes a refusal created after the read", async () => {
  const blocked = {
    ...allowedImpact,
    refusals: [
      {
        code: "department.order_in_progress",
        params: { departmentId: "d1", count: 3 },
        targets: [],
      },
    ],
  };
  const { screen, api } = await mountDelete({
    getDepartmentDeleteImpact: vi
      .fn()
      .mockResolvedValueOnce(allowedImpact)
      .mockResolvedValue(blocked),
    deleteDepartment: vi.fn().mockRejectedValue({
      code: "department.order_in_progress",
      params: { departmentId: "d1", count: 3 },
    }),
  });
  const dialog = await openDelete(screen);
  await ready(dialog);
  button(dialog).click();
  await expect.poll(() => dialog.impact?.refusals.length).toBe(1);
  expect(dialog.actionError).toBe("An order is still open or placed in this department.");
  expect(button(dialog).disabled).toBe(true);
  expect(api.deleteDepartment).toHaveBeenCalledTimes(1);
});
it.each(["confirm", "retry", "close"])(
  "permanent delete ignores a departed %s callback on a same-render replacement",
  async (kind) => {
    const read = vi.fn().mockResolvedValue(allowedImpact);
    const { screen, api } = await mountDelete({ getDepartmentDeleteImpact: read });
    const old = await openDelete(screen);
    await ready(old);
    old.dispatchEvent(new CustomEvent("wt-close"));
    const nextPromise = openDelete(screen);
    old.dispatchEvent(
      new CustomEvent(
        kind === "confirm"
          ? "wt-delete-confirm"
          : kind === "retry"
            ? "wt-delete-retry"
            : "wt-close",
        { detail: { id: "d1" } },
      ),
    );
    const next = await nextPromise;
    await ready(next);
    expect(next).not.toBe(old);
    expect(next.open).toBe(true);
    expect(read).toHaveBeenCalledTimes(2);
    expect(api.deleteDepartment).not.toHaveBeenCalled();
  },
);
it.each(["confirm", "retry"] as const)(
  "permanent delete ignores a detached native %s control after a same-render replacement",
  async (kind) => {
    const read = vi.fn();
    if (kind === "retry") read.mockRejectedValueOnce({ code: "connection.failed" });
    else read.mockResolvedValueOnce(allowedImpact);
    read.mockResolvedValue(allowedImpact);
    const { screen, api } = await mountDelete({ getDepartmentDeleteImpact: read });
    const old = await openDelete(screen);
    await ready(old);
    if (kind === "retry") await expect.poll(() => old.readError).not.toBe("");
    const oldHost = button(old, kind);
    await oldHost.updateComplete;
    const native = oldHost.shadowRoot!.querySelector<HTMLButtonElement>("button")!;
    expect(native.disabled).toBe(false);
    old.dispatchEvent(new CustomEvent("wt-close"));
    const opening = openDelete(screen);
    const next = await opening;
    await ready(next);
    native.click();
    await screen.updateComplete;
    await next.updateComplete;
    expect(screen.shadowRoot!.querySelector("wt-delete-dialog")).toBe(next);
    expect(next.open).toBe(true);
    expect(next.impact).toEqual(allowedImpact);
    expect(read).toHaveBeenCalledTimes(2);
    expect(read.mock.calls).toEqual([["d1"], ["d1"]]);
    expect(api.deleteDepartment).not.toHaveBeenCalled();
    expect(next).not.toBe(old);
    expect(native.isConnected).toBe(false);
  },
);
it.each([false, true])(
  "permanent delete ignores a departed %s write after reconnecting",
  async (refused) => {
    const write = deferred<DeleteImpact>();
    const { screen, host, api } = await mountDelete({
      deleteDepartment: vi.fn().mockReturnValue(write.promise),
    });
    const old = await openDelete(screen);
    await ready(old);
    button(old).click();
    screen.remove();
    host.append(screen);
    const next = await openDelete(screen);
    await ready(next);
    if (refused) write.reject({ code: "connection.failed" });
    else write.resolve(allowedImpact);
    await Promise.resolve();
    await screen.updateComplete;
    expect(next.open).toBe(true);
    expect(next.actionError).toBe("");
    expect(api.deleteDepartment).toHaveBeenCalledTimes(1);
  },
);
it.each(["resolved", "rejected"] as const)(
  "permanent delete ignores a %s old write after reconnecting with the same dialog object",
  async (outcome) => {
    const write = deferred<DeleteImpact>();
    const saved = vi.fn();
    const { screen, host, api } = await mountDelete({
      deleteDepartment: vi.fn().mockReturnValue(write.promise),
    });
    screen.addEventListener("saved", saved);
    const old = await openDelete(screen);
    await ready(old);
    const retained = screen.dialog;
    button(old).click();
    await expect.poll(() => old.submitting).toBe(true);
    screen.remove();
    host.append(screen);
    await screen.updateComplete;
    const next = screen.shadowRoot!.querySelector("wt-delete-dialog")!;
    expect(next).not.toBe(old);
    expect(screen.dialog).toBe(retained);
    await ready(next);
    const modal = next.shadowRoot!.querySelector("wt-modal")!;
    await modal.updateComplete;
    expect(modal.shadowRoot!.querySelector("dialog")!.open).toBe(true);
    const confirm = button(next);
    await confirm.updateComplete;
    expect(confirm.shadowRoot!.querySelector("button")!.disabled).toBe(false);
    if (outcome === "rejected") write.reject({ code: "connection.failed" });
    else write.resolve(allowedImpact);
    await write.promise.catch(() => {});
    await screen.updateComplete;
    await next.updateComplete;
    expect(screen.dialog).toBe(retained);
    expect(screen.shadowRoot!.querySelector("wt-delete-dialog")).toBe(next);
    expect(next.open).toBe(true);
    expect(modal.shadowRoot!.querySelector("dialog")!.open).toBe(true);
    expect(next.actionError).toBe("");
    expect(next.readError).toBe("");
    expect(next.submitting).toBe(false);
    expect(saved).not.toHaveBeenCalled();
    expect(api.deleteDepartment).toHaveBeenCalledExactlyOnceWith("d1");
  },
);
it("permanent delete ignores a departed read and not-found closes only that target", async () => {
  const oldRead = deferred<DeleteImpact>();
  const read = vi.fn().mockReturnValueOnce(oldRead.promise).mockResolvedValue(allowedImpact);
  const { screen } = await mountDelete({ getDepartmentDeleteImpact: read });
  const old = await openDelete(screen);
  old.dispatchEvent(new CustomEvent("wt-close"));
  const next = await openDelete(screen);
  await ready(next);
  oldRead.resolve({
    ...allowedImpact,
    refusals: [{ code: "department.last_active", params: {}, targets: [] }],
  });
  await Promise.resolve();
  expect(next.impact).toEqual(allowedImpact);
  read.mockRejectedValue({ code: "department.not_found" });
  next.dispatchEvent(new CustomEvent("wt-delete-retry"));
  await expect.poll(() => screen.shadowRoot!.querySelector("wt-delete-dialog")).toBeNull();
});

it.each([
  ["department", "An order is still open or placed in this department."],
  ["zone", "An order is still open or placed in this zone."],
] as const)("a %s with two open orders says so once", async (kind, words) => {
  const refusals = ["o1", "o2"].flatMap((workingOrderId) => [
    { code: "zone.order_in_progress", params: { zoneId: "z1", workingOrderId }, targets: [] },
    ...(kind === "zone"
      ? []
      : [
          {
            code: "department.order_in_progress",
            params: { departmentId: "d1", workingOrderId },
            targets: [],
          },
        ]),
  ]);
  const target = kind === "zone" ? { id: "z1", name: "Patio" } : allowedImpact.target;
  const read = vi.fn().mockResolvedValue({ ...allowedImpact, target, refusals });
  const { screen } = await mountDelete(
    { getDepartmentDeleteImpact: read, getZoneDeleteImpact: read },
    "light",
    kind,
  );
  const dialog = await openDelete(screen, kind);
  await ready(dialog);
  expect(
    [...dialog.shadowRoot!.querySelectorAll('[data-group="refusals"] li')].map(
      (li) => li.textContent,
    ),
  ).toEqual([words]);
  expect(button(dialog).disabled).toBe(true);
});
const booked = (id: string, tableId: string) => ({
  code: "table.booked",
  params: { tableId, date: "2026-12-31", time: "21:00" },
  targets: [{ id, name: "Marta · 2026-12-31 21:00" }],
});
const seated = (tableId: string, tableName: string) => ({
  code: "zone.table_in_use",
  params: { zoneId: "z1", tableId, tableName },
  targets: [{ id: "p1", name: "Marta" }],
});
const bookedLine = "This booking uses a table being deleted: Marta · 2026-12-31 21:00.";
it.each([
  [
    "zone",
    "two bookings with the same words as two lines",
    [booked("b1", "t1"), booked("b2", "t2")],
    [bookedLine, bookedLine],
  ],
  [
    "department",
    "one booking on two tables as one line",
    [booked("b1", "t1"), booked("b1", "t2")],
    ["Bookings in this department: Marta · 2026-12-31 21:00."],
  ],
  [
    "zone",
    "one party on two tables as two lines",
    [seated("t1", "24"), seated("t2", "25")],
    ["24 is in use: Marta.", "25 is in use: Marta."],
  ],
] as const)("a %s lists %s", async (kind, _what, refusals, lines) => {
  const target = kind === "zone" ? { id: "z1", name: "Patio" } : allowedImpact.target;
  const read = vi.fn().mockResolvedValue({ ...allowedImpact, target, refusals });
  const { screen } = await mountDelete(
    { getDepartmentDeleteImpact: read, getZoneDeleteImpact: read },
    "light",
    kind,
  );
  const dialog = await openDelete(screen, kind);
  await ready(dialog);
  expect(
    [...dialog.shadowRoot!.querySelectorAll('[data-group="refusals"] li')].map(
      (li) => li.textContent,
    ),
  ).toEqual(lines);
});
it("a blocked zone shows the reason alone and keeps Delete disabled", async () => {
  const impact: DeleteImpact = {
    ...allowedImpact,
    target: { id: "z1", name: "Patio" },
    removes: [{ key: "tables", count: 1, targets: [] }],
    refusals: [
      {
        code: "zone.table_in_use",
        params: { tableName: "24" },
        targets: [{ id: "p1", name: "Marta" }],
      },
    ],
  };
  const { screen } = await mountDelete(
    { getZoneDeleteImpact: vi.fn().mockResolvedValue(impact) },
    "light",
    "zone",
  );
  const dialog = await openDelete(screen, "zone");
  await ready(dialog);
  expect(dialog.shadowRoot!.querySelector('[data-group="removes"]')).toBeNull();
  expect(dialog.shadowRoot!.textContent).toContain("24 is in use: Marta.");
  expect(dialog.shadowRoot!.textContent).not.toContain("This can't be undone.");
  expect(button(dialog).disabled).toBe(true);
});
it.each(["department", "zone"] as const)(
  "%s warns about collection, omits the zone’s own settings and uses native Delete",
  async (kind) => {
    const impact: DeleteImpact = {
      ...allowedImpact,
      target: kind === "zone" ? { id: "z1", name: "Patio" } : allowedImpact.target,
      removes: [
        {
          key: "tables",
          count: 3,
          targets: [{ id: "private", name: "Table without a today row" }],
        },
        { key: "collection_off", count: 1, targets: [] },
        { key: "zones", count: 2, targets: [{ id: "zone", name: "Terrace" }] },
      ],
    };
    const { screen, api } = await mountDelete(
      {
        getDepartmentDeleteImpact: vi.fn().mockResolvedValue(impact),
        getZoneDeleteImpact: vi.fn().mockResolvedValue(impact),
      },
      "light",
      kind,
    );
    const dialog = await openDelete(screen, kind);
    await ready(dialog);
    expect(
      (dialog.shadowRoot!.querySelector("wt-modal") as HTMLElement & { heading: string }).heading,
    ).toBe(`Delete ${impact.target.name}?`);
    expect(dialog.shadowRoot!.querySelector("[data-target]")).toBeNull();
    expect(dialog.shadowRoot!.textContent).toContain("Turns off online orders for collection.");
    if (kind === "zone") {
      expect(dialog.shadowRoot!.textContent).not.toContain("Deletes 3 tables.");
      expect(dialog.shadowRoot!.textContent).not.toContain("Terrace");
    } else {
      expect(dialog.shadowRoot!.textContent).toContain("Settings that are removed");
      expect(dialog.shadowRoot!.textContent).toContain("Deletes 3 tables.");
      expect(dialog.shadowRoot!.textContent).toContain("Terrace");
    }
    expect(dialog.shadowRoot!.textContent).toContain("This can't be undone.");
    expect(dialog.shadowRoot!.textContent).not.toContain("private");
    expect(dialog.shadowRoot!.querySelector('[data-group="ends"]')).toBeNull();
    await button(dialog).updateComplete;
    expect(button(dialog).shadowRoot!.querySelector("button")!.disabled).toBe(false);
    button(dialog).click();
    await expect.poll(() => screen.dialog).toBeUndefined();
    expect(kind === "zone" ? api.deleteZone : api.deleteDepartment).toHaveBeenCalledExactlyOnceWith(
      impact.target.id,
    );
  },
);
it.each([
  ["en", "Delete Restaurant?", "This can't be undone."],
  [
    "es",
    VENUE_SERVICE_STRINGS.es["venue.delete_department_heading"].replace("{name}", "Restaurant"),
    VENUE_SERVICE_STRINGS.es["venue.delete_irreversible"],
  ],
] as const)(
  "a department with nothing outside it asks by its name and shows only the warning (%s)",
  async (locale, heading, irreversible) => {
    const { screen } = await mountDelete();
    setLocale(locale);
    try {
      const dialog = await openDelete(screen);
      await ready(dialog);
      const children = [...dialog.shadowRoot!.querySelector("wt-modal")!.children];
      const status = children.filter((child) => child.getAttribute("role") === "status");
      expect(status).toHaveLength(1);
      expect(status[0]!.textContent!.trim()).toBe("");
      expect(status[0]!.querySelector("wt-spinner")).toBeNull();
      const body = children.filter(
        (child) =>
          child.getAttribute("slot") !== "footer" && child.getAttribute("role") !== "status",
      );
      const bodyText = body
        .flatMap((child) =>
          child instanceof HTMLSlotElement ? child.assignedNodes({ flatten: true }) : [child],
        )
        .map((node) => node.textContent!.trim())
        .filter(Boolean);
      expect(bodyText).toEqual([irreversible]);
      expect(
        (dialog.shadowRoot!.querySelector("wt-modal") as HTMLElement & { heading: string }).heading,
      ).toBe(heading);
    } finally {
      setLocale("en");
    }
  },
);
it("live blocker and recovery change Confirm while preserving action refusal", async () => {
  let apply!: (value: DeleteImpact) => void;
  let fail!: (error: unknown) => void;
  let recover!: () => void;
  const detach = vi.fn();
  const { screen } = await mountDelete({
    watchDepartmentDeleteImpact: vi.fn((_id, a, f, r) => {
      apply = a;
      fail = f;
      recover = r;
      return detach;
    }),
    deleteDepartment: vi.fn().mockRejectedValue({ code: "connection.failed" }),
  });
  const dialog = await openDelete(screen);
  apply(allowedImpact);
  await ready(dialog);
  button(dialog).click();
  await expect.poll(() => dialog.actionError).not.toBe("");
  fail({ code: "connection.failed" });
  await expect.poll(() => dialog.readError).not.toBe("");
  apply({
    ...allowedImpact,
    refusals: [{ code: "department.last_active", params: {}, targets: [] }],
  });
  recover();
  await screen.updateComplete;
  await dialog.updateComplete;
  expect(dialog.readError).toBe("");
  expect(dialog.actionError).not.toBe("");
  expect(button(dialog).disabled).toBe(true);
  expect(dialog.shadowRoot!.querySelector("[data-irreversible]")).toBeNull();
  apply(allowedImpact);
  await screen.updateComplete;
  await dialog.updateComplete;
  expect(button(dialog).disabled).toBe(false);
  expect(dialog.shadowRoot!.querySelector("[data-irreversible]")).not.toBeNull();
  dialog.dispatchEvent(new CustomEvent("wt-close"));
  await screen.updateComplete;
  expect(detach).toHaveBeenCalledTimes(2);
});
it("native Cancel waits for its close event and sends no deletion", async () => {
  const { screen, api } = await mountDelete();
  const dialog = await openDelete(screen);
  await ready(dialog);
  const closed = new Promise<void>((resolve) =>
    dialog.addEventListener("wt-close", () => resolve(), { once: true }),
  );
  button(dialog, "cancel").click();
  await closed;
  await expect.poll(() => screen.dialog).toBeUndefined();
  expect(api.deleteDepartment).not.toHaveBeenCalled();
});
it("native Escape cannot dismiss a pending Delete", async () => {
  const write = deferred<DeleteImpact>();
  const { screen } = await mountDelete({
    deleteDepartment: vi.fn().mockReturnValue(write.promise),
  });
  const dialog = await openDelete(screen);
  await ready(dialog);
  button(dialog).click();
  await dialog.updateComplete;
  const modal = dialog.shadowRoot!.querySelector("wt-modal")!;
  await modal.updateComplete;
  modal.shadowRoot!.querySelector<HTMLElement>(".body")!.focus();
  await userEvent.keyboard("{Escape}");
  expect(modal.shadowRoot!.querySelector("dialog")!.open).toBe(true);
  write.resolve(allowedImpact);
  await expect.poll(() => screen.dialog).toBeUndefined();
});
it("A to B to A openings invalidate the first read and callbacks", async () => {
  const old = deferred<DeleteImpact>();
  const { screen, api } = await mountDelete({
    getDepartmentDeleteImpact: vi
      .fn()
      .mockReturnValueOnce(old.promise)
      .mockResolvedValue(allowedImpact),
  });
  const first = await openDelete(screen);
  const second = await openDelete(screen, "zone");
  await ready(second);
  const next = await openDelete(screen);
  await ready(next);
  old.resolve({
    ...allowedImpact,
    refusals: [{ code: "department.last_active", params: {}, targets: [] }],
  });
  first.dispatchEvent(new CustomEvent("wt-delete-confirm", { detail: { id: "d1" } }));
  await screen.updateComplete;
  await next.updateComplete;
  expect(next.impact).toEqual(allowedImpact);
  expect(api.deleteDepartment).not.toHaveBeenCalled();
  expect(first.isConnected).toBe(false);
});

it.each(["readonly", "refreshing"] as const)(
  "%s confirmation cannot write even from a retained native control",
  async (mode) => {
    const { screen, api } = await mountDelete();
    const dialog = await openDelete(screen);
    await ready(dialog);
    const confirm = button(dialog);
    await confirm.updateComplete;
    const native = confirm.shadowRoot!.querySelector("button")!;
    screen[mode] = true;
    native.click();
    dialog.dispatchEvent(new CustomEvent("wt-delete-confirm", { detail: { id: "d1" } }));
    await screen.updateComplete;
    await dialog.updateComplete;
    expect(api.deleteDepartment).not.toHaveBeenCalled();
    expect(button(dialog).disabled).toBe(true);
  },
);
it("names an order supplied by the impact without exposing its id", async () => {
  const impact = {
    ...allowedImpact,
    refusals: [
      {
        code: "table.delivery_in_progress",
        params: { workingOrderId: "private-order" },
        targets: [{ id: "private-order", name: "Order 73" }],
      },
    ],
  };
  const { screen } = await mountDelete({
    getDepartmentDeleteImpact: vi.fn().mockResolvedValue(impact),
  });
  const dialog = await openDelete(screen);
  await ready(dialog);
  expect(dialog.shadowRoot!.textContent).toContain("Order 73");
  expect(dialog.shadowRoot!.textContent).not.toContain("private-order");
  expect(button(dialog).disabled).toBe(true);
});
async function mountShell(readFailure = false) {
  await import("./venue-departments-shell.js");
  const { host } = await mountDelete();
  host.replaceChildren();
  history.replaceState(null, "", "/venue-operations");
  const shell = document.createElement("venue-departments-shell");
  const { VenueServiceApi } = await import("./client.js");
  let missing = false;
  let reads = 0;
  let failLoad = false;
  const writes: string[] = [];
  shell.api = new VenueServiceApi((async (path: string, method = "GET") => {
    if (method === "DELETE") {
      writes.push(path);
      failLoad = readFailure;
      return allowedImpact;
    }
    if (path.endsWith("/delete-impact")) {
      reads++;
      if (missing) throw { code: "department.not_found" };
      return allowedImpact;
    }
    if (path === "/management-api/venue-service") {
      if (failLoad) throw { code: "connection.failed" };
      return structuredClone(view);
    }
    if (path.startsWith("/management-api/zones?")) return view.floorZones;
    return [];
  }) as import("@waitron/dashboard-kit").DashboardRequest);
  shell.model = structuredClone(view);
  host.append(shell);
  await shell.updateComplete;
  return {
    shell,
    writes,
    get reads() {
      return reads;
    },
    gone() {
      missing = true;
    },
  };
}
async function shellDelete(shell: HTMLElementTagNameMap["venue-departments-shell"]) {
  const list = shell.shadowRoot!.querySelector("departments-list")!;
  await list.updateComplete;
  const table = list.shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  table.shadowRoot!.querySelector<HTMLElement>('[data-test="delete-department-d1"]')!.click();
  await shell.updateComplete;
  const screen = shell.shadowRoot!.querySelector("department-dialogs")!;
  await screen.updateComplete;
  const dialog = screen.shadowRoot!.querySelector("wt-delete-dialog")!;
  expect(dialog).not.toBeNull();
  await ready(dialog);
  return { screen, dialog };
}
it("shell closes successful Delete before a failed refresh and reports only a load error", async () => {
  const { shell, writes } = await mountShell(true);
  const { screen, dialog } = await shellDelete(shell);
  button(dialog).click();
  await expect.poll(() => screen.dialog).toBeUndefined();
  await expect
    .poll(() => shell.shadowRoot!.querySelector('[role="alert"]')?.textContent)
    .toContain(readStateCopy("en").unreachable);
  expect(writes).toEqual(["/management-api/venue-service/departments/d1"]);
  expect(screen.shadowRoot!.querySelector("wt-delete-dialog")).toBeNull();
});
it("shell does not reopen a target deleted elsewhere after reloading choices", async () => {
  const mounted = await mountShell();
  const { screen, dialog } = await shellDelete(mounted.shell);
  mounted.gone();
  dialog.dispatchEvent(new CustomEvent("wt-delete-retry"));
  await expect.poll(() => screen.dialog).toBeUndefined();
  await expect.poll(() => mounted.shell.getAttribute("aria-busy")).toBe("false");
  await mounted.shell.updateComplete;
  await screen.updateComplete;
  expect(screen.shadowRoot!.querySelector("wt-delete-dialog")).toBeNull();
  expect(mounted.reads).toBe(2);
  expect(mounted.writes).toEqual([]);
});
it("shell ignores removed Enable commands and inactive deletion targets", async () => {
  const { shell, writes } = await mountShell();
  const list = shell.shadowRoot!.querySelector("departments-list")!;
  list.dispatchEvent(
    new CustomEvent("enable-department", {
      detail: { departmentId: "d1" },
      bubbles: true,
      composed: true,
    }),
  );
  list.dispatchEvent(
    new CustomEvent("delete-department", {
      detail: { departmentId: "d3" },
      bubbles: true,
      composed: true,
    }),
  );
  await shell.updateComplete;
  expect(writes).toEqual([]);
  expect(shell.shadowRoot!.querySelector("department-dialogs")!.dialog).toBeUndefined();
});
it("an impact without a target is a read failure and cannot enable Delete", async () => {
  const { screen, api } = await mountDelete({
    getDepartmentDeleteImpact: vi.fn().mockResolvedValue({ zones: [] }),
  });
  const dialog = await openDelete(screen);
  await expect.poll(() => dialog.readError).not.toBe("");
  expect(button(dialog).disabled).toBe(true);
  expect(api.deleteDepartment).not.toHaveBeenCalled();
});
it("a watch cannot treat an invalid target as recovery of an earlier read", async () => {
  let apply!: (impact: DeleteImpact) => void;
  let fail!: (error: unknown) => void;
  let recover!: () => void;
  const { screen } = await mountDelete({
    watchDepartmentDeleteImpact: vi.fn((_id, a, f, r) => {
      apply = a;
      fail = f;
      recover = r;
      return () => {};
    }),
  });
  const dialog = await openDelete(screen);
  apply(allowedImpact);
  await ready(dialog);
  fail({ code: "connection.failed" });
  apply({ ...allowedImpact, target: { id: "other", name: "Other" } });
  recover();
  await screen.updateComplete;
  await dialog.updateComplete;
  expect(dialog.readError).not.toBe("");
  expect(button(dialog).disabled).toBe(true);
  apply(allowedImpact);
  await screen.updateComplete;
  await dialog.updateComplete;
  expect(dialog.readError).toBe("");
  expect(button(dialog).disabled).toBe(false);
});
it("a watch not-found during this dialog's Delete cannot end its pending write", async () => {
  let apply!: (impact: DeleteImpact) => void;
  let fail!: (error: unknown) => void;
  const write = deferred<DeleteImpact>();
  const { screen } = await mountDelete({
    watchDepartmentDeleteImpact: vi.fn((_id, a, f) => {
      apply = a;
      fail = f;
      return () => {};
    }),
    deleteDepartment: vi.fn().mockReturnValue(write.promise),
  });
  const dialog = await openDelete(screen);
  apply(allowedImpact);
  await ready(dialog);
  button(dialog).click();
  await screen.updateComplete;
  await dialog.updateComplete;
  fail({ code: "department.not_found" });
  await screen.updateComplete;
  expect(screen.dialog?.kind).toBe("delete-department");
  expect(dialog.submitting).toBe(true);
  write.resolve(allowedImpact);
  await expect.poll(() => screen.dialog).toBeUndefined();
});
it.each(["blocker", "read-failure"] as const)(
  "transport failure refreshes a %s delivered during the pending Delete",
  async (state) => {
    let apply!: (impact: DeleteImpact) => void;
    let fail!: (error: unknown) => void;
    const write = deferred<DeleteImpact>();
    const watch = vi.fn(
      (_id: string, a: (impact: DeleteImpact) => void, f: (error: unknown) => void) => {
        apply = a;
        fail = f;
        return () => {};
      },
    );
    const { screen } = await mountDelete({
      watchDepartmentDeleteImpact: watch,
      deleteDepartment: vi.fn().mockReturnValue(write.promise),
    });
    const dialog = await openDelete(screen);
    apply(allowedImpact);
    await ready(dialog);
    button(dialog).click();
    await expect.poll(() => dialog.submitting).toBe(true);
    const blocked = {
      ...allowedImpact,
      refusals: [{ code: "department.last_active", params: {}, targets: [] }],
    };
    if (state === "blocker") apply(blocked);
    else fail({ code: "connection.failed" });
    write.reject({ code: "connection.failed" });
    await write.promise.catch(() => {});
    await screen.updateComplete;
    await dialog.updateComplete;
    expect(watch).toHaveBeenCalledTimes(2);
    expect(dialog.actionError).not.toBe("");
    expect(button(dialog).disabled).toBe(true);
    if (state === "blocker") apply(blocked);
    else fail({ code: "connection.failed" });
    await screen.updateComplete;
    await dialog.updateComplete;
    expect(button(dialog).disabled).toBe(true);
    if (state === "blocker") expect(dialog.impact?.refusals).toEqual(blocked.refusals);
    else expect(dialog.readError).not.toBe("");
    apply(allowedImpact);
    await ready(dialog);
    expect(dialog.readError).toBe("");
    expect(dialog.actionError).not.toBe("");
    expect(button(dialog).disabled).toBe(false);
  },
);

it.each(["department", "zone"] as const)(
  "%s retained reconnect restarts pending impact and discards the old read",
  async (kind) => {
    const first = deferred<DeleteImpact>();
    const fresh = deferred<DeleteImpact>();
    const read = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(fresh.promise);
    const { screen, host, api } = await mountDelete(
      { getDepartmentDeleteImpact: read, getZoneDeleteImpact: read },
      "light",
      kind,
    );
    const old = await openDelete(screen, kind);
    const retained = screen.dialog;
    const impact = {
      ...allowedImpact,
      target: kind === "zone" ? { id: "z1", name: "Patio" } : allowedImpact.target,
    };
    expect(button(old).disabled).toBe(true);
    screen.remove();
    host.append(screen);
    await screen.updateComplete;
    const next = screen.shadowRoot!.querySelector("wt-delete-dialog")!;
    await next.updateComplete;
    expect(screen.dialog).toBe(retained);
    expect(read).toHaveBeenCalledTimes(2);
    first.resolve({
      ...impact,
      target: { ...impact.target, name: "Old impact" },
      removes: [{ key: "tables", count: 9, targets: [{ id: "old", name: "Old impact" }] }],
    });
    await first.promise;
    await screen.updateComplete;
    await next.updateComplete;
    expect(next.shadowRoot!.querySelector("wt-modal")!.heading).not.toContain("Old impact");
    expect(next.shadowRoot!.textContent).not.toContain("Old impact");
    expect(button(next).disabled).toBe(true);
    fresh.resolve({
      ...impact,
      target: { ...impact.target, name: "Fresh impact" },
      removes: [{ key: "tables", count: 2, targets: [{ id: "fresh", name: "Fresh impact" }] }],
    });
    await ready(next);
    expect(next.shadowRoot!.querySelector("wt-modal")!.heading).toBe("Delete Fresh impact?");
    if (kind === "department") expect(next.shadowRoot!.textContent).toContain("Fresh impact");
    else expect(next.shadowRoot!.querySelector('[data-group="removes"]')).toBeNull();
    if (kind === "department") expect(next.shadowRoot!.textContent).toContain("Deletes 2 tables.");
    await button(next).updateComplete;
    expect(button(next).shadowRoot!.querySelector("button")!.disabled).toBe(false);
    button(next).click();
    await expect.poll(() => screen.dialog).toBeUndefined();
    expect(kind === "zone" ? api.deleteZone : api.deleteDepartment).toHaveBeenCalledExactlyOnceWith(
      impact.target.id,
    );
  },
);
it.each(["department", "zone"] as const)(
  "%s retained reconnect recovers a read error and preserves an action refusal",
  async (kind) => {
    const impact = {
      ...allowedImpact,
      target: kind === "zone" ? { id: "z1", name: "Patio" } : allowedImpact.target,
    };
    const fresh = deferred<DeleteImpact>();
    const read = vi
      .fn()
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockReturnValueOnce(fresh.promise)
      .mockResolvedValue(impact);
    const write = vi.fn().mockRejectedValue({ code: "connection.failed" });
    const { screen, host } = await mountDelete(
      {
        getDepartmentDeleteImpact: read,
        getZoneDeleteImpact: read,
        deleteDepartment: write,
        deleteZone: write,
      },
      "light",
      kind,
    );
    const old = await openDelete(screen, kind);
    await ready(old);
    expect(old.readError).not.toBe("");
    const retained = screen.dialog;
    screen.remove();
    host.append(screen);
    await screen.updateComplete;
    let next = screen.shadowRoot!.querySelector("wt-delete-dialog")!;
    await next.updateComplete;
    expect(screen.dialog).toBe(retained);
    expect(read).toHaveBeenCalledTimes(2);
    expect(button(next).disabled).toBe(true);
    fresh.resolve({
      ...impact,
      target: { ...impact.target, name: "Recovered impact" },
      removes: [{ key: "tables", count: 3, targets: [{ id: "fresh", name: "Recovered impact" }] }],
    });
    await ready(next);
    expect(next.shadowRoot!.querySelector("wt-modal")!.heading).toBe("Delete Recovered impact?");
    if (kind === "department") expect(next.shadowRoot!.textContent).toContain("Recovered impact");
    else expect(next.shadowRoot!.querySelector('[data-group="removes"]')).toBeNull();
    expect(next.readError).toBe("");
    button(next).click();
    await expect.poll(() => next.actionError).not.toBe("");
    await ready(next);
    const refusal = next.actionError;
    screen.remove();
    host.append(screen);
    await screen.updateComplete;
    next = screen.shadowRoot!.querySelector("wt-delete-dialog")!;
    await ready(next);
    expect(screen.dialog).toBe(retained);
    expect(next.actionError).toBe(refusal);
    expect(next.readError).toBe("");
    await button(next).updateComplete;
    expect(button(next).shadowRoot!.querySelector("button")!.disabled).toBe(false);
    expect(write).toHaveBeenCalledOnce();
  },
);

it("names the staff role losing this assignment before deletion", async () => {
  const { screen } = await mountDelete({
    getDepartmentDeleteImpact: vi.fn().mockResolvedValue({
      ...allowedImpact,
      removes: [{ key: "staff_roles", count: 1, targets: [{ id: "cook", name: "Chef" }] }],
    }),
  });
  const dialog = await openDelete(screen);
  await ready(dialog);
  expect(dialog.shadowRoot!.textContent).toContain(
    "This place will be removed from the staff role Chef.",
  );
});
