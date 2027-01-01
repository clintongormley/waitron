import { EMPTY_REQUIRED } from "@waitron/ui";
import { LiveData } from "@waitron/dashboard-kit";
import { page, userEvent } from "vitest/browser";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { middleWithin, rowBlankSpot, textLines } from "@waitron/ui/src/test-helpers.js";
import type { WtInput } from "@waitron/ui";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import type { DashboardApi } from "../api/client.js";
import type { Course } from "../api/kitchen-api.js";
import { CourseList } from "./course-list.js";

afterEach(cleanupWidgets);

const COURSES: Course[] = [
  {
    id: "c1",
    name: "Starters",
    displayOrder: 0,
    active: true,
    heldUntilFired: false,
    fireAnyTime: false,
    warnMinutes: 10,
    productCount: 0,
    inUse: false,
  },
  {
    id: "c2",
    name: "Mains",
    displayOrder: 1,
    active: true,
    heldUntilFired: true,
    fireAnyTime: false,
    warnMinutes: 10,
    productCount: 3,
    inUse: true,
  },
  {
    id: "c3",
    name: "Desserts",
    displayOrder: 5,
    active: true,
    heldUntilFired: false,
    fireAnyTime: false,
    warnMinutes: 10,
    productCount: 0,
    inUse: false,
  },
];

/** Deleted rows supplied to check that configuration choices omit them. */
const DISABLED: Course[] = [
  {
    id: "d1",
    name: "Brunch",
    displayOrder: 1,
    active: false,
    heldUntilFired: false,
    fireAnyTime: false,
    warnMinutes: 10,
    productCount: 0,
    inUse: true,
  },
  {
    id: "d2",
    name: "Tapas",
    displayOrder: 3,
    active: false,
    heldUntilFired: false,
    fireAnyTime: false,
    warnMinutes: 10,
    productCount: 0,
    inUse: false,
  },
];

/** A fixture mixing live and deleted rows in display order. */
const ALL: Course[] = [COURSES[0]!, DISABLED[0]!, COURSES[1]!, DISABLED[1]!, COURSES[2]!];

const copy = (courses: Course[]): Course[] => courses.map((course) => ({ ...course }));

/** The list as the server would answer a move: `id` taken out and put back at `to`. */
function moved(courses: Course[], id: string, to: number): Course[] {
  const rest = courses.filter((course) => course.id !== id);
  rest.splice(
    to,
    0,
    courses.find((course) => course.id === id)!,
  );
  return rest.map((course, index) => ({ ...course, displayOrder: index }));
}

function stubApi(overrides: Partial<DashboardApi> = {}, courses: Course[] = COURSES): DashboardApi {
  return {
    listCourses: vi.fn().mockResolvedValue(copy(courses.filter((course) => course.active))),
    createCourse: vi.fn().mockResolvedValue({ id: "c9" }),
    updateCourse: vi.fn().mockResolvedValue(undefined),
    getCourseDeleteImpact: vi.fn((id: string) => Promise.resolve(impactFor(id))),
    deleteCourse: vi.fn((id: string) => Promise.resolve(impactFor(id))),
    moveCourse: vi.fn((id: string, to: number) =>
      Promise.resolve(
        moved(
          courses.filter((course) => course.active),
          id,
          to,
        ),
      ),
    ),
    ...overrides,
  } as unknown as DashboardApi;
}

const q = <T extends Element = HTMLElement>(el: CourseList, selector: string): T | null =>
  el.shadowRoot!.querySelector<T>(selector);

const rowIds = (el: CourseList): (string | null)[] =>
  [...el.shadowRoot!.querySelectorAll("tbody tr")].map((row) => row.getAttribute("data-course"));

it.each([
  [
    "replacement",
    [{ ...COURSES[0]! }, { ...COURSES[1]!, name: "Mains revised" }, { ...COURSES[2]! }],
  ],
  ["reordering", [COURSES[2]!, COURSES[0]!, COURSES[1]!]],
  ["deletion", [COURSES[0]!, COURSES[2]!]],
] as const)(
  "keeps rows under a real held pointer until release after a live %s",
  async (_, incoming) => {
    const liveData = new LiveData();
    let held = false;
    let trusted = false;
    let readWhileHeld = false;
    const api = Object.assign(stubApi(), { liveData });
    const { el } = await mount(api);
    vi.mocked(api.listCourses).mockImplementation(async () => {
      readWhileHeld ||= held;
      return copy([...incoming]);
    });
    const rows = () => [...el.shadowRoot!.querySelectorAll("tbody tr")];
    const names = () =>
      rows().map((row) => row.querySelector('[data-test^="name-"]')!.textContent!.trim());
    const before = rows();
    const seen: { rows: Element[]; names: string[] }[] = [];
    const observe = new MutationObserver(() => {
      if (held) seen.push({ rows: rows(), names: names() });
    });
    observe.observe(el.shadowRoot!, { childList: true, subtree: true, characterData: true });
    onTestFinished(() => observe.disconnect());
    const released = () => {
      if (held) seen.push({ rows: rows(), names: names() });
      held = false;
    };
    document.addEventListener("pointerup", released, true);
    onTestFinished(() => document.removeEventListener("pointerup", released, true));
    const grip = q<HTMLElement>(el, '[data-test="drag-c1"]')!;
    grip.addEventListener(
      "pointerdown",
      (event) => {
        held = true;
        trusted = event.isTrusted;
        liveData.invalidate([{ type: "kitchen_courses" }]);
      },
      { once: true },
    );
    await userEvent.dragAndDrop(page.elementLocator(grip), page.elementLocator(rowLink(el, "c1")!));
    expect(trusted).toBe(true);
    expect(readWhileHeld).toBe(true);
    expect(seen.length).toBeGreaterThan(0);
    for (const snapshot of seen) {
      expect(snapshot.rows).toEqual(before);
      expect(snapshot.names).toEqual(["Starters", "Mains", "Desserts"]);
    }
    await vi.waitFor(() => expect(names()).toEqual(incoming.map((course) => course.name)));
    expect(api.moveCourse).not.toHaveBeenCalled();
  },
);

const courseName = (el: CourseList, id: string) => q(el, `[data-test="name-${id}"]`);
const rowLink = (el: CourseList, id: string) => q(el, `[data-test="open-${id}"]`);
const field = (el: CourseList) => q<WtInput>(el, 'wt-input[name="course-name"]');
const alertLine = (el: CourseList) => q(el, "[role=alert]");
const alertText = (el: CourseList) =>
  el.shadowRoot!.querySelector("wt-banner")?.message || alertLine(el)?.textContent?.trim();

async function mount(
  api: DashboardApi,
  wait = true,
): Promise<{ el: CourseList; host: HTMLElement }> {
  const mounted = await mountWidget<CourseList>("dashboard-course-list", { api });
  if (wait) await vi.waitFor(() => expect(rowIds(mounted.el).length).toBeGreaterThan(0));
  return mounted;
}

it.each([
  ["ca-ES", "Afegeix un ordre de plat"],
  ["ca-ES-valencia", "Afig un ordre de plat"],
])("labels the add course button in %s", async (locale, label) => {
  const previous = currentLocale();
  onTestFinished(() => setLocale(previous));
  setLocale(locale);
  await mount(stubApi());
  await expect.element(page.getByRole("button", { name: label })).toBeVisible();
});

async function settle(el: CourseList): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
  }
}

async function typeName(el: CourseList, value: string): Promise<void> {
  const control = field(el)!;
  await control.updateComplete;
  const input = control.shadowRoot!.querySelector("input")!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
}

async function press(el: CourseList, key: string): Promise<void> {
  field(el)!.shadowRoot!.querySelector("input")!.focus();
  await userEvent.keyboard(`{${key}}`);
  await el.updateComplete;
}

function leaveField(el: CourseList): void {
  field(el)!.shadowRoot!.querySelector("input")!.blur();
}

async function openRename(el: CourseList, id: string): Promise<void> {
  rowLink(el, id)!.click();
  await el.updateComplete;
  await field(el)!.updateComplete;
}

async function openNew(el: CourseList): Promise<void> {
  q(el, '[data-test="add-course"]')!.click();
  await el.updateComplete;
  await field(el)!.updateComplete;
}

const deleteDialog = (el: CourseList) => q(el, "wt-delete-dialog");
const inDelete = (el: CourseList, selector: string) =>
  deleteDialog(el)?.shadowRoot?.querySelector<HTMLElement>(selector) ?? null;
const deleteHeading = (el: CourseList) =>
  (inDelete(el, "wt-modal") as (HTMLElement & { heading: string }) | null)?.heading;
/** Asserts the open Delete dialog shows the loaded impact of `id`, titled by its name. */
const expectDeleteOf = (el: CourseList, id: string, name: string) => {
  expect(deleteHeading(el)).toBe(`Delete ${name}?`);
  expect(
    (deleteDialog(el) as HTMLElementTagNameMap["wt-delete-dialog"] | null)?.impact?.target,
  ).toEqual({ id, name });
};
const deleteControl = (el: CourseList, name: string) =>
  inDelete(
    el,
    name === "retry" ? "[data-first-read-retry]" : `wt-button[data-test="delete-${name}"]`,
  )?.shadowRoot?.querySelector("button") ?? null;
const impactFor = (id: string) => ({
  target: { id, name: COURSES.find((c) => c.id === id)?.name ?? id },
  refusals: [],
  ends: [],
  removes: [],
});

/** Confirms the Delete dialog a course's Delete opened. */
async function confirmDelete(el: CourseList): Promise<void> {
  await vi.waitFor(() => expect(deleteControl(el, "confirm")?.disabled).toBe(false));
  deleteControl(el, "confirm")!.click();
}

function capture<T>(target: EventTarget, type: string): T[] {
  const seen: T[] = [];
  target.addEventListener(type, (event) => seen.push((event as CustomEvent<T>).detail));
  return seen;
}

