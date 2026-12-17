import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, mount } from "@waitron/ui/src/test-helpers.js";
import { setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { VenueServiceApi } from "./client.js";
import { zonesModel } from "../testing/department-zones-fixture.js";
import "./departments-list.js";
afterEach(() => {
  cleanup();
  setLocale("en");
});
async function viewport(width: number) {
  const previous = [window.innerWidth, window.innerHeight] as const;
  await page.viewport(width, 900);
  expect(window.innerWidth).toBe(width);
  onTestFinished(() => page.viewport(...previous));
}
/** A wide table whose rows run past the edge of its box. */
async function overflowingTable() {
  await viewport(800);
  const mounted = await setup();
  expect(mounted.table.hasAttribute("phone-rows")).toBe(false);
  mounted.table.shadowRoot!.querySelector("table")!.style.minWidth = "900px";
  return mounted;
}
async function setup(write?: () => Promise<void>) {
  setLocale("en");
  const el = (await mount(
    "<departments-list></departments-list>",
  )) as HTMLElementTagNameMap["departments-list"];
  el.onMoveFailure = vi.fn();
  const writes: unknown[][] = [];
  el.api = new VenueServiceApi((async (path, method = "GET", input) => {
    if (method === "GET") return { tables: [] };
    writes.push([path, method, input]);
    await write?.();
  }) as DashboardRequest);
  el.model = structuredClone(zonesModel);
  await el.updateComplete;
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  return {
    el,
    table,
    writes,
    grip: table.shadowRoot!.querySelector<HTMLElement>('[data-test="zone-grip-z1"]')!,
  };
}
const point = (element: Element) => {
  const box = element.getBoundingClientRect();
  return { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 };
};
function pointer(
  target: Element | Document,
  type: string,
  at: { clientX: number; clientY: number },
  init: PointerEventInit = {},
) {
  target.dispatchEvent(
    new PointerEvent(type, {
      ...init,
      ...at,
      pointerId: 42,
      button: 0,
      buttons: type === "pointerup" ? 0 : 1,
      bubbles: true,
      composed: true,
      cancelable: true,
    }),
  );
}
it("a grip drag copies the zone name, leaves a source box and writes one move", async () => {
  const { el, table, writes, grip } = await overflowingTable();
  const target = table.shadowRoot!.querySelector('[data-row-key="department:d2"]')!;
  const source = grip.closest("tr")!;
  const sourceHeight = source.getBoundingClientRect().height;
  pointer(grip, "pointerdown", point(grip));
  pointer(document, "pointermove", point(target));
  const copy = el.shadowRoot!.querySelector(".drag-copy")!;
  expect(copy.textContent).toBe("Terrace");
  expect(copy.querySelector("wt-icon")?.name).toBe("grip");
  expect(parseFloat(getComputedStyle(copy).left)).toBeCloseTo(source.getBoundingClientRect().left);
  const slot = getComputedStyle(source, "::after");
  expect(slot.borderTopStyle).toBe("dashed");
  const rowRight = source.getBoundingClientRect().right;
  const pinRight = source.querySelector('td[data-pinned="end"]')!.getBoundingClientRect().right;
  expect(rowRight - pinRight).toBeGreaterThan(8);
  expect(rowRight - parseFloat(slot.right)).toBeCloseTo(pinRight - 8, 0);
  const line = table.shadowRoot!.querySelector<HTMLElement>('[part~="zone-drop-line"]')!;
  const gap = line.closest("tr")!;
  expect(getComputedStyle(line).borderTopStyle).toBe("dashed");
  expect(gap.getBoundingClientRect().height).toBeCloseTo(sourceHeight + 2);
  expect(gap.nextElementSibling?.getAttribute("data-row-key")).toBe("zone:z4");
  pointer(document, "pointerup", point(target));
  await expect
    .poll(() => writes)
    .toEqual([
      ["/management-api/venue-service/zones/z1", "PUT", { departmentId: "d2", beforeZoneId: "z4" }],
    ]);
  expect(el.model!.zones[0]!.departmentId).toBe("d1");
  expect(table.shadowRoot!.querySelector('[part~="dragging"]')).toBeNull();
});
it("keeps the zone copy at the visible table edge after scrolling sideways", async () => {
  const { el, table, grip } = await overflowingTable();
  const scroll = table.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
  scroll.scrollLeft = 36;
  expect(scroll.scrollLeft).toBe(36);
  const tableLeft = scroll.getBoundingClientRect().left + scroll.clientLeft;
  const target = table.shadowRoot!.querySelector('[data-row-key="department:d2"]')!;
  pointer(grip, "pointerdown", point(grip));
  pointer(document, "pointermove", point(target));
  const copy = el.shadowRoot!.querySelector(".drag-copy")!;
  expect(parseFloat(getComputedStyle(copy).left)).toBeCloseTo(tableLeft);
  const nameRight = grip.closest("td")!.getBoundingClientRect().right;
  expect(parseFloat(getComputedStyle(copy).maxWidth)).toBeCloseTo(nameRight - tableLeft);
  pointer(document, "pointercancel", point(target));
});
it("a Control-click on a grip, a Mac's context-menu click, lifts no row and writes no move", async () => {
  const { el, table, writes, grip } = await setup();
  const target = table.shadowRoot!.querySelector('[data-row-key="department:d2"]')!;
  pointer(grip, "pointerdown", point(grip), { pointerType: "mouse", ctrlKey: true });
  pointer(document, "pointermove", point(target));
  expect(el.shadowRoot!.querySelector(".drag-copy")).toBeNull();
  pointer(document, "pointerup", point(target));
  await el.updateComplete;
  expect(writes).toEqual([]);
});
it.each(["same", "outside", "cancel", "escape", "disconnect", "refresh"])(
  "%s cancels without a move",
  async (state) => {
    const { el, table, writes, grip } = await setup();
    let target = table.shadowRoot!.querySelector('[data-row-key="department:d2"]')!;
    if (state === "same")
      target = table.shadowRoot!.querySelector('[data-row-key="department:d1"]')!;
    pointer(grip, "pointerdown", point(grip));
    const at = state === "outside" ? { clientX: -10, clientY: -10 } : point(target);
    pointer(document, "pointermove", at);
    if (state === "cancel") pointer(document, "pointercancel", at);
    if (state === "escape")
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    if (state === "disconnect") el.remove();
    if (state === "refresh") {
      el.model = structuredClone(el.model);
      await el.updateComplete;
    }
    pointer(document, "pointerup", at);
    await el.updateComplete;
    expect(writes).toEqual([]);
    expect(table.shadowRoot!.querySelector('[part~="dragging"]')).toBeNull();
    expect(el.shadowRoot!.querySelector(".drag-copy")).toBeNull();
  },
);
it("a press under five pixels sends no move", async () => {
  const { el, writes, grip } = await setup();
  const at = point(grip);
  pointer(grip, "pointerdown", at);
  pointer(document, "pointermove", { ...at, clientY: at.clientY + 4 });
  expect(el.shadowRoot!.querySelector(".drag-copy")).toBeNull();
  pointer(document, "pointerup", at);
  expect(writes).toEqual([]);
});

it("another pointer cannot move, release or cancel the active zone drag", async () => {
  const { el, table, writes, grip } = await setup();
  const target = table.shadowRoot!.querySelector('[data-row-key="department:d2"]')!;
  pointer(grip, "pointerdown", point(grip));
  for (const type of ["pointermove", "pointerup", "pointercancel"]) {
    document.dispatchEvent(
      new PointerEvent(type, {
        ...point(target),
        pointerId: 43,
        button: 0,
        bubbles: true,
        cancelable: true,
      }),
    );
  }
  expect(writes).toEqual([]);
  expect(el.shadowRoot!.querySelector(".drag-copy")).toBeNull();
  pointer(document, "pointermove", point(target));
  expect(el.shadowRoot!.querySelector(".drag-copy")).not.toBeNull();
  pointer(document, "pointerup", point(target));
  await expect
    .poll(() => writes)
    .toEqual([
      ["/management-api/venue-service/zones/z1", "PUT", { departmentId: "d2", beforeZoneId: "z4" }],
    ]);
});

it.each(["Enter", " "])(
  "keyboard drop with %j at its original position cancels without writing",
  async (drop) => {
    const { el, table, writes } = await overflowingTable();
    el.model = { ...el.model!, departments: [el.model!.departments[0]!] };
    await el.updateComplete;
    await table.updateComplete;
    const grip = table.shadowRoot!.querySelector<HTMLElement>('[data-test="zone-grip-z1"]')!;
    grip.focus();
    await userEvent.keyboard("{Enter}");
    expect(el.shadowRoot!.querySelector(".drag-copy")).toBeNull();
    expect(table.shadowRoot!.activeElement).toBe(grip);
    expect(getComputedStyle(grip).visibility).toBe("visible");
    const source = grip.closest("tr")!;
    expect(getComputedStyle(source).isolation).toBe("isolate");
    const box = getComputedStyle(source, "::after");
    expect(Number(getComputedStyle(grip).zIndex)).toBeGreaterThan(Number(box.zIndex));
    const scroll = table.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
    const visibleRight =
      scroll.getBoundingClientRect().left + scroll.clientLeft + scroll.clientWidth;
    const rowRight = source.getBoundingClientRect().right;
    expect(rowRight).toBeGreaterThan(visibleRight);
    expect(rowRight - parseFloat(box.right)).toBeCloseTo(visibleRight - 8, 0);
    await userEvent.keyboard("{ArrowUp}");
    expect(table.shadowRoot!.querySelector('[part~="zone-drop-line"]')).toBeNull();
    await userEvent.keyboard(drop === "Enter" ? "{Enter}" : " ");
    expect(writes).toEqual([]);
    expect(el.shadowRoot!.querySelector(".drag-copy")).toBeNull();
  },
);

it("steps through the next gaps, announces position, and keeps focus when cancelling", async () => {
  const { el, table, writes, grip } = await setup();
  expect(grip.getAttribute("aria-label")).toBe("Reorder: Terrace");
  grip.focus();
  const status = el.shadowRoot!.querySelector('[role="status"]')!;
  await userEvent.keyboard(" {ArrowUp}{ArrowDown}");
  expect(status.textContent).toContain("Terrace is now 2 of 3 in Restaurant.");
  await userEvent.keyboard("{ArrowDown}{ArrowDown}");
  expect(status.textContent).toContain("Terrace is now 1 of 2 in Deli.");
  await userEvent.keyboard("{ArrowDown}{ArrowDown}");
  expect(status.textContent).toContain("Terrace is now 2 of 2 in Deli.");
  await userEvent.keyboard("{Escape}");
  expect(table.shadowRoot!.querySelector('[part~="zone-drop-line"]')).toBeNull();
  expect(table.shadowRoot!.activeElement).toBe(grip);
  expect(writes).toEqual([]);
});

it.each([
  ["zone:z2", 0.75, { departmentId: "d1", beforeZoneId: "z3" }],
  ["zone:z4", 0.75, { departmentId: "d2", beforeZoneId: null }],
] as const)("drops on the trailing half of %s", async (key, fraction, placement) => {
  const { table, writes, grip } = await setup();
  const box = table.shadowRoot!.querySelector(`[data-row-key="${key}"]`)!.getBoundingClientRect();
  const at = { clientX: box.left + box.width / 2, clientY: box.top + box.height * fraction };
  pointer(grip, "pointerdown", point(grip));
  pointer(document, "pointermove", at);
  pointer(document, "pointerup", at);
  await expect
    .poll(() => writes)
    .toEqual([["/management-api/venue-service/zones/z1", "PUT", placement]]);
});
it("a real pointer drag releases over the pinned cell without opening an editor", async () => {
  const { el, table, grip, writes } = await setup();
  const opened = vi.fn();
  el.addEventListener("open-department", opened);
  el.addEventListener("edit-zone", opened);
  const target = table.shadowRoot!.querySelector(
    '[data-row-key="department:d2"] td[data-pinned="end"]',
  )!;
  await userEvent.dragAndDrop(page.elementLocator(grip), page.elementLocator(target));
  await expect
    .poll(() => writes)
    .toEqual([
      ["/management-api/venue-service/zones/z1", "PUT", { departmentId: "d2", beforeZoneId: "z4" }],
    ]);
  expect(opened).not.toHaveBeenCalled();
});
it("a refused keyboard move keeps grip focus during and after the request", async () => {
  let reject!: (error: unknown) => void;
  const { el, table, grip, writes } = await setup(async () => {
    await new Promise<void>((_resolve, refuse) => {
      reject = refuse;
    });
  });
  grip.focus();
  await userEvent.keyboard(" {ArrowDown}{ArrowDown}{ArrowDown}{Enter}");
  await expect
    .poll(() => writes)
    .toEqual([
      ["/management-api/venue-service/zones/z1", "PUT", { departmentId: "d2", beforeZoneId: "z4" }],
    ]);
  await el.updateComplete;
  await table.updateComplete;
  const focusedWhileSaving = table.shadowRoot!.activeElement;
  try {
    await userEvent.keyboard(" ");
    expect(grip.getAttribute("aria-pressed")).toBeNull();
  } finally {
    reject({ code: "zone.not_found" });
  }
  await expect
    .poll(() => vi.mocked(el.onMoveFailure!).mock.lastCall?.[0])
    .toBe("The change could not be saved.");
  await userEvent.keyboard("{Enter}");
  expect(grip.getAttribute("aria-pressed")).toBe("true");
  await userEvent.keyboard("{Escape}");
  expect(grip.getAttribute("aria-pressed")).toBeNull();
  expect(focusedWhileSaving).toBe(grip);
  expect(table.shadowRoot!.activeElement).toBe(grip);
});
it("a pending move disables only conflicting grips and a refusal preserves assignment", async () => {
  let finish!: () => void;
  const { el, table, grip, writes } = await setup(async () => {
    await new Promise<void>((resolve) => {
      finish = resolve;
    });
    throw { code: "zone.not_found" };
  });
  const target = table.shadowRoot!.querySelector('[data-row-key="department:d2"]')!;
  pointer(grip, "pointerdown", point(grip));
  pointer(document, "pointermove", point(target));
  pointer(document, "pointerup", point(target));
  await expect.poll(() => !!finish).toBe(true);
  await el.updateComplete;
  await table.updateComplete;
  expect((grip as HTMLButtonElement).disabled).toBe(true);
  expect(
    (table.shadowRoot!.querySelector('[data-test="zone-grip-z2"]') as HTMLButtonElement).disabled,
  ).toBe(false);
  const edit = table.shadowRoot!.querySelector<HTMLAnchorElement>('[data-test="edit-zone-z1"]')!;
  const remove = table.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    '[data-test="delete-zone-z1"]',
  )!;
  expect(edit.getAttribute("aria-disabled")).toBe("true");
  expect(remove.disabled, "the moving zone cannot be deleted mid-request").toBe(true);
  const otherEdit = table.shadowRoot!.querySelector<HTMLAnchorElement>(
    '[data-test="edit-zone-z2"]',
  )!;
  expect(otherEdit.hasAttribute("aria-disabled")).toBe(false);
  const opened = vi.fn();
  el.addEventListener("edit-zone", opened);
  edit.click();
  table
    .shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="zone:z1"] a.row-activate')!
    .click();
  expect(opened).not.toHaveBeenCalled();
  finish();
  await expect
    .poll(() => vi.mocked(el.onMoveFailure!).mock.lastCall?.[0])
    .toBe("The change could not be saved.");
  expect(el.model!.zones[0]!.departmentId).toBe("d1");
  expect(writes).toHaveLength(1);
  table.shadowRoot!.querySelector<HTMLElement>('[data-test="edit-zone-z1"]')!.click();
  expect(opened).toHaveBeenCalledTimes(1);
});
it.each([3, 10])(
  "moving %i px on the zone link opens once without moving the zone",
  async (distance) => {
    const { el, table, writes } = await setup();
    const link = table.shadowRoot!.querySelector('tr[data-row-key="zone:z1"] a.row-activate')!;
    const opened = vi.fn();
    el.addEventListener("edit-zone", opened);
    await userEvent.dragAndDrop(link, link, {
      sourcePosition: { x: 100, y: 16 },
      targetPosition: { x: 100 + distance, y: 16 },
    });
    expect(opened).toHaveBeenCalledTimes(1);
    expect(writes).toEqual([]);
  },
);
it("explains a counter move refusal and keeps the zone in its original department", async () => {
  const { el, table, grip } = await setup(async () => {
    throw {
      code: "zone.counter_has_tables",
      params: { field: "departmentId", zoneName: "Terrace" },
    };
  });
  const target = table.shadowRoot!.querySelector('[data-row-key="department:d2"]')!;
  pointer(grip, "pointerdown", point(grip));
  pointer(document, "pointermove", point(target));
  pointer(document, "pointerup", point(target));
  await expect
    .poll(() => vi.mocked(el.onMoveFailure!).mock.lastCall?.[0])
    .toBe("Terrace has tables, and Counter service needs a zone without tables.");
  expect(el.model!.zones[0]!.departmentId).toBe("d1");
});
it("keeps the dashed destination line clear of the copy and clears both on release", async () => {
  const { el, table, grip } = await setup();
  const target = table.shadowRoot!.querySelector('[data-row-key="department:d2"]')!;
  const at = point(target);
  pointer(grip, "pointerdown", point(grip));
  pointer(document, "pointermove", at);
  const copy = el.shadowRoot!.querySelector(".drag-copy")!;
  const line = table.shadowRoot!.querySelector('[part~="zone-drop-line"]')!;
  const overLine = point(line);
  pointer(document, "pointermove", overLine);
  expect(line.getBoundingClientRect().bottom).toBeLessThan(copy.getBoundingClientRect().top);
  pointer(document, "pointerup", overLine);
  expect(el.shadowRoot!.querySelector(".drag-copy")).toBeNull();
  expect(table.shadowRoot!.querySelector('[part~="zone-drop-line"]')).toBeNull();
});
it("Escape suppresses the abandoned drag's later release click", async () => {
  const { el, table, grip, writes } = await setup();
  const opened = vi.fn();
  el.addEventListener("open-department", opened);
  const target = table.shadowRoot!.querySelector('[data-row-key="department:d2"]')!;
  pointer(grip, "pointerdown", point(grip));
  pointer(document, "pointermove", point(target));
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  pointer(document, "pointerup", point(target));
  target.querySelector<HTMLElement>(".row-activate")!.click();
  expect(writes).toEqual([]);
  expect(opened).not.toHaveBeenCalled();
});
it("another zone can move while the first zone's request is pending", async () => {
  const releases: (() => void)[] = [];
  const { table, grip, writes } = await setup(async () => {
    await new Promise<void>((resolve) => releases.push(resolve));
  });
  try {
    const target = table.shadowRoot!.querySelector('[data-row-key="department:d2"]')!;
    pointer(grip, "pointerdown", point(grip));
    pointer(document, "pointermove", point(target));
    pointer(document, "pointerup", point(target));
    await expect.poll(() => writes.length).toBe(1);
    await table.updateComplete;
    const second = table.shadowRoot!.querySelector<HTMLElement>('[data-test="zone-grip-z2"]')!;
    pointer(second, "pointerdown", point(second));
    pointer(document, "pointermove", point(target));
    pointer(document, "pointerup", point(target));
    await expect
      .poll(() => writes)
      .toEqual([
        [
          "/management-api/venue-service/zones/z1",
          "PUT",
          { departmentId: "d2", beforeZoneId: "z4" },
        ],
        [
          "/management-api/venue-service/zones/z2",
          "PUT",
          { departmentId: "d2", beforeZoneId: "z4" },
        ],
      ]);
  } finally {
    for (const release of releases) release();
  }
});

