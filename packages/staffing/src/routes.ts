import type { ContentfulStatusCode } from "hono/utils/http-status";
import { withTransaction, type Transaction } from "@waitron/db";
import { authorizeManager, type Permission } from "@waitron/identity";
import type { ModuleRouteContext, ModuleRoutes } from "@waitron/module";
import {
  createErrorBoundary,
  readRawJsonBody,
  requireBodyUuid,
  requireManagementSession,
  requireString,
} from "@waitron/server-kit";
import type { Logger } from "@waitron/server-kit";
import { AppError, normaliseUuid } from "@waitron/shared";
import { readStaffingYear } from "./year.js";
import { parseCalendarMonth, parseCalendarYear } from "@waitron/venue-service";
import {
  addRotaShift,
  copyPreviousWeek,
  changeRotaWeek,
  isRotaWeek,
  readRotaWeek,
  removeRotaShift,
  updateRotaShift,
} from "./rota.js";
import type { RotaShiftInput, RotaShiftPatch } from "./staffing-types.js";
import { readStaffingMonth } from "./month.js";
import { parseArea, parseBlocks, record, uuid } from "./paint-rules.js";
import {
  listStaffingAreas,
  readSeasonStaffing,
  readSeasonStaffingContext,
  readSpecialDayStaffing,
  saveSeasonStaffing,
  saveSpecialDayStaffing,
  type SeasonStaffingEdit,
  type SpecialDayStaffingEdit,
} from "./paint.js";
import {
  createStaffRole,
  deleteStaffRole,
  listStaffRoles,
  listStaffRolesWithHolderNames,
  profilesLeftEmptyBy,
  setStaffRoleHolders,
  updateStaffRole,
  type StaffRoleInput,
} from "./staff-roles.js";
import "./errors.js";

const VIEW_VENUE: Permission = "venue.view";
const ROOT = "/management-api/staffing";
const BASE = `${ROOT}/staff-roles`;
const STATUS: Record<string, ContentfulStatusCode> = {
  "management_session.required": 401,
  "management_session.expired": 401,
  "person.suspended": 403,
  "authorization.not_permitted": 403,
  "management.request_invalid": 400,
  "shared.invalid_id": 400,
  "staffing.invalid": 400,
  "staff_role.not_found": 404,
  "staff_role.name_taken": 409,
  "staff_role.places_required": 400,
  "staff_role.areas_in_use": 409,
  "person.not_found": 404,
  "season.not_found": 404,
  "shift.not_found": 404,
  "shift.invalid": 400,
  "shift.changed": 409,
  "roster.week_not_empty": 409,
  "roster.not_draft": 409,
  "roster.not_found": 404,
  "roster.draft_exists": 409,
  "special_day.not_found": 404,
};
const run = createErrorBoundary(STATUS, "staffing.failed");
const runPaintSave = createErrorBoundary(
  { ...STATUS, "staff_role.not_found": 400, "staffing_area.not_found": 400 },
  "staffing.failed",
);

function onlyKeys(
  body: unknown,
  allowed: readonly string[],
): asserts body is Record<string, unknown> {
  if (body === null || typeof body !== "object" || Array.isArray(body))
    throw new AppError("management.request_invalid", { field: "body" });
  const extra = Object.keys(body).find((key) => !allowed.includes(key));
  if (extra !== undefined) throw new AppError("management.request_invalid", { field: extra });
}

/** The colour is checked against the palette by the domain, which refuses it as `staffing.invalid`. */
function staffRoleInput(body: unknown): StaffRoleInput {
  onlyKeys(body, ["name", "colour", "worksIn"]);
  const { worksIn } = body;
  if (worksIn !== undefined && worksIn !== null && !Array.isArray(worksIn))
    throw new AppError("staffing.invalid", { field: "worksIn" });
  return {
    name: requireString(body.name, "name"),
    colour: requireString(body.colour, "colour") as StaffRoleInput["colour"],
    worksIn: Array.isArray(worksIn)
      ? worksIn.map((area: unknown, index) => parseArea(area, `worksIn.${index}`))
      : worksIn,
  };
}

