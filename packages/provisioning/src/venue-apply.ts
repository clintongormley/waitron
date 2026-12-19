import {
  importAccessRoleMembership,
  ensureBuiltInRoles,
  registerModulePermissions,
} from "@waitron/identity";
import { createStarterStaffRole } from "@waitron/staffing";
import { requireCountryTimeZone } from "@waitron/country-packs";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull } from "drizzle-orm";
import {
  BUSINESS_DAY_SETTINGS,
  personStaffRoles,
  recordActivity,
  FIRST_DAY_START,
  dayCutoverChanges,
  readSettings,
  saveSettings,
  readVenueClock,
  readVenue,
  invoiceSeries,
  createVenueSettings,
  saveVenueFields,
  deviceProfiles,
  kitchenStations,
  VENUE_SETTINGS,
  nextStationColour,
  nodes,
  taxpayer,
  withTransaction,
  type Database,
  type Transaction,
  withFoldedPersonKeys,
} from "@waitron/db";
import {
  foldForUniqueness,
  listAdminHolders,
  persons,
  startManagementSession,
  endManagementSession,
} from "@waitron/identity";
import { createDeviceProfile, listDeviceProfiles } from "@waitron/layouts";
import {
  AppError,
  classifySavedTimeZone,
  businessDayAt,
  cutoverForBusinessDay,
  nodeId as brandNodeId,
  normaliseUuid,
} from "@waitron/shared";
import type { SeedReport, WaitronModule } from "@waitron/module";
import {
  moduleOperationFor,
  readOperationAuthority,
  withOperationAuthority,
  withPreparedModuleOperations,
  type ModuleOperations,
} from "@waitron/module";
import type { VenueAction } from "./venue-plan.js";
import { normalizeDayCutover } from "./venue-plan.js";
import "./errors.js";

export interface VenueApplyDeps {
  /** The connection to the TARGET database. */
  db: Database;
  /** The modules whose seeds a `seed-module` action may name — the enabled set, in the composition
   * list's order. */
  modules: readonly WaitronModule[];
  moduleInputs?: ReadonlyMap<string, InitialModuleInput>;
  // A signed outside consumption names these identities before the venue transaction begins.
  initialNodeId?: string;
  initialAdministratorId?: string;
  /** Optional configuration import that must commit or roll back with the freshly minted venue. */
  beforeCommit?: (tx: Transaction, result: VenueResult) => Promise<void>;
}

export interface InitialModuleInput {
  readonly eventId: string;
  readonly sourceId: string;
  readonly input: unknown;
}

export interface VenueResult {
  nodeId: string;
  /** The active series ids, in the plan's purpose order. */
  seriesIds: string[];
  /** One entry per `seed-module` action run, in plan order: the module and its one-line report. */
  seeded: readonly SeedReport[];
}

async function assertActionOrder(actions: readonly VenueAction[], db: Database): Promise<void> {
  let taxpayer = false;
  let venue = false;
  let node = false;
  let administrator = false;
  for (const action of actions) {
    switch (action.kind) {
      case "ensure-taxpayer":
        taxpayer = true;
        break;
      case "create-venue":
        if (!taxpayer) throw new Error("applyVenue: create-venue before ensure-taxpayer");
        venue = true;
        break;
      case "create-node":
        if (!venue) throw new Error("applyVenue: create-node before create-venue");
        node = true;
        break;
      case "seed-module":
        if (!node) throw new Error("applyVenue: seed-module before create-node");
        break;
      case "create-series":
        if (!node) throw new Error("applyVenue: create-series before create-node");
        break;
      case "seed-admin":
        administrator = true;
        break;
      case "seed-device-profiles":
        if (!administrator) {
          const [existing] = await listAdminHolders(db);
          if (existing === undefined)
            throw new Error("applyVenue: seed-device-profiles before seed-admin");
        }
        break;
    }
  }
  if (!node) throw new Error("applyVenue: plan is missing create-node");
}

