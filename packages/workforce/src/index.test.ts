import { staffRoles, personStaffRoles } from "@waitron/db";
import { getTableConfig } from "drizzle-orm/sqlite-core";
import { describe, expect, it } from "vitest";
import * as api from "./index.js";

describe("the public surface", () => {
  it("exports exactly the intended names", () => {
    expect(Object.keys(api).sort()).toEqual(
      [
        "WORKFORCE_BACKUP_VERIFICATION",
        "WORKFORCE_BOX_TRANSFER",
        "WORKFORCE_CHANGE_SOURCES",
        "WORKFORCE_CLASSIFICATION",
        "WORKFORCE_CONFIGURATION_TRANSFER",
        "WORKFORCE_HANDOVER",
        "WORKFORCE_MIGRATIONS",
        "WORKFORCE_PERMISSIONS",
        "maySelfApproveAttendance",
        "WORKFORCE_PERSONAL_DATA",
        "parseRuleFigures",
        "recordPayrollMonth",
        "parseRuleDifferences",
        "rulesOn",
        "contractParts",
        "contractHours",
        "plannedMinutes",
        "readBreakRule",
        "readWorkRules",
        "readCountryWork",
        "setBreakRule",
        "readPaidBreakPolicy",
        "WORKFORCE_ROUTES",
        "WORKFORCE_SETTINGS",
        "attendanceDays",
        "staffActivity",
        "recordStaffActivity",
        "readStaffActivityFacts",
        "attendanceQuestions",
        "attendanceAnswers",
        "enqueueAttendanceDay",
        "processAttendanceDay",
        "upsertAttendanceQuestion",
        "listPendingAttendanceQuestions",
        "mergeAttendanceQuestions",
        "readObsoleteRotaQuestions",
        "retireObsoleteRotaQuestions",
        "readPlannedAttendanceShifts",
        "employments",
        "ruleProfiles",
        "ruleProfileVersions",
        "employmentTerms",
        "contractRevisions",
        "beforeWaitron",
        "payrollAdditions",
        "timeOffChoices",
        "balanceCorrections",
        "payrollMonths",
        "payPeriodSettings",
        "payPeriodClosures",
        "verifyPayPeriodClosures",
        "resolvePayPeriod",
        "readPayPeriodSettings",
        "setPayPeriodSettings",
        "readPayPeriodCloseGraceDays",
        "setPayPeriodCloseGraceDays",
        "payPeriodCloseBoundary",
        "readNextMonthlyPayPeriod",
        "closePayPeriod",
        "preparePayPeriodAdjustments",
        "prepareWorkedDays",
        "readPayPeriodClosures",
        "timeEntries",
        "hasClockIn",
        "isFirstTipChoice",
        "joinTipLists",
        "leaveTipLists",
        "readTipHistory",
        "readTipMinutes",
        "readPersonalTipAssignments",
        "saveTipChoice",
        "tipChoiceOn",
        "tipOptions",
        "clockTipOptions",
        "workingTipOptions",
        "tipOpenings",
        "tipAssignments",
        "workforceCorrectionStatus",
        "workforceEntryKind",
        "rosterVersions",
        "rosterVersionStatus",
        "shifts",
        "absences",
        "absenceKind",
        "absenceStatus",
        "availability",
        "shiftTemplates",
        "shiftSwaps",
        "shiftSwapStatus",
        "staffingBlocks",
        "staffingDays",
        "createAbsence",
        "setAbsenceStatus",
        "listPendingAbsences",
        "requestSwap",
        "acceptSwap",
        "decideSwap",
        "listPendingSwaps",
        "listShiftsForPerson",
        "listSwapsForPerson",
        "listAbsencesForPerson",
        "appendToChain",
        "readChainHead",
        "readChain",
        "computeEntryHash",
        "verifyChain",
        "WorkforceBackend",
        "validateRoster",
        "projectWorkSessions",
        "projectCorrectionItems",
        "executeAttendanceCommand",
        "approvalCount",
        "approveAttendanceDay",
        "approveAttendanceDays",
        "readAttendanceCommand",
        "readAttendanceInbox",
        "readAttendanceDay",
        "readAttendanceManagerQueue",
        "readPersonHours",
        "readManagerHours",
        "hoursDifferences",
        "hoursOwed",
        "readHoursTotals",
        "defaultCountFrom",
        "earlierPart",
        "yearHours",
        "stretchesOf",
        "holidayYear",
        "countMonthlyHoursIssues",
        "readMissingTimes",
        "reconcileAttendanceResponses",
        "projectTimeRecord",
        "readLatestLiveEntry",
        "readTimeRecordWithDayStatuses",
        "localWallClock",
      ].sort(),
    );
  });
});