describe("loading", () => {
  it("lists every course in the server's order, with links to rename saved courses", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    expect(api.listCourses).toHaveBeenCalledTimes(1);
    expect(rowIds(el)).toEqual(["c1", "c2", "c3"]);
    for (const link of [rowLink(el, "c2"), q(el, 'a[data-test="rename-c2"]')]) {
      expect(link?.tagName).toBe("A");
      expect(link?.getAttribute("href")).toBe("/courses/course/c2");
      expect(link?.draggable).toBe(false);
    }
    expect(courseName(el, "c2")!.textContent!.trim()).toBe("Mains");
    expect(rowLink(el, "c2")!.getAttribute("aria-label")).toBe(
      `${t("kitchen.rename_course")}: Mains`,
    );
  });

  it.each([
    ["en-GB", "No courses yet."],
    ["es-ES", "Todavía no hay órdenes de plato."],
    ["ca-ES", "Encara no hi ha cap ordre de plat."],
    ["ca-ES-valencia", "Encara no hi ha cap ordre de plat."],
  ])("shows the empty state in %s when there are no courses", async (locale, sentence) => {
    const previous = currentLocale();
    onTestFinished(() => setLocale(previous));
    setLocale(locale);
    const api = stubApi({}, []);
    const { el } = await mount(api, false);
    await vi.waitFor(() => expect(q(el, ".empty-read-message")).not.toBeNull());
    expect(q(el, ".empty-read-message")!.textContent!.trim()).toBe(sentence);
    expect(q(el, "table")).toBeNull();
  });

  it("shows grey shapes, not the empty sentence, until the first read answers", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    let answer!: (courses: Course[]) => void;
    const api = stubApi({
      listCourses: vi.fn(() => new Promise<Course[]>((resolve) => (answer = resolve))),
    });
    const { el } = await mount(api, false);
    expect(q(el, ".empty-read-message")).toBeNull();
    expect(q(el, "wt-placeholder")).toBeNull();
    await vi.advanceTimersByTimeAsync(350);
    expect(q(el, '[data-test="loading"] wt-placeholder')).not.toBeNull();
    expect(q(el, ".empty-read-message")).toBeNull();
    answer([]);
    await vi.waitFor(() => expect(q(el, ".empty-read-message")).not.toBeNull());
    expect(q(el, "wt-placeholder")).toBeNull();
  });

  it("offers Try again on a failed first read, and reads the courses again", async () => {
    const api = stubApi({
      listCourses: vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal", status: 500 })
        .mockResolvedValue(copy(COURSES)),
    });
    const { el } = await mount(api, false);
    await vi.waitFor(() => expect(q(el, "[data-first-read-failed]")).not.toBeNull());
    expect(q(el, ".empty-read-message")).toBeNull();
    expect(q(el, "[data-first-read-failed]")!.classList.contains("inline")).toBe(true);
    expect(q(el, "[data-first-read-failed] [role=alert]")!.textContent!.trim()).toBe(
      t("courses.load_error"),
    );
    (q(el, "[data-first-read-retry]") as HTMLElement).click();
    await vi.waitFor(() => expect(rowIds(el)).toEqual(["c1", "c2", "c3"]));
    expect(q(el, "[data-first-read-failed]")).toBeNull();
    expect(api.listCourses).toHaveBeenCalledTimes(2);
  });

  it("floats a failed refresh's panel below the headings over the greyed rows it keeps", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const { el } = await mount(api);
    vi.mocked(api.listCourses).mockRejectedValueOnce({ code: "server.internal", status: 500 });
    liveData.refresh();
    await vi.waitFor(() => expect(q(el, "[data-first-read-failed]")).not.toBeNull());
    const panel = q(el, "[data-first-read-failed]")!;
    expect(panel.classList.contains("inline")).toBe(false);
    expect(panel.querySelector("[role=alert]")!.textContent!.trim()).toBe(t("courses.load_error"));
    expect(rowIds(el)).toEqual(["c1", "c2", "c3"]);
    expect(Number(getComputedStyle(q(el, "tbody")!).opacity)).toBeLessThan(1);
    expect(getComputedStyle(q(el, "thead")!).opacity).toBe("1");
    expect(getComputedStyle(q(el, ".read-kept-content")!).opacity).toBe("1");
    const rows = q(el, "tbody")!.getBoundingClientRect();
    await vi.waitFor(() => {
      const box = panel.getBoundingClientRect();
      expect(box.top).toBeGreaterThanOrEqual(q(el, "thead")!.getBoundingClientRect().bottom - 0.5);
      expect(box.top).toBeLessThan(rows.bottom);
    });
  });

  it("puts a failed refresh's panel in the page, clear of the new row, when there are no courses to keep", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi({}, []), { liveData });
    const { el } = await mount(api, false);
    await vi.waitFor(() => expect(q(el, ".empty-read-message")).not.toBeNull());
    await openNew(el);
    await typeName(el, "Tapas");
    vi.mocked(api.listCourses).mockRejectedValueOnce({ code: "server.internal", status: 500 });
    liveData.refresh();
    await vi.waitFor(() => expect(q(el, "[data-first-read-failed]")).not.toBeNull());
    const panel = q(el, "[data-first-read-failed]")!;
    expect(panel.classList.contains("inline")).toBe(true);
    expect(getComputedStyle(panel).position).not.toBe("absolute");
    const name = field(el)!;
    expect(name.value).toBe("Tapas");
    const input = name.shadowRoot!.querySelector("input")!.getBoundingClientRect();
    const x = (input.left + input.right) / 2;
    const y = (input.top + input.bottom) / 2;
    expect(el.shadowRoot!.elementFromPoint(x, y)).toBe(name);
    const row = q(el, 'tr[data-course="new"]')!.getBoundingClientRect();
    const box = panel.getBoundingClientRect();
    expect(box.bottom <= row.top || box.top >= row.bottom).toBe(true);
  });

  it.each([
    ["read-only from the start", false, 3],
    ["after switching from editable", true, 3],
    ["holding one course", false, 1],
  ] as const)(
    "floats a failed refresh's panel over the read-only list it keeps, greying it, with room for the whole panel (%s)",
    async (_, editableFirst, count) => {
      const liveData = new LiveData();
      const kept = COURSES.slice(0, count);
      const ids = kept.map(({ id }) => id);
      const api = Object.assign(stubApi({}, kept), { liveData });
      const { el } = await mountWidget<CourseList>("dashboard-course-list", {
        api,
        readOnly: !editableFirst,
      });
      if (editableFirst) {
        await vi.waitFor(() => expect(rowIds(el)).toEqual(ids));
        el.readOnly = true;
      }
      const items = () => [...el.shadowRoot!.querySelectorAll<HTMLElement>("li[data-course]")];
      await vi.waitFor(() => expect(items()).toHaveLength(count));
      vi.mocked(api.listCourses).mockRejectedValueOnce({ code: "server.internal", status: 500 });
      liveData.refresh();
      await vi.waitFor(() => expect(q(el, "[data-first-read-failed]")).not.toBeNull());
      const panel = q(el, "[data-first-read-failed]")!;
      expect(panel.classList.contains("inline")).toBe(false);
      expect(el.hasAttribute("data-read-notice-inline")).toBe(false);
      expect(panel.querySelector("[role=alert]")!.textContent!.trim()).toBe(
        t("courses.load_error"),
      );
      expect(items().map((item) => item.getAttribute("data-course"))).toEqual(ids);
      expect(Number(getComputedStyle(q(el, "ul")!).opacity)).toBeLessThan(1);
      const area = q(el, ".read-kept")!.getBoundingClientRect();
      const box = panel.getBoundingClientRect();
      expect(Math.abs(box.top - area.top)).toBeLessThan(0.5);
      expect(box.bottom).toBeLessThanOrEqual(area.bottom + 0.5);
      const { left, top, bottom } = items()[0]!.getBoundingClientRect();
      expect(top).toBeLessThan(box.bottom);
      expect(panel.contains(el.shadowRoot!.elementFromPoint(left + 2, (top + bottom) / 2))).toBe(
        true,
      );
    },
  );

  it("clears a failed load's message once the server answers again", async () => {
    const liveData = new LiveData();
    const api = Object.assign(
      stubApi({
        listCourses: vi
          .fn()
          .mockRejectedValueOnce({ code: "connection.failed" })
          .mockResolvedValue(copy(COURSES)),
      }),
      { liveData },
    );
    const { el } = await mount(api, false);
    await vi.waitFor(() =>
      expect(q(el, "[data-first-read-failed] [role=alert]")?.textContent?.trim()).toBe(
        readStateCopy(currentLocale()).unreachable,
      ),
    );
    expect(el.shadowRoot!.querySelector("wt-banner")).toBeNull();
    liveData.refresh();
    await vi.waitFor(() => expect(alertLine(el)).toBeNull());
    expect(rowIds(el)).toEqual(["c1", "c2", "c3"]);
  });

  it("keeps a later refusal when a failed load recovers", async () => {
    const liveData = new LiveData();
    const api = Object.assign(
      stubApi({ updateCourse: vi.fn().mockRejectedValue({ code: "course.not_found" }) }),
      { liveData },
    );
    const { el } = await mount(api);
    vi.mocked(api.listCourses).mockRejectedValueOnce({ code: "connection.failed" });
    liveData.refresh();
    await vi.waitFor(() => expect(alertText(el)).toBe(readStateCopy(currentLocale()).unreachable));
    await openRename(el, "c2");
    await typeName(el, "Main dishes");
    await press(el, "Enter");
    await vi.waitFor(() => expect(alertText(el)).toBe(codeMessage("course.not_found")));
    liveData.refresh();
    await settle(el);
    expect(api.listCourses).toHaveBeenCalledTimes(3);
    expect(alertText(el)).toBe(codeMessage("course.not_found"));
  });

  it("keeps a rename's connection failure through a failed re-read and the reads' recovery", async () => {
    const liveData = new LiveData();
    const api = Object.assign(
      stubApi({ updateCourse: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
      { liveData },
    );
    const { el } = await mount(api);
    vi.mocked(api.listCourses).mockRejectedValue({ code: "connection.failed" });
    liveData.refresh();
    await vi.waitFor(() => expect(alertText(el)).toBe(readStateCopy(currentLocale()).unreachable));
    await openRename(el, "c2");
    await typeName(el, "Main dishes");
    await press(el, "Enter");
    await vi.waitFor(() => expect(api.updateCourse).toHaveBeenCalledTimes(1));
    await settle(el);
    liveData.refresh();
    await vi.waitFor(() => expect(api.listCourses).toHaveBeenCalledTimes(3));
    await settle(el);

    vi.mocked(api.listCourses).mockResolvedValue(
      copy(COURSES.filter((course) => course.id !== "c2")),
    );
    liveData.refresh();
    await vi.waitFor(() => expect(rowIds(el)).toEqual(["c1", "c3"]));
    await settle(el);
    expect(alertText(el)).toBe(codeMessage("connection.failed"));
  });
});