it.each(["department", "zone"] as const)(
  "a deleted %s cancels a lifted target before release",
  async (kind) => {
    const { el, table, writes, grip } = await setup();
    const target = table.shadowRoot!.querySelector('[data-row-key="department:d2"]')!;
    pointer(grip, "pointerdown", point(grip));
    pointer(document, "pointermove", point(target));
    const at = point(target);
    const next = structuredClone(el.model!);
    if (kind === "department") next.departments = next.departments.filter((row) => row.id !== "d2");
    else {
      next.zones = next.zones.filter((row) => row.id !== "z1");
      next.floorZones = next.floorZones.filter((row) => row.id !== "z1");
    }
    el.model = next;
    await el.updateComplete;
    await table.updateComplete;
    const releaseAt =
      kind === "zone"
        ? point(table.shadowRoot!.querySelector('[data-row-key="department:d2"]')!)
        : at;
    pointer(document, "pointerup", releaseAt);
    expect(writes).toEqual([]);
    expect(el.shadowRoot!.querySelector(".drag-copy")).toBeNull();
    expect(table.shadowRoot!.querySelector('[part~="zone-drop-line"]')).toBeNull();
  },
);
it("the drop uses a department's position after scrolling", async () => {
  const { el, table, writes, grip } = await setup();
  el.style.height = "200px";
  const scroller = table.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
  scroller.style.maxHeight = "180px";
  scroller.style.overflowY = "auto";
  const next = structuredClone(el.model!);
  for (let i = 3; i <= 12; i++)
    next.departments.push({
      id: `d${i}`,
      name: `Department ${i}`,
      tradingName: `Trading ${i}`,
      active: true,
    });
  el.model = next;
  await el.updateComplete;
  await table.updateComplete;
  const target = table.shadowRoot!.querySelector<HTMLElement>('[data-row-key="department:d12"]')!;
  expect(target.getBoundingClientRect().top).toBeGreaterThan(
    scroller.getBoundingClientRect().bottom,
  );
  pointer(grip, "pointerdown", point(grip));
  pointer(document, "pointermove", { ...point(grip), clientY: point(grip).clientY + 8 });
  scroller.scrollTop = scroller.scrollHeight;
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  expect(target.getBoundingClientRect().top).toBeLessThan(scroller.getBoundingClientRect().bottom);
  pointer(document, "pointermove", point(target));
  pointer(document, "pointerup", point(target));
  await expect
    .poll(() => writes)
    .toEqual([
      [
        "/management-api/venue-service/zones/z1",
        "PUT",
        { departmentId: "d12", beforeZoneId: null },
      ],
    ]);
});

