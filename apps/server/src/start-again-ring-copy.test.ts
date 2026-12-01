import { cp, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { afterEach, expect, it, vi } from "vitest";
import {
  getCredential,
  loadKeyRing,
  putCredential,
  readNodeSigningKey,
  sealNodeSigningKeyTx,
  type KeyRing,
} from "@waitron/credentials";
import { openVenueDatabase, withNodeTransaction, withTransaction } from "@waitron/db";
import { endorseKey, generateNodeKeyPair } from "@waitron/membership";
import { applyMigrations, manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  chooseStartAgainLeftovers,
  START_AGAIN_SET_ASIDE_DIR,
  surveyStartAgainLeftovers,
} from "@waitron/provisioning";
import {
  START_AGAIN_ADMIN_PASSWORD,
  startAgainAttempt,
} from "@waitron/provisioning/testing/start-again-attempt";
import { isAppError } from "@waitron/shared";
import { adoptFromPrimary } from "./adopt.js";
import { ensureBoxSecrets, writeCredentialsRing } from "./box-secrets.js";
import { loadBoxEnv } from "./box-env.js";
import { parseEnvFile } from "./env-file.js";
import type { MirrorBundle } from "./mirror-bundle.js";
import { writeModuleConfig } from "./module-config.js";
import { generateStandbyIdentity } from "./reserved-identity.js";
import { mountSetup } from "./setup-api.js";
import { type SetupDeps } from "./setup-api-deps.js";
import { spareStoreUrl } from "./box-name.js";
import { approvedJoinAttempt, finishJoining } from "./testing/setup-join.js";
import { createSetupOperationStore } from "./setup-operation.js";
import { writeTradingEnv } from "./trading-config.js";
import { MAIN_AUTHORITY } from "./testing/main-authority.js";
import { PAIR_BUNDLE_FIELDS } from "./testing/pair-bundle.js";

vi.mock("./modules.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./modules.js")>();
  return {
    ...actual,
    ALL_MODULES: actual.ALL_MODULES.map((module) =>
      module.name === "fiscal-verifactu" ? { ...module, operations: undefined } : module,
    ),
  };
});

const MOVED_NODE_ID = "44444444-4444-4444-8444-444444444444";
const PRIMARY_NODE_ID = "22222222-2222-4222-8222-222222222222";
const PRIMARY_KEYS = generateNodeKeyPair();
const SUMUP = {
  apiKey: "sup_sk_moved",
  merchantCode: "MABC123",
};
const BUNDLE: Omit<MirrorBundle, "reservedIdentity"> = {
  designated: { nodeId: PRIMARY_NODE_ID },
  taxpayer: { country: "ES", taxId: "80000001K" },
  primaryNode: { name: "Caja 1", filingModule: "fiscal-verifactu", taxModule: null },
  environment: "preproduction",
  boxHostname: "waitron.local",
  boxCaPem: MAIN_AUTHORITY.caCertPem,
  ...PAIR_BUNDLE_FIELDS,

  moduleOverrides: {},
  primaryPublicKey: PRIMARY_KEYS.publicKey,
  credentialsRing: { key: Buffer.alloc(32, 6).toString("base64"), version: 1 },
  backupSettings: null,
  boxCaKeyPem: MAIN_AUTHORITY.caKeyPem,
};

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
async function scratch(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "start-again-ring-copy-"));
  dirs.push(dir);
  return dir;
}

const migrate = (venueDir: string) =>
  applyMigrations(venueDir, migrationOptionsFor(manifestSets(), null));
const ringIn = async (path: string): Promise<KeyRing> =>
  loadKeyRing(parseEnvFile(await readFile(path, "utf8")));

type Adopt = NonNullable<SetupDeps["adoptJoined"]>;

/**
 * The real Join and Finish joining routes over the real `adoptFromPrimary`; the main box and its
 * approval are stubs.
 */
