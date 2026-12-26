import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const SHA256 = 0x000b;
const GRUB_ENTRY = 0x0d;
const LINUX_ENTRY = 0x06;
const RECORD_SIGNATURE = "Spec ID Event03\0";

const MENU_FILE = /^\([^()]+\)\/EFI\/BOOT\/grub\.cfg$/i;
// The commands of the box's start menu (deploy/box/install-dev.sh). They are the same whichever
// system starts, so the other system's sum repeats them as recorded.
const MENU_COMMANDS = [
  /^search --no-floppy --fs-uuid --set=root [0-9a-f-]{36}$/,
  /^load_env --skip-sig --file \/usual\.env usual$/,
  /^load_env --skip-sig --file \/once\.env once$/,
  /^unset once$/,
  /^save_env --file \/once\.env once$/,
];
const SYSTEM_START = /^grub_cmd: source \/([ab])\/start\.cfg$/;
// Only options GRUB passes on unchanged: no quotes, wildcards or variables other than $start.
const START_CFG =
  /^linux (\/\$start\/vmlinuz(?: (?:[\w@=.,:/+-]|\$start(?!\w))+)+)\nif initrd \/\$start\/initrd\.img; then boot; fi\n$/;

/**
 * @typedef {{recordPath?:string, registersPath?:string, bootRoot?:string, hashFile?:(path:string)=>Promise<string>}} StartRecordOptions
 * @typedef {{system:'a'|'b', registers:{8:string, 9:string}}} SystemRegisters
 * @typedef {{register:number, type:number, label:string, digest:string}} Entry
 */

/** @param {'unreadable'|'unknown_entry'|'changed'|'registers'|'start_cfg'} reason */
const refused = (reason) =>
  Object.assign(new Error("start_record.refused"), { code: "start_record.refused", reason });

/** @param {string|Uint8Array} bytes */
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** @param {string} path */
export async function hashFile(path) {
  const hash = createHash("sha256");
  for await (const bytes of createReadStream(path)) hash.update(bytes);
  return hash.digest("hex");
}

/**
 * The entries of registers 8 and 9, in the order the chip took them.
 * @param {Buffer} record
 * @returns {Entry[]}
 */
function readEntries(record) {
  let offset = 0;
  const bytes = (length) => {
    const end = offset + length;
    if (end > record.length) throw refused("unreadable");
    const part = record.subarray(offset, end);
    offset = end;
    return part;
  };
  const uint16 = () => bytes(2).readUInt16LE();
  const uint32 = () => bytes(4).readUInt32LE();

  // The first entry has the older layout: a register, a type and one 20-byte hash.
  bytes(28);
  const header = bytes(uint32());
  if (header.toString("latin1", 0, 16) !== RECORD_SIGNATURE) throw refused("unreadable");
  const afterHeader = offset;
  offset = afterHeader - header.length + 24;
  const digestSizes = new Map(Array.from({ length: uint32() }, () => [uint16(), uint16()]));
  offset = afterHeader;

  const entries = [];
  while (offset < record.length) {
    const register = uint32();
    const type = uint32();
    const digests = new Map();
    for (let left = uint32(); left > 0; left -= 1) {
      const algorithm = uint16();
      const size = digestSizes.get(algorithm);
      if (size === undefined) throw refused("unreadable");
      digests.set(algorithm, bytes(size).toString("hex"));
    }
    const data = bytes(uint32());
    if (register !== 8 && register !== 9) continue;
    // Linux puts a tag and a length of four bytes each before its text.
    const text = type === LINUX_ENTRY ? data.subarray(8) : data;
    entries.push({
      register,
      type,
      label: text.toString("latin1").replace(/\0$/, ""),
      digest: digests.get(SHA256),
    });
  }
  return entries;
}

/** @param {Entry[]} entries */
function replay(entries) {
  const registers = { 8: "0".repeat(64), 9: "0".repeat(64) };
  for (const { register, digest } of entries)
    registers[register] = sha256(Buffer.from(registers[register] + digest, "hex"));
  return registers;
}

/**
 * What starting a system adds to registers 8 and 9, from its own files.
 * @param {'a'|'b'} system
 * @param {Required<StartRecordOptions>} options
 * @returns {Promise<Entry[]>}
 */
