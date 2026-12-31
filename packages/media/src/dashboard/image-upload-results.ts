import { framingHref, photoHref, followPhoto } from "./image-address.js";
import {
  codeMessage,
  currentLocale,
  formatBytes,
  isUnreachableReadError,
} from "@waitron/dashboard-kit";
import { liveMediaImage } from "@waitron/ui/src/live-media-image.js";
import { html, nothing } from "lit";
import { guard } from "lit/directives/guard.js";
import { isLowResolution } from "../image-quality.js";
import type { LibraryImage } from "./client.js";
import { t } from "./strings.js";

export interface BatchPhoto {
  file: File;
  names: Record<string, string>;
  status: "queued" | "uploading" | "uploaded" | "reused" | "failed" | "not-sent";
  image?: LibraryImage;
  error?: string;
  httpStatus?: number;
}

interface Actions {
  name: (image: LibraryImage) => string;
  stop: () => void;
  dismiss: () => void;
  retry: (item: BatchPhoto) => void;
  edit: (image: LibraryImage) => void;
  frame: (image: LibraryImage) => void;
  editDisabled: boolean;
  canFrame: boolean;
}

function failure(item: BatchPhoto, actions: Actions) {
  switch (item.error) {
    case "image.too_large":
      return {
        text: t("image.upload_too_large").replace(
          "{size}",
          formatBytes(item.file.size, currentLocale()),
        ),
      };
    case "image.invalid_file":
    case "media.unsupported_type":
      return { text: t("image.upload_unreadable") };
    case "image.too_many_pixels":
      return { text: codeMessage(item.error) };
    default: {
      const unreachable = isUnreachableReadError({ code: item.error, status: item.httpStatus });
      const text = unreachable
        ? t("image.upload_connection")
        : t("image.upload_refused").replace("{reason}", codeMessage(item.error!));
      const retry = unreachable || (item.httpStatus ?? 0) >= 500;
      return retry ? { text, label: t("image.retry"), run: () => actions.retry(item) } : { text };
    }
  }
}

function outcome(item: BatchPhoto, actions: Actions) {
  if (item.status === "failed") return { kind: "error", ...failure(item, actions) };
  const image = item.image;
  if (!image) return;
  if (item.status === "reused")
    return {
      kind: "reused",
      text: t("image.duplicate_reused"),
      href: photoHref(image.id, true),
      label: t("image.edit"),
      run: () => actions.edit(image),
      disabled: actions.editDisabled,
    };
  if (isLowResolution(image))
    return {
      kind: "warning",
      text: t("image.upload_low_resolution").replace(
        "{dimensions}",
        `${image.width} × ${image.height}`,
      ),
      href: photoHref(image.id, true),
      label: t("image.replace_photo"),
      run: () => actions.edit(image),
      disabled: actions.editDisabled,
    };
  if (Math.max(image.width, image.height) > 2 * Math.min(image.width, image.height))
    return {
      kind: "warning",
      text: t(image.width > image.height ? "image.upload_wide" : "image.upload_tall"),
      href: framingHref(image.id),
      label: actions.canFrame ? t("image.adjust_framing") : undefined,
      run: () => actions.frame(image),
    };
}

export function renderUploadResults(
  batch: BatchPhoto[],
  running: boolean,
  generation: number,
  actions: Actions,
) {
  const rows = batch.flatMap((item) => {
    const result = outcome(item, actions);
    return result ? [{ item, result }] : [];
  });
  const uploaded = batch.filter(
    ({ status }) => status === "uploaded" || status === "reused",
  ).length;
  const unsent = batch.filter(({ status }) => status === "not-sent").length;
  const summary = t(batch.length === 1 ? "image.batch_progress_one" : "image.batch_progress")
    .replace("{done}", String(uploaded))
    .replace("{total}", String(batch.length));
  const notes = [
    [rows.filter(({ result }) => result.kind === "warning").length, t("image.upload_check")],
    [rows.filter(({ result }) => result.kind === "error").length, t("image.upload_failed")],
    [unsent, t("image.upload_unsent")],
  ]
    .flatMap(([count, label]) => (count ? [String(label).replace("{count}", String(count))] : []))
    .join(" · ");
  const failures = rows
    .filter(({ result }) => result.kind === "error")
    .map(({ item, result }) => `${item.file.name}. ${result.text}`);
  return html`
    <span class="upload-status" role="status" data-test="upload-status"
      >${guard([generation, running, batch.length > 0], () =>
        !running && batch.length
          ? [`${summary}.`, notes, ...failures].filter(Boolean).join(" ")
          : nothing,
      )}</span
    >
    ${
      batch.length
        ? html`<div class="upload-results" data-test="upload-results">
            <div class="upload-results-heading">
              <div class="upload-results-summary">
                <strong class="batch-progress">${summary}${running ? "…" : nothing}</strong>
                ${notes ? html`<span class="upload-result-note">${notes}</span>` : nothing}
              </div>
              <wt-button
                variant="ghost"
                data-test=${running ? "stop-upload" : "dismiss-upload"}
                @click=${running ? actions.stop : actions.dismiss}
                >${t(running ? "image.upload_stop" : "image.upload_dismiss")}</wt-button
              >
            </div>
            ${
              rows.length
                ? html`<ul class="upload-result-list">
                    ${rows.map(({ item, result }) => {
                      const name = item.image ? actions.name(item.image) : item.file.name;
                      return html`<li class="upload-result-row">
                        ${
                          item.image
                            ? html`<img
                                class="upload-result-thumb"
                                alt=""
                                src=${liveMediaImage(item.image.filename, "square")}
                              />`
                            : html`<span class="upload-result-thumb" aria-hidden="true"></span>`
                        }
                        <div>
                          <strong>${name}</strong>
                          <div
                            class="upload-result-note"
                            data-kind=${result.kind}
                            ?data-upload-error=${result.kind === "error"}
                          >
                            ${result.kind === "reused" ? nothing : html`<wt-icon name=${result.kind} aria-hidden="true"></wt-icon>`}
                            ${result.text}
                          </div>
                        </div>
                        ${
                          result.label
                            ? html`<wt-button
                                variant="secondary"
                                aria-label=${`${result.label} ${name}`}
                                ?disabled=${"disabled" in result && result.disabled === true}
                                ?data-own-click=${"href" in result}
                                .href=${"href" in result ? result.href : undefined}
                                @click=${"href" in result ? (event: MouseEvent) => followPhoto(event, result.run!) : result.run}
                                >${result.label}</wt-button
                              >`
                            : nothing
                        }
                      </li>`;
                    })}
                  </ul>`
                : nothing
            }
          </div>`
        : nothing
    }
  `;
}