async function joinAsSpare(stateDir: string, venueDir: string): Promise<void> {
  await migrate(venueDir);
  const store = await openVenueDatabase(venueDir);
  try {
    // What the new box holds once the main box approved its join.
    const identity = generateStandbyIdentity();
    const bundle: MirrorBundle = {
      ...BUNDLE,
      reservedIdentity: {
        modules: {
          "fiscal-verifactu": {
            nif: "90000001K",
            idSistemaInformatico: "WS",
            numeroInstalacion: 7,
          },
        },
        series: [{ code: "SA-7", purpose: "standard" }],
        endorsement: endorseKey(
          identity.nodeId,
          identity.publicKey,
          PRIMARY_NODE_ID,
          PRIMARY_KEYS.privateKey,
        ),
      },
    };
    const adopt: Adopt = async (joined, hooks) =>
      adoptFromPrimary(
        {
          ownerDb: store.venue,
          ownerNode: store.node,
          environmentKeys: {},
          ring: await ringIn(join(stateDir, "secrets.env")),
          assertStartsWith: () => {},
          environment: "preproduction",
          persistTrading: async (cfg) => {
            await writeTradingEnv(stateDir, cfg);
          },
          persistBackupSettings: async () => {},
          persistModuleConfig: async (config) => {
            await writeModuleConfig(store.venue, config, null);
          },
          persistCredentialsRing: (ring) => writeCredentialsRing(stateDir, ring),
          stateDir,
          database: venueDir,
          listIpv4: () => [],
          now: () => new Date(),
        },
        joined,
        hooks,
      );
    const app = new Hono();
    mountSetup(
      app,
      {
        environment: "preproduction",
        operations: createSetupOperationStore(stateDir),
        joinAttempt: approvedJoinAttempt(() => ({
          identity,
          bundle,
          storeUrl: spareStoreUrl("https://standby.example", identity.nodeId, 7443),
          contactUrl: "https://standby.example",
        })),
        adoptJoined: adopt,
        requestRestart: vi.fn(),
      },
      () => {},
    );
    const response = await finishJoining(app);
    expect(response.status).toBe(200);
    expect((await createSetupOperationStore(stateDir).read())?.phase).toBe("complete");
  } finally {
    await store.close();
  }
}

/** Opens a copy of the moved venue folder and reads its two sealed rows with `ring`. */
async function readMoved(movedVenue: string, ring: KeyRing) {
  const copy = join(await scratch(), "venue");
  await cp(movedVenue, copy, { recursive: true });
  const store = await openVenueDatabase(copy);
  try {
    const attempt = async <T>(read: () => Promise<T>) =>
      read().then(
        (value) => ({ value }),
        (error: unknown) => ({ code: isAppError(error) ? error.code : String(error) }),
      );
    return {
      signingKey: await attempt(() => readNodeSigningKey(store.node, ring, MOVED_NODE_ID)),
      sumup: await attempt(() =>
        withTransaction(store.venue, (tx) =>
          getCredential(tx, ring, { purpose: "payments.sumup" }),
        ),
      ),
    };
  } finally {
    await store.close();
  }
}

it("after a Move and a completed join as a spare, the moved rows open with the ring copied beside them, and not with the box's live ring", async () => {
  const attempt = await startAgainAttempt(await scratch());
  const { stateDir, venueDir } = attempt.roots;
  await ensureBoxSecrets({ stateDir, hostnames: ["localhost"], now: () => new Date() });
  const ownRingFile = await readFile(join(stateDir, "secrets.env"));
  const ownRing = await ringIn(join(stateDir, "secrets.env"));
  const signing = generateNodeKeyPair();
  await migrate(venueDir);
  const found = await openVenueDatabase(venueDir);
  try {
    await withNodeTransaction(found.node, (tx) =>
      sealNodeSigningKeyTx(tx, ownRing, MOVED_NODE_ID, signing.privateKey),
    );
    await withTransaction(found.venue, (tx) =>
      putCredential(tx, ownRing, { personId: null, purpose: "payments.sumup", value: SUMUP }),
    );
  } finally {
    await found.close();
  }
  const survey = await surveyStartAgainLeftovers(attempt.roots);
  if (survey?.kind !== "choice") throw new Error(`expected choice, got ${JSON.stringify(survey)}`);
  const chosen = await chooseStartAgainLeftovers({
    roots: attempt.roots,
    password: START_AGAIN_ADMIN_PASSWORD,
    choice: "move",
    listed: survey.digest,
    now: () => new Date(),
    environmentKeys: {},
  });
  if (chosen.choice !== "move") throw new Error("expected a Move");
  const stemFolder = join(stateDir, chosen.setAside.state, "..");
  const movedVenue = join(stateDir, chosen.setAside.venue);
  expect(chosen.setAside.venue.startsWith(`${START_AGAIN_SET_ASIDE_DIR}/`)).toBe(true);

  await joinAsSpare(stateDir, venueDir);

  const liveRingFile = await readFile(join(stateDir, "secrets.env"));
  expect(liveRingFile.equals(ownRingFile)).toBe(false);
  const copied = join(stemFolder, "secrets.env");
  expect((await readFile(copied)).equals(ownRingFile)).toBe(true);
  expect(await readMoved(movedVenue, await ringIn(copied))).toEqual({
    signingKey: { value: signing.privateKey },
    sumup: { value: SUMUP },
  });
  // Control: the ring the box now runs on is the main box's, and opens neither row.
  expect(await readMoved(movedVenue, await ringIn(join(stateDir, "secrets.env")))).toEqual({
    signingKey: { code: "credentials.decrypt_failed" },
    sumup: { code: "credentials.decrypt_failed" },
  });
});

const ENV_RING = {
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 3).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
};