it("keyboard can place a zone in the empty department before its own", async () => {
  const { el, table, writes } = await setup();
  el.model = {
    ...el.model!,
    departments: [
      { id: "d4", name: "First", tradingName: "First shop", active: true },
      ...el.model!.departments,
    ],
  };
  await el.updateComplete;
  await table.updateComplete;
  const grip = table.shadowRoot!.querySelector<HTMLElement>('[data-test="zone-grip-z1"]')!;
  grip.focus();
  await userEvent.keyboard("{Enter}{ArrowUp} ");
  await expect
    .poll(() => writes)
    .toEqual([
      ["/management-api/venue-service/zones/z1", "PUT", { departmentId: "d4", beforeZoneId: null }],
    ]);
});

it.each(["pointer", "keyboard"])("a %s move on a phone writes the same request", async (kind) => {
  await viewport(390);
  const { table, writes, grip } = await setup();
  expect(table.hasAttribute("phone-rows")).toBe(true);
  if (kind === "pointer") {
    await userEvent.dragAndDrop(
      grip,
      table.shadowRoot!.querySelector('[data-row-key="department:d2"] td[data-pinned="end"]')!,
    );
  } else {
    grip.focus();
    await userEvent.keyboard(" {ArrowDown}{ArrowDown}{ArrowDown}{Enter}");
  }
  await expect
    .poll(() => writes)
    .toEqual([
      ["/management-api/venue-service/zones/z1", "PUT", { departmentId: "d2", beforeZoneId: "z4" }],
    ]);
});

it.each([
  [390, "600"],
  [1280, "400"],
])("the lifted copy keeps the row name's weight (%i px)", async (width, weight) => {
  await viewport(width);
  const { el, table, grip } = await setup();
  expect(table.hasAttribute("phone-rows")).toBe(width === 390);
  const name = grip.closest("tr")!.querySelector('[part~="item-name"]')!;
  expect(getComputedStyle(name).fontWeight).toBe(weight);
  const target = table.shadowRoot!.querySelector('[data-row-key="department:d2"]')!;
  pointer(grip, "pointerdown", point(grip));
  pointer(document, "pointermove", point(target));
  const copy = el.shadowRoot!.querySelector(".drag-copy")!;
  const text = [...copy.children].find((child) => child.textContent === "Terrace")!;
  expect(getComputedStyle(text).fontWeight).toBe(weight);
  pointer(document, "pointercancel", point(target));
});
