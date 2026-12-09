import { onTestFinished, vi } from "vitest";

/** Makes this page report its load as `type` for the rest of the test, as a reload reports "reload". */
export function loadedAs(type: NavigationTimingType): void {
  const real = Performance.prototype.getEntriesByType;
  const spy = vi
    .spyOn(performance, "getEntriesByType")
    .mockImplementation((kind) =>
      kind === "navigation"
        ? [{ type } as PerformanceNavigationTiming]
        : real.call(performance, kind),
    );
  onTestFinished(() => spy.mockRestore());
}
