// Inserts directly: a seed script has no management session.

import {
  deviceProfiles,
  deviceProfileAdmissionRoles,
  personStaffRoles,
  withFoldedPersonKeys,
} from "@waitron/db";
import { starterName } from "@waitron/country-packs";
import { DEMO_JOB_ROLE_NAMES } from "@waitron/provisioning";
import { createStarterStaffRole } from "@waitron/staffing";
import type { SeedLocale } from "./locale.js";
import type { Transaction } from "@waitron/db";
import {
  importAccessRoleMembership,
  ensureBuiltInRoles,
  hashPassword,
  hashPin,
  persons,
} from "@waitron/identity";
import { DEMO_PIN, DEMO_DASHBOARD_PASSWORD } from "./credentials.js";
import type { DemoDataSet } from "./data-set.js";

export interface SeedStaffInput {
  dataSet: DemoDataSet;
  locale?: SeedLocale;
}

export async function seedStaff(tx: Transaction, { dataSet, locale = "en" }: SeedStaffInput) {
  const staffIds: string[] = [];
  const roles = new Map<string, string>();
  for (const name of ["Waiter", "Kitchen", "Manager on duty"])
    roles.set(
      name,
      await createStarterStaffRole(tx, starterName(DEMO_JOB_ROLE_NAMES, name, locale)),
    );
  const pinHash = hashPin(DEMO_PIN);
  for (const person of dataSet.staff) {
    const passwordHash = person.dashboardLogin ? hashPassword(DEMO_DASHBOARD_PASSWORD) : null;
    const [created] = await tx
      .insert(persons)
      .values(
        withFoldedPersonKeys({
          displayName: person.displayName,
          firstNames: person.firstNames,
          lastNames: person.lastNames,
          pinHash,
          passwordHash,
          email: person.email,
        }),
      )
      .returning({ id: persons.id });
    staffIds.push(created!.id);
    await importAccessRoleMembership(tx, created!.id, (await ensureBuiltInRoles(tx))[person.role]);
    for (const name of person.jobRoles) {
      await tx
        .insert(personStaffRoles)
        .values({ personId: created!.id, staffRoleId: roles.get(name)! });
    }
  }
  for (const profile of await tx
    .select({ id: deviceProfiles.id, formFactor: deviceProfiles.formFactor })
    .from(deviceProfiles)) {
    if (profile.formFactor === "kds") continue;
    await tx.insert(deviceProfileAdmissionRoles).values(
      ["Waiter", "Manager on duty"].map((name) => ({
        deviceProfileId: profile.id,
        staffRoleId: roles.get(name)!,
      })),
    );
  }
  const shiftRoles = new Map(
    staffIds.map((id, index) => {
      const jobs = dataSet.staff[index]!.jobRoles;
      const job = jobs.includes("Manager on duty") ? "Manager on duty" : jobs[0]!;
      return [id, roles.get(job)!] as const;
    }),
  );
  return { staffIds, shiftRoles };
}
