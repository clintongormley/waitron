import { ownsDemoDataSet, type DemoDataSet } from "./data-set.js";
import { readVenue, readTaxpayer, readVenueClock, type Transaction } from "@waitron/db";
import { addDay, businessDayAt, jobOrigin, timeZoneOffsetMinutes } from "@waitron/shared";
import {
  addRotaShift,
  listStaffingAreas,
  listStaffRoles,
  saveSeasonStaffing,
} from "@waitron/staffing";
import { readHolidayFacts, readSeasons, seasonOn, weekdayOf } from "@waitron/venue-service";
import {
  approveAttendanceDays,
  readAttendanceManagerQueue,
  contractHours,
  contractParts,
  createAbsence,
  createRuleProfile,
  readCountryWork,
  readWorkRules,
  savePersonContracts,
  setAbsenceStatus,
  WorkforceBackend,
} from "@waitron/workforce";
import { weekStartOf } from "@waitron/workforce/roster-validation";
import type { SeedLocale } from "./locale.js";

function previousMonth(first: string) {
  return addDay(first, -1).slice(0, 7) + "-01";
}

export async function seedWork(
  tx: Transaction,
  dataSet: DemoDataSet,
  staff: string[],
  nodeId: string,
  locale: SeedLocale,
  administrator: string,
  kitchenId: string,
) {
  const { work } = dataSet;
  if (!work) return;
  const taxpayer = await readTaxpayer(tx);
  const venue = await readVenue(tx);
  if (!ownsDemoDataSet(dataSet, { country: taxpayer?.country, area: venue.province ?? undefined }))
    return;
  const clock = await readVenueClock(tx);
  const today = businessDayAt(clock, new Date());
  const month = today.slice(0, 7) + "-01";
  const previous = previousMonth(month);
  const first = previousMonth(previous);
  const currentWeek = weekStartOf(today);
  const draft = addDay(currentWeek, 7);
  const country = await readCountryWork(tx);

  const profiles: string[] = [];
  for (const { name, differences } of work.profiles) {
    const { id } = await createRuleProfile(tx, administrator, {
      name: name[locale],
      figures: { ...country.profileStart, ...differences },
    });
    profiles.push(id);
  }
  for (const [index, { contract, minutes, weekdays }] of work.people.entries()) {
    if (!contract) continue;
    await savePersonContracts(
      tx,
      administrator,
      staff[index]!,
      {
        revision: 0,
        limits: contract.limit
          ? [
              {
                id: null,
                ...contract.limit,
                startsAt: null,
                endsAt: null,
                fromDate: draft,
                untilDate: null,
              },
            ]
          : [],
        contracts: [
          {
            id: null,
            startDate: first,
            beforeWaitron: {
              countFrom: null,
              workedMinutes: null,
              holidayDays: 0,
              owedMinutes: null,
              owedBy: null,
            },
            endDate: null,
            terms: [
              {
                id: null,
                startsOn: first,
                profileId: profiles[contract.profile],
                fullTime: contract.fullTime,
                minutesPerWeek: minutes * weekdays.length,
                differences: contract.differences ?? {},
                pay: contract.pay,
              },
            ],
          },
        ],
      },
      true,
    );
  }
  const leave = new Map<string, string[]>();
  for (const [index, { leaveDays, weekdays }] of work.people.entries()) {
    if (!leaveDays) continue;
    const personId = staff[index]!;
    let startsOn = month;
    while (!weekdays.includes(weekdayOf(startsOn))) startsOn = addDay(startsOn, 1);
    // Keep the draft's first shift for the personal limit warning.
    if (startsOn >= draft) startsOn = addDay(startsOn, 1);
    const dates = Array.from({ length: leaveDays }, (_, i) => addDay(startsOn, i));
    leave.set(personId, dates);
    const absenceId = await createAbsence(tx, {
      personId,
      startsOn,
      endsOn: dates.at(-1)!,
      kind: "holiday",
      note: null,
    });
    await setAbsenceStatus(tx, { absenceId, status: "approved", decidedByPersonId: administrator });
  }
  const data = await readWorkRules(tx);
  const workforce = new WorkforceBackend();
  const shifts: { day: string; personId: string; minutes: number }[] = [];
  const holidays = (await readHolidayFacts(tx, first, addDay(draft, -1))).map((h) => h.date);
  for (const [index, person] of work.people.entries()) {
    const personId = staff[index]!;
    const days = new Map<string, number>();
    for (let day = first; day < addDay(draft, 7); day = addDay(day, 1)) {
      if (day === today || leave.get(personId)?.includes(day)) continue;
      if (person.contract && day >= month && holidays.includes(day)) continue;
      const weekday = weekdayOf(day);
      if (person.weekdays.includes(weekday)) days.set(day, person.minutes);
      else if (day === addDay(draft, 5) && person.draftExtra) days.set(day, person.draftExtra);
    }
    if (person.contract) {
      for (const [start, end] of [
        [first, previous],
        [previous, month],
      ] as const) {
        const publicHolidays = holidays.filter((day) => day >= start && day < end);
        const dates = [...days.keys()].filter((day) => day >= start && day < end);
        // Hours starts counting at each person’s first clock-in when contracts start together.
        const parts = contractParts(data, personId, {
          start: start === first ? dates[0]! : start,
          end,
        });
        const target = contractHours({ parts, country, publicHolidays, leave: [] }).minutes;
        let remaining =
          target +
          (start === previous ? person.contract.balance : 0) -
          dates.length * person.minutes;
        for (const day of dates.reverse()) {
          if (!remaining) break;
          // Keep this week's shifts at their usual length across month boundaries.
          if (day >= currentWeek) continue;
          const change = Math.max(
            -person.minutes,
            Math.min(
              remaining,
              (country.profileStart.maxDayMinutes ?? remaining + person.minutes) - person.minutes,
            ),
          );
          days.set(day, person.minutes + change);
          remaining -= change;
        }
      }
    }
    for (const [day, minutes] of days) if (minutes) shifts.push({ day, minutes, personId });
  }
  const area = (await listStaffingAreas(tx)).find((item) => item.area.kind === "department")!.area;
  const roles = await listStaffRoles(tx);
  const kitchen = roles.find((r) => r.holderIds.includes(staff[4]!))!;
  const placeDay = addDay(draft, weekdayOf(today) === 3 ? 3 : 2);
  const season = seasonOn(await readSeasons(tx), placeDay)!;
  await saveSeasonStaffing(tx, season.id, [
    {
      area,
      weekday: weekdayOf(placeDay),
      blocks: [
        {
          staffRoleId: kitchen.id,
          headcount: 1,
          startsAt: "12:00",
          endsAt: "18:00",
        },
      ],
    },
  ]);
  const versions = new Map<string, string>();
  const entries: {
    personId: string;
    at: string;
    offsetMinutes: number;
    action: "clockIn" | "breakStart" | "breakEnd" | "clockOut";
  }[] = [];
  for (const { day, personId, minutes } of shifts.sort((a, b) => a.day.localeCompare(b.day))) {
    const period = weekStartOf(day);
    if (!versions.has(period))
      versions.set(period, await workforce.createRosterVersion(tx, { period }));
    const noon = new Date(day + "T12:00:00Z");
    const offsetMinutes = timeZoneOffsetMinutes(clock.timeZone, noon);
    const at = (minute: number) =>
      new Date(noon.getTime() + (minute - offsetMinutes) * 60000).toISOString();
    const rule = country.breakRule;
    const pause = minutes > rule.overMinutes ? rule.minutes : 0;
    const duration = minutes + (rule.counts ? 0 : pause);
    const role = roles.find((r) => r.holderIds.includes(personId))!;
    const coversSlot =
      personId === staff[4] && weekdayOf(day) === weekdayOf(placeDay) && day < draft;
    // The rota takes quarter hours. Clock entries keep the exact month-end adjustment.
    const planned = Math.max(15, Math.round(duration / 15) * 15);
    await addRotaShift(tx, {
      personId,
      week: period,
      businessDay: day,
      area: role.id === kitchen.id && !coversSlot ? { kind: "station", id: kitchenId } : area,
      staffRoleId: role.id,
      startsAt: "12:00",
      endsAt: new Date(noon.getTime() + planned * 60000).toISOString().slice(11, 16),
    });
    if (day >= today) continue;
    entries.push({ personId, at: at(0), offsetMinutes, action: "clockIn" });
    if (pause) {
      const middle = Math.floor(minutes / 2);
      entries.push(
        { personId, at: at(middle), offsetMinutes, action: "breakStart" },
        { personId, at: at(middle + pause), offsetMinutes, action: "breakEnd" },
      );
    }
    entries.push({ personId, at: at(duration), offsetMinutes, action: "clockOut" });
  }
  for (const [period, versionId] of versions)
    if (period !== draft)
      await workforce.publishRoster(tx, { versionId, publishedByPersonId: administrator });
  for (const { action, ...event } of entries.sort((a, b) => a.at.localeCompare(b.at))) {
    const input = { ...event, nodeId, origin: jobOrigin("dashboard") };
    if (action === "clockIn") await workforce.clockIn(tx, { ...input, clock });
    else await workforce[action](tx, input);
  }
  const { finishedDays } = await readAttendanceManagerQueue(tx);
  // The queue breaks ties by generated person id. Keep the chain in staff order instead.
  finishedDays.sort(
    (a, b) => a.date.localeCompare(b.date) || staff.indexOf(a.personId) - staff.indexOf(b.personId),
  );
  await approveAttendanceDays(tx, {
    days: finishedDays,
    actorPersonId: administrator,
    nodeId,
    now: new Date(),
    origin: jobOrigin("dashboard"),
  });
}
