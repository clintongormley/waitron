export type RegionalOutputLanguage = "ca-ES" | "ca-ES-valencia";
export type OutputLanguage = "en" | "es" | RegionalOutputLanguage;
export type RecordExportValue = string | number | boolean | null;
export type RecordExportAudience = "standard" | "representatives";
export type RecordExportFormat = "pdf" | "xlsx";
export interface RecordExportInput {
  personId?: string;
  period: { start: string; end: string };
  audience: RecordExportAudience;
  locale: OutputLanguage;
}
export interface RecordExportSection {
  key: string;
  title: string;
  layout: "table" | "details";
  columns: readonly { key: string; label: string }[];
  rows: readonly { key: string; cells: Readonly<Record<string, RecordExportValue>> }[];
}
export interface RecordExportDocument {
  title: string;
  locale: OutputLanguage;
  audience: RecordExportAudience;
  period: { start: string; end: string };
  notes: readonly string[];
  sections: readonly RecordExportSection[];
}
