import { css, html } from "lit";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import type { ProductItemsRoutingPreview, RoutingModel, RoutingMove } from "../routing-types.js";
import "@waitron/ui/src/components/wt-disclosure.js";
import "@waitron/ui/src/components/wt-data-table.js";
import { groupRoutingMoves, type RouteTarget } from "../routing.js";
import { format } from "./hours-view.js";
import { t } from "./strings.js";

export const routingPreviewStyles = css`
  ${emptyReadMessageStyles}
  .routing-moves wt-disclosure::part(header), .routing-moves wt-disclosure::part(body) {
    padding-inline: 0;
  }
  .routing-moves wt-disclosure + wt-disclosure {
    border-block-start: 1px solid var(--wt-color-border);
  }
  .routing-preview-table {
    overflow: auto;
    max-width: 100%;
  }
  .routing-preview-table table {
    width: 100%;
    border-collapse: collapse;
  }
  .routing-preview-table th,
  .routing-preview-table td {
    text-align: start;
    vertical-align: top;
    padding: var(--wt-space-2);
    border-bottom: 1px solid var(--wt-color-border);
  }
`;

export function previewPeriodNames(
  periods: RoutingModel["periods"],
  ids: readonly string[],
): string {
  const selected = new Set(ids);
  const during = periods.filter((period) => selected.has(period.id));
  const names = during.map((period) => period.name);
  return during
    .map((period) =>
      names.indexOf(period.name) === names.lastIndexOf(period.name)
        ? period.name
        : format("routing.period_in_department", {
            period: period.name,
            department: period.departmentName,
          }),
    )
    .join(", ");
}

export function previewFrom(
  move: RoutingMove,
  targetName: (target: RouteTarget) => string,
): string {
  return move.from ? targetName(move.from) : t("prep.no_station");
}
export function previewTo(move: RoutingMove, targetName: (target: RouteTarget) => string): string {
  return move.to
    ? targetName(move.to)
    : t(move.toNoReplacement ? "prep.no_replacement" : "prep.no_station");
}
function moveName(move: RoutingMove, periods: RoutingModel["periods"]): string {
  const name = move.dish
    ? format("prep.preview_extra", { extra: move.productName, dish: move.dish.productName })
    : move.variantOf
      ? format("prep.preview_variant", {
          product: move.variantOf.productName,
          variant: move.productName,
        })
      : move.productName;
  return move.periodIds === null || move.periodIds === undefined
    ? name
    : format("prep.preview_during", {
        move: name,
        periods: previewPeriodNames(periods, move.periodIds),
      });
}

export function routingPreviewTable(
  preview: Pick<RoutingModel, "periods" | "stations"> & { moves: RoutingMove[] },
) {
  if (preview.moves.length === 0) return emptyReadMessage(t("prep.preview_none"));
  const targetName = (target: RouteTarget) =>
    target.kind === "no_preparation"
      ? t("prep.no_preparation")
      : (preview.stations.find(({ id }) => id === target.stationId)?.name ?? target.stationId);
  return html`<div
    class="routing-preview-table"
    data-test="routing-preview-table"
    tabindex="0"
    role="region"
    aria-label=${t("prep.preview_title")}
  >
    <table>
      <thead>
        <tr>
          <th scope="col">${t("prep.preview_product")}</th>
          <th scope="col">${t("prep.service_zone")}</th>
          <th scope="col">${t("prep.preview_from")}</th>
          <th scope="col">${t("prep.preview_to")}</th>
        </tr>
      </thead>
      <tbody>
        ${[...preview.moves]
          .sort((a, b) =>
            (a.variantOf?.productName ?? a.productName).localeCompare(
              b.variantOf?.productName ?? b.productName,
            ),
          )
          .map(
            (move) =>
              html`<tr>
                <td>${moveName(move, preview.periods)}</td>
                <td>${move.zoneName ?? t("routing.every_zone")}</td>
                <td>${previewFrom(move, targetName)}</td>
                <td>${previewTo(move, targetName)}</td>
              </tr>`,
          )}
      </tbody>
    </table>
  </div>`;
}

type ProductRow = { id: string; name: string; zones: string[] };

export function routingMoveList(preview: ProductItemsRoutingPreview) {
  if (!preview.moves.length) return emptyReadMessage(t("prep.preview_none"));
  const targetName = (target: RouteTarget) =>
    target.kind === "no_preparation"
      ? t("prep.no_preparation")
      : (preview.stations.find(({ id }) => id === target.stationId)?.name ?? target.stationId);
  const groups = groupRoutingMoves(preview.moves)
    .map((moves) => {
      const first = moves[0]!;
      const products = new Map<string, ProductRow>();
      for (const { productId: id, productName: name, zoneName } of moves) {
        const row = products.get(id) ?? { id, name, zones: [] as string[] };
        if (zoneName !== null) row.zones.push(zoneName);
        products.set(id, row);
      }
      return {
        from: previewFrom(first, targetName),
        to: previewTo(first, targetName),
        rows: [...products.values()].sort((a, b) => a.name.localeCompare(b.name)),
      };
    })
    .sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  const zones = (row: ProductRow) =>
    row.zones.length === preview.zoneCount ? t("routing.every_zone") : row.zones.join(", ");
  const single = preview.moves.every((move) => move.productId === preview.moves[0]!.productId);
  return html`<div class="routing-moves" data-test="routing-preview-table">
    ${t(single ? "prep.preview_change_one" : "prep.preview_change_many")}
    ${groups.map(({ from, to, rows }) => {
      const heading = `${from} → ${to}`;
      const summary =
        rows.length === 1
          ? t("prep.preview_count_one")
          : format("prep.preview_count_many", { count: String(rows.length) });
      return html`<wt-disclosure .heading=${heading} .summary=${summary}>
        <wt-data-table
          wrap-to-fit
          aria-label=${heading}
          .rows=${rows}
          .rowKey=${(row: ProductRow) => row.id}
          .phoneRow=${(row: ProductRow) => ({ title: row.name, detail: zones(row) })}
          .columns=${[
            {
              key: "product",
              label: t("prep.preview_product"),
              cell: (row: ProductRow) => row.name,
            },
            { key: "zones", label: t("prep.service_zone"), cell: zones },
          ]}
        ></wt-data-table>
      </wt-disclosure>`;
    })}
  </div>`;
}
