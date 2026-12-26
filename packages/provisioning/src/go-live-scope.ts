import type { SettingsDocument } from "@waitron/db";
import type {
  BoxTransferContext,
  ConfigurationTransferTable,
  WaitronModule,
} from "@waitron/module";
import { AppError, isCalendarDate, isUuid } from "@waitron/shared";
import "./errors.js";

export interface GoLiveDocument {
  readonly definition: SettingsDocument<object>;
  /** Added to what the document already transfers. */
  readonly fields: true | readonly string[];
  /** When it answers undefined, the document does not come. */
  readonly change?: (doc: object, context: BoxTransferContext) => object | undefined;
}

function withBoxColumns(
  table: ConfigurationTransferTable,
  { boxTransfer }: WaitronModule,
): ConfigurationTransferTable {
  const added = boxTransfer?.columns?.[table.name];
  if (added === undefined) return table;
  const omit = table.omit ?? [];
  const carried = added.columns.find((column) => !omit.includes(column));
  if (carried !== undefined)
    throw new AppError("setup.request_invalid", { field: `${table.name}.${carried}` });
  return {
    ...table,
    omit: omit.filter((column) => !added.columns.includes(column)),
    references: [...(table.references ?? []), ...(added.references ?? [])],
    jsonReferences: [...(table.jsonReferences ?? []), ...(added.jsonReferences ?? [])],
    clears: { ...table.clears, ...added.clears },
  };
}

function boxTables(
  module: WaitronModule,
  context: BoxTransferContext,
): ConfigurationTransferTable[] {
  const { configurationTransfer: file, boxTransfer: box } = module;
  const tables = file?.kind === "tables" ? file.tables : [];
  for (const [name, { columns }] of Object.entries(box?.columns ?? {}))
    if (!tables.some((table) => table.name === name))
      throw new AppError("setup.request_invalid", { field: `${name}.${columns[0]}` });
  return [
    ...tables.map((table) => withBoxColumns(table, module)),
    ...(box?.tables ?? []).map(({ onlyWhere, ...table }) => ({
      ...table,
      ...(onlyWhere !== undefined && {
        onlyWhere: typeof onlyWhere === "function" ? onlyWhere(context) : onlyWhere,
      }),
    })),
  ];
}

function withGoLiveFields({ definition, fields }: GoLiveDocument): SettingsDocument<object> {
  const { transfers } = definition;
  if (fields === true || transfers === true) return { ...definition, transfers: true };
  return { ...definition, transfers: [...new Set([...(transfers || []), ...fields])] };
}

/** The modules with what only a copy on this box may carry joined to what a file carries. Some
 * documents belong to no module, so the first module holds every document in `documents`. */
export function boxScope(
  modules: readonly WaitronModule[],
  documents: readonly GoLiveDocument[],
  context: BoxTransferContext,
): WaitronModule[] {
  // Both are put into `onlyWhere` as text.
  if (!isCalendarDate(context.today))
    throw new AppError("setup.request_invalid", { field: "today" });
  if (!isUuid(context.sessionId))
    throw new AppError("setup.request_invalid", { field: "sessionId" });
  const changed = new Set(documents.map(({ definition }) => definition.module));
  return modules.map((module, index) => ({
    ...module,
    settings: [
      ...(module.settings ?? []).filter((definition) => !changed.has(definition.module)),
      ...(index === 0 ? documents.map(withGoLiveFields) : []),
    ],
    ...(module.boxTransfer !== undefined && {
      configurationTransfer: {
        ...(module.configurationTransfer?.kind === "tables" && module.configurationTransfer),
        kind: "tables" as const,
        tables: boxTables(module, context),
      },
    }),
  }));
}