export async function applyVenue(
  suppliedActions: readonly VenueAction[],
  deps: VenueApplyDeps,
): Promise<VenueResult> {
  const actions = structuredClone(suppliedActions);
  const modules = [...deps.modules];
  registerModulePermissions(modules.flatMap((module) => module.permissions ?? []));
  const ensure = actions.find((a) => a.kind === "ensure-taxpayer");
  if (ensure === undefined || ensure.kind !== "ensure-taxpayer") {
    throw new Error("applyVenue: plan is missing ensure-taxpayer");
  }
  for (const action of actions) {
    if (action.kind === "create-venue") {
      action.timeZone = requireCountryTimeZone(ensure.country, action.timeZone);
    }
  }
  const requireSavedZones = async (db: Database | Transaction): Promise<void> => {
    const saved = await readSettings(db, BUSINESS_DAY_SETTINGS);
    if (saved.revision > 0) {
      const zone = classifySavedTimeZone(saved.doc.timeZone);
      if (zone.kind !== "valid")
        throw new AppError("venue.time_zone_invalid", { reason: zone.kind });
    }
  };
  await requireSavedZones(deps.db);
  const inputs = new Map(
    [...(deps.moduleInputs ?? [])].map(([name, input]) => [name, { ...input }]),
  );
  const collecting = modules.filter(
    (module) =>
      module.operations !== undefined &&
      inputs.has(module.name) &&
      actions.some((action) => action.kind === "seed-module" && action.module === module.name),
  );
  if (collecting.length > 0 && !actions.some((action) => action.kind === "seed-admin"))
    throw new AppError("provisioning.initial_operator_required", {});
  await assertActionOrder(actions, deps.db);
  const initialNodeId = brandNodeId(deps.initialNodeId ?? randomUUID());
  const initialAdministratorId = normaliseUuid(
    deps.initialAdministratorId ?? randomUUID(),
    "PersonId",
  );
  const filingModule = actions.find((action) => action.kind === "create-node")?.filingModule;
  const seriesOwners = modules.filter((module) => module.provisioning?.seed?.series);
  if (seriesOwners.length > 1)
    throw new Error("applyVenue: only the filing module may own initial series");
  if (seriesOwners.some((module) => module.fiscal?.id !== filingModule)) {
    const existing = await readSettings(deps.db, VENUE_SETTINGS);
    if (existing.revision > 0) throw new AppError("provisioning.second_venue", {});
    throw new Error("applyVenue: only the filing module may own initial series");
  }
  const seriesOwner = seriesOwners[0];
  if (
    seriesOwner !== undefined &&
    !actions.some((action) => action.kind === "seed-module" && action.module === seriesOwner.name)
  )
    throw new Error("applyVenue: series owner is missing its seed action");
  const resolveSeries = seriesOwner?.provisioning?.seed?.series?.resolve;
  const seriesBases = actions
    .filter((action) => action.kind === "create-series")
    .map(({ code, purpose }) => ({ code, purpose }));

  const run = async (tx: Transaction, prepared: ModuleOperations): Promise<VenueResult> => {
    await requireSavedZones(tx);
    let venueCreated = false;
    let nodeId = "";
    let reusingVenue = false;
    let createdAdministrator: string | undefined;
    let starterJob: { id: string; name: string } | undefined;
    let kitchenProfileIds: string[] = [];
    const seeded: SeedReport[] = [];
    const seriesIds: string[] = [];

    for (const action of actions) {
      switch (action.kind) {
        case "ensure-taxpayer": {
          // The database holds ONE taxpayer, the row keyed `id = 1`. The untargeted
          // `on conflict do nothing` absorbs any re-run, same identity or not, so the read-back is
          // what tells the two apart. It compares with the same trim-and-upper-case `planVenue`
          // applies, so `es`/`ES` are the same taxpayer.
          await tx
            .insert(taxpayer)
            .values({
              id: 1,
              country: action.country,
              taxId: action.taxId,
              legalName: action.legalName,
              taxpayerDomicile: action.taxpayerDomicile ?? null,
            })
            .onConflictDoNothing();
          const stored = await tx
            .select({ country: taxpayer.country, taxId: taxpayer.taxId })
            .from(taxpayer)
            .where(eq(taxpayer.id, 1));
          const row = stored[0]!;
          const sameIdentity =
            row.country.trim().toUpperCase() === action.country.trim().toUpperCase() &&
            row.taxId.trim().toUpperCase() === action.taxId.trim().toUpperCase();
          if (!sameIdentity) {
            throw new AppError("provisioning.taxpayer_identity_mismatch", {});
          }
          break;
        }
        case "seed-admin": {
          const seededAdmin = await listAdminHolders(tx);
          if (seededAdmin.length === 0) {
            const [created] = await tx
              .insert(persons)
              .values(
                withFoldedPersonKeys({
                  id: initialAdministratorId,
                  displayName: action.displayName,
                  firstNames: action.firstNames,
                  lastNames: action.lastNames,
                  locale: action.locale,
                  pinHash: action.pinHash,
                  passwordHash: action.passwordHash,
                  email: action.email,
                  emailFolded: foldForUniqueness(action.email),
                  displayNameFolded: foldForUniqueness(action.displayName),
                }),
              )
              .returning({ id: persons.id });
            createdAdministrator = created!.id;
            await importAccessRoleMembership(
              tx,
              created!.id,
              (await ensureBuiltInRoles(tx))["admin"],
            );
            const staffRoleId = await createStarterStaffRole(tx, action.jobRoleName);
            await tx.insert(personStaffRoles).values({ personId: created!.id, staffRoleId });
            starterJob = { id: staffRoleId, name: action.jobRoleName };
          }
          break;
        }
        case "seed-device-profiles":
          if ((await readSettings(tx, VENUE_SETTINGS)).revision === 0)
            kitchenProfileIds = await seedDeviceProfiles(tx, action.profiles);
          break;
        case "create-venue": {
          const existing = await readSettings(tx, VENUE_SETTINGS);
          if (existing.revision > 0) {
            const row = await readVenue(tx);
            const clock = await readVenueClock(tx);
            const currentCutover = cutoverForBusinessDay(clock, businessDayAt(clock, new Date()));
            const matches =
              row.name === action.name &&
              JSON.stringify(row.invoiceLocales) === JSON.stringify(action.invoiceLocales) &&
              row.fiscalTerritory === action.fiscalTerritory &&
              row.addressLine1 === action.addressLine1 &&
              row.addressLine2 === action.addressLine2 &&
              row.postalCode === action.postalCode &&
              row.city === action.city &&
              row.province === action.province &&
              row.timeZone === action.timeZone &&
              currentCutover === normalizeDayCutover(action.dayCutover).slice(0, 5);
            if (!matches) {
              throw new AppError("provisioning.second_venue", {});
            }
            if (existing.doc.staffLanguage !== action.staffLanguage)
              await saveVenueFields(tx, { staffLanguage: action.staffLanguage }, null);
            venueCreated = true;
            reusingVenue = true;
            break;
          }
          venueCreated = true;
          await createVenueSettings(
            tx,
            {
              cloudVenueId: null,
              streamId: null,
              name: action.name,
              fiscalTerritory: action.fiscalTerritory,
              invoiceLocales: [...action.invoiceLocales],
              contentLanguages: null,
              defaultContentLanguage: null,
              holidayArea: null,
              privacyNoticeUrl: null,
              privacyEmail: null,
              addressLine1: action.addressLine1,
              addressLine2: action.addressLine2,
              postalCode: action.postalCode,
              city: action.city,
              province: action.province,
              bankAccount: null,
              staffLanguage: action.staffLanguage,
            },
            null,
          );
          await saveSettings(tx, BUSINESS_DAY_SETTINGS, {
            doc: { timeZone: action.timeZone },
            expectedRevision: 0,
            personId: null,
          });
          await tx.insert(dayCutoverChanges).values({
            effectiveBusinessDay: FIRST_DAY_START,
            dayCutover: normalizeDayCutover(action.dayCutover),
          });
          // A line with no more specific route fires to the default station; with no active
          // default, firing fails with `station.no_default`. So a fresh venue ships one.
          const [station] = await tx
            .insert(kitchenStations)
            .values({
              name: action.stationName,
              colour: await nextStationColour(tx),
              isDefault: true,
              active: true,
            })
            .returning({ id: kitchenStations.id });
          if (kitchenProfileIds.length > 0) {
            await tx
              .update(deviceProfiles)
              .set({ kitchenViews: { station: { stationIds: [station!.id], zoneIds: null } } })
              .where(inArray(deviceProfiles.id, kitchenProfileIds));
          }
          break;
        }
        case "create-node":
          // Ordering guards throw a plain Error, not an AppError: a malformed plan is a programming
          // bug, not operator input.
          if (!venueCreated) throw new Error("applyVenue: create-node before create-venue");
          if (reusingVenue) {
            const existing = await tx
              .select({
                id: nodes.id,
                name: nodes.name,
                filingModule: nodes.filingModule,
                taxModule: nodes.taxModule,
              })
              .from(nodes)
              .orderBy(nodes.id)
              .limit(1);
            if (
              existing[0] === undefined ||
              existing[0].name !== action.name ||
              existing[0].filingModule !== action.filingModule ||
              existing[0].taxModule !== action.taxModule
            ) {
              throw new AppError("provisioning.second_venue", {});
            }
            nodeId = existing[0].id;
            break;
          }
          nodeId = initialNodeId;
          await tx.insert(nodes).values({
            id: nodeId,
            name: action.name,
            filingModule: action.filingModule,
            taxModule: action.taxModule,
          });
          break;
        case "seed-module": {
          if (nodeId === "") throw new Error("applyVenue: seed-module before create-node");
          const seed = modules.find((m) => m.name === action.module)?.provisioning?.seed;
          if (seed === undefined) {
            throw new Error(
              `applyVenue: seed-module names ${action.module}, which is not in deps.modules or declares no seed`,
            );
          }
          if (reusingVenue) break;
          const node = { nodeId: brandNodeId(nodeId) };
          const input = inputs.get(action.module);
          let report: string;
          if (input === undefined) {
            report = await seed.run(tx, node, undefined, { staffLanguage: action.staffLanguage });
          } else {
            const operator = (await listAdminHolders(tx, { status: "active" })).find(
              (person) => person.id === createdAdministrator,
            );
            if (operator === undefined)
              throw new AppError("provisioning.initial_operator_required", {});
            const binding = Object.freeze({
              module: action.module,
              action: "setup",
              eventId: input.eventId,
              sourceId: input.sourceId,
              targetNodeId: nodeId,
            });
            const collected = moduleOperationFor(prepared, action.module, nodeId, "setup");
            if (collected === undefined) {
              report = await withOperationAuthority(binding, operator.id, (authority) =>
                seed.run(tx, node, Object.freeze({ input: input.input, binding, authority })),
              );
            } else {
              if (
                readOperationAuthority(collected.authority, collected.binding)?.operatorId !==
                operator.id
              )
                throw new AppError("provisioning.initial_operator_required", {});
              report = await seed.run(tx, node, collected);
              moduleOperationFor(prepared, action.module, nodeId, "setup");
            }
          }
          seeded.push({ module: action.module, report });
          break;
        }
        case "create-series": {
          if (nodeId === "") throw new Error("applyVenue: create-series before create-node");
          if (resolveSeries !== undefined) break;
          if (reusingVenue) {
            const existing = await tx
              .select({ id: invoiceSeries.id })
              .from(invoiceSeries)
              .where(
                and(
                  eq(invoiceSeries.nodeId, nodeId),
                  eq(invoiceSeries.code, action.code),
                  eq(invoiceSeries.purpose, action.purpose),
                ),
              );
            if (existing[0] === undefined) {
              throw new AppError("provisioning.second_venue", {});
            }
            seriesIds.push(existing[0].id);
            break;
          }
          const seriesId = randomUUID();
          const inserted = await tx
            .insert(invoiceSeries)
            .values({
              id: seriesId,
              nodeId,
              code: action.code,
              purpose: action.purpose,
            })
            .onConflictDoNothing({ target: [invoiceSeries.nodeId, invoiceSeries.code] })
            .returning({ id: invoiceSeries.id });
          // A collision returns no row; pushing `seriesId` anyway would name a row that does not
          // exist.
          if (inserted.length > 0) seriesIds.push(seriesId);
          break;
        }
      }
    }

    // The ordering guards fire only when a dependent action runs, so a plan that omits create-node
    // (with everything depending on it) reaches here with an empty id.
    if (nodeId === "") throw new Error("applyVenue: plan is missing create-node");
    if (resolveSeries !== undefined) {
      const references = (
        await resolveSeries(
          tx,
          { nodeId: brandNodeId(nodeId) },
          seriesBases.map((base) => ({ ...base })),
        )
      ).map((reference) => ({ ...reference }));
      const active = await tx
        .select({
          id: invoiceSeries.id,
          code: invoiceSeries.code,
          purpose: invoiceSeries.purpose,
        })
        .from(invoiceSeries)
        .where(and(eq(invoiceSeries.nodeId, nodeId), isNull(invoiceSeries.retiredAt)));
      if (
        seriesBases.length === 0 ||
        new Set(seriesBases.map((base) => base.purpose)).size !== seriesBases.length ||
        references.length !== seriesBases.length ||
        active.length !== references.length ||
        new Set(references.map((reference) => reference.id)).size !== references.length ||
        seriesBases.some(
          (base) =>
            references.filter((reference) => reference.purpose === base.purpose).length !== 1,
        ) ||
        references.some(
          (reference) =>
            !active.some(
              (row) =>
                row.id === reference.id &&
                row.code === reference.code &&
                row.purpose === reference.purpose,
            ),
        )
      )
        throw new AppError("provisioning.second_venue", {});
      seriesIds.push(
        ...seriesBases.map(
          (base) => references.find((reference) => reference.purpose === base.purpose)!.id,
        ),
      );
    }
    const result = { nodeId, seriesIds, seeded };
    await deps.beforeCommit?.(tx, result);
    if (createdAdministrator !== undefined && starterJob !== undefined) {
      const [held] = await tx
        .select()
        .from(personStaffRoles)
        .where(
          and(
            eq(personStaffRoles.personId, createdAdministrator),
            eq(personStaffRoles.staffRoleId, starterJob.id),
          ),
        );
      if (held)
        await recordActivity(tx, {
          kind: "job_role.member_added",
          subjectId: createdAdministrator,
          personId: null,
          data: { staffRoleId: starterJob.id, name: starterJob.name },
        });
    }
    for (const [name] of prepared) moduleOperationFor(prepared, name, nodeId, "setup");
    return result;
  };
  const transact = (prepared: ModuleOperations) =>
    withTransaction(deps.db, (tx) => run(tx, prepared));

  if (collecting.length === 0) return transact(new Map());
  const existingVenue = await readSettings(deps.db, VENUE_SETTINGS);
  if (existingVenue.revision > 0) return transact(new Map());
  const [existingAdministrator] = await listAdminHolders(deps.db);
  if (existingAdministrator !== undefined)
    throw new AppError("provisioning.initial_operator_required", {});
  // The seed checks that this planned operator is the newly inserted active administrator.
  const authorise = (index: number, operations: ModuleOperations): Promise<VenueResult> => {
    const module = collecting[index];
    if (module === undefined)
      return withPreparedModuleOperations(collecting, operations, initialNodeId, "setup", transact);
    const input = inputs.get(module.name)!;
    const binding = Object.freeze({
      module: module.name,
      action: "setup",
      eventId: input.eventId,
      sourceId: input.sourceId,
      targetNodeId: initialNodeId,
    });
    return withOperationAuthority(binding, initialAdministratorId, (authority) => {
      const next = new Map(operations);
      next.set(module.name, { input: input.input, binding, authority });
      return authorise(index + 1, next);
    });
  };
  return authorise(0, new Map());
}