describe("renaming", () => {
  it("opens the rename from a click on a later cell's blank space", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    el.showCourseSettings = true;
    await settle(el);
    const row = q(el, 'tr[data-course="c2"]')!;
    const { button, click } = await rowBlankSpot(
      row.querySelector('[data-test="course-product-count"]')!,
      (box) => ({ x: box.width - 6, y: box.height / 2 }),
    );
    expect(button).toBe(rowLink(el, "c2"));
    await click();
    await el.updateComplete;
    await field(el)!.updateComplete;
    expect(field(el)!.closest("tr")).toBe(row);
    expect(field(el)!.value).toBe("Mains");
    expect(el.shadowRoot!.querySelectorAll('wt-input[name="course-name"]')).toHaveLength(1);
  });

  it("keeps one keyboard stop that opens the row: its link, named for Rename", async () => {
    const { el } = await mount(stubApi());
    const cell = q(el, 'tr[data-course="c2"] td.name-cell')!;
    const controls = [...cell.querySelectorAll("button, a[href]")];
    expect(controls).toEqual([rowLink(el, "c2")]);
    expect(rowLink(el, "c2")!.tabIndex).toBe(0);
    expect(rowLink(el, "c2")!.getAttribute("aria-label")).toBe(
      `${t("kitchen.rename_course")}: Mains`,
    );
  });

  it("does only the row menu's own action from the menu", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    const menu = q(el, 'tr[data-course="c2"] wt-row-actions')!;
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    await el.updateComplete;
    expect(field(el)).toBeNull();
    await userEvent.click(q(el, '[data-test="remove-c2"]')!);
    await vi.waitFor(() => expect(deleteDialog(el)).not.toBeNull());
    expect(field(el)).toBeNull();
  });

  it("opens a named, labelled field holding the name, with focus in it", async () => {
    const { el } = await mount(stubApi());
    await openRename(el, "c1");
    const control = field(el)!;
    expect(control.value).toBe("Starters");
    expect(control.label).toBe(t("kitchen.course_name"));
    expect(control.hideLabel).toBe(true);
    expect(control.required).toBe(true);
    expect(control.closest("tr")!.getAttribute("data-course")).toBe("c1");
    expect(el.shadowRoot!.activeElement).toBe(control);
  });

  it("opens from the keyboard: Enter on the row's link", async () => {
    const { el } = await mount(stubApi());
    rowLink(el, "c2")!.focus();
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(field(el)!.value).toBe("Mains");
  });

  it("saves a changed, trimmed name on Enter, refreshes, and puts focus back on the row's link", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    await openRename(el, "c1");
    await typeName(el, "  Small plates  ");
    await press(el, "Enter");
    await settle(el);
    expect(api.updateCourse).toHaveBeenCalledTimes(1);
    expect(api.updateCourse).toHaveBeenCalledWith("c1", { name: "Small plates" });
    expect(api.listCourses).toHaveBeenCalledTimes(2);
    expect(field(el)).toBeNull();
    expect(el.shadowRoot!.activeElement).toBe(rowLink(el, "c1"));
  });

  it("saves nothing on an Enter that confirms an input method's text (key code 229), and saves on the next Enter", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    await openRename(el, "c1");
    await typeName(el, "Small plates");
    const event = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      composed: true,
      cancelable: true,
    });
    Object.defineProperty(event, "keyCode", { value: 229 });
    field(el)!.shadowRoot!.querySelector("input")!.dispatchEvent(event);
    await settle(el);
    expect(api.updateCourse).not.toHaveBeenCalled();
    expect(field(el)).not.toBeNull();
    expect(event.defaultPrevented).toBe(false);
    await press(el, "Enter");
    await settle(el);
    expect(api.updateCourse).toHaveBeenCalledWith("c1", { name: "Small plates" });
  });

  it("saves a changed name when focus leaves the field", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    await openRename(el, "c2");
    await typeName(el, "Main courses");
    leaveField(el);
    await settle(el);
    expect(api.updateCourse).toHaveBeenCalledWith("c2", { name: "Main courses" });
    expect(field(el)).toBeNull();
  });

  it("closes an unchanged name without saving", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    await openRename(el, "c1");
    await typeName(el, " Starters ");
    await press(el, "Enter");
    await settle(el);
    expect(api.updateCourse).not.toHaveBeenCalled();
    expect(field(el)).toBeNull();
    expect(courseName(el, "c1")!.textContent!.trim()).toBe("Starters");
  });

  it("reverts on Escape without saving, keeps the Escape to itself, and puts focus back on the row's link", async () => {
    const api = stubApi();
    const { el, host } = await mount(api);
    const escapes = vi.fn();
    host.addEventListener("keydown", (event) => {
      if (event.key === "Escape") escapes();
    });
    await openRename(el, "c1");
    await typeName(el, "Something else");
    await press(el, "Escape");
    await settle(el);
    expect(api.updateCourse).not.toHaveBeenCalled();
    expect(escapes).not.toHaveBeenCalled();
    expect(field(el)).toBeNull();
    expect(courseName(el, "c1")!.textContent!.trim()).toBe("Starters");
    expect(el.shadowRoot!.activeElement).toBe(rowLink(el, "c1"));
  });

  it("refuses a blank name before sending, marking it under the field until it is changed", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    await openRename(el, "c1");
    await typeName(el, "   ");
    await press(el, "Enter");
    await settle(el);
    expect(api.updateCourse).not.toHaveBeenCalled();
    expect(field(el)!.error).toBe(EMPTY_REQUIRED);
    leaveField(el);
    await settle(el);
    expect(api.updateCourse).not.toHaveBeenCalled();
    expect(field(el)!.error).toBe(EMPTY_REQUIRED);
    await typeName(el, "Tapas");
    expect(field(el)!.error).toBe("");
    expect(alertLine(el)).toBeNull();
  });

  it("shows a taken name under the field, localised and never the raw code, keeping what was typed", async () => {
    const api = stubApi({ updateCourse: vi.fn().mockRejectedValue({ code: "course.name_taken" }) });
    const { el } = await mount(api);
    await openRename(el, "c2");
    await typeName(el, "Desserts");
    await press(el, "Enter");
    await settle(el);
    expect(field(el)!.error).toBe(codeMessage("course.name_taken"));
    expect(field(el)!.error).not.toContain("course.name_taken");
    expect(field(el)!.value).toBe("Desserts");
    expect(alertLine(el)).toBeNull();
    expect(el.shadowRoot!.activeElement).toBe(field(el));
    await typeName(el, "Desserts 2");
    expect(field(el)!.error).toBe("");
  });

  it("puts a refusal naming the field `name` under the field", async () => {
    const api = stubApi({
      updateCourse: vi
        .fn()
        .mockRejectedValue({ code: "management.request_invalid", params: { field: "name" } }),
    });
    const { el } = await mount(api);
    await openRename(el, "c2");
    await typeName(el, "Odd");
    await press(el, "Enter");
    await settle(el);
    expect(field(el)!.error).toBe(codeMessage("management.request_invalid"));
    expect(alertLine(el)).toBeNull();
  });

  it("shows a refusal naming no field in the alert line, keeping the field open", async () => {
    const api = stubApi({ updateCourse: vi.fn().mockRejectedValue({ code: "connection.failed" }) });
    const { el } = await mount(api);
    await openRename(el, "c2");
    await typeName(el, "Main courses");
    await press(el, "Enter");
    await settle(el);
    expect(alertText(el)).toBe(codeMessage("connection.failed"));
    expect(field(el)!.value).toBe("Main courses");
    expect(field(el)!.error).toBe("");
  });

  it("sends a pending rename once however often Enter is pressed, and again after a refusal", async () => {
    let reject!: (reason: unknown) => void;
    const pending = new Promise((_, fail) => {
      reject = fail;
    });
    const updateCourse = vi.fn().mockReturnValueOnce(pending).mockResolvedValue(undefined);
    const api = stubApi({ updateCourse });
    const { el } = await mount(api);
    await openRename(el, "c1");
    await typeName(el, "Small plates");
    await press(el, "Enter");
    await press(el, "Enter");
    leaveField(el);
    expect(updateCourse).toHaveBeenCalledTimes(1);
    reject({ code: "connection.failed" });
    await settle(el);
    await press(el, "Enter");
    await settle(el);
    expect(updateCourse).toHaveBeenCalledTimes(2);
    expect(field(el)).toBeNull();
  });

  it("takes no typing while a rename is being saved, and takes it again once the save is refused", async () => {
    let refuse!: (reason: unknown) => void;
    const updateCourse = vi.fn().mockReturnValueOnce(
      new Promise((_, fail) => {
        refuse = fail;
      }),
    );
    const { el } = await mount(stubApi({ updateCourse }));
    await openRename(el, "c1");
    await typeName(el, "Coffee");
    await press(el, "Enter");
    await userEvent.keyboard("Tea");
    await el.updateComplete;
    const input = () => field(el)!.shadowRoot!.querySelector("input")!;
    expect(input().value).toBe("Coffee");
    expect(field(el)!.shadowRoot!.activeElement).toBe(input());
    refuse({ code: "connection.failed" });
    await settle(el);
    await press(el, "End");
    await userEvent.keyboard("s");
    expect(input().value).toBe("Coffees");
    expect(updateCourse.mock.calls).toEqual([["c1", { name: "Coffee" }]]);
  });

  it("shows the refusal of a rename left for another name in the alert line, leaving the other open", async () => {
    let reject!: (reason: unknown) => void;
    const updateCourse = vi.fn().mockReturnValueOnce(
      new Promise((_, fail) => {
        reject = fail;
      }),
    );
    const { el } = await mount(stubApi({ updateCourse }));
    await openRename(el, "c1");
    await typeName(el, "Small plates");
    leaveField(el);
    await openRename(el, "c2");
    reject({ code: "course.name_taken" });
    await settle(el);
    expect(alertText(el)).toBe(codeMessage("course.name_taken"));
    expect(field(el)!.closest("tr")!.getAttribute("data-course")).toBe("c2");
    expect(field(el)!.error).toBe("");
  });

  it("leaves another name open when a rename left for it is saved", async () => {
    let resolve!: () => void;
    const updateCourse = vi.fn().mockReturnValueOnce(
      new Promise<void>((done) => {
        resolve = done;
      }),
    );
    const { el } = await mount(stubApi({ updateCourse }));
    await openRename(el, "c1");
    await typeName(el, "Small plates");
    leaveField(el);
    await openRename(el, "c2");
    resolve();
    await settle(el);
    expect(updateCourse).toHaveBeenCalledWith("c1", { name: "Small plates" });
    expect(field(el)!.closest("tr")!.getAttribute("data-course")).toBe("c2");
    expect(el.shadowRoot!.activeElement).toBe(field(el));
  });

  it("leaves other keys to the field", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    await openRename(el, "c2");
    field(el)!.shadowRoot!.querySelector("input")!.select();
    await userEvent.keyboard("Main courses");
    await el.updateComplete;
    expect(field(el)!.value).toBe("Main courses");
    expect(api.updateCourse).not.toHaveBeenCalled();
  });

  it("closes a rename whose course a refresh removed, without saving", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const { el } = await mount(api);
    await openRename(el, "c2");
    await typeName(el, "Gone");
    vi.mocked(api.listCourses).mockResolvedValue(copy(COURSES.filter((c) => c.id !== "c2")));
    liveData.invalidate([{ type: "kitchen_courses", id: "c2" }]);
    await vi.waitFor(() => expect(rowIds(el)).toEqual(["c1", "c3"]));
    expect(field(el)).toBeNull();
    expect(api.updateCourse).not.toHaveBeenCalled();
    expect(alertLine(el)).toBeNull();
  });
});