/**
 * drizzle runs each table's extraConfig callback lazily, so a plain import never reaches it;
 * `getTableConfig` forces it, and these assertions check each constraint's name.
 */
describe("employments constraint declarations (forces the lazy extraConfig callback)", () => {
  it("declares employments' foreign keys and check constraints", () => {
    const config = getTableConfig(api.employments);

    const fkNames = config.foreignKeys.map((fk) => fk.getName());
    expect(fkNames).toContain("employments_person_fk");

    const checkNames = config.checks.map((c) => c.name);
    expect(checkNames).toContain("employments_dates_ck");
  });
});

describe("time_entries constraint declarations (forces the lazy extraConfig callback)", () => {
  it("declares time_entries' six foreign keys and the offset/second checks", () => {
    const config = getTableConfig(api.timeEntries);

    const fkNames = config.foreignKeys.map((fk) => fk.getName());
    expect(fkNames).toEqual(
      expect.arrayContaining([
        "time_entries_person_fk",
        "time_entries_captured_by_device_fk",
        "time_entries_recorded_by_person_fk",
        "time_entries_node_fk",
        "time_entries_corrects_entry_fk",
        "time_entries_correction_actor_fk",
      ]),
    );

    const checkNames = config.checks.map((c) => c.name);
    expect(checkNames).toContain("time_entries_event_offset_ck");
    expect(checkNames).toContain("time_entries_correction_shape_ck");
    expect(checkNames).toContain("time_entries_entry_hash_ck");
    expect(checkNames).toContain("time_entries_sequence_no_ck");
    expect(checkNames).toContain("time_entries_chaining_ck");
    expect(checkNames).toContain("time_entries_event_at_second_ck");
    expect(checkNames).toContain("time_entries_recorded_at_second_ck");
    expect(checkNames).toContain("time_entries_captured_by_source_ck");
    expect(checkNames).toContain("time_entries_captured_by_source_device_ck");

    expect(config.columns.map((c) => c.name)).not.toContain("ingest_seq");
    expect(config.columns.map((c) => c.name)).toContain("node_id");
    expect(config.columns.map((c) => c.name)).toContain("recorded_at");
  });
});

describe("roster_versions constraint declarations (forces the lazy extraConfig callback)", () => {
  it("declares roster_versions' foreign keys and check constraints", () => {
    const config = getTableConfig(api.rosterVersions);

    const fkNames = config.foreignKeys.map((fk) => fk.getName());
    expect(fkNames).toEqual(expect.arrayContaining(["roster_versions_published_by_person_fk"]));

    const checkNames = config.checks.map((c) => c.name);
    expect(checkNames).toContain("roster_versions_period_ck");
    expect(checkNames).toContain("roster_versions_publish_shape_ck");
  });
});

describe("shifts constraint declarations (forces the lazy extraConfig callback)", () => {
  it("declares shifts' foreign keys and its offset/interval checks", () => {
    const config = getTableConfig(api.shifts);

    const fkNames = config.foreignKeys.map((fk) => fk.getName());
    expect(fkNames).toEqual(
      expect.arrayContaining([
        "shifts_person_fk",
        "shifts_role_fk",
        "shifts_department_fk",
        "shifts_station_fk",
        "shifts_roster_version_fk",
      ]),
    );

    const checkNames = config.checks.map((c) => c.name);
    expect(checkNames).toContain("shifts_starts_offset_ck");
    expect(checkNames).toContain("shifts_ends_offset_ck");
    expect(checkNames).toContain("shifts_interval_ck");
    expect(checkNames).toContain("shifts_one_area_ck");
  });
});

describe("absences constraint declarations (forces the lazy extraConfig callback)", () => {
  it("declares absences' foreign keys and its range check", () => {
    const config = getTableConfig(api.absences);

    const fkNames = config.foreignKeys.map((fk) => fk.getName());
    expect(fkNames).toEqual(
      expect.arrayContaining([
        "absences_person_fk",
        // The manager who decided the absence.
        "absences_decided_by_person_fk",
      ]),
    );

    expect(config.checks.map((c) => c.name)).toContain("absences_range_ck");
  });
});

