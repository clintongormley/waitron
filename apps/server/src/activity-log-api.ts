import { withTransaction, type Database } from "@waitron/db";
import { authorizeManager } from "@waitron/identity";
import { requireEnum, requireManagementSession, type Logger } from "@waitron/server-kit";
import { AppError, isUuid, SUPPORTED_LOCALE_CODES } from "@waitron/shared";
import type { Hono } from "hono";
import { listActivity } from "./activity-log-list.js";
import { validateFindBillRange } from "./find-bill-dates.js";
import { run } from "./management-api-errors.js";

function query(params: URLSearchParams) {
  const allowed = ["page", "locale", "search", "who", "group", "period", "from", "to"];
  for (const key of params.keys()) {
    if (!allowed.includes(key) || params.getAll(key).length !== 1)
      throw new AppError("management.request_invalid", { field: key });
  }
  const rawPage = params.get("page") ?? "0";
  const page = Number(rawPage);
  if (!/^\d+$/.test(rawPage) || !Number.isSafeInteger(page * 50))
    throw new AppError("management.request_invalid", { field: "page" });
  const who = params.get("who");
  if (who !== null && !isUuid(who) && who !== "guest" && who !== "box")
    throw new AppError("management.request_invalid", { field: "who" });
  const from = params.get("from");
  const to = params.get("to");
  const period = params.get("period");
  if (period !== null && (period !== "today" || from !== null || to !== null))
    throw new AppError("management.request_invalid", { field: "period" });
  if (from !== null || to !== null) validateFindBillRange(from ?? "", to ?? "");
  return {
    dates:
      from !== null && to !== null ? { from, to } : period === "today" ? ("today" as const) : null,
    page,
    who,
    search: params.get("search") ?? "",
    locale: requireEnum(params.get("locale") ?? "en-GB", "locale", SUPPORTED_LOCALE_CODES),
    group: params.has("group")
      ? requireEnum(params.get("group"), "group", [
          "orders",
          "products",
          "staff",
          "logins",
          "settings",
          "downloads",
          "service",
          "box",
        ])
      : null,
  };
}

export function mountActivityLogApi(app: Hono, deps: { db: Database }, log: Logger): void {
  app.get("/management-api/activity-log", (c) =>
    run(c, log, async () => {
      const managementSessionId = requireManagementSession(c);
      const result = await withTransaction(deps.db, async (tx) => {
        const { authority } = await authorizeManager(tx, {
          managementSessionId,
          permission: "person.admin",
          touch: false,
        });
        return listActivity(tx, authority, query(new URL(c.req.url).searchParams));
      });
      return c.json(result);
    }),
  );
}
