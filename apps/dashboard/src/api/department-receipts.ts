import type { DashboardRequest, LiveData } from "@waitron/dashboard-kit";
import type { DepartmentReceiptWrite } from "@waitron/shared";
import type { ReceiptPreview } from "./venue-api.js";
import type { Printer, PrintPaperWidth } from "./printing-api.js";

type ReceiptPrinterChoice = Pick<Printer, "id" | "name" | "active" | "paperWidth">;
export interface DepartmentReceiptPrinters {
  id: string | null;
  choices: ReceiptPrinterChoice[];
  venue: ReceiptPrinterChoice | null;
}
/** A write without `receiptPrinterId` leaves the saved printer alone; null clears it. */
export type DepartmentReceiptInput = DepartmentReceiptWrite & { receiptPrinterId?: string | null };
export interface DepartmentReceiptModel extends DepartmentReceiptWrite {
  receiptLanguage: string;
  operationDescriptionRequired: boolean;
  languages: string[];
  warningLanguages: string[];
  venueAddress: string[];
  receiptPrinter: DepartmentReceiptPrinters;
}
export interface DepartmentReceiptClient {
  readonly liveData: LiveData;
  readonly imageLibraryRequest: DashboardRequest;
  readonly background?: DepartmentReceiptClient;
  getDepartmentReceipt(id: string): Promise<DepartmentReceiptModel>;
  putDepartmentReceipt(id: string, input: DepartmentReceiptInput): Promise<void>;
  previewReceiptDraft(
    input: DepartmentReceiptWrite & {
      departmentId: string;
      language?: string;
      paperWidth?: PrintPaperWidth;
    },
    options?: { passive?: boolean },
  ): Promise<ReceiptPreview>;
  getReceiptPaperWidths(): Promise<Pick<ReceiptPreview, "paperWidths">>;
}

export function createDepartmentReceiptClient(
  request: DashboardRequest,
  liveData: LiveData,
): DepartmentReceiptClient {
  const make = (passive: boolean): DepartmentReceiptClient => ({
    liveData,
    imageLibraryRequest: request,
    getDepartmentReceipt: (id) =>
      request(`/management-api/venue-service/departments/${id}/receipt`, "GET", undefined, {
        passive,
      }),
    putDepartmentReceipt: (id, input) =>
      request(`/management-api/venue-service/departments/${id}/receipt`, "PUT", input),
    previewReceiptDraft: (input, options = {}) =>
      request(
        "/management-api/receipt-preview",
        "POST",
        options.passive === true ? { ...input, passive: true } : input,
      ),
    getReceiptPaperWidths: () =>
      request("/management-api/receipt-preview/paper-widths", "GET", undefined, { passive }),
  });
  const active = make(false);
  const background = make(true);
  return { ...active, background };
}
