import { WAITRON_LAYOUTS } from "./disk-state.mjs";
import { stripVTControlCharacters } from "node:util";

export function bootstrapSucceeded(serial) {
  const plain = stripVTControlCharacters(serial);
  return (
    plain.includes('"action":"restart"') &&
    !dockerStarted(plain) &&
    !plain.includes("B3_INSTALLED:") &&
    !/B3_DISK_START:[^\r\n]*"status":[1-9]|disk_start\.refused/.test(plain)
  );
}

export function dockerStarted(serial) {
  return /(?:Starting|Started|Listening on)(?:\s+Docker\b|[^\r\n]*docker\.(?:service|socket)\b)/.test(
    stripVTControlCharacters(serial),
  );
}

export function bootHasOrderingCycle(serial) {
  return /Found ordering cycle|to break ordering cycle|Ordering cycle found/.test(
    stripVTControlCharacters(serial),
  );
}

/** Compare the artifact and guest evidence before accepting a recipe boot. */
export function recipeFailures(expected, observed) {
  const failures = [];
  if (observed.uuid !== expected.uuid) failures.push("root-uuid");
  if (observed.hashBefore !== expected.sha256 || observed.hashAfter !== expected.sha256)
    failures.push("artifact");
  return [...failures, ...bootFailures(expected, observed)];
}

function bootFailures(expected, observed) {
  const failures = [];
  for (const [name, image] of Object.entries(expected.images)) {
    if (observed.images?.[name] !== image) failures.push(`image:${name}`);
  }
  for (const name of ["app", "print-agent", "mailpit", "tunnel"]) {
    if (observed.services?.[name] !== "running") failures.push(`service:${name}`);
  }
  const status = observed.status;
  if (
    typeof status !== "object" ||
    status === null ||
    Array.isArray(status) ||
    status.provisioned !== false ||
    status.environment !== "preproduction" ||
    status.installationOrigin !== "usb" ||
    JSON.stringify(status.needs) !== '["venue"]' ||
    ["developmentMode", "operation", "operationBlocked"].some((key) => Object.hasOwn(status, key))
  )
    failures.push("setup-status");
  return failures;
}

/** Whether every chip key is bound to all five start registers. */
export const chipKeysSealed = ({ tpmSlots, tpmPcrs }) =>
  tpmPcrs?.length === tpmSlots &&
  tpmPcrs.every((registers) => JSON.stringify(registers) === "[5,7,8,9,15]");

const startedNotLocked = (disk) =>
  disk?.action === "ready" &&
  disk.notLocked === true &&
  disk.openedBy === "bootstrap" &&
  disk.emptyPassword === true &&
  disk.tpmSlots === 0 &&
  disk.keySlots === 1;

const startedLocked = (disk) =>
  disk?.action === "ready" &&
  disk.openedBy === "chip" &&
  disk.emptyPassword === false &&
  [1, 2].includes(disk.tpmSlots) &&
  disk.keySlots === disk.tpmSlots + 1 &&
  chipKeysSealed(disk);

/** `notLocked` names the one case that installs a disk anybody can open. */
export function installedFailures(
  expected,
  installedUuid,
  first,
  again,
  { notLocked = false } = {},
) {
  const failures = [];
  for (const boot of [first, again]) {
    failures.push(...bootFailures(expected, boot));
    // The host formatter already refuses an address on a disconnected link.
    if (
      boot.network?.ok !== true ||
      !Object.values(boot.networkInterfaces ?? {})
        .flat()
        .some((entry) => entry.internal === false && entry.address === boot.network.wired?.address)
    )
      failures.push("host-network");
    if (
      Object.entries({ scan: "no_wifi", join: "no_wifi", forget: "not_saved" }).some(
        ([verb, reason]) =>
          boot.networkOperations?.[verb]?.ok !== false ||
          boot.networkOperations[verb].reason !== reason,
      )
    )
      failures.push("host-network-operations");
    if (
      ["savedCopy", "forgotten", "measuredUnchanged", "startupCopy"].some(
        (key) => boot.networkReconcile?.[key] !== true,
      )
    )
      failures.push("host-network-reconcile");
    if (["created", "changed", "deleted"].some((key) => boot.networkMonitor?.[key] !== true))
      failures.push("host-network-monitor");
    if (!installedUuid || installedUuid === expected.uuid || boot.uuid !== installedUuid)
      failures.push("root-uuid");
    if (!boot.luksUuid || boot.luksUuid === boot.uuid || boot.luksUuid !== first.luksUuid)
      failures.push("luks-uuid");
    if (
      boot.luksVersion !== "2" ||
      boot.luksSubsystem !== WAITRON_LAYOUTS[0].subsystem ||
      boot.dataPartition?.type?.toLowerCase() !== WAITRON_LAYOUTS[0].typeGuid ||
      boot.dataPartition?.name !== WAITRON_LAYOUTS[0].partitionName
    )
      failures.push("disk-markers");
    if (!(notLocked ? startedNotLocked : startedLocked)(boot.disk)) failures.push("disk-startup");
    const sizes = boot.partitionBytes;
    if (
      sizes?.length !== 3 ||
      sizes[0] !== 536870912 ||
      sizes[1] !== 1073741824 ||
      sizes[2] < 10737418240
    )
      failures.push("partitions");
    if (boot.writerAbsent !== true) failures.push("installer-present");
    if (
      JSON.stringify([...boot.areas].sort()) !==
      '["@host-state","@images","@logs","@opt","@rootfs-a","@volumes"]'
    )
      failures.push("areas");
  }
  if (!first.machineId || first.machineId !== again.machineId) failures.push("machine-id");
  if (!first.ca || first.ca !== again.ca) failures.push("ca");
  return [...new Set(failures)];
}

// The console's login prompt has no line end, so a marker can stand right behind it.
export function rigLine(serial, prefix) {
  return stripVTControlCharacters(serial)
    .split(/\r?\n/)
    .slice(0, -1)
    .map((line) => line.replace(/^\S+ login: /, ""))
    .find((line) => line.startsWith(prefix))
    ?.slice(prefix.length);
}

/** Shell text that prints one digest over `files`, or no marker when any of them cannot be read.
 * It goes into a systemd unit, so it uses no shell variables. */
export function bootMeasurement(files) {
  return `if sha256sum ${files} >/dev/null; then echo B3_MEASURED:$(sha256sum ${files} | sha256sum | cut -d" " -f1); fi`;
}

export function installSucceeded(serial) {
  return /unit=waitron-dev-install [^\r\n]*res=success(?:'|\s)/.test(serial);
}
