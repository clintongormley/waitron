import { AttendanceApi } from "./attendance-api.js";
import type { ReadOptions, TillRequest } from "./till-request.js";

export type WaiterFloatSummary = {
  floatId: string;
  canAdd: boolean;
  taken: string;
  guestCash: string;
  expected: string;
  paymentCount: number;
  additions: { amount: string; at: string }[];
};
type Count = { counted: string; expected: string; difference: string; recounted: boolean };
export type SavedWaiterFloatCount = {
  count: Count;
  summary: WaiterFloatSummary;
  printerId: string;
  timeZone: string;
};
type Target = { printerId: string; floatId: string };
export type WaiterFloatWithdrawal = Omit<Target, "floatId"> & {
  floatId: string | null;
  submissionId: string;
  amount: string;
};

export class WaiterFloatApi extends AttendanceApi {
  readonly #request: TillRequest;
  constructor(request: TillRequest) {
    super(request);
    this.#request = request;
  }
  readWaiterFloat({ signal }: ReadOptions = {}): Promise<{ float: WaiterFloatSummary | null }> {
    return this.#request("/api/waiter-float", "GET", undefined, signal);
  }
  withdrawWaiterFloat(body: WaiterFloatWithdrawal): Promise<Target> {
    return this.#request("/api/waiter-float/take", "POST", body);
  }
  startWaiterFloatCount(
    body: Target & { submissionId: string },
  ): Promise<SavedWaiterFloatCount | { count: null; printerId: string }> {
    return this.#request("/api/waiter-float/start", "POST", body);
  }
  saveWaiterFloatCount(
    body: Target,
    kind: "count" | "recount",
    counted: string,
  ): Promise<SavedWaiterFloatCount> {
    return this.#request(`/api/waiter-float/${kind}`, "POST", { ...body, counted });
  }
  finishWaiterFloat(body: Target): Promise<Count & { printerId: string }> {
    return this.#request("/api/waiter-float/finish", "POST", body);
  }
}
