import { DialogEntryHistory, encodePathSegment, type UrlStateController } from "@waitron/ui";
import { t } from "../i18n/t.js";
import { structureEditLink } from "../widgets/menu-structure-edit-link.js";

export type CourseTarget = { window: "course" | "names"; id: string };
export type CourseAddressError = "courses.address_missing" | "courses.address_forbidden";

export function courseAddress(window: CourseTarget["window"], id: string): string {
  return `/courses/${window}/${encodePathSegment(id)}`;
}

export class CoursesAddress {
  readonly #names: DialogEntryHistory;

  constructor(
    private readonly url: UrlStateController,
    private readonly changed?: () => void,
  ) {
    this.#names = new DialogEntryHistory(url, "names");
  }

  get onList(): boolean {
    return this.url.read("dashboard") === "courses";
  }

  get target(): CourseTarget | null {
    if (!this.onList) return null;
    const names = this.url.read("names");
    if (names !== null) return { window: "names", id: names };
    const course = this.url.read("course");
    return course === null ? null : { window: "course", id: course };
  }

  async rename(id: string): Promise<void> {
    await this.url.write({ course: id, names: null }, true);
    this.changed?.();
  }

  async openNames(id: string): Promise<void> {
    const current = this.target;
    if (current?.window === "course") await this.clear(current);
    if (!this.onList || this.target !== null) return;
    await this.#names.push(id);
    this.changed?.();
  }

  async closeNames(id: string): Promise<void> {
    if (!this.onList) return;
    await this.#names.close(id, ["course"]);
    this.changed?.();
  }

  async clear(expected: CourseTarget): Promise<void> {
    const target = this.target;
    if (target?.window !== expected.window || target.id !== expected.id) return;
    await this.url.write({ course: null, names: null }, true);
    this.changed?.();
  }
}

export function courseMenuLink(window: CourseTarget["window"], id: string, open: () => void) {
  return structureEditLink({
    href: courseAddress(window, id),
    draggable: false,
    disabled: false,
    test: `${window === "course" ? "rename" : "customer-names"}-${id}`,
    content: t(window === "course" ? "kitchen.rename_course" : "sections.customer_names"),
    icon: window === "course" ? "menu-rename" : "menu-translations",
    open,
  });
}
