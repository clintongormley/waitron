// @ts-expect-error Station hours have no public wire contract (A366 slice 4 B6).
export type RootHourPeriod = import("../src/index.js").HourPeriod;

// @ts-expect-error Station hours have no public wire contract (A366 slice 4 B6).
export type WireHourPeriod = import("../src/hours-types.js").HourPeriod;

// @ts-expect-error Station hours have no public wire contract (A366 slice 4 B6).
export type RootWeekCell = import("../src/index.js").WeekCell;

// @ts-expect-error Station hours have no public wire contract (A366 slice 4 B6).
export type WireWeekCell = import("../src/hours-types.js").WeekCell;

// @ts-expect-error Station hours have no public wire contract (A366 slice 4 B6).
export type RootDateCell = import("../src/index.js").DateCell;

// @ts-expect-error Station hours have no public wire contract (A366 slice 4 B6).
export type WireDateCell = import("../src/hours-types.js").DateCell;

// @ts-expect-error Station hours have no public wire contract (A366 slice 4 B6).
export type RootHoursSubject = import("../src/index.js").HoursSubject;

// @ts-expect-error Station hours have no public wire contract (A366 slice 4 B6).
export type WireHoursSubject = import("../src/hours-types.js").HoursSubject;

// @ts-expect-error Station hours have no public wire contract (A366 slice 4 B6).
export type RootWeekDay = import("../src/index.js").WeekDay;

// @ts-expect-error Station hours have no public wire contract (A366 slice 4 B6).
export type WireWeekDay = import("../src/hours-types.js").WeekDay;

// @ts-expect-error Station hours have no public wire contract (A366 slice 4 B6).
export type RootDateHoursCell = import("../src/index.js").DateHoursCell;

// @ts-expect-error Station hours have no public wire contract (A366 slice 4 B6).
export type WireDateHoursCell = import("../src/hours-types.js").DateHoursCell;

// @ts-expect-error Configured fallbacks have no routing wire field (A366 slice 4 B1b).
export type RetiredFallback = import("../src/routing-types.js").StationTimes["fallbackStationId"];

type DailyChoice<T extends "closed" | null> = T;
export type RoutingChoice = DailyChoice<import("../src/routing.js").StationTiming["today"]>;
export type ScreenChoice = DailyChoice<import("../src/routing-types.js").StationTimes["today"]>;