describe("adding", () => {
  it("Add course opens a new last row whose named field has focus", async () => {
    const { el } = await mount(stubApi());
    await openNew(el);
    const control = field(el)!;
    expect(control.value).toBe("");
    expect(control.label).toBe(t("kitchen.new_course"));
    expect(control.hideLabel).toBe(false);
    expect(control.hint).toBe(t("courses.name_hint"));
    expect(control.closest("tr")!.getAttribute("data-course")).toBe("new");
    expect(rowIds(el)).toEqual(["c1", "c2", "c3"]);
    expect([...el.shadowRoot!.querySelectorAll("tr")].at(-1)).toBe(control.closest("tr"));
    expect(el.shadowRoot!.activeElement).toBe(control);
  });

  it("opens the new row from an open rename even when focus has not left the rename first", async () => {
    const { el } = await mount(stubApi());
    await openRename(el, "c2");
    expect(el.shadowRoot!.activeElement).toBe(field(el));
    q(el, '[data-test="add-course"]')!.click();
    await settle(el);
    expect(field(el)?.closest("tr")!.getAttribute("data-course")).toBe("new");
    expect(el.shadowRoot!.activeElement).toBe(field(el));
  });

  it("saves a typed rename that the new row replaced while its field still had focus", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    await openRename(el, "c1");
    await typeName(el, "Small plates");
    q(el, '[data-test="add-course"]')!.click();
    await settle(el);
    expect(api.updateCourse).toHaveBeenCalledWith("c1", { name: "Small plates" });
    expect(field(el)?.closest("tr")!.getAttribute("data-course")).toBe("new");
  });

  it("pressing Add course again keeps the one new row and what was typed in it", async () => {
    const { el } = await mount(stubApi());
    await openNew(el);
    await typeName(el, "Cof");
    q(el, '[data-test="add-course"]')!.click();
    await settle(el);
    expect(el.shadowRoot!.querySelectorAll('wt-input[name="course-name"]')).toHaveLength(1);
    expect(field(el)!.value).toBe("Cof");
    expect(el.shadowRoot!.activeElement).toBe(field(el));
  });

  it("stages the new name while a manager chooses Hold, then saves both when leaving the row", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    el.showCourseSettings = true;
    await openNew(el);
    await typeName(el, "Digestives");
    const trigger = page.getByRole("combobox", { name: /when ordered at a table.*digestives/i });
    await expect.element(trigger).toBeVisible();
    await trigger.click();
    await page.getByRole("option", { name: /hold.*no warning/i }).click();
    expect(api.createCourse).not.toHaveBeenCalled();
    await userEvent.click(q(el, "thead")!);
    await settle(el);
    expect(api.createCourse).toHaveBeenCalledExactlyOnceWith({
      name: "Digestives",
      displayOrder: 6,
      heldUntilFired: true,
      fireAnyTime: false,
      warnMinutes: null,
    });
  });

  it("shows Fire now, any time for a new course and lets a manager choose it for Mains", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    el.showCourseSettings = true;
    await openNew(el);
    await typeName(el, "Digestives");
    await expect
      .element(page.getByRole("combobox", { name: /when ordered at a table.*digestives/i }))
      .toMatchTextContent("Fire now, any time");
    await press(el, "Enter");
    await settle(el);

    await page.getByRole("combobox", { name: /when ordered at a table.*mains/i }).click();
    await page.getByRole("option", { name: "Fire now, any time" }).click();
    await settle(el);
    expect(api.updateCourse).toHaveBeenCalledExactlyOnceWith("c2", {
      heldUntilFired: false,
      fireAnyTime: true,
    });
  });

  it("shows a saved nonstandard delay and preserves it when switching to Fire now", async () => {
    const previous = [window.innerWidth, window.innerHeight] as const;
    onTestFinished(() => page.viewport(...previous));
    await page.viewport(1440, 900);
    const courses = COURSES.map((course) =>
      course.id === "c2"
        ? { ...course, heldUntilFired: true, warnMinutes: 17, productCount: 3 }
        : course,
    );
    const api = stubApi({}, courses);
    const { el } = await mount(api);
    el.showCourseSettings = true;
    const trigger = page.getByRole("combobox", { name: /when ordered at a table.*mains/i });
    await expect.element(trigger).toMatchTextContent("17 min");
    expect(
      q(el, 'tr[data-course="c2"] [data-test="course-product-count"]')?.textContent?.trim(),
    ).toBe("3");
    await trigger.click();
    const select = q(el, 'tr[data-course="c2"] wt-combobox')!;
    const listbox = select.shadowRoot!.querySelector('[role="listbox"]')!;
    const lastOption = [...listbox.querySelectorAll('[role="option"]')].at(-1)!;
    expect(lastOption.textContent).toContain("no warning");
    expect(lastOption.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      listbox.getBoundingClientRect().bottom,
    );
    await page.getByRole("option", { name: "Fire now", exact: true }).click();
    await settle(el);
    expect(api.updateCourse).toHaveBeenCalledExactlyOnceWith("c2", {
      heldUntilFired: false,
      fireAnyTime: false,
    });
  });

  it("creates on Enter after the last course shown, announces it, refreshes and returns focus to Add course", async () => {
    const api = stubApi();
    const { el, host } = await mount(api);
    const added = capture<{ id: string }>(host, "course-added");
    let composed = false;
    host.addEventListener("course-added", (event) => (composed = event.composed));
    await openNew(el);
    await typeName(el, "  Sharing plates ");
    await press(el, "Enter");
    await settle(el);
    expect(api.createCourse).toHaveBeenCalledWith({ name: "Sharing plates", displayOrder: 6 });
    expect(added).toEqual([{ id: "c9" }]);
    expect(composed).toBe(true);
    expect(api.listCourses).toHaveBeenCalledTimes(2);
    expect(field(el)).toBeNull();
    expect(el.shadowRoot!.activeElement).toBe(q(el, '[data-test="add-course"]'));
  });

  it("creates the first course at position 0", async () => {
    const api = stubApi({}, []);
    const { el } = await mount(api, false);
    await vi.waitFor(() => expect(q(el, ".empty-read-message")).not.toBeNull());
    await openNew(el);
    expect(q(el, "table")).not.toBeNull();
    await typeName(el, "Starters");
    await press(el, "Enter");
    await settle(el);
    expect(api.createCourse).toHaveBeenCalledWith({ name: "Starters", displayOrder: 0 });
  });

  it("creates when focus leaves a named new row", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    await openNew(el);
    await typeName(el, "Coffee");
    leaveField(el);
    await settle(el);
    expect(api.createCourse).toHaveBeenCalledWith({ name: "Coffee", displayOrder: 6 });
  });

  it("drops a blank new row when focus leaves it, and on Escape", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    await openNew(el);
    await typeName(el, "  ");
    leaveField(el);
    await settle(el);
    expect(field(el)).toBeNull();
    await openNew(el);
    await typeName(el, "Half typed");
    await press(el, "Escape");
    await settle(el);
    expect(field(el)).toBeNull();
    expect(api.createCourse).not.toHaveBeenCalled();
    expect(el.shadowRoot!.activeElement).toBe(q(el, '[data-test="add-course"]'));
  });

  it("refuses Enter on a blank new row before sending, marking it under the field", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    await openNew(el);
    await press(el, "Enter");
    await settle(el);
    expect(api.createCourse).not.toHaveBeenCalled();
    expect(field(el)!.error).toBe(EMPTY_REQUIRED);
  });

  it("shows a taken name under the new field, localised and never the raw code", async () => {
    const api = stubApi({ createCourse: vi.fn().mockRejectedValue({ code: "course.name_taken" }) });
    const { el } = await mount(api);
    await openNew(el);
    await typeName(el, "Starters");
    await press(el, "Enter");
    await settle(el);
    expect(field(el)!.error).toBe(codeMessage("course.name_taken"));
    expect(field(el)!.error).not.toContain("course.name_taken");
    expect(alertLine(el)).toBeNull();
  });

  it("sends a pending create once however often Enter is pressed, and again after a refusal", async () => {
    let reject!: (reason: unknown) => void;
    const pending = new Promise((_, fail) => {
      reject = fail;
    });
    const createCourse = vi.fn().mockReturnValueOnce(pending).mockResolvedValue({ id: "c9" });
    const api = stubApi({ createCourse });
    const { el } = await mount(api);
    await openNew(el);
    await typeName(el, "Coffee");
    await press(el, "Enter");
    await press(el, "Enter");
    expect(createCourse).toHaveBeenCalledTimes(1);
    reject({ code: "connection.failed" });
    await settle(el);
    expect(alertText(el)).toBe(codeMessage("connection.failed"));
    await press(el, "Enter");
    await settle(el);
    expect(createCourse).toHaveBeenCalledTimes(2);
    expect(field(el)).toBeNull();
    expect(alertLine(el)).toBeNull();
  });

  it("closes the new row when the create succeeds, showing a failed refresh as a load failure", async () => {
    const api = stubApi({
      listCourses: vi
        .fn()
        .mockResolvedValueOnce(copy(COURSES))
        .mockRejectedValue({ code: "connection.failed" }),
    });
    const { el } = await mount(api);
    await openNew(el);
    await typeName(el, "Coffee");
    await press(el, "Enter");
    await settle(el);
    expect(api.createCourse).toHaveBeenCalledTimes(1);
    expect(field(el)).toBeNull();
    expect(alertText(el)).toBe(readStateCopy(currentLocale()).unreachable);
  });
});

describe("settling", () => {
  it("settles once a name left in its field has been saved, with no name still open", async () => {
    let answer!: (value: { id: string }) => void;
    const createCourse = vi.fn(() => new Promise<{ id: string }>((resolve) => (answer = resolve)));
    const api = stubApi({ createCourse });
    const { el } = await mount(api);
    expect(el.unsaved).toBe(false);
    await openNew(el);
    expect(el.unsaved).toBe(true);
    await typeName(el, "Sharing plates");
    leaveField(el);
    let settled = false;
    void el.settled().then(() => (settled = true));
    await settle(el);
    expect([settled, createCourse.mock.calls.length]).toEqual([false, 1]);
    answer({ id: "c9" });
    await settle(el);
    expect([settled, el.unsaved]).toEqual([true, false]);
  });

  it("settles only once a change made while it waited has been answered too", async () => {
    let answerCreate!: (value: { id: string }) => void;
    let answerRemoval!: () => void;
    const api = stubApi({
      createCourse: vi.fn(() => new Promise<{ id: string }>((resolve) => (answerCreate = resolve))),
      deleteCourse: vi.fn(
        (id: string) =>
          new Promise<ReturnType<typeof impactFor>>(
            (resolve) => (answerRemoval = () => resolve(impactFor(id))),
          ),
      ),
    });
    const { el } = await mount(api);
    await openNew(el);
    await typeName(el, "Sharing plates");
    leaveField(el);
    let settled = false;
    void el.settled().then(() => (settled = true));
    q(el, '[data-test="remove-c2"]')!.click();
    await confirmDelete(el);
    await settle(el);
    answerCreate({ id: "c9" });
    await settle(el);
    expect([settled, vi.mocked(api.deleteCourse).mock.calls]).toEqual([false, [["c2"]]]);
    answerRemoval();
    await settle(el);
    expect(settled).toBe(true);
  });

  it("settles with the name still open when its save is refused", async () => {
    const api = stubApi({ createCourse: vi.fn().mockRejectedValue({ code: "course.name_taken" }) });
    const { el } = await mount(api);
    await openNew(el);
    await typeName(el, "Starters");
    leaveField(el);
    await el.settled();
    expect(el.unsaved).toBe(true);
  });

  it("does not settle while a Delete confirmation waits for an answer, and settles once it is cancelled", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    q(el, '[data-test="remove-c1"]')!.click();
    await settle(el);
    expect(el.unsaved).toBe(true);
    let settled = false;
    void el.settled().then(() => (settled = true));
    await settle(el);
    expect(settled).toBe(false);
    deleteControl(el, "cancel")!.click();
    await settle(el);
    expect([settled, el.unsaved]).toEqual([true, false]);
    expect(api.deleteCourse).not.toHaveBeenCalled();
  });

  it("settles once a confirmed Delete is answered, with nothing left open", async () => {
    let answerRemoval!: () => void;
    const api = stubApi({
      deleteCourse: vi.fn(
        (id: string) =>
          new Promise<ReturnType<typeof impactFor>>(
            (resolve) => (answerRemoval = () => resolve(impactFor(id))),
          ),
      ),
    });
    const { el } = await mount(api);
    q(el, '[data-test="remove-c1"]')!.click();
    await settle(el);
    let settled = false;
    void el.settled().then(() => (settled = true));
    await confirmDelete(el);
    await settle(el);
    expect([settled, vi.mocked(api.deleteCourse).mock.calls]).toEqual([false, [["c1"]]]);
    answerRemoval();
    await settle(el);
    expect([settled, el.unsaved]).toEqual([true, false]);
  });

  it("takes away a course somebody else deleted first, and says so", async () => {
    const api = stubApi({ deleteCourse: vi.fn().mockRejectedValue({ code: "course.not_found" }) });
    const { el } = await mount(api);
    q(el, '[data-test="remove-c1"]')!.click();
    await settle(el);
    vi.mocked(api.listCourses).mockResolvedValue(copy(COURSES.slice(1)));
    await confirmDelete(el);
    await settle(el);
    expect(deleteDialog(el)).toBeNull();
    expect(rowIds(el)).toEqual(["c2", "c3"]);
    expect(alertText(el)).toBe(codeMessage("course.not_found"));
    expect(api.listCourses).toHaveBeenCalledTimes(2);
  });

  it("settles with the confirmation still open when its Delete is refused", async () => {
    let refuse!: (reason: unknown) => void;
    const api = stubApi({
      deleteCourse: vi.fn(
        () => new Promise<ReturnType<typeof impactFor>>((_, fail) => (refuse = fail)),
      ),
    });
    const { el } = await mount(api);
    q(el, '[data-test="remove-c1"]')!.click();
    await settle(el);
    let settled = false;
    void el.settled().then(() => (settled = true));
    await confirmDelete(el);
    await settle(el);
    expect(settled).toBe(false);
    refuse({ code: "connection.failed" });
    await settle(el);
    expect([settled, el.unsaved]).toEqual([true, true]);
    expect(deleteDialog(el)).not.toBeNull();
  });

  it("does not read the courses again for a save answered after the list left the page", async () => {
    let answer!: () => void;
    const updateCourse = vi.fn(() => new Promise<void>((resolve) => (answer = resolve)));
    const api = stubApi({ updateCourse });
    const { el } = await mount(api);
    await openRename(el, "c1");
    await typeName(el, "Small plates");
    await press(el, "Enter");
    await settle(el);
    el.remove();
    answer();
    await el.settled();
    await settle(el);
    expect(api.listCourses).toHaveBeenCalledTimes(1);
  });
});