describe("availability constraint declarations (forces the lazy extraConfig callback)", () => {
  it("declares availability's foreign keys and its window/effective checks", () => {
    const config = getTableConfig(api.availability);

    const fkNames = config.foreignKeys.map((fk) => fk.getName());
    expect(fkNames).toEqual(expect.arrayContaining(["availability_person_fk"]));

    const checkNames = config.checks.map((c) => c.name);
    expect(checkNames).toContain("availability_weekday_ck");
    expect(checkNames).toContain("availability_from_minute_ck");
    expect(checkNames).toContain("availability_to_minute_ck");
    expect(checkNames).toContain("availability_window_ck");
    expect(checkNames).toContain("availability_effective_ck");
  });
});

describe("shift_templates constraint declarations (forces the lazy extraConfig callback)", () => {
  it("declares shift_templates' foreign keys and its label/weekday/minute checks", () => {
    const config = getTableConfig(api.shiftTemplates);

    const fkNames = config.foreignKeys.map((fk) => fk.getName());
    expect(fkNames).toEqual([]);

    const checkNames = config.checks.map((c) => c.name);
    expect(checkNames).toContain("shift_templates_label_ck");
    expect(checkNames).toContain("shift_templates_weekday_ck");
    expect(checkNames).toContain("shift_templates_starts_minute_ck");
    expect(checkNames).toContain("shift_templates_ends_minute_ck");
  });
});

describe("shift_swaps constraint declarations (forces the lazy extraConfig callback)", () => {
  it("declares shift_swaps' five foreign keys, incl. the cascade/set-null shift links", () => {
    const config = getTableConfig(api.shiftSwaps);

    const fkNames = config.foreignKeys.map((fk) => fk.getName());
    expect(fkNames).toEqual(
      expect.arrayContaining([
        "shift_swaps_requested_by_person_fk",
        "shift_swaps_to_person_fk",
        // from_shift cascades, to_shift SET NULLs.
        "shift_swaps_from_shift_fk",
        "shift_swaps_to_shift_fk",
        "shift_swaps_decided_by_person_fk",
      ]),
    );
  });
});

describe("staffing's tables' constraint declarations (forces the lazy extraConfig callbacks)", () => {
  it("declares each table's foreign keys, keys and checks by name", () => {
    const names = (table: Parameters<typeof getTableConfig>[0]) => {
      const config = getTableConfig(table);
      return {
        foreignKeys: config.foreignKeys.map((fk) => fk.getName()).sort(),
        primaryKeys: config.primaryKeys.map((pk) => pk.getName()),
        checks: config.checks.map((c) => c.name).sort(),
        indexes: config.indexes.map((i) => i.config.name).sort(),
      };
    };

    expect(names(staffRoles)).toEqual({
      foreignKeys: [],
      primaryKeys: [],
      checks: ["staff_roles_colour_ck", "staff_roles_name_ck", "staff_roles_works_in_ck"],
      indexes: ["staff_roles_name_key"],
    });
    expect(names(personStaffRoles)).toEqual({
      foreignKeys: ["person_staff_roles_person_fk", "person_staff_roles_role_fk"],
      primaryKeys: ["person_staff_roles_pk"],
      checks: [],
      indexes: [],
    });
    expect(names(api.staffingDays)).toEqual({
      foreignKeys: [
        "staffing_days_date_fk",
        "staffing_days_department_fk",
        "staffing_days_season_fk",
        "staffing_days_station_fk",
      ],
      primaryKeys: [],
      checks: ["staffing_days_one_area_ck", "staffing_days_one_day_ck", "staffing_days_weekday_ck"],
      indexes: [
        "staffing_days_department_date_key",
        "staffing_days_department_season_key",
        "staffing_days_station_date_key",
        "staffing_days_station_season_key",
      ],
    });
    expect(names(api.staffingBlocks)).toEqual({
      foreignKeys: ["staffing_blocks_day_fk", "staffing_blocks_role_fk"],
      primaryKeys: [],
      checks: ["staffing_blocks_headcount_ck", "staffing_blocks_step_ck"],
      indexes: ["staffing_blocks_day_idx"],
    });
  });
});
