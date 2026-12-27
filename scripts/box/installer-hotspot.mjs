import { networkBus, networkRadio } from "./network-manager.mjs";
import { scanWifi } from "./network-host.mjs";

const name = "Waitron-Instalar";
export { name as installerSsid };
const unit = "waitron-installer-dns";
const address = "10.42.0.1";

function isolation(device) {
  return `table inet waitron_installer {
 chain forward {
 type filter hook forward priority -100; policy accept;
 iifname "${device}" drop
 oifname "${device}" drop
 }
 chain input {
 type filter hook input priority -100; policy accept;
 iifname "${device}" udp dport 67 accept
 iifname "${device}" ip daddr 224.0.0.251 udp dport 5353 accept
 iifname "${device}" ip daddr ${address} udp dport 53 accept
 iifname "${device}" ip daddr ${address} tcp dport 53 accept
 iifname "${device}" ip daddr ${address} tcp dport 80 accept
 iifname "${device}" drop
 }
}`;
}

export function installerHotspot(run) {
  let radio,
    rules = false,
    profile = false,
    dns = false,
    choices = [];
  async function close() {
    if (dns) {
      try {
        await run("systemctl", ["stop", unit]);
      } catch (error) {
        const load = await run("systemctl", [
          "show",
          "--property=LoadState",
          "--value",
          unit + ".service",
        ]);
        if (load.trim() !== "not-found") throw error;
      }
      dns = false;
    }
    choices = [];
    // Never lift isolation until NetworkManager has removed the access point.
    if (profile) {
      await run("nmcli", ["connection", "delete", "id", name]);
      profile = false;
    }
    if (rules) {
      await run("nft", ["delete", "table", "inet", "waitron_installer"]);
      rules = false;
    }
  }
  async function open() {
    await close();
    try {
      radio ??= await networkRadio(networkBus(run));
      if (!radio || !/^[a-zA-Z0-9_.-]+$/.test(radio.name)) return;
      const device = radio.name;
      const list = await scanWifi(run, radio, true).catch(() => []);
      await run("nft", [isolation(device)]);
      rules = true;
      await run("nmcli", [
        "connection",
        "add",
        "save",
        "no",
        "type",
        "wifi",
        "ifname",
        device,
        "con-name",
        name,
        "autoconnect",
        "no",
        "ssid",
        name,
        "802-11-wireless.mode",
        "ap",
        "802-11-wireless.ap-isolation",
        "yes",
        "802-11-wireless.band",
        "bg",
        "ipv4.method",
        "manual",
        "ipv4.addresses",
        address + "/24",
        "ipv6.method",
        "disabled",
      ]);
      profile = true;
      await run("nmcli", ["connection", "up", "id", name, "ifname", device]);
      await run("systemd-run", [
        "--unit=" + unit,
        "--collect",
        "--service-type=exec",
        "dnsmasq",
        "--keep-in-foreground",
        "--conf-file=/dev/null",
        "--interface=" + device,
        "--except-interface=lo",
        "--bind-interfaces",
        "--no-resolv",
        "--no-hosts",
        "--address=/#/" + address,
        "--dhcp-range=10.42.0.10,10.42.0.200,255.255.255.0,5m",
      ]);
      dns = true;
      choices = list;
    } catch {
      await close();
    }
  }
  return {
    open,
    close,
    networks: () => choices.map((item) => ({ ...item })),
    device: () => radio?.name,
    active: () => dns,
    async running() {
      if (!dns) return false;
      const result = await run("systemctl", ["is-active", unit]).catch(() => "");
      return result.trim() === "active";
    },
  };
}
