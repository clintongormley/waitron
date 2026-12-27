import { readdirSync, readFileSync, realpathSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { partitionPath } from "./installer-name-notice.mjs";
import { readInstallerDrive } from "./installer-drive.mjs";
import { storageCommand } from "./storage-host.mjs";

function requireClear(value) {
  if (!value) throw new Error("Unclear drive inventory");
}

function attribute(file) {
  try {
    return readFileSync(file, "utf8").trim();
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function attachment(row, device) {
  const { kname, tran, rm, hotplug } = row;
  if (tran === "usb" || /\/usb\d+\//.test(device)) return "external";
  const mmc = /^mmcblk\d+$/.test(kname);
  const type = mmc ? attribute(join(device, "type")) : null;
  if (type === "SD") return "external";
  // A virtual NVMe subsystem hides the controller’s physical connection.
  if (device.includes("/virtual/nvme-subsystem/")) return "unknown";
  if (rm !== false || hotplug !== false) return "unknown";
  for (let dir = device; dir !== dirname(dir); dir = dirname(dir)) {
    if (attribute(join(dir, "removable")) === "removable") return "unknown";
  }
  if (tran === "nvme" && /^nvme\d+n\d+$/.test(kname)) return "internal";
  if (tran === "sata" && /^sd[a-z]+$/.test(kname)) return "internal";
  if (mmc && type === "MMC" && (!tran || tran === "mmc")) return "internal";
  return "unknown";
}

function partitions(disk, rows) {
  const paths = {};
  for (const row of rows) {
    if (row.type !== "part" || row.pkname !== disk.kname) continue;
    const number = Number(/(\d+)$/.exec(row.path)?.[1]);
    requireClear(
      Number.isSafeInteger(number) &&
        number > 0 &&
        !paths[number] &&
        row.path === partitionPath(disk.path, number),
    );
    paths[number] = row.path;
  }
  return paths;
}

/** Read before removing the stick. Run separately from the controls while checking blank drives. */
export function readInstallerInventory({
  sourceRoot = "/run/systemd/volatile-root",
  byId = "/dev/disk/by-id",
  sysBlock = "/sys/class/block",
  run,
  compare,
} = {}) {
  const source = realpathSync(sourceRoot);
  const list = run ?? storageCommand();
  const rows = JSON.parse(
    list("lsblk", ["--json", "--list", "--output", "KNAME,PKNAME,PATH,TYPE,TRAN,RM,HOTPLUG"]),
  ).blockdevices;
  const boot = rows.filter((row) => row.type === "part" && row.path === source);
  requireClear(boot.length === 1 && boot[0].pkname);
  const drives = rows.filter(
    (row) =>
      row.type === "disk" &&
      !/^(?:mmcblk\d+(?:boot\d+|gp\d+|rpmb)|mtdblock\d+)$/.test(row.kname) &&
      existsSync(join(sysBlock, row.kname, "device")),
  );
  requireClear(drives.filter((row) => row.kname === boot[0].pkname).length === 1);
  const ids = new Map();
  for (const id of readdirSync(byId).sort()) {
    const target = realpathSync(join(byId, id));
    if (!ids.has(target)) ids.set(target, id);
  }
  const inventory = drives.map((row) => {
    const { path, kname } = row;
    const diskId = ids.get(path);
    requireClear(diskId);
    const kind =
      kname === boot[0].pkname
        ? "installer"
        : attachment(row, realpathSync(join(sysBlock, kname, "device")));
    return {
      path,
      partitionPaths: partitions(row, rows),
      ...readInstallerDrive({ path, diskId, attachment: kind }, run, byId, compare),
    };
  });
  for (const { path, observation } of inventory)
    requireClear(realpathSync(join(byId, observation.diskId)) === path);
  return inventory;
}
