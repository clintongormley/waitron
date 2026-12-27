import { html, nothing, type TemplateResult } from "lit";
import type { DiscoveredPrinter } from "../api/printing-api.js";
import { transportName } from "../i18n/domain.js";
import { fill, t } from "../i18n/t.js";
import type { OfficeRow } from "./discovered-printers.js";

export function discoveredPrinterAgentDetails(
  device: DiscoveredPrinter,
  row: OfficeRow | undefined,
): TemplateResult {
  const move = row?.kind === "repoint" ? row : undefined;
  // A network printer names an agent only when the row offers a move to it.
  return html`
    ${
      device.agentName && (device.transport === "usb" || move)
        ? html`<div>${fill("printers.discovered_found_by", { agent: device.agentName })}</div>`
        : nothing
    }
    ${
      move
        ? html`<div>
            ${t(move.agentGone ? "printers.page_printer_no_agent" : "printers.page_printer_other_agent")}
          </div>`
        : nothing
    }
  `;
}

export function discoveredPrinterLabel(device: DiscoveredPrinter): string {
  if (device.name != null && device.name !== "")
    return device.ippOnly && device.host
      ? `${device.name} (${device.serverName || device.host})`
      : device.name;
  const parts = [device.make, device.model].filter((x): x is string => x != null && x !== "");
  if (parts.length > 0) return parts.join(" ");
  return device.localKey ?? device.host ?? "";
}

export function printerAddress(host: string, port?: number | null, distinguish = false) {
  if (distinguish || (port != null && port !== 9100))
    return `${host.includes(":") ? "[" + host + "]" : host}:${port ?? 9100}`;
  return host;
}

export function printerConnection(
  device: DiscoveredPrinter,
  { office = false, distinguish = false, portable = false } = {},
): string {
  const { host, transport, localKey, agentName } = device;
  if (transport === "bluetooth") {
    return [
      transportName(transport),
      agentName && fill("printers.discovery_pairs_with", { name: agentName }),
      portable && t("printers.purpose_portable"),
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (transport !== "network_tcp" || !host)
    return [transportName(transport), localKey].filter(Boolean).join(" · ");
  const queue = device.office ?? device.ipp;
  let address = host;
  if (office && distinguish && queue) address = `${host}:${queue.port}${queue.resourcePath}`;
  if (!office) address = printerAddress(host, device.port, !!device.ipp);
  return `${t("printers.purpose_network")} · ${address}`;
}

export function wrappedBluetoothAddress(address: string): TemplateResult {
  // A cut inside a group reads as a different address.
  const groups = address.split(":").map((group, i) => (i === 0 ? group : html`:<wbr />${group}`));
  return html`<span part="bluetooth-address">${groups}</span>`;
}
