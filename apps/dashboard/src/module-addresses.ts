import { DASHBOARD_MODULES } from "@waitron/dashboard-modules";
import { navigationGuardFor } from "@waitron/ui";

export function rewriteModulePath(): string | undefined {
  const guard = navigationGuardFor(window);
  if (!guard) return;
  const url = new URL(guard.href);
  for (const module of DASHBOARD_MODULES) {
    const path = module.rewritePath?.(url.pathname);
    if (!path || path === url.pathname) continue;
    url.pathname = path;
    if (guard.rewrite(url) === "proceeded") return decodeURIComponent(url.pathname.split("/")[1]!);
    return;
  }
}

export function calendarPainterFor(enabled: readonly string[], permissions: readonly string[]) {
  return DASHBOARD_MODULES.filter((module) => enabled.includes(module.module))
    .map((module) => module.calendarPainter)
    .find((painter) => painter && permissions.includes(painter.readPermission));
}
