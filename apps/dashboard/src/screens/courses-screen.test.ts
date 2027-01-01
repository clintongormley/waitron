import { LiveData } from "@waitron/dashboard-kit";
import { page, userEvent } from "vitest/browser";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { currentContentLanguages, setContentLanguages, type WtInput } from "@waitron/ui";
import { textLines } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { en, es } from "../i18n/strings.js";
import { catalanCataloguePages } from "../i18n/strings/catalogue-pages.js";
import type { DashboardApi } from "../api/client.js";
import type { Course } from "../api/kitchen-api.js";
import type { CourseList } from "../widgets/course-list.js";
import type { CoursesScreen } from "./courses-screen.js";
import "./courses-screen.js";

const before = currentLocale();
const initialUrl = location.href;
afterEach(() => {
  cleanupWidgets();
  history.replaceState(null, "", initialUrl);
});
afterEach(() => setLocale(before));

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
    inUse: false,
  },
];

function stubApi(courses: Course[] = COURSES): DashboardApi {
  let rows = courses.map((course) => ({ ...course }));
  const impactFor = (id: string) => ({
    target: { id, name: rows.find((course) => course.id === id)?.name ?? id },
    refusals: [],
    ends: [],
    removes: [],
  });
  return {
    listCourses: vi.fn(() => Promise.resolve(rows.map((course) => ({ ...course })))),
    createCourse: vi.fn().mockResolvedValue({ id: "c9" }),
    updateCourse: vi.fn().mockResolvedValue(undefined),
    moveCourse: vi.fn().mockResolvedValue(courses.map((course) => ({ ...course }))),
    getCourseDeleteImpact: vi.fn((id: string) => Promise.resolve(impactFor(id))),
    deleteCourse: vi.fn((id: string) => {
      const impact = impactFor(id);
      rows = rows.filter((course) => course.id !== id);
      return Promise.resolve(impact);
    }),
  } as unknown as DashboardApi;
}

const q = <T extends Element = HTMLElement>(el: CoursesScreen, selector: string): T | null =>
  el.shadowRoot!.querySelector<T>(selector);

const list = (el: CoursesScreen) => q<CourseList>(el, "dashboard-course-list")!;

const headerAdd = (el: CoursesScreen) => q(el, ".heading [data-test=add-course]");

const nameField = (el: CoursesScreen) =>
  list(el).shadowRoot!.querySelector<WtInput>('wt-input[name="course-name"]');

async function settle(el: CoursesScreen): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await list(el).updateComplete;
    await el.updateComplete;
  }
}

async function openNew(el: CoursesScreen, name: string): Promise<void> {
  headerAdd(el)!.click();
  await vi.waitFor(() => expect(nameField(el)).not.toBeNull());
  const control = nameField(el)!;
  await control.updateComplete;
  const input = control.shadowRoot!.querySelector("input")!;
  input.value = name;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await list(el).updateComplete;
  input.focus();
}

async function mount(
  readOnly = false,
  api: DashboardApi = stubApi(),
): Promise<{ el: CoursesScreen; api: DashboardApi }> {
  const { el } = await mountWidget<CoursesScreen>("dashboard-courses-screen", { api, readOnly });
  await vi.waitFor(() => expect(list(el).shadowRoot!.textContent).toContain("Starters"));
  return { el, api };
}