describe("reordering", () => {
  it("labels each grip with the course's name", async () => {
    const { el } = await mount(stubApi());
    expect(q(el, '[data-test="drag-c3"]')!.getAttribute("aria-label")).toBe(
      `${t("kitchen.reorder_course")}: Desserts`,
    );
  });

  it("saves a key move at once and shows the server's answer, keeping focus on the grip", async () => {
    const answer = [COURSES[1]!, COURSES[0]!, { ...COURSES[2]!, name: "Puddings" }];
    const api = stubApi({ moveCourse: vi.fn().mockResolvedValue(copy(answer)) });
    const { el } = await mount(api);
    const grip = q(el, '[data-test="drag-c1"]')!;
    grip.focus();
    grip.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    await el.updateComplete;
    expect(rowIds(el)).toEqual(["c2", "c1", "c3"]);
    expect(api.moveCourse).toHaveBeenCalledWith("c1", 1);
    await settle(el);
    expect(courseName(el, "c3")!.textContent!.trim()).toBe("Puddings");
    expect(el.shadowRoot!.activeElement).toBe(q(el, '[data-test="drag-c1"]'));
  });

  it("sends quick key moves one after another and shows the last answer", async () => {
    const answers: ((courses: Course[]) => void)[] = [];
    const moveCourse = vi.fn(() => new Promise<Course[]>((resolve) => answers.push(resolve)));
    const api = stubApi({ moveCourse });
    const { el } = await mount(api);
    const grip = () => q(el, '[data-test="drag-c1"]')!;
    grip().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    await el.updateComplete;
    grip().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    await settle(el);
    expect(rowIds(el)).toEqual(["c2", "c3", "c1"]);
    expect(moveCourse).toHaveBeenCalledTimes(1);
    answers[0]!(moved(COURSES, "c1", 1));
    await settle(el);
    // An answer with another move still to come would pull the row back under the keyboard.
    expect(rowIds(el)).toEqual(["c2", "c3", "c1"]);
    expect(moveCourse).toHaveBeenCalledTimes(2);
    expect(moveCourse).toHaveBeenLastCalledWith("c1", 2);
    answers[1]!(moved(moved(COURSES, "c1", 1), "c1", 2));
    await settle(el);
    expect(rowIds(el)).toEqual(["c2", "c3", "c1"]);
  });

  it("reads the current courses again once a move is answered, when a read arrived while it was out", async () => {
    const liveData = new LiveData();
    let answer!: (courses: Course[]) => void;
    const api = Object.assign(
      stubApi(
        { moveCourse: vi.fn(() => new Promise<Course[]>((resolve) => (answer = resolve))) },
        ALL,
      ),
      { liveData },
    );
    const { el } = await mount(api);
    q(el, '[data-test="drag-c1"]')!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
    await el.updateComplete;
    const after = moved(COURSES, "c1", 1);
    const refreshed = after.map((course) =>
      course.id === "c3" ? { ...course, name: "Updated desserts" } : course,
    );
    vi.mocked(api.listCourses).mockResolvedValue(copy([...refreshed, DISABLED[0]!]));
    liveData.invalidate([{ type: "kitchen_courses", id: "d2" }]);
    await vi.waitFor(() => expect(api.listCourses).toHaveBeenCalledTimes(2));
    await settle(el);
    expect(rowIds(el)).toEqual(["c2", "c1", "c3"]);
    expect(courseName(el, "c3")!.textContent!.trim()).toBe("Desserts");
    answer(copy(after));
    await vi.waitFor(() =>
      expect(courseName(el, "c3")!.textContent!.trim()).toBe("Updated desserts"),
    );
    expect(rowIds(el)).toEqual(["c2", "c1", "c3"]);
    expect(api.listCourses).toHaveBeenCalledTimes(3);
  });

  it("puts quick key moves back in the server's order when the first is refused", async () => {
    let refuse!: (reason: unknown) => void;
    const moveCourse = vi.fn(
      () =>
        new Promise<Course[]>((_, fail) => {
          refuse = fail;
        }),
    );
    const api = stubApi({ moveCourse });
    const { el } = await mount(api);
    const grip = () => q(el, '[data-test="drag-c1"]')!;
    grip().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    await el.updateComplete;
    grip().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    await settle(el);
    expect(rowIds(el)).toEqual(["c2", "c3", "c1"]);
    refuse({ code: "course.not_found" });
    await settle(el);
    expect(moveCourse).toHaveBeenCalledTimes(1);
    expect(rowIds(el)).toEqual(["c1", "c2", "c3"]);
  });

  it("shows a rename saved while a move was out once the move is answered, when no later read comes", async () => {
    let server = copy(COURSES);
    let answerRename!: () => void;
    let answerMove!: () => void;
    const updateCourse = vi
      .fn()
      .mockImplementationOnce(
        (id: string, { name }: { name: string }) =>
          new Promise<void>((resolve) => {
            answerRename = () => {
              server = server.map((course) => (course.id === id ? { ...course, name } : course));
              resolve();
            };
          }),
      )
      .mockRejectedValueOnce({ code: "connection.failed" });
    const api = stubApi({
      listCourses: vi.fn(() => Promise.resolve(copy(server))),
      updateCourse,
      moveCourse: vi.fn(
        (id: string, to: number) =>
          new Promise<Course[]>((resolve) => {
            answerMove = () => {
              server = moved(server, id, to);
              resolve(copy(server));
            };
          }),
      ),
    });
    const { el } = await mount(api);
    await openRename(el, "c1");
    await typeName(el, "Small plates");
    await press(el, "Enter");
    q(el, '[data-test="drag-c3"]')!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }),
    );
    await el.updateComplete;
    await openRename(el, "c2");
    await typeName(el, "Main courses");
    await press(el, "Enter");
    answerRename();
    await settle(el);
    answerMove();
    await settle(el);
    expect(updateCourse).toHaveBeenCalledTimes(2);
    expect(rowIds(el)).toEqual(["c1", "c3", "c2"]);
    expect(courseName(el, "c1")!.textContent!.trim()).toBe("Small plates");
  });

  it("keeps rows moved while a rename was saved where they were put when the rename's refresh lands", async () => {
    let server = copy(COURSES);
    let answerRename!: () => void;
    const answers: (() => void)[] = [];
    const api = stubApi({
      listCourses: vi.fn(() => Promise.resolve(copy(server))),
      updateCourse: vi.fn(
        (id: string, { name }: { name: string }) =>
          new Promise<void>((resolve) => {
            answerRename = () => {
              server = server.map((course) => (course.id === id ? { ...course, name } : course));
              resolve();
            };
          }),
      ),
      moveCourse: vi.fn(
        (id: string, to: number) =>
          new Promise<Course[]>((resolve) =>
            answers.push(() => {
              server = moved(server, id, to);
              resolve(copy(server));
            }),
          ),
      ),
    });
    const { el } = await mount(api);
    await openRename(el, "c2");
    await typeName(el, "Main courses");
    await press(el, "Enter");
    async function key(name: string): Promise<void> {
      q(el, '[data-test="drag-c1"]')!.dispatchEvent(
        new KeyboardEvent("keydown", { key: name, bubbles: true }),
      );
      await el.updateComplete;
    }
    await key("ArrowDown");
    await key("ArrowDown");
    expect(rowIds(el)).toEqual(["c2", "c3", "c1"]);
    answerRename();
    await settle(el);
    expect(rowIds(el)).toEqual(["c2", "c3", "c1"]);
    await key("ArrowUp");
    while (answers.length > 0) {
      answers.shift()!();
      await settle(el);
    }
    expect(vi.mocked(api.moveCourse).mock.calls).toEqual([
      ["c1", 1],
      ["c1", 2],
      ["c1", 1],
    ]);
    expect(rowIds(el)).toEqual(["c2", "c1", "c3"]);
    expect(courseName(el, "c2")!.textContent!.trim()).toBe("Main courses");
  });

  /** Presses on a course's grip, crosses the rows named in `over` one by one, then lets go. */
  async function drag(
    el: CourseList,
    id: string,
    over: string[],
    ending: "pointerup" | "Escape" = "pointerup",
  ): Promise<void> {
    q(el, `[data-test="drag-${id}"]`)!.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, pointerId: 9 }),
    );
    for (const target of over) {
      const box = q(el, `tr[data-course="${target}"]`)!.getBoundingClientRect();
      document.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          pointerId: 9,
          clientY: box.top + box.height / 2,
        }),
      );
      await el.updateComplete;
    }
    document.dispatchEvent(
      ending === "Escape"
        ? new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
        : new PointerEvent("pointerup", { bubbles: true, pointerId: 9 }),
    );
    await el.updateComplete;
  }

  it("saves a pointer drag once, when it ends, with the row's final place", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    await drag(el, "c1", ["c2", "c3"]);
    await settle(el);
    expect(api.moveCourse).toHaveBeenCalledTimes(1);
    expect(api.moveCourse).toHaveBeenCalledWith("c1", 2);
    expect(rowIds(el)).toEqual(["c2", "c3", "c1"]);
  });

  it("puts the row back and saves nothing when Escape cancels a drag", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    await drag(el, "c1", ["c2", "c3"], "Escape");
    await settle(el);
    expect(rowIds(el)).toEqual(["c1", "c2", "c3"]);
    expect(api.moveCourse).not.toHaveBeenCalled();
  });

  it("saves nothing for a drag that ends where it started", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    await drag(el, "c1", ["c2", "c2"]);
    await drag(el, "c2", []);
    await settle(el);
    expect(api.moveCourse).not.toHaveBeenCalled();
  });

  it.each(["pointerup", "pointercancel", "Escape"])(
    "reconciles a live deletion without writing after an uncrossed drag ends with %s",
    async (ending) => {
      const liveData = new LiveData();
      const api = Object.assign(stubApi(), { liveData });
      const { el } = await mount(api);
      q(el, '[data-test="drag-c1"]')!.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true, pointerId: 7 }),
      );
      vi.mocked(api.listCourses).mockResolvedValue(copy([COURSES[1]!, COURSES[2]!]));
      liveData.invalidate([{ type: "kitchen_courses", id: "c1" }]);
      await vi.waitFor(() => expect(api.listCourses).toHaveBeenCalledTimes(2));
      await settle(el);
      expect(rowIds(el)).toEqual(["c1", "c2", "c3"]);
      document.dispatchEvent(
        ending === "Escape"
          ? new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
          : new PointerEvent(ending, { bubbles: true, pointerId: 7 }),
      );
      await vi.waitFor(() => expect(rowIds(el)).toEqual(["c2", "c3"]));
      expect(api.moveCourse).not.toHaveBeenCalled();
    },
  );

  it("keeps a crossed drag until release, then reloads a refused move of a deleted course", async () => {
    const liveData = new LiveData();
    const api = Object.assign(
      stubApi({
        moveCourse: vi.fn().mockRejectedValue({ code: "course.not_found" }),
      }),
      { liveData },
    );
    const { el } = await mount(api);
    q(el, '[data-test="drag-c1"]')!.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, pointerId: 7 }),
    );
    const box = q(el, 'tr[data-course="c3"]')!.getBoundingClientRect();
    document.dispatchEvent(
      new PointerEvent("pointermove", {
        bubbles: true,
        pointerId: 7,
        clientY: box.top + box.height / 2,
      }),
    );
    await el.updateComplete;
    expect(rowIds(el)).toEqual(["c2", "c3", "c1"]);
    vi.mocked(api.listCourses).mockResolvedValue(copy([COURSES[1]!, COURSES[2]!]));
    liveData.invalidate([{ type: "kitchen_courses", id: "c1" }]);
    await vi.waitFor(() => expect(api.listCourses).toHaveBeenCalledTimes(2));
    await settle(el);
    expect(rowIds(el)).toEqual(["c2", "c3", "c1"]);
    expect(api.moveCourse).not.toHaveBeenCalled();
    document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 7 }));
    await vi.waitFor(() => expect(rowIds(el)).toEqual(["c2", "c3"]));
    expect(api.moveCourse).toHaveBeenCalledExactlyOnceWith("c1", 2);
    expect(alertText(el)).toBe(codeMessage("course.not_found"));
  });

  it("puts a refused move back in the server's order and shows the refusal", async () => {
    const api = stubApi({ moveCourse: vi.fn().mockRejectedValue({ code: "course.not_found" }) });
    const { el } = await mount(api);
    q(el, '[data-test="drag-c1"]')!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
    await el.updateComplete;
    expect(rowIds(el)).toEqual(["c2", "c1", "c3"]);
    await settle(el);
    expect(api.listCourses).toHaveBeenCalledTimes(2);
    expect(rowIds(el)).toEqual(["c1", "c2", "c3"]);
    const panel = () =>
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        "wt-banner[variant=floating-dismissible]",
      );
    expect(panel()?.message).toBe(codeMessage("course.not_found"));
    await vi.waitFor(() =>
      expect(panel()!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        q(el, "thead")!.getBoundingClientRect().bottom - 0.5,
      ),
    );

    const menu = q(el, 'tr[data-course="c2"] wt-row-actions')!;
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    await el.updateComplete;
    expect(panel()).toBeNull();
  });
});

