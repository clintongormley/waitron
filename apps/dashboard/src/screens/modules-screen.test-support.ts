import { vi } from "vitest";
import { LiveData } from "@waitron/dashboard-kit";
import type { DashboardApi } from "../api/client.js";
export function modulesClient(overrides: Partial<DashboardApi> = {}): DashboardApi {
  return {
    liveData: new LiveData(),
    listModules: vi.fn().mockResolvedValue([
      { id: "workforce-es", category: "module", enabled: false },
      { id: "payments", category: "module", enabled: true },
      { id: "bookings", category: "module", enabled: false },
      { id: "sumup", category: "card-provider", enabled: true },
      { id: "stripe", category: "card-provider", enabled: true },
    ]),
    listPaymentProviders: vi.fn().mockResolvedValue([
      { providerId: "sumup", state: "connected" },
      { providerId: "stripe", state: "not_connected" },
    ]),
    listReaders: vi.fn().mockResolvedValue([]),
    ...overrides,
  } as unknown as DashboardApi;
}
