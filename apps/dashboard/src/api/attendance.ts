import type {
  DashboardRequest,
  LiveData,
  RequestOptions,
  ResourceQuery,
} from "@waitron/dashboard-kit";
import { ATTENDANCE_QUERY_DEPENDENCIES } from "@waitron/dashboard-modules";
import type {
  AttendanceCommand,
  AttendanceCommandResult,
  AttendanceDayView,
  AttendanceLookups,
  AttendanceDayApprovalTarget,
  AttendanceManagerQueue,
} from "@waitron/dashboard-modules";

const BASE = "/management-api/attendance";

export class AttendanceApi {
  readonly background: AttendanceApi;
  constructor(
    private readonly request: DashboardRequest,
    readonly liveData?: LiveData,
    private readonly passive = false,
  ) {
    this.background = passive ? this : new AttendanceApi(request, liveData, true);
  }

  #get<T>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>(
      path,
      "GET",
      undefined,
      this.passive ? { ...options, passive: true } : options,
    );
  }
  lookups(): Promise<AttendanceLookups> {
    return this.#get(`${BASE}/lookups`);
  }
  queue(): Promise<AttendanceManagerQueue> {
    return this.#get(`${BASE}/queue`);
  }
  day(personId: string, date: string): Promise<AttendanceDayView> {
    return this.#get(`${BASE}/day?${new URLSearchParams({ personId, date })}`);
  }
  async command(
    commandId: string,
    options?: RequestOptions,
  ): Promise<AttendanceCommandResult | null> {
    const result = await this.#get<AttendanceCommandResult | null>(
      `${BASE}/commands/${encodeURIComponent(commandId)}`,
      options,
    );
    this.rereadWatches();
    return result;
  }
  async send(
    command: AttendanceCommand,
    options?: RequestOptions,
  ): Promise<AttendanceCommandResult> {
    const result = await this.request<AttendanceCommandResult>(
      `${BASE}/commands`,
      "POST",
      command,
      options,
    );
    this.rereadWatches();
    return result;
  }
  async approveDays(days: AttendanceDayApprovalTarget[], options?: RequestOptions): Promise<void> {
    await this.request<void>(`${BASE}/approve-days`, "POST", { days }, options);
    this.rereadWatches();
  }
  rereadWatches(): void {
    this.liveData?.invalidate(ATTENDANCE_QUERY_DEPENDENCIES.queue.map((type) => ({ type })));
  }

  #query<T>(
    name: keyof typeof ATTENDANCE_QUERY_DEPENDENCIES,
    args: string[],
    read: () => Promise<T>,
  ): ResourceQuery<T> {
    return {
      key: JSON.stringify(["attendance", name, args]),
      dependencies: ATTENDANCE_QUERY_DEPENDENCIES[name].map((type) => ({ type })),
      read,
    };
  }
  lookupsQuery(): ResourceQuery<AttendanceLookups> {
    return this.#query("lookups", [], () => this.background.lookups());
  }
  queueQuery(): ResourceQuery<AttendanceManagerQueue> {
    return this.#query("queue", [], () => this.background.queue());
  }
  dayQuery(personId: string, date: string): ResourceQuery<AttendanceDayView> {
    return this.#query("day", [personId, date], () => this.background.day(personId, date));
  }
}