function uuidList(body: unknown, field: string): string[] {
  onlyKeys(body, [field]);
  const value = body[field];
  if (!Array.isArray(value)) throw new AppError("management.request_invalid", { field });
  return value.map((item) => normaliseUuid(requireBodyUuid(item, field), field));
}

const invalid = (field: string) => new AppError("staffing.invalid", { field });

/** The body's `edits` list, each edit checked to hold only `keys`. */
function editList(
  body: unknown,
  keys: ReadonlySet<string>,
): { edit: Record<string, unknown>; field: string }[] {
  onlyKeys(body, ["edits"]);
  const { edits } = body;
  if (!Array.isArray(edits)) throw invalid("edits");
  return edits.map((edit: unknown, index) => {
    const field = `edits.${index}`;
    return { edit: record(edit, field, keys), field };
  });
}

const SEASON_EDIT_KEYS = new Set(["area", "weekday", "blocks"]);
const SPECIAL_DAY_EDIT_KEYS = new Set(["area", "dateId", "blocks"]);

function seasonEdits(
  body: unknown,
  context: Awaited<ReturnType<typeof readSeasonStaffingContext>>,
): SeasonStaffingEdit[] {
  return editList(body, SEASON_EDIT_KEYS).map(({ edit, field }) => {
    const area = parseArea(edit.area, `${field}.area`);
    const { weekday } = edit;
    if (typeof weekday !== "number" || !Number.isInteger(weekday) || weekday < 0 || weekday > 6)
      throw invalid(`${field}.weekday`);
    const starts = context.weekdayCutovers[weekday]!;
    const blocks = parseBlocks(edit.blocks, `${field}.blocks`, starts[0] ?? context.cutover);
    for (const start of starts.slice(1)) parseBlocks(edit.blocks, `${field}.blocks`, start);
    return { area, weekday, blocks };
  });
}

/** `blocks: null` is a value (the date follows the season); a missing `blocks` is refused by
 *  `parseBlocks` as `undefined`. */
function specialDayEdits(body: unknown): SpecialDayStaffingEdit[] {
  return editList(body, SPECIAL_DAY_EDIT_KEYS).map(({ edit, field }) => {
    const area = parseArea(edit.area, `${field}.area`);
    const dateId = uuid(edit.dateId, `${field}.dateId`);
    const blocks = edit.blocks === null ? null : parseBlocks(edit.blocks, `${field}.blocks`);
    return { area, dateId, blocks };
  });
}

