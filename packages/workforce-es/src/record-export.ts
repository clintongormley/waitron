import { readPaidBreakPolicy } from "@waitron/workforce";
import { inArray } from "drizzle-orm";
import { readVenue, type Transaction } from "@waitron/db";
import { persons } from "@waitron/identity";
import { addDay } from "@waitron/shared";
import type {
  RecordExportDocument,
  RecordExportInput,
  RecordExportSection,
  RecordExportValue,
} from "@waitron/shared";
import {
  localWallClock,
  readTimeRecordWithDayStatuses,
  type RecordDayStatus,
  type TimeRecord,
  type WorkSession,
} from "@waitron/workforce";
import { exportTimeRecord, type EntradaJornada, type LineaJornada } from "./registro-jornada.js";
import { RECORD_EXPORT_WORDS, type RecordExportWords } from "./record-export-words.js";

type Cells = Record<string, RecordExportValue>;
type Column = keyof RecordExportWords["labels"];
const SESSION_KEYS = [
  "personId",
  "personName",
  "date",
  "startedAtLocal",
  "endedAtLocal",
  "workedMinutes",
  "breakMinutes",
  "startOffsetMinutes",
  "endOffsetMinutes",
] as const satisfies readonly Column[];
const ENTRY_KEYS = [
  "entryId",
  "personId",
  "personName",
  "entryKind",
  "missingEntryKind",
  "correctionDirection",
  "correctionStatus",
  "eventAtLocal",
  "offsetMinutes",
  "correctsEntryId",
  "respondsToEntryId",
  "effective",
  "automatic",
  "unconfirmed",
  "confirmedByWorker",
  "selfApproved",
  "corrected",
  "disputed",
  "authorKind",
  "authorPersonId",
  "authorName",
  "recordedAt",
  "nodeId",
  "sequenceNo",
] as const satisfies readonly Column[];
const SUMMARY_KEYS = [
  "personId",
  "personName",
  "summaryAvailable",
  "periodStart",
  "periodEnd",
  "workedMinutes",
  "minutesPerWeek",
  "contractedMinutes",
  "dailyAccrualOvertimeMinutes",
  "periodNetOvertimeMinutes",
  "overtimeMinutes",
] as const satisfies readonly Column[];
export async function prepareTimeRecordExport(
  tx: Transaction,
  input: RecordExportInput,
): Promise<() => Promise<RecordExportDocument>> {
  const selected: RecordExportInput = {
    personId: input.personId,
    period: { start: input.period.start, end: input.period.end },
    audience: input.audience,
    locale: input.locale,
  };
  const { record, dayStatuses } = await readTimeRecordWithDayStatuses(
    tx,
    {
      personId: selected.personId,
      period: selected.period,
    },
    await readPaidBreakPolicy(tx),
  );
  const ids = new Set<string>();
  const collect = (value: Pick<TimeRecord, "sessions" | "entries">) => {
    for (const session of value.sessions) ids.add(session.personId);
    for (const row of value.entries) {
      ids.add(row.entry.personId);
      if (row.author.personId !== null) ids.add(row.author.personId);
    }
  };
  collect(record);
  for (const day of dayStatuses) ids.add(day.personId);
  for (const closure of record.closures) {
    collect(closure.snapshot);
    for (const summary of closure.snapshot.summaries) ids.add(summary.personId);
    for (const adjustment of closure.snapshot.adjustments ?? []) ids.add(adjustment.personId);
  }
  const names =
    ids.size === 0
      ? []
      : await tx
          .select({ id: persons.id, name: persons.displayName })
          .from(persons)
          .where(inArray(persons.id, [...ids]));
  const people = new Map(names.map((p) => [p.id, p.name]));
  const { name: venueName } = await readVenue(tx);
  return async () => formatTimeRecordExport(record, selected, people, venueName, dayStatuses);
}
export const WORKFORCE_ES_RECORD_EXPORT = {
  prepare: prepareTimeRecordExport,
};

