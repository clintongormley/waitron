import { Buffer } from "node:buffer";
import process from "node:process";
import { URL } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { appendFileSync } from "node:fs";
import { copyFile, readFile, stat, truncate, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

// A legacy multicast DNS query from the other end of the cable, with no system resolver.
const query = `
import dns.message, socket
name = "waitron-instalar.local."
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
s.bind(("192.0.2.1", 0))
s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, socket.inet_aton("192.0.2.1"))
s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 255)
s.settimeout(8)
q = dns.message.make_query(name, "A")
s.sendto(q.to_wire(), ("224.0.0.251", 5353))
data, sender = s.recvfrom(65535)
reply = dns.message.from_wire(data)
assert sender[0] == "192.0.2.2" and reply.id == q.id
assert any(str(r.name) == name and any(str(a) == "192.0.2.2" for a in r) for r in reply.answer)
print(reply)
`;

const observe = `
set -eu
test -x /usr/sbin/dnsmasq
! systemctl is-active --quiet dnsmasq.service || exit 1
systemctl is-active NetworkManager avahi-daemon
busctl status org.freedesktop.NetworkManager
nic=$(nmcli -t -f DEVICE,TYPE device | sed -n "s/:ethernet$//p" | head -1)
nmcli connection add type ethernet ifname "$nic" con-name cable ipv4.method manual ipv4.addresses 192.0.2.2/24 ipv6.method disabled
nmcli connection up cable
until systemctl is-active --quiet waitron-installer-dns; do sleep 2; done
nmcli -g NAME connection show --active | grep -Fx Waitron-Instalar
systemctl show -p MainPID waitron-installer-dns | grep -E '^MainPID=[1-9]'
nft list chain inet waitron_installer forward | tee /run/forward
grep 'iifname .* drop' /run/forward
grep 'oifname .* drop' /run/forward
echo installer.hotspot-checked
`;

export async function rehearseMemory({ stick: image, runDir, common, startTpm }) {
  const stick = join(runDir, "stick.img");
  await copyFile(image, stick);
  const target = join(runDir, "blank.img");
  await writeFile(target, "");
  await truncate(target, 121_000_000_000);
  const vars = join(runDir, "vars.fd");
  const unit = await readFile(
    new URL("../../deploy/box/waitron-installer.service", import.meta.url),
    "utf8",
  );
  const observer =
    unit +
    `
[Service]
StandardOutput=tty
StandardError=tty
TTYPath=/dev/ttyS0
ExecStartPre=/sbin/modprobe mac80211_hwsim radios=1
ExecStartPost=/bin/sh -c 'echo ${Buffer.from(observe).toString("base64")} | base64 -d | sh'
TimeoutStartSec=infinity
`;
  const ip = (...args) => execFileSync("ip", args);
  const tap = "b3p" + process.pid;
  async function boot(early) {
    await copyFile("/usr/share/OVMF/OVMF_VARS_4M.ms.fd", vars);
    const log = join(runDir, early ? "early.log" : "ready.log");
    const drive = `file=${stick},format=raw,if=none,id=stick`;
    const usb = "usb-storage,bus=usb.0,drive=stick,serial=waitron-installer,id=source";
    const args = [
      ...common,
      "-serial",
      `file:${log}`,
      "-monitor",
      "stdio",
      "-chardev",
      `socket,id=chip,path=${await startTpm(!early)}`,
      "-tpmdev",
      "emulator,id=tpm0,chardev=chip",
      "-device",
      "tpm-crb,tpmdev=tpm0",
      "-drive",
      "if=pflash,format=raw,readonly=on,file=/usr/share/OVMF/OVMF_CODE_4M.secboot.fd",
      "-drive",
      `if=pflash,format=raw,file=${vars}`,
      "-drive",
      drive + (early ? ",bps=8388608" : ""),
      "-device",
      "qemu-xhci,id=usb",
      "-device",
      usb + ",bootindex=1",
      "-drive",
      `file=${target},format=raw,if=none,id=blank`,
      "-device",
      "nvme,drive=blank,serial=waitron-target",
      "-nic",
      `tap,ifname=${tap},script=no,downscript=no,model=virtio-net-pci`,
      "-smbios",
      `type=11,value=io.systemd.credential.binary:systemd.extra-unit.waitron-installer.service=${Buffer.from(observer).toString("base64")}`,
    ];
    const vm = spawn("qemu-system-x86_64", args);
    let serial = "";
    const monitor = log + ".monitor";
    vm.stdout.on("data", (bytes) => appendFileSync(monitor, bytes));
    vm.stderr.on("data", (bytes) => appendFileSync(monitor, bytes));
    const closed = once(vm, "close");
    const until = Date.now() + 90 * 60_000;
    async function wait(marker) {
      while (!serial.includes(marker)) {
        if (vm.exitCode !== null || vm.signalCode || Date.now() > until)
          throw new Error(
            `Waiting for ${marker}, exit ${vm.exitCode} signal ${vm.signalCode}. See ${log}`,
          );
        await delay(200);
        serial = stripVTControlCharacters(await readFile(log, "utf8").catch(() => ""));
      }
    }
    try {
      await wait("installer.copy-start");
      if (!early) await wait('installer.ram-ready {"stage":"network","safeToRemove":true');
      vm.stdin.write("device_del source\n");
      if (early) {
        await wait("installer.copy-failed");
        if (vm.exitCode === null && !vm.signalCode)
          await once(vm, "exit", { signal: globalThis.AbortSignal.timeout(120000) });
        if (vm.exitCode !== 0) throw new Error("Early removal did not power off cleanly");
        serial = await readFile(log, "utf8");
        if (serial.includes("installer.ram-ready")) throw new Error("Early removal accepted");
        return;
      }
      await wait("installer.usbPresent false");
      await wait("installer.hotspot-checked");
      await writeFile(join(runDir, "address.txt"), execFileSync("python3", ["-c", query]));
      vm.stdin.write(`drive_add 0 ${drive}\ndevice_add ${usb}\n`);
      await wait("installer.usbPresent true");
    } finally {
      vm.kill("SIGTERM");
      await closed;
    }
  }
  const diskHash = (file) => execFileSync("sha256sum", [file], { encoding: "utf8" }).split(" ")[0];
  const hashes = () => ({ stick: diskHash(stick), target: diskHash(target) });
  const before = hashes();
  ip("tuntap", "add", "dev", tap, "mode", "tap");
  try {
    ip("addr", "add", "192.0.2.1/24", "dev", tap);
    ip("link", "set", tap, "up");
    for (const early of [true, false]) {
      await boot(early);
      if (JSON.stringify(hashes()) !== JSON.stringify(before)) throw new Error("Disk changed");
    }
    await writeFile(
      join(runDir, "memory.json"),
      JSON.stringify({ ...before, bytes: (await stat(stick)).size }),
    );
  } finally {
    ip("link", "del", tap);
  }
}