describe("course editor links", () => {
  it("opens Rename from a slightly moved row click in the same history entry", async () => {
    history.replaceState(null, "", "/courses");
    const { el } = await mount();
    const root = list(el).shadowRoot!;
    const link = root.querySelector<HTMLAnchorElement>('a[data-test="open-c1"]')!;
    expect(link?.getAttribute("href")).toBe("/courses/course/c1");
    expect(link.tabIndex).toBe(0);
    const renameLink = root.querySelector<HTMLAnchorElement>('[data-test="rename-c1"]')!;
    expect(renameLink.getAttribute("href")).toBe("/courses/course/c1");
    expect([link.draggable, renameLink.draggable]).toEqual([false, false]);
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => {
      push.mockRestore();
    });
    await userEvent.dragAndDrop(link, link, {
      sourcePosition: { x: 60, y: 12 },
      targetPosition: { x: 72, y: 12 },
    });
    await expect.poll(() => location.pathname).toBe("/courses/course/c1");
    await expect.poll(() => nameField(el)?.value).toBe("Starters");
    expect(push).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => location.pathname).toBe("/courses");
    await expect.poll(() => root.activeElement?.getAttribute("data-test")).toBe("open-c1");
  });

  it("opens a copied Rename after the list answers and clears it when Add opens", async () => {
    history.replaceState(null, "", "/courses/course/c1");
    const api = stubApi();
    let deliver!: (courses: Course[]) => void;
    vi.mocked(api.listCourses).mockImplementationOnce(
      () => new Promise((resolve) => (deliver = resolve)),
    );
    const { el } = await mountWidget<CoursesScreen>("dashboard-courses-screen", { api });
    expect(location.pathname).toBe("/courses/course/c1");
    expect(nameField(el)).toBeNull();
    deliver(COURSES);
    await expect.poll(() => nameField(el)?.value).toBe("Starters");
    let answer!: () => void;
    vi.mocked(api.updateCourse).mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    );
    await userEvent.fill(nameField(el)!.shadowRoot!.querySelector("input")!, "First course");
    await userEvent.click(headerAdd(el)!);
    expect(api.updateCourse).toHaveBeenCalledExactlyOnceWith("c1", { name: "First course" });
    await expect.poll(() => location.pathname).toBe("/courses");
    await expect
      .poll(() => list(el).shadowRoot!.querySelector('tfoot [name="course-name"]'))
      .not.toBeNull();
    answer();
    await settle(el);
    expect(location.pathname).toBe("/courses");
  });

  it("stages a waiting course translation until the course is saved", async () => {
    setLocale("en");
    const previous = currentContentLanguages();
    onTestFinished(() => setContentLanguages(previous));
    const config = { defaultLanguage: "en", languages: ["en", "es"] };
    setContentLanguages(config);
    history.replaceState(null, "", "/courses/names/c1");
    const target = { kind: "course", id: "c1" };
    const cells = config.languages.map((language) => ({
      ...target,
      field: "name",
      language,
      expected: "saved",
      eligible: true,
      text: null,
      inheritedText: null,
    }));
    const read = vi.fn().mockResolvedValue({
      config,
      rows: [{ ...target, name: "Starters", cells }],
      offers: [{ ...cells[0], id: "offer", itemId: "c1", cell: cells[0], text: "First plates" }],
    });
    const { api } = await mount(
      false,
      Object.assign(stubApi(), { getContentTranslationTargets: read }),
    );
    await expect.poll(() => read.mock.calls.length).toBe(1);
    expect(read).toHaveBeenCalledWith({ targets: [target], languages: ["en", "es"] });
    await page.getByRole("button", { name: "Edit translations" }).click();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await expect.element(page.getByText("Not saved yet")).toBeVisible();
    expect(api.updateCourse).not.toHaveBeenCalled();
    const main = page.getByRole("textbox", { name: /Customer-facing name/ });
    await expect.element(main).toHaveValue("First plates");
    await main.fill("First dishes");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    expect(api.updateCourse).toHaveBeenCalledExactlyOnceWith("c1", {
      customerNames: { en: "First dishes" },
      reviewedNames: {
        edits: [
          { ...target, field: "name", language: "en", expected: "saved", text: "First dishes" },
        ],
      },
    });
  });

  it("keeps a copied Names address through a failed list read and closes it to the list", async () => {
    history.replaceState(null, "", "/courses/names/c1");
    const api = Object.assign(stubApi(), { liveData: new LiveData() });
    vi.mocked(api.listCourses).mockRejectedValueOnce(new Error("offline"));
    const { el } = await mountWidget<CoursesScreen>("dashboard-courses-screen", { api });
    const root = list(el).shadowRoot!;
    await expect.poll(() => root.querySelector('[role="alert"]')).not.toBeNull();
    expect(location.pathname).toBe("/courses/names/c1");
    api.liveData.invalidate([{ type: "kitchen_courses", id: "c1" }]);
    const names = () => root.querySelector("dashboard-course-names-dialog");
    await expect.poll(() => names()?.course.name).toBe("Starters");
    names()!.shadowRoot!.querySelector<HTMLElement>('[slot="cancel"]')!.click();
    await expect.poll(() => location.pathname).toBe("/courses");
    await expect.poll(names).toBeNull();
  });

  it("keeps the second Rename open when the first row's blur-save answers", async () => {
    history.replaceState(null, "", "/courses/course/c1");
    const api = stubApi();
    let answer!: () => void;
    vi.mocked(api.updateCourse).mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    );
    const { el } = await mountWidget<CoursesScreen>("dashboard-courses-screen", { api });
    await expect.poll(() => nameField(el)?.value).toBe("Starters");
    await nameField(el)!.updateComplete;
    await userEvent.fill(nameField(el)!.shadowRoot!.querySelector("input")!, "First course");
    const next = list(el).shadowRoot!.querySelector('[data-test="open-c2"]')!;
    await page.elementLocator(next).click({ position: { x: 60, y: 12 }, timeout: 2000 });
    await expect.poll(() => nameField(el)?.value).toBe("Mains");
    expect(api.updateCourse).toHaveBeenCalledExactlyOnceWith("c1", { name: "First course" });
    await userEvent.fill(nameField(el)!.shadowRoot!.querySelector("input")!, "Main courses");
    answer();
    await settle(el);
    await el.address.clear({ window: "course", id: "c1" });
    expect(location.pathname).toBe("/courses/course/c2");
    expect(nameField(el)?.value).toBe("Main courses");
  });

  it("gives Customer-facing names a Back step and restores it with Forward", async () => {
    history.pushState(null, "", "/courses");
    const { el, api } = await mount();
    const root = list(el).shadowRoot!;
    let answer!: () => void;
    vi.mocked(api.updateCourse).mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    );
    root.querySelector<HTMLElement>('[data-test="open-c2"]')!.click();
    await expect.poll(() => nameField(el)?.value).toBe("Mains");
    await userEvent.fill(nameField(el)!.shadowRoot!.querySelector("input")!, "Main courses");
    const names = () => root.querySelector("dashboard-course-names-dialog");
    const menu = root.querySelector('tr[data-course="c1"] wt-row-actions')!;
    const link = menu.querySelector<HTMLAnchorElement>('a[data-test="customer-names-c1"]')!;
    expect(link?.getAttribute("href")).toBe("/courses/names/c1");
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    await userEvent.click(link);
    await expect.poll(() => names()?.course.name).toBe("Starters");
    expect(api.updateCourse).toHaveBeenCalledExactlyOnceWith("c2", { name: "Main courses" });
    expect(location.pathname).toBe("/courses/names/c1");
    history.back();
    await expect.poll(names).toBeNull();
    expect(location.pathname).toBe("/courses");
    await expect.poll(() => menu.shadowRoot!.activeElement?.tagName).toBe("BUTTON");
    history.forward();
    await expect.poll(() => names()?.course.name).toBe("Starters");
    answer();
    await settle(el);
    expect(location.pathname).toBe("/courses/names/c1");
  });

  it.each([
    ["/courses/names/missing", false, (): string => "This course is no longer available."],
    ["/courses/course/c1", true, (): string => t("courses.address_forbidden")],
  ] as const)("shows the list and a notice for %s", async (path, readOnly, message) => {
    history.replaceState(null, "", path);
    const { el } = await mount(readOnly);
    await expect.poll(() => location.pathname).toBe("/courses");
    const banner = () =>
      list(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        'wt-banner[variant="floating-dismissible"]',
      );
    await expect.poll(() => banner()?.message).toBe(message());
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect.poll(banner).toBeNull();
    expect(nameField(el)).toBeNull();
  });

  it("shows a failed reorder in place of the earlier saved-link notice", async () => {
    history.replaceState(null, "", "/courses/names/missing");
    const api = stubApi();
    vi.mocked(api.moveCourse).mockRejectedValueOnce({ code: "connection.failed" });
    const { el } = await mount(false, api);
    const root = list(el).shadowRoot!;
    const notice = () =>
      root.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        'wt-banner[variant="floating-dismissible"]',
      )?.message;
    await expect.poll(notice).toBe("This course is no longer available.");
    root
      .querySelector('[data-test="drag-c1"]')!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    await expect.poll(notice).toBe("This browser could not connect to Waitron.");
  });

  it.each(["reorder", "timing"] as const)(
    "dismisses an earlier saved-link notice when staff change the course %s",
    async (action) => {
      history.replaceState(null, "", "/courses/names/missing");
      const { el, api } = await mount();
      const root = list(el).shadowRoot!;
      const notice = () => root.querySelector('wt-banner[variant="floating-dismissible"]');
      await expect.poll(notice).not.toBeNull();
      if (action === "reorder") {
        root
          .querySelector('[data-test="drag-c1"]')!
          .dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
        await expect.poll(() => vi.mocked(api.moveCourse).mock.calls).toEqual([["c1", 1]]);
      } else {
        await page.getByRole("combobox", { name: /when ordered at a table.*mains/i }).click();
        await page.getByRole("option", { name: "Fire now, any time" }).click();
        await expect
          .poll(() => vi.mocked(api.updateCourse).mock.calls)
          .toEqual([["c2", { heldUntilFired: false, fireAnyTime: true }]]);
      }
      await expect.poll(notice).toBeNull();
    },
  );

  it.each(["ca-ES", "ca-ES-valencia"])(
    "closes Names in %s when edit permission goes away",
    async (locale) => {
      setLocale(locale);
      history.replaceState(null, "", "/courses/names/c1");
      const { el } = await mount();
      const names = () => list(el).shadowRoot!.querySelector("dashboard-course-names-dialog");
      await expect.poll(() => names()?.course.name).toBe("Starters");
      el.readOnly = true;
      await expect.poll(() => location.pathname).toBe("/courses");
      expect(names()).toBeNull();
      const notice = list(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        'wt-banner[variant="floating-dismissible"]',
      )?.message;
      expect(notice).toBe(t("courses.address_forbidden"));
      expect(notice).not.toBe(en["courses.address_forbidden"]);
    },
  );
});