export const STAFFING_ROUTES: ModuleRoutes = {
  mount(app, ctx: ModuleRouteContext, log: Logger): void {
    const gatedBy = <T>(
      permission: string,
      sessionId: string,
      fn: (tx: Transaction, actor: { personId: string }) => Promise<T>,
    ): Promise<T> =>
      withTransaction(ctx.db, async (tx) => {
        const { authorizedBy } = await authorizeManager(tx, {
          managementSessionId: sessionId,
          permission,
        });
        return fn(tx, { personId: authorizedBy });
      });
    const gated = <T>(
      sessionId: string,
      fn: (tx: Transaction, actor: { personId: string }) => Promise<T>,
    ): Promise<T> => gatedBy("schedule.manage", sessionId, fn);
    const staffRoleIdParam = (raw: string) => normaliseUuid(raw, "StaffRoleId");

    const rotaBody = (body: unknown, patch: boolean) => {
      const fields = patch
        ? ["revision", "personId", "startsAt", "endsAt", "area", "staffRoleId"]
        : ["week", "businessDay", "personId", "startsAt", "endsAt", "area", "staffRoleId"];
      if (body === null || typeof body !== "object" || Array.isArray(body))
        throw new AppError("management.request_invalid", { field: "body" });
      const minutes = ["setupMinutes", "cleanupMinutes"];
      const notes = ["setupNote", "cleanupNote"];
      onlyKeys(body, [...fields, ...minutes, ...notes]);
      const input = body as Record<string, unknown>;
      const result: Record<string, unknown> = {};
      for (const field of minutes) {
        if (!(field in input)) continue;
        if (typeof input[field] !== "number")
          throw new AppError("management.request_invalid", { field });
        result[field] = input[field];
      }
      for (const field of notes) {
        if (field in input) result[field] = requireString(input[field], field);
      }
      for (const field of fields) {
        if (patch && field !== "revision" && !(field in input)) continue;
        result[field] =
          field === "area"
            ? parseArea(input[field], field)
            : field === "personId" || field === "staffRoleId"
              ? uuid(input[field], field)
              : requireString(input[field], field);
      }
      return result;
    };
    app.get(`${ROOT}/rota`, (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const week = c.req.query("week");
        if (!isRotaWeek(week)) throw new AppError("management.request_invalid", { field: "week" });
        return c.json(await gatedBy("schedule.manage", sessionId, (tx) => readRotaWeek(tx, week)));
      }),
    );
    app.post(`${ROOT}/rota/copy-previous-week`, (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const body = await readRawJsonBody<unknown>(c);
        onlyKeys(body, ["week"]);
        const week = body.week;
        if (!isRotaWeek(week)) throw new AppError("management.request_invalid", { field: "week" });
        return c.json(
          await gated(sessionId, (tx, actor) => copyPreviousWeek(tx, week, actor.personId)),
        );
      }),
    );
    app.post(`${ROOT}/rota/change-week`, (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const body = await readRawJsonBody<unknown>(c);
        onlyKeys(body, ["week"]);
        if (!isRotaWeek(body.week))
          throw new AppError("management.request_invalid", { field: "week" });
        const week = body.week;
        return c.json(
          await gatedBy("schedule.manage", sessionId, (tx) => changeRotaWeek(tx, week)),
        );
      }),
    );
    app.post(`${ROOT}/rota/shifts`, (c) =>
      runPaintSave(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const body = await readRawJsonBody<unknown>(c);
        const shiftId = await gatedBy("schedule.manage", sessionId, (tx) =>
          addRotaShift(tx, rotaBody(body, false) as unknown as RotaShiftInput),
        );
        return c.json({ shiftId }, 201);
      }),
    );
    app.patch(`${ROOT}/rota/shifts/:shiftId`, (c) =>
      runPaintSave(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const shiftId = normaliseUuid(c.req.param("shiftId"), "shiftId");
        const body = await readRawJsonBody<unknown>(c);
        await gatedBy("schedule.manage", sessionId, (tx) => {
          const { revision, ...patch } = rotaBody(body, true);
          return updateRotaShift(tx, shiftId, revision as string, patch as RotaShiftPatch);
        });
        return c.body(null, 204);
      }),
    );
    app.delete(`${ROOT}/rota/shifts/:shiftId`, (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const shiftId = normaliseUuid(c.req.param("shiftId"), "shiftId");
        await gatedBy("schedule.manage", sessionId, (tx) =>
          removeRotaShift(tx, shiftId, requireString(c.req.query("revision"), "revision")),
        );
        return c.body(null, 204);
      }),
    );

    app.get(`${ROOT}/areas`, (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const areas = await gatedBy(VIEW_VENUE, sessionId, (tx) => listStaffingAreas(tx));
        return c.json({ areas });
      }),
    );

    app.get(`${ROOT}/year`, (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const year = parseCalendarYear(c.req.query("year"));
        if (year === null) throw new AppError("management.request_invalid", { field: "year" });
        return c.json(await gated(sessionId, (tx) => readStaffingYear(tx, year, new Date())));
      }),
    );

    app.get(`${ROOT}/month`, (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const month = parseCalendarMonth(c.req.query("month"));
        if (month === null) throw new AppError("management.request_invalid", { field: "month" });
        const at = new Date();
        return c.json(
          await gatedBy(VIEW_VENUE, sessionId, (tx) => readStaffingMonth(tx, month, at)),
        );
      }),
    );

    app.get(`${ROOT}/seasons/:seasonId`, (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const id = normaliseUuid(c.req.param("seasonId"), "SeasonId");
        const month = parseCalendarMonth(c.req.query("month"));
        if (month === null) throw new AppError("management.request_invalid", { field: "month" });
        return c.json(
          await gatedBy(VIEW_VENUE, sessionId, (tx) => readSeasonStaffing(tx, id, month)),
        );
      }),
    );

    app.put(`${ROOT}/seasons/:seasonId`, (c) =>
      runPaintSave(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const id = normaliseUuid(c.req.param("seasonId"), "SeasonId");
        const body = await readRawJsonBody<unknown>(c);
        const month = parseCalendarMonth(c.req.query("month"));
        if (month === null) throw new AppError("management.request_invalid", { field: "month" });
        await gated(sessionId, async (tx) =>
          saveSeasonStaffing(
            tx,
            id,
            seasonEdits(body, await readSeasonStaffingContext(tx, id, month)),
          ),
        );
        return c.body(null, 204);
      }),
    );

    app.get(`${ROOT}/special-days/:specialDayId`, (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const id = normaliseUuid(c.req.param("specialDayId"), "SpecialDayId");
        return c.json(
          await gatedBy(VIEW_VENUE, sessionId, (tx) =>
            readSpecialDayStaffing(tx, id, c.req.query("date")),
          ),
        );
      }),
    );

    app.put(`${ROOT}/special-days/:specialDayId`, (c) =>
      runPaintSave(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const id = normaliseUuid(c.req.param("specialDayId"), "SpecialDayId");
        const body = await readRawJsonBody<unknown>(c);
        await gated(sessionId, async (tx) => saveSpecialDayStaffing(tx, id, specialDayEdits(body)));
        return c.body(null, 204);
      }),
    );

    app.get(BASE, (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const list = await gatedBy(VIEW_VENUE, sessionId, async (tx) =>
          c.req.query("holderNames") === "false"
            ? { staffRoles: await listStaffRoles(tx) }
            : listStaffRolesWithHolderNames(tx),
        );
        return c.json(list);
      }),
    );

    app.post(BASE, (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const body = await readRawJsonBody<unknown>(c);
        const staffRole = await gated(sessionId, (tx, actor) =>
          createStaffRole(tx, staffRoleInput(body), actor),
        );
        return c.json(staffRole, 201);
      }),
    );

    app.put(`${BASE}/:staffRoleId`, (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const id = staffRoleIdParam(c.req.param("staffRoleId"));
        const body = await readRawJsonBody<unknown>(c);
        return c.json(
          await gated(sessionId, (tx, actor) =>
            updateStaffRole(tx, id, staffRoleInput(body), actor),
          ),
        );
      }),
    );

    app.put(`${BASE}/:staffRoleId/holders`, (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const id = staffRoleIdParam(c.req.param("staffRoleId"));
        const body = await readRawJsonBody<unknown>(c);
        return c.json(
          await gated(sessionId, (tx, actor) =>
            setStaffRoleHolders(tx, id, uuidList(body, "personIds"), actor),
          ),
        );
      }),
    );

    app.get(`${BASE}/:staffRoleId/empty-devices`, (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const id = staffRoleIdParam(c.req.param("staffRoleId"));
        const profiles = await gated(sessionId, (tx) => profilesLeftEmptyBy(tx, id));
        return c.json({ profiles });
      }),
    );

    app.delete(`${BASE}/:staffRoleId`, (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const id = staffRoleIdParam(c.req.param("staffRoleId"));
        return c.json(await gated(sessionId, (tx, actor) => deleteStaffRole(tx, id, actor)));
      }),
    );
  },
};