describe("layout", () => {
  it("shows a name heading and compact rows", async () => {
    const previous = [window.innerWidth, window.innerHeight] as const;
    try {
      await page.viewport(1280, 900);
      const { el } = await mount(stubApi());
      const heading = q(el, "thead th:nth-child(2)")!;
      expect(
        (heading.querySelector("span") ?? heading).getBoundingClientRect().width,
      ).toBeGreaterThan(20);
      const row = q(el, 'tr[data-course="c1"]')!;
      const handle = q(el, '[data-test="drag-c1"]')!.getBoundingClientRect();
      expect(row.getBoundingClientRect().height).toBeLessThanOrEqual(handle.height * 1.25);
    } finally {
      await page.viewport(...previous);
    }
  });
  it.each([
    ["en", "Rename", "Delete…"],
    ["es", es["kitchen.rename_course"], es["action.delete_dialog"]],
  ])(
    "offers named Rename/Delete actions and focuses the editor (%s)",
    async (locale, renameText, deleteText) => {
      const before = currentLocale();
      setLocale(locale);
      try {
        const { el } = await mount(stubApi());
        const menu = q<HTMLElementTagNameMap["wt-row-actions"]>(el, "wt-row-actions")!;
        await menu.updateComplete;
        const trigger = menu.shadowRoot!.querySelector<HTMLButtonElement>("button")!;
        await userEvent.click(trigger);
        const popup = menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
        expect(popup.matches(":popover-open")).toBe(true);
        const rename = menu.querySelector<HTMLElement>('a[data-test="rename-c1"]');
        expect(rename?.textContent!.trim()).toBe(renameText);
        expect(menu.querySelector('[data-action="delete"]')!.textContent!.trim()).toBe(deleteText);
        expect(menu.querySelector('[data-action="delete"]')).not.toBeNull();
        await userEvent.click(rename!);
        await vi.waitFor(() => expect(field(el)?.value).toBe("Starters"));
        expect(popup.matches(":popover-open")).toBe(false);
        expect(el.shadowRoot!.activeElement).toBe(field(el));
      } finally {
        setLocale(before);
      }
    },
  );

  it.each([
    [1280, "light"],
    [1280, "dark"],
    [390, "light"],
    [390, "dark"],
  ] as const)(
    "puts a course's grip and row menu on the first line of a wrapping name at %ipx (%s)",
    async (frame, theme) => {
      const width = window.innerWidth,
        height = window.innerHeight;
      await page.viewport(frame, 844);
      try {
        // Long enough to wrap even across a desktop-wide table.
        const long = "Small plates to share while the table decides, ".repeat(12).trim();
        const api = stubApi({}, [{ ...COURSES[0]!, name: long }, ...COURSES.slice(1)]);
        const { el } = await mountWidget<CourseList>("dashboard-course-list", { api }, theme);
        await vi.waitFor(() => expect(rowIds(el).length).toBeGreaterThan(0));
        expect(el.parentElement!.getAttribute("data-theme")).toBe(theme);
        const row = q(el, 'tr[data-course="c1"]')!;
        const name = courseName(el, "c1")!;
        const handle = q(el, '[data-test="drag-c1"]')!;

        expect(window.innerWidth).toBe(frame);
        const tableRight = q(el, ".table-wrap")!.getBoundingClientRect().right;
        for (const action of el.shadowRoot!.querySelectorAll("wt-row-actions")) {
          const trigger = action.shadowRoot!.querySelector("button")!.getBoundingClientRect();
          expect(trigger.width).toBeGreaterThan(0);
          expect(trigger.right).toBeLessThanOrEqual(tableRight);
          expect(trigger.right).toBeLessThanOrEqual(window.innerWidth);
        }
        expect(row.getBoundingClientRect().height).toBeGreaterThan(
          handle.getBoundingClientRect().height * 1.5,
        );
        expect(textLines(name).length, "the name wraps").toBeGreaterThan(1);
        const line = textLines(name)[0]!;
        const within = middleWithin(line);
        const icon = (handle.querySelector("wt-icon") ?? handle).getBoundingClientRect();
        const menu = row.querySelector("wt-row-actions")!.getBoundingClientRect();
        expect(
          { icon: within(icon), menu: within(menu) },
          JSON.stringify({ line, icon, menu }),
        ).toEqual({ icon: true, menu: true });
      } finally {
        await page.viewport(width, height);
      }
    },
  );

  it.each([
    [1280, "light"],
    [1280, "dark"],
    [390, "light"],
    [390, "dark"],
  ] as const)(
    "lines a renamed course's grip and row menu up with its field, a refusal under it, at %ipx (%s)",
    async (frame, theme) => {
      const width = window.innerWidth,
        height = window.innerHeight;
      await page.viewport(frame, 844);
      try {
        const { el } = await mountWidget<CourseList>(
          "dashboard-course-list",
          {
            api: stubApi({
              updateCourse: vi.fn().mockRejectedValue({ code: "course.name_taken" }),
            }),
          },
          theme,
        );
        await vi.waitFor(() => expect(rowIds(el).length).toBeGreaterThan(0));
        expect(el.parentElement!.getAttribute("data-theme")).toBe(theme);
        await openRename(el, "c1");
        await typeName(el, "Taken");
        await press(el, "Enter");
        await settle(el);
        expect(field(el)!.error).toBe(codeMessage("course.name_taken"));
        const row = q(el, 'tr[data-course="c1"]')!;
        const handle = q(el, '[data-test="drag-c1"]')!;
        const middle = (box: DOMRect) => (box.top + box.bottom) / 2;
        const fieldBox = field(el)!.shadowRoot!.querySelector(".field")!.getBoundingClientRect();
        const refusal = field(el)!.shadowRoot!.querySelector("[data-error]")!;
        const box = middle(fieldBox);
        const icon = middle((handle.querySelector("wt-icon") ?? handle).getBoundingClientRect());
        const menu = middle(row.querySelector("wt-row-actions")!.getBoundingClientRect());

        expect(window.innerWidth).toBe(frame);
        const tableRight = q(el, ".table-wrap")!.getBoundingClientRect().right;
        for (const action of el.shadowRoot!.querySelectorAll("wt-row-actions")) {
          const trigger = action.shadowRoot!.querySelector("button")!.getBoundingClientRect();
          expect(trigger.width).toBeGreaterThan(0);
          expect(trigger.right).toBeLessThanOrEqual(tableRight);
          expect(trigger.right).toBeLessThanOrEqual(window.innerWidth);
        }
        expect(refusal.textContent).toBe(codeMessage("course.name_taken"));
        expect(refusal.getBoundingClientRect().top).toBeGreaterThanOrEqual(fieldBox.bottom);
        expect(row.getBoundingClientRect().height).toBeGreaterThan(
          handle.getBoundingClientRect().height * 1.5,
        );
        const report = JSON.stringify({ box, icon, menu });
        expect(Math.abs(icon - box), report).toBeLessThanOrEqual(1.5);
        expect(Math.abs(menu - box), report).toBeLessThanOrEqual(1.5);
      } finally {
        await page.viewport(width, height);
      }
    },
  );
});

describe("permanent delete", () => {
  it.each([true, false])(
    "describes product timing when Hold is %s and confirms deletion",
    async (heldUntilFired) => {
      const before = currentLocale();
      setLocale("en-GB");
      try {
        const impact = {
          target: { id: "c2", name: "Current Mains" },
          refusals: [],
          ends: [],
          removes: [{ key: "course_products", count: 3, targets: [] }],
        };
        const api = stubApi({
          getCourseDeleteImpact: vi.fn().mockResolvedValue(impact),
          deleteCourse: vi.fn().mockResolvedValue(impact),
        });
        vi.mocked(api.listCourses).mockResolvedValue(
          COURSES.map((course) => (course.id === "c2" ? { ...course, heldUntilFired } : course)),
        );
        const { el } = await mount(api);
        expect(
          q<HTMLElement & { label: string }>(el, 'tr[data-course="c1"] wt-row-actions')!.label,
        ).toBe("Course actions: Starters");
        expect(
          q<HTMLElement & { label: string }>(el, 'tr[data-course="c2"] wt-row-actions')!.label,
        ).toBe("Course actions: Mains");
        const remove = q(el, '[data-test="remove-c2"]')!;
        expect(remove.textContent!.trim()).toBe("Delete…");
        remove.click();
        await vi.waitFor(() => expect(deleteHeading(el)).toBe("Delete Current Mains?"));
        const root = el.shadowRoot!.querySelector("wt-delete-dialog")!.shadowRoot!;
        expect(root.querySelector("li")?.textContent).toBe(
          heldUntilFired
            ? "3 products will go to the kitchen as soon as they're ordered."
            : undefined,
        );
        expect(root.querySelector('[data-group="ends"]')).toBeNull();
        expect(root.querySelector("[data-irreversible]")!.textContent).toBe(
          "This can't be undone.",
        );
        expect(api.deleteCourse).not.toHaveBeenCalled();
        root
          .querySelector('wt-button[data-test="delete-confirm"]')!
          .shadowRoot!.querySelector("button")!
          .click();
        await vi.waitFor(() => expect(api.deleteCourse).toHaveBeenCalledExactlyOnceWith("c2"));
        await vi.waitFor(() => expect(el.unsaved).toBe(false));
      } finally {
        setLocale(before);
      }
    },
  );
});