describe("dashboard-courses-screen", () => {
  it.each([390, 1280])(
    "centres the title beside Add and leaves room above the rows (%i px)",
    async (width) => {
      const previous = [window.innerWidth, window.innerHeight] as const;
      try {
        await page.viewport(width, 900);
        const { el } = await mount();
        const title = q(el, "h1")!.getBoundingClientRect();
        const add = headerAdd(el)!.getBoundingClientRect();
        expect(Math.abs(title.top + title.height / 2 - add.top - add.height / 2)).toBeLessThan(2);
        expect(list(el).getBoundingClientRect().top).toBeGreaterThanOrEqual(add.bottom);
        const heading = q(el, ".heading")!.getBoundingClientRect();
        expect(
          list(el).parentElement!.getBoundingClientRect().top - heading.bottom,
        ).toBeGreaterThanOrEqual(12);
      } finally {
        await page.viewport(...previous);
      }
    },
  );

  it.each(["en-GB", "es-ES"])(
    "shows localized labels and the shared list in %s",
    async (locale) => {
      setLocale(locale);
      const strings = locale === "es-ES" ? es : en;
      const { el, api } = await mount();
      await vi.waitFor(() =>
        expect(list(el).shadowRoot!.querySelectorAll("tbody tr[data-course]")).toHaveLength(2),
      );
      expect(q(el, "h1")!.textContent!.trim()).toBe(strings["kitchen.courses_title"]);
      expect(headerAdd(el)!.textContent!.trim()).toBe(strings["kitchen.add_course"]);
      expect(q(el, ".heading p")).toBeNull();
      expect(
        list(el).shadowRoot!.querySelector("wt-help-tooltip")!.getAttribute("guide-href"),
      ).toContain("products#course");
      expect(el.shadowRoot!.querySelectorAll("dashboard-course-list")).toHaveLength(1);
      expect(list(el).api).toBe(api);
      expect(list(el).readOnly).toBe(false);
      expect(list(el).showAddButton).toBe(false);
      expect(list(el).shadowRoot!.querySelector("[data-test=add-course]")).toBeNull();
      expect(api.listCourses).toHaveBeenCalledTimes(1);
    },
  );

  it.each([390, 1280])("draws a single border around the course rows at %i px", async (width) => {
    const previous = [window.innerWidth, window.innerHeight] as const;
    try {
      await page.viewport(width, 900);
      const { el } = await mount();
      const rows = list(el).shadowRoot!.querySelector("tbody")!;
      const card = width === 390 ? rows : list(el).parentElement!;
      const style = getComputedStyle(card);
      expect(style.borderTopWidth).toBe("1px");
      expect(style.borderBottomStyle).toBe("solid");
      expect(parseFloat(style.borderTopLeftRadius)).toBeGreaterThan(0);
      const lastRow = rows.querySelector("tr:last-child")!;
      if (width === 390) {
        expect(getComputedStyle(lastRow.querySelector("td")!).borderBottomWidth).toBe("0px");
      } else {
        const cardInnerBottom =
          card.getBoundingClientRect().bottom - parseFloat(style.borderBottomWidth);
        expect(lastRow.getBoundingClientRect().bottom).toBeGreaterThan(cardInnerBottom);
      }
    } finally {
      await page.viewport(...previous);
    }
  });

  it("Add course in the header opens the new course row with its name field focused", async () => {
    const { el } = await mount();
    const add = q(el, ".heading [data-test=add-course]")!;
    expect(add.textContent!.trim()).toBe(t("kitchen.add_course"));
    add.click();
    const courseList = list(el);
    await vi.waitFor(() =>
      expect(courseList.shadowRoot!.querySelector('tfoot tr[data-course="new"]')).not.toBeNull(),
    );
    const field = courseList.shadowRoot!.querySelector<WtInput>('wt-input[name="course-name"]')!;
    await vi.waitFor(() => expect(courseList.shadowRoot!.activeElement).toBe(field));
  });

  it("read-only: names and timing, with no edit controls", async () => {
    const { el } = await mount(true);
    expect(q(el, "[data-test=add-course]")).toBeNull();
    expect(q(el, ".heading p")).toBeNull();
    const courseList = list(el);
    expect(courseList.readOnly).toBe(true);
    expect(
      [...courseList.shadowRoot!.querySelectorAll("li[data-course]")].map((row) =>
        row.textContent!.trim().replace(/\s+/g, " "),
      ),
    ).toEqual([
      "Starters · Fire now · 0 products",
      "Mains · Hold · warn if not sent 10 min after earlier courses are served · 3 products",
    ]);
    expect(courseList.shadowRoot!.querySelectorAll("wt-combobox")).toHaveLength(0);
    expect(courseList.shadowRoot!.querySelector("[data-test=add-course]")).toBeNull();
    expect(courseList.shadowRoot!.querySelector("[data-test=name-c1]")).toBeNull();
  });

  it.each(["ca-ES", "ca-ES-valencia"])("shows the saved warning in %s", async (locale) => {
    setLocale(locale);
    const { el } = await mount();
    const choice = list(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      'tr[data-course="c2"] wt-combobox',
    )!;
    await choice.updateComplete;
    expect(choice.shadowRoot!.querySelector('[part="value"]')!.textContent!.trim()).toBe(
      catalanCataloguePages["courses.warn_after"].replace("{n}", "10"),
    );
  });

  it.each([
    ["en-GB", en],
    ["es-ES", es],
    ["ca-ES", catalanCataloguePages],
    ["ca-ES-valencia", catalanCataloguePages],
  ] as const)(
    "uses the singular for a read-only course with one product in %s",
    async (locale, words) => {
      setLocale(locale);
      const { el } = await mount(true, stubApi([{ ...COURSES[0]!, productCount: 1 }]));
      expect(
        list(el)
          .shadowRoot!.querySelector('li[data-course="c1"]')!
          .textContent!.trim()
          .replace(/\s+/g, " "),
      ).toBe(
        `Starters · ${words["courses.fire_now"]} · ${words["courses.product_count_one"].replace("{count}", "1")}`,
      );
    },
  );

  it.each(["en", "es", "ca-ES", "ca-ES-valencia"] as const)(
    "keeps the long desktop choice on one line and aligns the new course fields in %s",
    async (language) => {
      const previous = [window.innerWidth, window.innerHeight] as const;
      try {
        await page.viewport(1440, 900);
        setLocale(language);
        const { el } = await mount();
        el.style.setProperty("--wt-font-family", "Verdana, sans-serif");
        const table = list(el).shadowRoot!;
        const choice = table.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
          'tr[data-course="c2"] wt-combobox',
        )!;
        await choice.updateComplete;
        const text = choice.shadowRoot!.querySelector('[part="value"]')!;
        expect(text.getBoundingClientRect().height).toBeLessThan(24);
        await openNew(el, "Digestives");
        const input = nameField(el)!;
        const timing = table.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
          'tr[data-course="new"] wt-combobox',
        )!;
        await timing.updateComplete;
        const nameBox = input.shadowRoot!.querySelector('[part="field"]')!.getBoundingClientRect();
        const timingBox = timing
          .shadowRoot!.querySelector('[part="field"]')!
          .getBoundingClientRect();
        expect(Math.abs(nameBox.bottom - timingBox.bottom)).toBeLessThan(2);
        expect(timingBox.left - nameBox.right).toBeGreaterThanOrEqual(24);
      } finally {
        await page.viewport(...previous);
      }
    },
  );

  it("uses matching desktop name and choice text with a softer drag grip", async () => {
    const previous = [window.innerWidth, window.innerHeight] as const;
    try {
      await page.viewport(1440, 900);
      const { el } = await mount();
      const row = list(el).shadowRoot!.querySelector('tr[data-course="c1"]')!;
      const choice = row.querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox")!;
      await choice.updateComplete;
      const value = choice.shadowRoot!.querySelector('[part="value"]')!;
      const name = row.querySelector(".open-name")!;
      const grip = getComputedStyle(row.querySelector('wt-icon[name="grip"]')!);
      expect.soft(getComputedStyle(name).fontSize).toBe(getComputedStyle(value).fontSize);
      expect(grip.getPropertyValue("--wt-action-native-icon-color")).toBe(
        grip.getPropertyValue("--wt-color-field-line"),
      );
    } finally {
      await page.viewport(...previous);
    }
  });

  it.each(["en", "ca-ES", "ca-ES-valencia"])(
    "keeps the full picker heading on one line at 390 px in %s",
    async (locale) => {
      const previous = [window.innerWidth, window.innerHeight] as const;
      try {
        await page.viewport(390, 900);
        setLocale(locale);
        const { el } = await mount();
        el.style.setProperty("--wt-font-family", "Verdana, 'DejaVu Sans', sans-serif");
        const choice = list(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
          'tr[data-course="c2"] wt-combobox',
        )!;
        await choice.updateComplete;
        await userEvent.click(choice.shadowRoot!.querySelector('button[role="combobox"]')!);
        const heading = choice.shadowRoot!.querySelector('[part="group-label"]')!;
        expect(heading.textContent!.trim()).toBe(t("courses.hold_group"));
        const lines = textLines(heading);
        expect(lines).toHaveLength(1);
        expect(lines[0]!.right).toBeLessThanOrEqual(heading.getBoundingClientRect().right);
      } finally {
        await page.viewport(...previous);
      }
    },
  );

  it.each([
    [390, "1px"],
    [1280, "0px"],
  ] as const)(
    "draws one outline round the loading shapes, the list's or the shapes' own (%i px)",
    async (width, shapesBorder) => {
      const previous = [window.innerWidth, window.innerHeight] as const;
      try {
        await page.viewport(width, 900);
        const api = stubApi();
        vi.mocked(api.listCourses).mockReturnValue(new Promise(() => {}));
        const { el } = await mountWidget<CoursesScreen>("dashboard-courses-screen", { api });
        const shapes = () => list(el).shadowRoot!.querySelector(".read-list-shapes");
        await expect.poll(shapes).not.toBeNull();
        const card = getComputedStyle(q(el, ".card")!).borderTopWidth;
        expect(card).toBe(width === 390 ? "0px" : "1px");
        expect(getComputedStyle(shapes()!).borderTopWidth).toBe(shapesBorder);
        expect(getComputedStyle(shapes()!).paddingInlineStart).not.toBe("0px");
      } finally {
        await page.viewport(...previous);
      }
    },
  );

  it.each([
    ["first read", true],
    ["no courses", true],
    ["read only", false],
  ] as const)(
    "puts a failed panel at 1280 px (%s): in the page outside the list's frame, or floating inside it",
    async (which, inPage) => {
      const previous = [window.innerWidth, window.innerHeight] as const;
      try {
        await page.viewport(1280, 900);
        const api = Object.assign(stubApi(which === "no courses" ? [] : COURSES), {
          liveData: new LiveData(),
        });
        if (which === "first read")
          vi.mocked(api.listCourses).mockRejectedValue({ code: "server.internal" });
        const { el } = await mountWidget<CoursesScreen>("dashboard-courses-screen", {
          api,
          readOnly: which === "read only",
        });
        if (which === "no courses") {
          await expect
            .poll(() => list(el).shadowRoot!.querySelector(".empty-read-message"))
            .not.toBeNull();
          await openNew(el, "Tapas");
        } else if (which === "read only") {
          await vi.waitFor(() => expect(list(el).shadowRoot!.textContent).toContain("Starters"));
        }
        if (which !== "first read") {
          vi.mocked(api.listCourses).mockRejectedValueOnce({ code: "server.internal" });
          api.liveData.refresh();
        }
        const panel = () => list(el).shadowRoot!.querySelector("[data-first-read-failed]");
        await expect.poll(panel).not.toBeNull();
        expect(panel()!.classList.contains("inline")).toBe(inPage);
        const card = q(el, ".card")!;
        expect(getComputedStyle(card).borderTopWidth).toBe(inPage ? "0px" : "1px");
        if (!inPage) {
          await panel()!.querySelector<HTMLElementTagNameMap["wt-button"]>("wt-button")!
            .updateComplete;
          await new Promise(requestAnimationFrame);
          const frame = card.getBoundingClientRect();
          const box = panel()!.getBoundingClientRect();
          expect(box.top).toBeGreaterThanOrEqual(frame.top);
          expect(box.left).toBeGreaterThanOrEqual(frame.left);
          expect(box.right).toBeLessThanOrEqual(frame.right);
          expect(box.bottom).toBeLessThanOrEqual(frame.bottom + 0.5);
        }
      } finally {
        await page.viewport(...previous);
      }
    },
  );

  it.each(["first read", "refresh"] as const)(
    "moves keyboard focus from Try again to the heading once a failed %s loads",
    async (which) => {
      const api = Object.assign(stubApi(), { liveData: new LiveData() });
      let answer!: (rows: Course[]) => void;
      const answered = new Promise<Course[]>((resolve) => (answer = resolve));
      if (which === "first read")
        vi.mocked(api.listCourses)
          .mockRejectedValueOnce({ code: "server.internal" })
          .mockReturnValueOnce(answered);
      const { el } =
        which === "first read"
          ? await mountWidget<CoursesScreen>("dashboard-courses-screen", { api })
          : await mount(false, api);
      if (which === "refresh") {
        vi.mocked(api.listCourses)
          .mockRejectedValueOnce({ code: "server.internal" })
          .mockReturnValueOnce(answered);
        api.liveData.refresh();
      }
      const root = list(el).shadowRoot!;
      const retry = () => root.querySelector<HTMLElement>("[data-first-read-retry]");
      await expect.poll(retry).not.toBeNull();
      const reads = vi.mocked(api.listCourses).mock.calls.length;
      retry()!.focus();
      await userEvent.keyboard("{Enter}");
      await expect.poll(() => vi.mocked(api.listCourses).mock.calls.length).toBe(reads + 1);
      answer(COURSES.map((course) => ({ ...course })));
      await expect.poll(() => root.querySelector("[data-first-read-failed]")).toBeNull();
      await expect.poll(() => el.shadowRoot!.activeElement).toBe(q(el, "h1"));
    },
  );

  it("returns focus to the header's Add course after Enter creates a course", async () => {
    const { el, api } = await mount();
    await openNew(el, "Desserts");
    await userEvent.keyboard("{Enter}");
    await settle(el);
    expect(api.createCourse).toHaveBeenCalledWith({ name: "Desserts", displayOrder: 2 });
    expect(nameField(el)).toBeNull();
    expect(el.shadowRoot!.activeElement).toBe(headerAdd(el));
  });

  it("returns focus to the header's Add course after Escape drops the new row", async () => {
    const { el, api } = await mount();
    await openNew(el, "Half typed");
    await userEvent.keyboard("{Escape}");
    await settle(el);
    expect(nameField(el)).toBeNull();
    expect(api.createCourse).not.toHaveBeenCalled();
    expect(el.shadowRoot!.activeElement).toBe(headerAdd(el));
  });

  it("returns focus to the header's Add course after deleting the last course", async () => {
    const { el, api } = await mount(false, stubApi([COURSES[0]!]));
    const courseList = list(el);
    courseList.shadowRoot!.querySelector<HTMLElement>('[data-test="remove-c1"]')!.click();
    await settle(el);
    const confirm = () =>
      courseList
        .shadowRoot!.querySelector("wt-delete-dialog")
        ?.shadowRoot?.querySelector<HTMLElement>('wt-button[data-test="delete-confirm"]')
        ?.shadowRoot?.querySelector<HTMLButtonElement>("button") ?? null;
    await vi.waitFor(() => expect(confirm()?.disabled).toBe(false));
    confirm()!.click();
    await vi.waitFor(() => expect(api.deleteCourse).toHaveBeenCalledWith("c1"));
    await courseList.settled();
    await settle(el);
    await vi.waitFor(() =>
      expect(courseList.shadowRoot!.querySelector(".empty-read-message")).not.toBeNull(),
    );
    expect(el.shadowRoot!.activeElement).toBe(headerAdd(el));
  });
});
