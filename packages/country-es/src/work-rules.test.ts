import { expect, it } from "vitest";
import { SPAIN } from "./spain.js";

it("starts a Spanish profile with a zero extra-hour limit and gives time off, unlike no profile", () => {
  expect(SPAIN.work).toEqual({
    profileStart: {
      maxDayMinutes: 540,
      maxWeekMinutes: 2400,
      maxExtraWeekMinutes: 0,
      fullTimeYearMinutes: null,
      minRestMinutes: 720,
      daysOff: "day_and_half",
      maxDaysInRow: null,
      maxStretchMinutes: null,
      split: {
        allowed: true,
        minPartMinutes: null,
        maxPartMinutes: null,
        minGapMinutes: null,
        maxGapMinutes: null,
      },
      night: { startMinute: 1320, endMinute: 360, extraBasisPoints: null, warn: false },
      holidayExtraBasisPoints: null,
      noticeDays: null,
      extraHours: { kind: "time_off", backMinutesPerHour: 60, months: 4 },
      makeUpMonths: 12,
      yearToleranceBasisPoints: 1000,
      allowanceEnabled: null,
      maxPaidYearMinutes: 4800,
      maxAdditionalYearBasisPoints: 3000,
      holidayDays: 30,
      publicHolidaysUseLeave: true,
    },
    noProfile: {
      extraHours: { kind: "paid", backMinutesPerHour: 60, months: 4 },
      makeUpMonths: 12,
      yearToleranceBasisPoints: 1000,
      allowanceEnabled: null,
      maxPaidYearMinutes: 4800,
      maxAdditionalYearBasisPoints: 3000,
      holidayDays: 30,
      publicHolidaysUseLeave: true,
    },
    allowanceDefault: { partTime: false, fullTime: true, paid: false },
    socialSecurityBasisPoints: 3223,
    breakRule: { minutes: 15, overMinutes: 360, counts: false },
    partTimeFullTimePeriod: "month",
    fullTimeWeekMinutes: 2400,
    leave: {
      countedIn: "calendar_days",
      weekdays: [0, 1, 2, 3, 4, 5, 6],
      weekDivisor: 7,
      yearDays: 365,
      payableDuringContract: false,
    },
    publicHolidays: { perYear: 14, weekDivisor: 6 },
    publicHolidayMinimumBasisPoints: 7500,
    timeOffMonths: 4,
  });
});

it("names the part-time yearly limit separately from other extra hours", () => {
  expect(SPAIN.additionalYearLabel?.es).toBe("Máximo de horas complementarias");
});
