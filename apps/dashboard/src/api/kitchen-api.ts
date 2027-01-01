import type { DashboardRequest } from "@waitron/dashboard-kit";
import type { DeleteImpact } from "@waitron/shared";
import { EmailThemeApi } from "./email-theme-api.js";

export interface Station {
  id: string;
  name: string;
  isDefault: boolean;
  active: boolean;
  showsRestOfOrder: boolean;
  warmAfterMinutes: number;
  overdueAfterMinutes: number;
  forgottenAfterMinutes: number;
}

export interface Course {
  id: string;
  name: string;
  customerNames?: Record<string, string>;
  displayOrder: number;
  active: boolean;
  inUse?: boolean;
  heldUntilFired: boolean;
  fireAnyTime: boolean;
  warnMinutes: number | null;
  productCount: number;
}

export type CourseTimingPatch = Partial<
  Pick<Course, "heldUntilFired" | "fireAnyTime" | "warnMinutes">
>;

export class KitchenApi extends EmailThemeApi {
  readonly #request: DashboardRequest;
  constructor(request: DashboardRequest) {
    super(request);
    this.#request = request;
  }

  listStations(): Promise<Station[]> {
    return this.#request<Station[]>("/management-api/stations", "GET");
  }
  // ── Kitchen courses + fire control ─────────────────────────────────────────────────────────────

  listCourses(): Promise<Course[]> {
    return this.#request<Course[]>("/management-api/courses", "GET");
  }
  getCourseDeleteImpact(id: string): Promise<DeleteImpact> {
    return this.#request<DeleteImpact>(
      `/management-api/courses/${encodeURIComponent(id)}/delete-impact`,
      "GET",
    );
  }
  deleteCourse(id: string): Promise<DeleteImpact> {
    return this.#request<DeleteImpact>(
      `/management-api/courses/${encodeURIComponent(id)}`,
      "DELETE",
    );
  }
  createCourse(
    input: { name: string; displayOrder?: number } & CourseTimingPatch,
  ): Promise<{ id: string }> {
    return this.#request<{ id: string }>("/management-api/courses", "POST", input);
  }
  updateCourse(
    id: string,
    patch: Partial<Pick<Course, "name" | "displayOrder" | "customerNames">> & CourseTimingPatch,
  ): Promise<void> {
    return this.#request<void>(`/management-api/courses/${id}`, "PATCH", patch);
  }
  moveCourse(id: string, to: number): Promise<Course[]> {
    return this.#request<Course[]>(`/management-api/courses/${id}/position`, "PUT", { to });
  }
}