async function systemEntries(system, { bootRoot, hashFile }) {
  const startCfg = await readFile(join(bootRoot, system, "start.cfg"));
  const template = START_CFG.exec(startCfg.toString("latin1"))?.[1];
  if (template === undefined) throw refused("start_cfg");
  const commandLine = template.replaceAll("$start", system);
  const image = `/${system}/initrd.img`;
  const imageHash = await hashFile(join(bootRoot, image));
  const command = (text, kind = "grub_cmd") => ({
    register: 8,
    type: GRUB_ENTRY,
    label: `${kind}: ${text}`,
    digest: sha256(text),
  });
  const file = (label, digest) => ({ register: 9, type: GRUB_ENTRY, label, digest });
  const linux = (label, digest) => ({ register: 9, type: LINUX_ENTRY, label, digest });
  return [
    command(`source /${system}/start.cfg`),
    file(`/${system}/start.cfg`, sha256(startCfg)),
    command(`linux ${commandLine}`),
    file(`/${system}/vmlinuz`, await hashFile(join(bootRoot, system, "vmlinuz"))),
    command(commandLine, "kernel_cmdline"),
    command(`initrd ${image}`),
    file(image, imageHash),
    command("boot"),
    linux("LOADED_IMAGE::LoadOptions", sha256(Buffer.from(`BOOT_IMAGE=${commandLine}`, "utf16le"))),
    linux("Linux initrd", imageHash),
  ];
}

/** @param {Entry[]} entries @param {Required<StartRecordOptions>} options */
async function checkMenu(entries, { bootRoot, hashFile }) {
  const menuHash = await hashFile(join(bootRoot, "efi/EFI/BOOT/grub.cfg"));
  for (const { register, type, label, digest } of entries) {
    const command = /^grub_cmd: (.*)$/.exec(label)?.[1];
    const known =
      type === GRUB_ENTRY &&
      (command === undefined
        ? register === 9 && MENU_FILE.test(label)
        : register === 8 && MENU_COMMANDS.some((pattern) => pattern.test(command)));
    if (!known) throw refused("unknown_entry");
    if (digest !== (command === undefined ? menuHash : sha256(command))) throw refused("changed");
  }
}

/** @param {StartRecordOptions} options */
async function checkedStart(options) {
  const settings = {
    recordPath: "/sys/kernel/security/tpm0/binary_bios_measurements",
    registersPath: "/sys/class/tpm/tpm0/pcr-sha256",
    bootRoot: "/boot",
    hashFile,
    ...options,
  };
  const entries = readEntries(await readFile(settings.recordPath));
  const start = entries.findIndex(({ label }) => SYSTEM_START.test(label));
  if (start === -1) throw refused("unknown_entry");
  const menu = entries.slice(0, start);
  await checkMenu(menu, settings);

  const system = /** @type {'a'|'b'} */ (SYSTEM_START.exec(entries[start].label)[1]);
  const recorded = entries.slice(start);
  const expected = await systemEntries(system, settings);
  if (recorded.length !== expected.length) throw refused("unknown_entry");
  for (const [index, { register, type, label, digest }] of expected.entries()) {
    const entry = recorded[index];
    // The file is recorded before its commands, so a changed start.cfg is found by its own hash.
    if (entry.register !== register || entry.type !== type || entry.label !== label)
      throw refused("unknown_entry");
    if (entry.digest !== digest) throw refused("changed");
  }

  const registers = replay(entries);
  for (const register of [8, 9]) {
    const real = await readFile(join(settings.registersPath, String(register)), "utf8");
    if (real.trim().toLowerCase() !== registers[register]) throw refused("registers");
  }
  return { system, registers, menu, settings };
}

/**
 * The running system and its registers 8 and 9, once its own record, files and chip all agree.
 * @param {StartRecordOptions} [options]
 * @returns {Promise<SystemRegisters>}
 */
export async function runningRegisters(options = {}) {
  const { system, registers } = await checkedStart(options);
  return { system, registers };
}

/**
 * What registers 8 and 9 will hold after the other system starts. Refuses unless the same sum
 * reproduces the start that is running.
 * @param {StartRecordOptions} [options]
 * @returns {Promise<SystemRegisters>}
 */
export async function otherSystemRegisters(options = {}) {
  const { system: running, menu, settings } = await checkedStart(options);
  const system = running === "a" ? "b" : "a";
  return { system, registers: replay([...menu, ...(await systemEntries(system, settings))]) };
}