describe("permanent delete lifecycle", () => {
  it("omits deleted rows, Status columns and filters and keeps Rename and Delete on every active menu", async () => {
    const { el } = await mount(stubApi({}, ALL));
    expect(rowIds(el)).toEqual(["c1", "c2", "c3"]);
    expect(el.shadowRoot!.textContent).not.toContain("Brunch");
    expect(q(el, '[data-test^="status-"]')).toBeNull();
    expect(q(el, "wt-select,wt-filter-bar")).toBeNull();
    for (const id of ["c1", "c2", "c3"])
      expect(
        [
          ...q(el, `tr[data-course="${id}"] wt-row-actions`)!.querySelectorAll(
            "wt-button, a[href]",
          ),
        ].map((b) => b.textContent!.trim()),
      ).toEqual([t("kitchen.rename_course"), t("action.delete_dialog")]);
    expect(
      [...el.shadowRoot!.querySelectorAll("th")].map((h) =>
        (h.querySelector(".column-title") ?? h).textContent!.trim(),
      ),
    ).toEqual([t("kitchen.reorder_course"), t("kitchen.course_name"), t("kitchen.course_actions")]);
  });

  it("shows an empty state when no live course remains", async () => {
    const { el } = await mount(stubApi({}, DISABLED), false);
    await vi.waitFor(() => expect(q(el, ".empty-read-message")).not.toBeNull());
    expect(rowIds(el)).toEqual([]);
  });

  it("uses the same active list across read-only transitions and closes stale Confirm", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    q(el, '[data-test="remove-c1"]')!.click();
    await settle(el);
    const stale = deleteControl(el, "confirm")!;
    el.readOnly = true;
    await settle(el);
    expect(deleteDialog(el)).toBeNull();
    expect(el.unsaved).toBe(false);
    expect(
      [...el.shadowRoot!.querySelectorAll("li")].map((li) => li.getAttribute("data-course")),
    ).toEqual(["c1", "c2", "c3"]);
    stale.click();
    expect(api.deleteCourse).not.toHaveBeenCalled();
    el.readOnly = false;
    await settle(el);
    expect(rowIds(el)).toEqual(["c1", "c2", "c3"]);
    expect(api.listCourses).toHaveBeenCalledTimes(1);
    expect(q(el, '[data-test="remove-c2"]')!.textContent!.trim()).toBe(t("action.delete_dialog"));
  });

  it("waits for impact before allowing native confirmation", async () => {
    let answer!: (value: ReturnType<typeof impactFor>) => void;
    const api = stubApi({
      getCourseDeleteImpact: vi.fn(
        () => new Promise<ReturnType<typeof impactFor>>((resolve) => (answer = resolve)),
      ),
    });
    const { el } = await mount(api);
    q(el, '[data-test="remove-c1"]')!.click();
    await settle(el);
    expect(deleteControl(el, "confirm")!.disabled).toBe(true);
    expect(inDelete(el, '[role="status"] wt-spinner')).not.toBeNull();
    deleteControl(el, "confirm")!.click();
    expect(api.deleteCourse).not.toHaveBeenCalled();
    answer(impactFor("c1"));
    await vi.waitFor(() => expect(deleteControl(el, "confirm")!.disabled).toBe(false));
  });

  it("retries an impact failure and leaves zero-impact groups absent", async () => {
    const api = stubApi({
      getCourseDeleteImpact: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue(impactFor("c1")),
    });
    const { el } = await mount(api);
    q(el, '[data-test="remove-c1"]')!.click();
    await vi.waitFor(() => expect(deleteControl(el, "retry")).not.toBeNull());
    expect(inDelete(el, "wt-form-actions")!.textContent).toContain(t("action.delete"));
    expect(deleteControl(el, "confirm")!.disabled).toBe(true);
    deleteControl(el, "retry")!.click();
    await vi.waitFor(() => expect(deleteControl(el, "confirm")!.disabled).toBe(false));
    expect(inDelete(el, "[data-group]")).toBeNull();
    expect(api.getCourseDeleteImpact).toHaveBeenCalledTimes(2);
  });

  it("keeps a request refusal retryable through background impact recovery", async () => {
    const liveData = new LiveData();
    const api = Object.assign(
      stubApi({
        deleteCourse: vi
          .fn()
          .mockRejectedValueOnce({ code: "connection.failed" })
          .mockResolvedValue(impactFor("c1")),
      }),
      { liveData },
    );
    const { el } = await mount(api);
    q(el, '[data-test="remove-c1"]')!.click();
    await confirmDelete(el);
    await el.settled();
    await settle(el);
    const message = () =>
      (inDelete(el, "wt-form-actions") as HTMLElement & { error: string }).error;
    expect(message()).toBe(codeMessage("connection.failed"));
    expect(deleteControl(el, "confirm")!.disabled).toBe(false);
    vi.mocked(api.getCourseDeleteImpact).mockRejectedValueOnce({ code: "connection.failed" });
    liveData.refresh();
    await vi.waitFor(() => expect(deleteControl(el, "retry")).not.toBeNull());
    liveData.refresh();
    await vi.waitFor(() => expect(deleteControl(el, "retry")).toBeNull());
    expect(message()).toBe(codeMessage("connection.failed"));
    await confirmDelete(el);
    await el.settled();
    expect(api.deleteCourse).toHaveBeenCalledTimes(2);
    expect(el.unsaved).toBe(false);
  });

  it("disables confirmation when a fresh impact contains a refusal", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const { el } = await mount(api);
    q(el, '[data-test="remove-c1"]')!.click();
    await settle(el);
    vi.mocked(api.getCourseDeleteImpact).mockResolvedValue({
      ...impactFor("c1"),
      refusals: [
        {
          code: "course.not_found",
          params: { courseId: "c1" },
          targets: [{ id: "c1", name: "Starters" }],
        },
      ],
    });
    liveData.refresh();
    await vi.waitFor(() => expect(deleteControl(el, "confirm")!.disabled).toBe(true));
    expect(inDelete(el, '[data-group="refusals"]')).not.toBeNull();
    deleteControl(el, "confirm")!.click();
    expect(api.deleteCourse).not.toHaveBeenCalled();
  });

  it("ignores an impact carrying another target id", async () => {
    const api = stubApi({ getCourseDeleteImpact: vi.fn().mockResolvedValue(impactFor("c2")) });
    const { el } = await mount(api);
    q(el, '[data-test="remove-c1"]')!.click();
    await settle(el);
    expect(deleteControl(el, "confirm")!.disabled).toBe(true);
    expect(inDelete(el, '[data-stage="failed"] [role="alert"]')?.textContent?.trim()).toBe(
      "The delete preview could not be loaded.",
    );
    expect(inDelete(el, "[data-first-read-retry]")).not.toBeNull();
    expect(api.deleteCourse).not.toHaveBeenCalled();
  });

  it.each(["cancel", "escape"])(
    "%s closes without deletion and stops the close reaching a surrounding window",
    async (how) => {
      const api = stubApi();
      const { el, host } = await mount(api);
      const outside = vi.fn();
      host.addEventListener("wt-close", outside);
      q(el, '[data-test="remove-c1"]')!.click();
      await settle(el);
      const dialog = deleteDialog(el)!;
      const closed = new Promise((resolve) =>
        dialog.addEventListener("wt-close", resolve, { once: true }),
      );
      if (how === "cancel") deleteControl(el, "cancel")!.click();
      else await userEvent.keyboard("{Escape}");
      await closed;
      await settle(el);
      expect(deleteDialog(el)).toBeNull();
      expect(api.deleteCourse).not.toHaveBeenCalled();
      expect(outside).not.toHaveBeenCalled();
    },
  );

  it("protects pending delete against double confirmation, Cancel and Escape", async () => {
    let answer!: (value: ReturnType<typeof impactFor>) => void;
    const api = stubApi({
      deleteCourse: vi.fn(
        () => new Promise<ReturnType<typeof impactFor>>((resolve) => (answer = resolve)),
      ),
    });
    const { el } = await mount(api);
    q(el, '[data-test="remove-c1"]')!.click();
    await confirmDelete(el);
    await settle(el);
    expect(deleteControl(el, "confirm")!.disabled).toBe(true);
    expect(deleteControl(el, "cancel")!.disabled).toBe(true);
    deleteControl(el, "confirm")!.click();
    deleteControl(el, "cancel")!.click();
    await userEvent.keyboard("{Escape}");
    await settle(el);
    expect(api.deleteCourse).toHaveBeenCalledExactlyOnceWith("c1");
    expect(deleteDialog(el)).not.toBeNull();
    answer(impactFor("c1"));
    await el.settled();
    expect(el.unsaved).toBe(false);
  });

  it("closes before a failed refresh and leaves focus safely on the neighbouring course", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    vi.mocked(api.listCourses).mockRejectedValue({ code: "connection.failed" });
    q(el, '[data-test="remove-c1"]')!.click();
    await confirmDelete(el);
    await el.settled();
    await settle(el);
    expect(deleteDialog(el)).toBeNull();
    expect(rowIds(el)).toEqual(["c2", "c3"]);
    expect(alertText(el)).toBe(readStateCopy(currentLocale()).unreachable);
    expect(el.shadowRoot!.activeElement).toBe(rowLink(el, "c2"));
    expect(api.deleteCourse).toHaveBeenCalledExactlyOnceWith("c1");
  });

  it("puts focus on previous course, then Add when the last course is removed", async () => {
    let rows = copy(COURSES);
    const api = stubApi({
      listCourses: vi.fn(() => Promise.resolve(copy(rows))),
      deleteCourse: vi.fn(async (id: string) => {
        rows = rows.filter((c) => c.id !== id);
        return impactFor(id);
      }),
    });
    const { el } = await mount(api);
    for (const [id, next] of [
      ["c3", "c2"],
      ["c2", "c1"],
      ["c1", "new"],
    ]) {
      q(el, `[data-test="remove-${id}"]`)!.click();
      await confirmDelete(el);
      await el.settled();
      await settle(el);
      expect(el.shadowRoot!.activeElement).toBe(
        next === "new" ? q(el, '[data-test="add-course"]') : rowLink(el, next!),
      );
    }
  });

  it("ignores old Confirm and Retry controls and a late read after another opening", async () => {
    let answer!: (value: ReturnType<typeof impactFor>) => void;
    const api = stubApi({
      getCourseDeleteImpact: vi
        .fn()
        .mockResolvedValueOnce(impactFor("c1"))
        .mockImplementationOnce(
          () => new Promise<ReturnType<typeof impactFor>>((resolve) => (answer = resolve)),
        )
        .mockResolvedValue(impactFor("c2")),
    });
    const { el } = await mount(api);
    q(el, '[data-test="remove-c1"]')!.click();
    await settle(el);
    const old = deleteDialog(el)!;
    const confirm = deleteControl(el, "confirm")!;
    old.dispatchEvent(
      new CustomEvent("wt-delete-retry", { detail: {}, bubbles: true, composed: true }),
    );
    await settle(el);
    deleteControl(el, "cancel")!.click();
    await settle(el);
    q(el, '[data-test="remove-c2"]')!.click();
    await settle(el);
    confirm.click();
    old.dispatchEvent(
      new CustomEvent("wt-delete-retry", { detail: {}, bubbles: true, composed: true }),
    );
    answer(impactFor("c1"));
    await settle(el);
    expectDeleteOf(el, "c2", "Mains");
    expect(api.deleteCourse).not.toHaveBeenCalled();
    expect(api.getCourseDeleteImpact).toHaveBeenCalledTimes(3);
  });

  it("ignores a detached native Retry after replacing the course dialog in the same render", async () => {
    const api = stubApi({
      getCourseDeleteImpact: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue(impactFor("c2")),
    });
    const { el } = await mount(api);
    q(el, '[data-test="remove-c1"]')!.click();
    await settle(el);
    const old = deleteDialog(el)! as HTMLElementTagNameMap["wt-delete-dialog"];
    await expect.poll(() => old.readError).not.toBe("");
    await old.updateComplete;
    const retryHost =
      old.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-first-read-retry]")!;
    await retryHost.updateComplete;
    const retry = retryHost.shadowRoot!.querySelector<HTMLButtonElement>("button")!;
    expect(retry.disabled).toBe(false);
    old.dispatchEvent(new CustomEvent("wt-close"));
    q(el, '[data-test="remove-c2"]')!.click();
    await settle(el);
    const next = deleteDialog(el)! as HTMLElementTagNameMap["wt-delete-dialog"];
    retry.click();
    await settle(el);
    expect(deleteDialog(el)).toBe(next);
    expect(next.open).toBe(true);
    expect(next.impact).toEqual(impactFor("c2"));
    expectDeleteOf(el, "c2", "Mains");
    expect(api.deleteCourse).not.toHaveBeenCalled();
    expect(api.getCourseDeleteImpact).toHaveBeenCalledTimes(2);
    expect(vi.mocked(api.getCourseDeleteImpact).mock.calls).toEqual([["c1"], ["c2"]]);
    expect(next).not.toBe(old);
    expect(retry.isConnected).toBe(false);
  });

  it("not-found impact removes the departed target without applying a late result to its replacement", async () => {
    let fail!: (value: unknown) => void;
    const api = stubApi({
      getCourseDeleteImpact: vi
        .fn()
        .mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)))
        .mockResolvedValue(impactFor("c2")),
    });
    const { el } = await mount(api);
    q(el, '[data-test="remove-c1"]')!.click();
    await settle(el);
    deleteControl(el, "cancel")!.click();
    await settle(el);
    q(el, '[data-test="remove-c2"]')!.click();
    await settle(el);
    fail({ code: "course.not_found" });
    await settle(el);
    expectDeleteOf(el, "c2", "Mains");
    expect(alertLine(el)).toBeNull();
    vi.mocked(api.getCourseDeleteImpact).mockRejectedValue({ code: "course.not_found" });
    deleteDialog(el)!.dispatchEvent(new CustomEvent("wt-delete-retry", { detail: {} }));
    await settle(el);
    expect(deleteDialog(el)).toBeNull();
    expect(rowIds(el)).toEqual(["c1", "c3"]);
    expect(alertText(el)).toBe(codeMessage("course.not_found"));
  });

  it("does not treat own in-flight deletion's not-found impact as a failed action", async () => {
    const liveData = new LiveData();
    let answer!: (value: ReturnType<typeof impactFor>) => void;
    const api = Object.assign(
      stubApi({
        deleteCourse: vi.fn(
          () => new Promise<ReturnType<typeof impactFor>>((resolve) => (answer = resolve)),
        ),
      }),
      { liveData },
    );
    const { el } = await mount(api);
    q(el, '[data-test="remove-c1"]')!.click();
    await confirmDelete(el);
    await settle(el);
    vi.mocked(api.getCourseDeleteImpact).mockRejectedValue({ code: "course.not_found" });
    liveData.refresh();
    await settle(el);
    expect(deleteDialog(el)).not.toBeNull();
    answer(impactFor("c1"));
    await el.settled();
    expect(alertLine(el)).toBeNull();
    expect(el.unsaved).toBe(false);
  });

  it("releases impact subscriptions on close and disconnect", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const { el } = await mount(api);
    q(el, '[data-test="remove-c1"]')!.click();
    await settle(el);
    deleteControl(el, "cancel")!.click();
    await settle(el);
    liveData.refresh();
    await settle(el);
    expect(api.getCourseDeleteImpact).toHaveBeenCalledTimes(1);
    q(el, '[data-test="remove-c2"]')!.click();
    await settle(el);
    el.remove();
    liveData.refresh();
    await settle(el);
    expect(api.getCourseDeleteImpact).toHaveBeenCalledTimes(2);
    expect(el.unsaved).toBe(false);
  });
});