export function formatTimeRecordExport(
  record: TimeRecord,
  input: RecordExportInput,
  people: ReadonlyMap<string, string>,
  venueName: string,
  dayStatuses: readonly RecordDayStatus[],
): RecordExportDocument {
  const words = RECORD_EXPORT_WORDS[input.locale];
  const valueWords: Readonly<Record<string, Readonly<Record<string, string>>>> = words.values;
  const name = (id: string) => people.get(id) ?? words.unknownPerson;
  const inWords = (column: string, value: RecordExportValue): RecordExportValue => {
    if (value === null) return "";
    if (typeof value === "boolean") return value ? words.yes : words.no;
    if (typeof value === "number") return value;
    const coded = valueWords[column];
    const word = coded !== undefined && Object.hasOwn(coded, value) ? coded[value] : undefined;
    return word ?? value;
  };
  const reasonKeys: Column[] = input.audience === "standard" ? ["reason"] : [];
  const section = (
    key: keyof RecordExportWords["titles"],
    keys: readonly Column[],
    data: Cells[],
    layout: "table" | "details" = "table",
  ): RecordExportSection => ({
    key,
    title: words.titles[key],
    layout,
    columns: keys.map((column) => ({
      key: column,
      label:
        words.labels[
          key === "frozen-days" && column === "overtimeMinutes"
            ? "dailyAccrualOvertimeMinutes"
            : column
        ],
    })),
    rows: data.map((cells, index) => ({
      key: `${key}:${index}`,
      cells: Object.fromEntries(
        keys.map((column) => [column, inWords(column, cells[column] ?? null)]),
      ),
    })),
  });
  const sessionRows = (value: TimeRecord, lines: LineaJornada[]): Cells[] => {
    const sources = new Map<string, WorkSession[]>();
    const key = (person: string, date: string, start: string, end: string) =>
      JSON.stringify([person, date, start, end]);
    for (const s of value.sessions) {
      const k = key(
        s.personId,
        s.workDate,
        localWallClock(s.startedAt, s.startOffsetMinutes),
        localWallClock(s.endedAt, s.endOffsetMinutes),
      );
      const list = sources.get(k) ?? [];
      list.push(s);
      sources.set(k, list);
    }
    return lines.map((line) => {
      const s = sources
        .get(key(line.personId, line.fecha, line.horaInicio, line.horaFin))!
        .shift()!;
      return {
        personId: line.personId,
        personName: name(line.personId),
        date: line.fecha,
        startedAtLocal: line.horaInicio,
        endedAtLocal: line.horaFin,
        workedMinutes: line.minutosTrabajados,
        breakMinutes: line.minutosDescanso,
        startOffsetMinutes: s.startOffsetMinutes,
        endOffsetMinutes: s.endOffsetMinutes,
      };
    });
  };
  const historyRows = (value: TimeRecord, entries: EntradaJornada[]): Cells[] => {
    const originals = new Map(value.entries.map((row) => [row.entry.entryId, row.entry]));
    return entries.map((e) => {
      const source = originals.get(e.entryId)!;
      const cells: Cells = {
        entryId: e.entryId,
        personId: e.personId,
        personName: name(e.personId),
        entryKind: e.tipo,
        missingEntryKind: e.tipoEntradaFaltante,
        correctionDirection: e.direccionCorreccion,
        correctionStatus: e.estadoCorreccion,
        eventAtLocal: e.instante,
        offsetMinutes: e.offsetMinutes,
        correctsEntryId: e.corrigeEntradaId,
        respondsToEntryId: e.respondeEntradaId,
        effective: e.efectiva,
        automatic: e.automatica,
        unconfirmed: e.sinConfirmar,
        confirmedByWorker: e.confirmadaPorTrabajador,
        selfApproved: e.autoaprobada,
        corrected: e.corregida,
        disputed: e.disputada,
        authorKind: e.autor.kind,
        authorPersonId: e.autor.personId,
        authorName: e.autor.personId === null ? null : name(e.autor.personId),
        recordedAt: source.recordedAt,
        nodeId: source.nodeId,
        sequenceNo: source.sequenceNo,
      };
      if (input.audience === "standard") cells.reason = e.motivo;
      return cells;
    });
  };
  const exported = exportTimeRecord(record, input.period);
  const sessions = sessionRows(record, exported.lineas);
  const frozenSessions: Cells[] = [],
    frozenHistory: Cells[] = [],
    summaries: Cells[] = [],
    days: Cells[] = [],
    marks: Cells[] = [];
  for (const closure of exported.cierres!) {
    const frozen: TimeRecord = {
      sessions: closure.snapshot.sessions,
      entries: closure.snapshot.entries,
      closures: [],
      closedPeriodImpacts: [],
    };
    const saved = exportTimeRecord(frozen, closure.period);
    // The saved period, not the requested slice, describes the closure's frozen rows.
    const savedSessions = sessionRows(frozen, saved.lineas);
    frozenSessions.push(
      ...savedSessions.map((cells) => ({ closureId: closure.closureId, ...cells })),
    );
    frozenHistory.push(
      ...historyRows(frozen, saved.entradas!).map((cells) => ({
        closureId: closure.closureId,
        ...cells,
      })),
    );
    for (const item of closure.snapshot.summaries) {
      const { summary: s, net } = item;
      const total = net ?? s;
      const savedParts = net?.parts ?? [];
      const parts: typeof savedParts = [];
      for (const part of savedParts) {
        const previous = parts.at(-1);
        if (
          previous &&
          previous.employmentId === part.employmentId &&
          previous.minutesPerWeek === part.minutesPerWeek &&
          previous.before === part.from
        ) {
          previous.before = part.before;
          previous.workedMinutes += part.workedMinutes;
          previous.contractedMinutes += part.contractedMinutes;
          previous.extraMinutes += part.extraMinutes;
        } else parts.push({ ...part });
      }
      const whole =
        parts.length === 1 &&
        parts[0]!.from === closure.period.start &&
        parts[0]!.before === closure.period.end;
      const row = {
        closureId: closure.closureId,
        personId: item.personId,
        personName: name(item.personId),
        summaryAvailable: total !== null,
        periodStart: closure.period.start,
        periodEnd: addDay(closure.period.end, -1),
        minutesPerWeek: whole ? parts[0]!.minutesPerWeek : null,
        workedMinutes: total?.workedMinutes ?? null,
        contractedMinutes: total?.contractedMinutes ?? null,
        dailyAccrualOvertimeMinutes: s?.dailyAccrualOvertimeMinutes ?? null,
        periodNetOvertimeMinutes: s?.periodNetOvertimeMinutes ?? null,
        overtimeMinutes: net?.extraMinutes ?? s?.overtimeMinutes ?? null,
      };
      summaries.push(row);
      if (!whole)
        for (const part of parts)
          summaries.push({
            ...row,
            minutesPerWeek: part.minutesPerWeek,
            periodStart: part.from,
            periodEnd: addDay(part.before, -1),
            workedMinutes: part.workedMinutes,
            contractedMinutes: part.contractedMinutes,
            overtimeMinutes: part.extraMinutes,
          });
      for (const d of s?.days ?? [])
        days.push({
          closureId: closure.closureId,
          personId: item.personId,
          personName: name(item.personId),
          date: d.workDate,
          workedMinutes: d.workedMinutes,
          contractedTargetMinutes: d.contractedTargetMinutes,
          overtimeMinutes: d.overtimeMinutes,
        });
    }
    for (const entryId of closure.snapshot.markedAutomaticEntryIds)
      marks.push({ closureId: closure.closureId, entryId });
  }
  const firstExportMonth = `${input.period.start.slice(0, 7)}-01`;
  const adjustments = exported
    .cierres!.filter(
      ({ period }) => period.start >= input.period.start && period.end <= input.period.end,
    )
    .flatMap(({ period, snapshot }) =>
      (snapshot.adjustments ?? [])
        .filter(({ sourcePeriodStart }) => sourcePeriodStart < firstExportMonth)
        .map(({ personId, sourcePeriodStart, workedMinutes }) => ({
          personId,
          personName: name(personId),
          sourceMonth: sourcePeriodStart.slice(0, 7),
          carriedInMonth: period.start.slice(0, 7),
          adjustmentMinutes: workedMinutes,
        })),
    );
  const sections = [
    section(
      "metadata",
      ["venueName", "periodStart", "periodEnd", "audience", "retainUntil", "accessHolder"],
      exported.titularesAcceso.map((accessHolder) => ({
        venueName,
        periodStart: input.period.start,
        periodEnd: addDay(input.period.end, -1),
        audience: input.audience,
        retainUntil: exported.conservarHasta,
        accessHolder,
      })),
      "details",
    ),
    section(
      "totals",
      ["workedMinutes"],
      [{ workedMinutes: exported.lineas.reduce((sum, line) => sum + line.minutosTrabajados, 0) }],
    ),
    ...(dayStatuses.length === 0
      ? []
      : [
          section(
            "day-approvals",
            ["personId", "personName", "date", "dayApproval"],
            dayStatuses.map(({ personId, date, status }) => ({
              personId,
              personName: name(personId),
              date,
              dayApproval: status,
            })),
          ),
        ]),
    section("sessions", SESSION_KEYS, sessions),
    section(
      "history",
      [...ENTRY_KEYS, ...reasonKeys],
      historyRows(record, exported.entradas!),
      "details",
    ),
    section(
      "closures",
      ["closureId", "periodStart", "periodEnd", "closedAt", "closureHash"],
      exported.cierres!.map((c) => ({
        closureId: c.closureId,
        periodStart: c.period.start,
        periodEnd: addDay(c.period.end, -1),
        closedAt: c.closedAt,
        closureHash: c.closureHash,
      })),
      "details",
    ),
    section(
      "entry-closures",
      ["entryId", "closureId"],
      exported.entradas!.flatMap((e) =>
        e.periodosCerrados.map((closureId) => ({ entryId: e.entryId, closureId })),
      ),
    ),
    section("frozen-sessions", ["closureId", ...SESSION_KEYS], frozenSessions),
    section(
      "frozen-history",
      ["closureId", ...ENTRY_KEYS, ...reasonKeys],
      frozenHistory,
      "details",
    ),
    section(
      "frozen-summaries",
      [
        "closureId",
        ...SUMMARY_KEYS.filter(
          (key) =>
            (key !== "dailyAccrualOvertimeMinutes" &&
              key !== "periodNetOvertimeMinutes" &&
              key !== "minutesPerWeek") ||
            summaries.some((row) => row[key] != null),
        ),
      ],
      summaries,
      "details",
    ),
    ...(days.length
      ? [
          section(
            "frozen-days",
            [
              "closureId",
              "personId",
              "personName",
              "date",
              "workedMinutes",
              "contractedTargetMinutes",
              "overtimeMinutes",
            ],
            days,
          ),
        ]
      : []),
    section("automatic-marks", ["closureId", "entryId"], marks),
    section(
      "impacts",
      ["closureId", "personId", "beforeWorkedMinutes", "afterWorkedMinutes", "deltaWorkedMinutes"],
      exported.cambiosPeriodosCerrados!.map((i) => ({
        closureId: i.closureId,
        personId: i.personId,
        beforeWorkedMinutes: i.beforeWorkedMinutes,
        afterWorkedMinutes: i.afterWorkedMinutes,
        deltaWorkedMinutes: i.deltaWorkedMinutes,
      })),
    ),
    ...(adjustments.length === 0
      ? []
      : [
          section(
            "adjustments",
            ["personId", "personName", "sourceMonth", "carriedInMonth", "adjustmentMinutes"],
            adjustments,
          ),
        ]),
  ];
  return {
    title: words.title,
    locale: input.locale,
    audience: input.audience,
    period: { start: input.period.start, end: input.period.end },
    notes: [
      words.notes.paidBreaks,
      words.notes.period,
      words.notes.automatic,
      ...(input.audience === "representatives" ? [words.notes.representatives] : []),
    ],
    sections,
  };
}