async function seedDeviceProfiles(
  tx: Transaction,
  profiles: Extract<VenueAction, { kind: "seed-device-profiles" }>["profiles"],
): Promise<string[]> {
  const existing = new Set((await listDeviceProfiles(tx)).map((p) => p.name));
  const toCreate = profiles.filter((p) => !existing.has(p.name));
  if (toCreate.length === 0) return [];

  const admin = await listAdminHolders(tx);
  const personId = admin[0]?.id;
  if (personId === undefined) {
    throw new Error("applyVenue: seed-device-profiles before seed-admin");
  }
  const session = await startManagementSession(tx, { personId, method: "setup" });
  const kitchenProfileIds: string[] = [];
  for (const profile of toCreate) {
    const created = await createDeviceProfile(tx, {
      managementSessionId: session.token,
      name: profile.name,
      formFactor: profile.formFactor,
      capabilities: profile.capabilities,
      inactivityTimeoutSeconds: profile.inactivityTimeoutSeconds,
    });
    if (profile.formFactor === "kds") kitchenProfileIds.push(created.id);
    if (profile.starter !== null)
      await tx
        .update(deviceProfiles)
        .set({ starter: profile.starter })
        .where(eq(deviceProfiles.id, created.id));
  }
  await endManagementSession(tx, session.token, "operation_finished");
  return kitchenProfileIds;
}
