import { deepActiveElement } from "./tabbable.js";
import { html, nothing, render } from "lit";
import { unsafeHTML } from "lit/directives/unsafe-html.js";
import { qrSvg } from "@waitron/shared/src/qr.js";

interface PhoneWindow {
  heading: string;
  intro?: string;
  shortAddress?: boolean;
  network: string;
  noAddress: string;
  close: string;
  error: string;
  readHost: () => Promise<string | null>;
}

function openPage(options: PhoneWindow, destination = location.href) {
  const opener = deepActiveElement();
  openOnPhone(
    options,
    opener instanceof HTMLElement ? opener : document.body,
    new URL(destination, location.href),
  );
}

export function registerPhoneActions(options: () => PhoneWindow): () => void {
  const handle = (event: Event) => {
    event.preventDefault();
    openPage(options(), (event as CustomEvent<string | null>).detail ?? undefined);
  };
  document.addEventListener("wt-open-on-phone", handle);
  return () => document.removeEventListener("wt-open-on-phone", handle);
}

export function capturePhoneLink(event: Event, options: PhoneWindow): void {
  if (event instanceof MouseEvent && event.type === "auxclick" && event.button !== 1) return;
  if (
    event
      .composedPath()
      .some(
        (node) =>
          (node instanceof HTMLInputElement && node.type === "file") ||
          (node instanceof HTMLAnchorElement && node.hasAttribute("download")),
      )
  ) {
    event.preventDefault();
    return openPage(options);
  }
  const link = event
    .composedPath()
    .find(
      (node): node is HTMLAnchorElement =>
        node instanceof HTMLAnchorElement && node.matches('a[target="_blank"][href]'),
    );
  if (!link || !["http:", "https:"].includes(link.protocol)) return;
  event.preventDefault();
  openOnPhone(options, link, new URL(link.href));
}

export function closePhoneWindow(): void {
  document.querySelector("[data-phone-dialog]")?.remove();
}

export function openOnPhone(options: PhoneWindow, opener: HTMLElement, url: URL): void {
  if (document.querySelector("[data-phone-dialog]")) return;
  const root = opener.getRootNode();
  const action = root instanceof ShadowRoot && root.host.matches("wt-button") ? root.host : opener;
  const labelText = action.matches("button, wt-button, a") ? action.textContent?.trim() : "";
  const actionName =
    root instanceof ShadowRoot && root.host.matches("wt-row-actions")
      ? options.heading
      : action.getAttribute("aria-label") || labelText || options.heading;
  const own = url.origin === location.origin;
  const address = () => {
    const label = options.shortAddress ? url.origin : url.href;
    return html` ${own || opener.hasAttribute("data-box-address") ? options.network : nothing}
      <div
        role="img"
        aria-label=${actionName}
        style="display:flex;width:var(--wt-authenticator-qr-size);max-width:100%;margin:var(--wt-space-4) auto"
      >
        ${unsafeHTML(qrSvg(url.href))}
      </div>
      <p style="margin:0;overflow-wrap:anywhere">${label}</p>`;
  };
  const host = document.createElement("div");
  host.dataset.phoneDialog = "";
  document.body.append(host);
  const show = (body: unknown, error = "") =>
    render(
      html`<wt-dialog
        open
        .opener=${opener}
        heading=${options.heading}
        @wt-close=${() => host.remove()}
      >
        <div
          style="inline-size:var(--wt-till-form-column-width);max-inline-size:100%;text-align:center"
        >
          ${options.intro ? html`<p style="margin:0 0 var(--wt-space-4);text-align:start">${options.intro}</p>` : nothing}
          ${body}
        </div>
        <wt-form-actions slot="footer" .error=${error}>
          <wt-button
            slot="cancel"
            variant="secondary"
            @click=${() => host.querySelector("wt-dialog")!.requestClose("cancel")}
            >${options.close}</wt-button
          >
        </wt-form-actions>
      </wt-dialog>`,
      host,
    );

  if (!own) return void show(address());
  url.hash = "";
  for (const key of ["login", "purpose", "token", "recovery-pack"]) url.searchParams.delete(key);
  show(html`<wt-spinner label=${options.heading}></wt-spinner>`);
  void options
    .readHost()
    .catch(() => undefined)
    .then((ip) => {
      if (!host.isConnected) return;
      if (!ip) return show(nothing, ip === null ? options.noAddress : options.error);
      url.hostname = ip;
      show(address());
    });
}