it("permanent delete replaces its controls even when a replacement opens before rendering the close", async () => {
  const api = stubApi();
  const { el } = await mount(api);
  q(el, '[data-test="remove-c1"]')!.click();
  await settle(el);
  const stale = deleteControl(el, "confirm")!;
  q(el, '[data-test="remove-c2"]')!.click();
  await settle(el);
  stale.click();
  await settle(el);
  expect(api.deleteCourse).not.toHaveBeenCalled();
  expectDeleteOf(el, "c2", "Mains");
});

it("reorders only active courses when a fixture includes deleted rows", async () => {
  const api = stubApi({}, ALL);
  const { el } = await mount(api);
  q(el, '[data-test="drag-c3"]')!.dispatchEvent(
    new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }),
  );
  await el.updateComplete;
  expect(rowIds(el)).toEqual(["c1", "c3", "c2"]);
  await settle(el);
  expect(vi.mocked(api.moveCourse).mock.calls).toEqual([["c3", 1]]);
  expect(rowIds(el)).toEqual(["c1", "c3", "c2"]);
});

it("leaves department firing choices to Tables and keeps the shared names", async () => {
  const { el } = await mount(stubApi());
  expect(el.shadowRoot!.querySelector("wt-segmented-control")).toBeNull();
  expect(q(el, '[data-course="c1"]')!.textContent).toContain("Starters");
  el.readOnly = true;
  await el.updateComplete;
  expect(q(el, '[data-course="c2"]')!.textContent!.trim()).toBe("Mains");
});

it("saves and clears a customer translation without sending a staff name change", async () => {
  const api = stubApi();
  const { el } = await mount(api);
  el.languages = { defaultLanguage: "en", languages: ["en", "es"] };
  await el.updateComplete;
  const actions = q(el, '[data-course="c1"] wt-row-actions')!;
  const open = async () => {
    await userEvent.click(actions.shadowRoot!.querySelector<HTMLButtonElement>("button")!);
    const action = actions.querySelector<HTMLElement>('[data-action="customer-names"]');
    expect(action).not.toBeNull();
    await userEvent.click(action!);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("dashboard-course-names-dialog")).not.toBeNull(),
    );
    return el.shadowRoot!.querySelector("dashboard-course-names-dialog")!.shadowRoot!;
  };
  const saveSpanish = async (root: ShadowRoot, before: string, value: string) => {
    expect(root.querySelectorAll("wt-input")).toHaveLength(1);
    await page.getByRole("button", { name: t("content_languages.edit_translations") }).click();
    const control = root
      .querySelector("dashboard-form-translations")!
      .shadowRoot!.querySelector("dashboard-content-translation-window")!
      .shadowRoot!.querySelectorAll("wt-input")[1]!;
    const save = root.querySelector<HTMLElement & { disabled: boolean }>('[data-test="save"]')!;
    expect(save.disabled).toBe(true);
    const input = control.shadowRoot!.querySelector("input")!;
    expect(input.value).toBe(before);
    await userEvent.fill(input, value);
    await page.getByRole("button", { name: t("action.done"), exact: true }).click();
    expect(api.updateCourse).toHaveBeenCalledTimes(before ? 1 : 0);
    await vi.waitFor(() => expect(save.disabled).toBe(false));
    await userEvent.click(save);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("dashboard-course-names-dialog")).toBeNull(),
    );
  };
  vi.mocked(api.listCourses).mockResolvedValueOnce(
    COURSES.map((course) =>
      course.id === "c1" ? { ...course, customerNames: { es: "First plates" } } : course,
    ),
  );
  await saveSpanish(await open(), "", "  First plates  ");
  expect(api.updateCourse).toHaveBeenNthCalledWith(1, "c1", {
    customerNames: { es: "First plates" },
  });
  await saveSpanish(await open(), "First plates", "");
  expect(api.updateCourse).toHaveBeenNthCalledWith(2, "c1", { customerNames: {} });
  expect(courseName(el, "c1")?.textContent).toContain("Starters");
});

it("opens the course's confirmation from Delete in its row menu and returns focus on cancel", async () => {
  const { el } = await mount(stubApi());
  const actions = q(el, '[data-course="c1"] wt-row-actions')!;
  const trigger = actions.shadowRoot!.querySelector<HTMLButtonElement>("button")!;
  await vi.waitFor(() =>
    expect(trigger.getAttribute("aria-label")).toBe(`${t("kitchen.course_actions")}: Starters`),
  );
  await userEvent.click(trigger);
  await userEvent.click(actions.querySelector<HTMLElement>('[data-action="delete"]')!);
  await vi.waitFor(() => expect(deleteControl(el, "cancel")).not.toBeNull());
  await userEvent.click(deleteControl(el, "cancel")!);
  await vi.waitFor(() => expect(deleteDialog(el)).toBeNull());
  expect(actions.shadowRoot!.activeElement).toBe(trigger);
});

it("asks to delete the course by name, with no separate name line", async () => {
  const { el } = await mount(stubApi());
  const actions = q(el, '[data-course="c1"] wt-row-actions')!;
  const trigger = actions.shadowRoot!.querySelector<HTMLButtonElement>("button")!;
  await vi.waitFor(() => expect(trigger.getAttribute("aria-label")).toContain("Starters"));
  await userEvent.click(trigger);
  await userEvent.click(actions.querySelector<HTMLElement>('[data-action="delete"]')!);
  await vi.waitFor(() => expect(deleteControl(el, "confirm")?.disabled).toBe(false));
  expect(deleteHeading(el)).toBe("Delete Starters?");
  expect(inDelete(el, "[data-target]")).toBeNull();
});

it.each([
  [390, "default", ""],
  [1280, "default", ""],
  [390, "wider", "Verdana, sans-serif"],
  [1280, "wider", "Verdana, sans-serif"],
] as const)("keeps course names readable at %ipx with the %s font", async (width, _, font) => {
  const locale = currentLocale();
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(width, 900);
    for (const language of ["en", "es"] as const) {
      setLocale(language);
      const { el, host } = await mount(stubApi());
      host.style.paddingInline = "var(--wt-space-2)";
      if (font) host.style.setProperty("--wt-font-family", font);
      await vi.waitFor(() => {
        expect(el.scrollWidth).toBeLessThanOrEqual(el.clientWidth);
        expect(textLines(courseName(el, "c1")!).length).toBe(1);
      });
    }
  } finally {
    setLocale(locale);
    await page.viewport(viewport.width, viewport.height);
  }
});

it("holds live replacement rows after a real pointer crosses a row", async () => {
  const liveData = new LiveData();
  const api = Object.assign(stubApi(), { liveData });
  const { el } = await mount(api);
  let crossed = false;
  let readWhileHeld = false;
  let released = false;
  vi.mocked(api.listCourses).mockImplementation(async () => {
    readWhileHeld ||= !released;
    return copy(COURSES.map((course) => ({ ...course, name: course.name + " updated" })));
  });
  const move = () => {
    if (crossed || rowIds(el).join() === "c1,c2,c3") return;
    crossed = true;
    liveData.invalidate([{ type: "kitchen_courses" }]);
  };
  const up = () => {
    released = true;
    expect(q(el, '[data-test="name-c1"]')!.textContent!.trim()).toBe("Starters");
  };
  q(el, '[data-test="drag-c1"]')!.addEventListener(
    "pointerdown",
    () => {
      document.addEventListener("pointermove", move);
    },
    { once: true },
  );
  document.addEventListener("pointerup", up, true);
  onTestFinished(() => {
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", up, true);
  });
  await userEvent.dragAndDrop(
    page.elementLocator(q(el, '[data-test="drag-c1"]')!),
    page.elementLocator(q(el, '[data-test="drag-c3"]')!),
  );
  expect(crossed).toBe(true);
  expect(readWhileHeld).toBe(true);
  await vi.waitFor(() =>
    expect(q(el, '[data-test="name-c1"]')!.textContent!.trim()).toBe("Starters updated"),
  );
  expect(api.moveCourse).toHaveBeenCalledTimes(1);
});

it("shows saved Hold without warning and Fire now any time, and saves Hold with and without a warning", async () => {
  const courses = COURSES.map((course) =>
    course.id === "c1"
      ? { ...course, heldUntilFired: true, fireAnyTime: false, warnMinutes: null }
      : course.id === "c3"
        ? { ...course, heldUntilFired: false, fireAnyTime: true }
        : course,
  );
  const api = stubApi({}, courses);
  const { el } = await mount(api);
  el.showCourseSettings = true;
  const timing = (name: RegExp) =>
    page.getByRole("combobox", {
      name: new RegExp(`when ordered at a table.*${name.source}`, "i"),
    });
  await expect.element(timing(/starters/)).toMatchTextContent(/no warning/i);
  await expect.element(timing(/desserts/)).toMatchTextContent("Fire now, any time");
  await timing(/mains/).click();
  await page.getByRole("option", { name: /hold.*no warning/i }).click();
  await settle(el);
  expect(api.updateCourse).toHaveBeenCalledExactlyOnceWith("c2", {
    heldUntilFired: true,
    fireAnyTime: false,
    warnMinutes: null,
  });
  await timing(/starters/).click();
  await page.getByRole("option", { name: t("courses.warn_after").replace("{n}", "15") }).click();
  await settle(el);
  expect(api.updateCourse).toHaveBeenLastCalledWith("c1", {
    heldUntilFired: true,
    fireAnyTime: false,
    warnMinutes: 15,
  });
});

it("says a new timing was refused and shows the saved one again", async () => {
  const api = stubApi({ updateCourse: vi.fn().mockRejectedValue({ code: "connection.failed" }) });
  const { el } = await mount(api);
  el.showCourseSettings = true;
  const mains = page.getByRole("combobox", { name: /when ordered at a table.*mains/i });
  await mains.click();
  await page.getByRole("option", { name: "Fire now, any time" }).click();
  await vi.waitFor(() => expect(alertText(el)).toBe(codeMessage("connection.failed")));
  await expect.element(mains).toMatchTextContent(/hold/i);
});
