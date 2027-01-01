import {
  galicianMonthly,
  monthlyReminderCases,
} from "./testing/i18n/report-mail-expected-words.js";
import { expect, it } from "vitest";
import { CORE_MIGRATIONS, dayCutoverChanges, outgoingMail, withTransaction } from "@waitron/db";
import { seedNode, seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { eq } from "drizzle-orm";
import { persons, registerModulePermissions } from "@waitron/identity";
import { seedPersons, setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { jobOrigin } from "@waitron/shared";
import {
  executeAttendanceCommand,
  readAttendanceInbox,
  WORKFORCE_MIGRATIONS,
  WORKFORCE_PERMISSIONS,
  WorkforceBackend,
} from "@waitron/workforce";
import { attendanceJob, runAttendancePass } from "./attendance-loop.js";
import { markAttendanceSourceChanged } from "./attendance-source-changes.js";
import { monthlyHoursReminderMail } from "./monthly-hours-reminder.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS] });
const now = new Date("2026-02-04T12:00:00Z");

it.each(["send", "resolved", "moved", "proposal"])(
  "checks the monthly reminder at claim (%s)",
  async (mode) => {
    registerModulePermissions(WORKFORCE_PERMISSIONS);
    await seedVenue(suite.db, { name: "Madrid", timeZone: "Europe/Madrid", dayCutover: "00:00" });
    const nodeId = await seedNode(suite.db);
    const [worker, manager, revoked] = await seedPersons(suite.db, [
      { displayName: "Worker" },
      {
        displayName: "Manager",
        role: "supervisor",
        email: "manager@example.test",
        locale: "en-GB",
      },
      { displayName: "Other", role: "manager", email: "other@example.test" },
    ]);
    const backend = new WorkforceBackend();
    const origin = jobOrigin("dashboard");
    const event = { personId: worker!.id, nodeId, offsetMinutes: 60, origin };
    await withTransaction(suite.db, (tx) =>
      backend.clockIn(tx, { ...event, at: "2026-01-05T10:00:00Z" }),
    );
    if (mode === "proposal")
      await withTransaction(suite.db, async (tx) => {
        await backend.clockOut(tx, { ...event, at: "2026-01-05T15:00:00Z" });
        const versionId = await backend.createRosterVersion(tx, { period: "2026-01-05" });
        const startsAt = "2026-01-06T10:00:00Z",
          endsAt = "2026-01-06T15:00:00Z";
        const shift = await backend.addShift(tx, {
          versionId,
          personId: worker!.id,
          startsAt,
          endsAt,
          startsOffsetMinutes: 60,
          endsOffsetMinutes: 60,
        });
        await backend.publishRoster(tx, { versionId });
        await markAttendanceSourceChanged(tx, "shift", shift);
        await executeAttendanceCommand(tx, {
          nodeId,
          origin,
          now,
          requestedByPersonId: manager!.id,
          authorizedByPersonId: manager!.id,
          command: {
            action: "propose",
            personId: worker!.id,
            commandId: crypto.randomUUID(),
            expectedRevision: (await readAttendanceInbox(tx, worker!.id)).revision,
            changes: [
              { target: { missingKind: "in" }, at: startsAt, offsetMinutes: 60 },
              { target: { missingKind: "out" }, at: endsAt, offsetMinutes: 60 },
            ],
            reason: "Lunch service",
          },
        });
      });
    const deps = { db: suite.db, nodeId, now: () => now, isPrimary: () => true };
    const job = attendanceJob({ ...deps, maxSleepMs: 3_600_000, clockUnconfirmed: () => false });
    if (mode === "proposal") await runAttendancePass(deps);
    await job.pass({ now, signal: new AbortController().signal });
    const emails = (await suite.db.select().from(outgoingMail)).filter(
      (row) => row.kind === "monthly_hours_reminder",
    );
    await withTransaction(suite.db, async (tx) => {
      await setBuiltInRoleForTest(tx, revoked!.id, "staff");
      if (mode === "moved")
        await tx
          .insert(dayCutoverChanges)
          .values({ effectiveBusinessDay: "2026-02-05", dayCutover: "01:00:00" });
      if (mode === "resolved") await backend.clockOut(tx, { ...event, at: "2026-01-05T18:00:00Z" });
    });
    if (mode === "resolved") await runAttendancePass(deps);

    let outside: string | undefined;
    const owner = monthlyHoursReminderMail({
      outsideHostname: () => outside,
      signInMail: async () => true,
      venueLanguage: "es",
      managementOrigin: "https://box.test",
    });
    expect(owner.deliveryRule).toBe("venue_smtp");
    const mail = emails.find((row) => row.personId === manager!.id)!;
    const claim = await owner.claim(suite.db, mail, now);
    if (mode === "proposal") expect(claim).toMatchObject({ prepared: { count: 1 } });
    else if (mode === "send") {
      const other = emails.find((row) => row.personId === revoked!.id)!;
      expect(await owner.claim(suite.db, other, now)).toBeNull();
      expect(claim).toMatchObject({ recipient: "manager@example.test" });
      if (!claim || !("prepared" in claim)) throw new Error("Reminder was not claimed");
      expect(await owner.compose(claim.prepared, mail)).toEqual({
        subject: "Review hours for January 2026",
        html: expect.stringMatching(
          /Madrid<.*1 issue is open.*5 Feb 2026 00:00 CET.*href="https:\/\/box\.test\/hours\/month\/2026-01"[^>]*>Open Hours<\/a>/s,
        ),
        staffNotice: {
          class: "monthly_hours_reminder",
          displayName: "Madrid",
          locale: "en-GB",
          timeZone: "Europe/Madrid",
          expiresAt: mail.notAfter,
          facts: {
            periodStart: "2026-01-01",
            scheduledCloseAt: "2026-02-04T23:00:00.000Z",
            count: 1,
            hoursUrl: "https://box.test/hours",
          },
        },
        text: expect.stringMatching(
          /1 issue is open[\s\S]*5 Feb 2026 00:00 CET[\s\S]*\nOpen Hours\nhttps:\/\/box\.test\/hours\/month\/2026-01$/,
        ),
      });
      await suite.db
        .update(persons)
        .set({ passwordHash: "hash" })
        .where(eq(persons.id, manager!.id));
      outside = "staff.test";
      const remote = await owner.claim(suite.db, mail, now);
      if (!remote || !("prepared" in remote)) throw new Error("Missing reminder");
      expect((await owner.compose(remote.prepared, mail)).text).toContain(
        "https://staff.test/hours/month/2026-01",
      );
      outside = undefined;
      for (const [deadline, expiry] of [
        ["2026-02-05T12:00:00.000Z", "2026-02-04T23:00:00.000Z"],
        ["2026-02-04T22:00:00.000Z", "2026-02-04T22:00:00.000Z"],
      ] as const) {
        const retry = await owner.compose(claim.prepared, { ...mail, notAfter: deadline });
        expect(retry.staffNotice?.expiresAt).toBe(expiry);
      }
      for (const [regionalLocale, count, issue, action] of monthlyReminderCases) {
        await suite.db
          .update(persons)
          .set({ locale: regionalLocale })
          .where(eq(persons.id, manager!.id));
        const regional = await owner.claim(suite.db, mail, now);
        if (!regional || !("prepared" in regional)) throw new Error("Missing regional reminder");
        const reminder = await owner.compose({ ...regional.prepared, count }, mail);
        expect(reminder.staffNotice?.locale).toBe(regionalLocale);
        const { close } = regional.prepared;
        const april = await owner.compose(
          {
            ...regional.prepared,
            close: { ...close, period: { ...close.period, start: "2026-04-01" } },
          },
          mail,
        );
        expect(april.subject).toBe("Revisa les hores d’abril del 2026");
        expect(april.text).toContain("Les hores d’abril del 2026 es tanquen");
        expect(april.text).toContain(`\n${action} Hores\nhttps://box.test/hours/month/2026-04`);
        expect(reminder.subject).toBe("Revisa les hores de gener del 2026");
        expect(reminder.text).toBe(
          `Hi ha ${issue}. Les hores de gener del 2026 es tanquen el 5 de febr. 2026 00:00 CET.\n\n${action} Hores\nhttps://box.test/hours/month/2026-01`,
        );
      }
      await suite.db.update(persons).set({ locale: "gl-ES" }).where(eq(persons.id, manager!.id));
      const galician = await owner.claim(suite.db, mail, now);
      if (!galician || !("prepared" in galician)) throw new Error("Missing Galician reminder");
      expect(await owner.compose(galician.prepared, mail)).toMatchObject({
        ...galicianMonthly,
        staffNotice: { locale: "gl-ES" },
        html: expect.stringContaining('<html lang="gl-ES">'),
      });
      const spanish = await owner.compose({ ...claim.prepared, language: "es" }, mail);
      expect(spanish.subject).not.toBe("Review hours for January 2026");
      expect(spanish.text).toMatch(/Hay 1 asunto pendiente.*5 feb 2026 00:00 CET/);
    } else {
      expect(claim).toBeNull();
    }
  },
);