/** A Move of a box whose rows were sealed under `ring`, choosing with the environment's key variables. */
async function moveSealedUnder(
  attempt: Awaited<ReturnType<typeof startAgainAttempt>>,
  ring: KeyRing,
  environmentKeys: Record<string, string>,
) {
  const { stateDir, venueDir } = attempt.roots;
  const signing = generateNodeKeyPair();
  await migrate(venueDir);
  const found = await openVenueDatabase(venueDir);
  try {
    await withNodeTransaction(found.node, (tx) =>
      sealNodeSigningKeyTx(tx, ring, MOVED_NODE_ID, signing.privateKey),
    );
    await withTransaction(found.venue, (tx) =>
      putCredential(tx, ring, { personId: null, purpose: "payments.sumup", value: SUMUP }),
    );
  } finally {
    await found.close();
  }
  const survey = await surveyStartAgainLeftovers(attempt.roots);
  if (survey?.kind !== "choice") throw new Error(`expected choice, got ${JSON.stringify(survey)}`);
  const chosen = await chooseStartAgainLeftovers({
    roots: attempt.roots,
    password: START_AGAIN_ADMIN_PASSWORD,
    choice: "move",
    listed: survey.digest,
    now: () => new Date(),
    environmentKeys,
  });
  if (chosen.choice !== "move") throw new Error("expected a Move");
  return {
    signing,
    copied: join(stateDir, chosen.setAside.state, "..", "secrets.env"),
    movedVenue: join(stateDir, chosen.setAside.venue),
  };
}

it("on a box whose environment sets a vault key other than secrets.env's, the Move's ring copy opens the rows a trading start sealed, and secrets.env's ring does not", async () => {
  const attempt = await startAgainAttempt(await scratch());
  const { stateDir } = attempt.roots;
  await ensureBoxSecrets({ stateDir, hostnames: ["localhost"], now: () => new Date() });
  const fileRingFile = await readFile(join(stateDir, "secrets.env"));
  const tradingRing = loadKeyRing(await loadBoxEnv(ENV_RING, stateDir));

  const { signing, copied, movedVenue } = await moveSealedUnder(attempt, tradingRing, ENV_RING);

  expect(await readMoved(movedVenue, await ringIn(copied))).toEqual({
    signingKey: { value: signing.privateKey },
    sumup: { value: SUMUP },
  });
  expect((await stat(copied)).mode & 0o777).toBe(0o600);
  expect((await readFile(join(stateDir, "secrets.env"))).equals(fileRingFile)).toBe(true);
  expect(await readMoved(movedVenue, await ringIn(join(stateDir, "secrets.env")))).toEqual({
    signingKey: { code: "credentials.decrypt_failed" },
    sumup: { code: "credentials.decrypt_failed" },
  });
});

it("with no secrets.env but a vault key in the environment, the Move's ring copy holds the environment's ring", async () => {
  const attempt = await startAgainAttempt(await scratch());
  const tradingRing = loadKeyRing(await loadBoxEnv(ENV_RING, attempt.roots.stateDir));

  const { signing, copied, movedVenue } = await moveSealedUnder(attempt, tradingRing, ENV_RING);

  expect(parseEnvFile(await readFile(copied, "utf8"))).toEqual(ENV_RING);
  expect(await readMoved(movedVenue, await ringIn(copied))).toEqual({
    signingKey: { value: signing.privateKey },
    sumup: { value: SUMUP },
  });
});

const FILE_KEY = Buffer.alloc(32, 4).toString("base64");

it.each([
  [
    "a key in secrets.env holding a `#`, with only the version from the environment",
    `WAITRON_CREDENTIALS_KEY=${FILE_KEY.slice(0, 10)}#${FILE_KEY.slice(10)}\n`,
    { WAITRON_CREDENTIALS_KEY_VERSION: "2" },
  ],
  [
    "an environment key holding a line break",
    `WAITRON_CREDENTIALS_KEY=${FILE_KEY}\n`,
    {
      WAITRON_CREDENTIALS_KEY: `${ENV_RING.WAITRON_CREDENTIALS_KEY.slice(0, 10)}\n${ENV_RING.WAITRON_CREDENTIALS_KEY.slice(10)}`,
    },
  ],
] as const)(
  "the Move's ring copy opens the rows a trading start sealed: %s",
  async (_case, file, environmentKeys) => {
    const attempt = await startAgainAttempt(await scratch());
    const { stateDir } = attempt.roots;
    await writeFile(join(stateDir, "secrets.env"), file, { mode: 0o600 });
    const tradingRing = loadKeyRing(await loadBoxEnv(environmentKeys, stateDir));

    const { signing, copied, movedVenue } = await moveSealedUnder(
      attempt,
      tradingRing,
      environmentKeys,
    );

    expect(await readMoved(movedVenue, await ringIn(copied))).toEqual({
      signingKey: { value: signing.privateKey },
      sumup: { value: SUMUP },
    });
  },
);
