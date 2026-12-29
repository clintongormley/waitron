// Keeps errors.ts's registry augmentation reachable from the barrel (scripts/errors-reachable.test.ts).
import "./errors.js";

export { authenticateAgent } from "./agent.js";
export {
  createPrinter,
  listPrinters,
  printerPickupRoles,
  refuseDeletedPrinters,
  updatePrinter,
} from "./printers.js";
export type {
  CreatePrinterInput,
  PrinterRow,
  PrintTransport,
  UpdatePrinterInput,
} from "./printers.js";
export {
  enqueueA4PrintJob,
  enqueuePrintJob,
  resendPrintJob,
  canResendPrintJob,
  endMovedPrintJob,
  originalMayBeOut,
  originalPrintDoneOrTrying,
  PRINT_JOB_MOVED,
} from "./outbox.js";
export { FEED_BEFORE_CUT, EscBuilder, esc } from "./escpos.js";
export { jobWidthDots, readPrintArea } from "./job-width.js";
export type { EscSetting } from "./escpos.js";
export { LOGO_MAX_HEIGHT_DOTS, ditherToRaster } from "./dither.js";
export type { MonoRaster } from "./dither.js";
export { prepareText } from "./text.js";
export {
  collectionNumberRaster,
  TEXT_BAND_HEIGHT,
  drawTextBand,
  readRasterText,
  textBandHeight,
} from "./raster-text.js";
export type { Alignment, TextStyle } from "./raster-text.js";
export {
  DOTS_PER_COLUMN,
  QR_QUIET_ZONE,
  SETTING_WIDTHS,
  chooseQrDots,
  columnsFor,
  dpiValue,
  gridForWidth,
  labelAmountLines,
  safeWidthDots,
  textGrid,
  withQuietZone,
  wrapText,
} from "./layout.js";
export type { PaperWidth, Resolution, TextGrid } from "./layout.js";
export {
  DRAWER_QUEUE_WAIT_MS,
  PRINT_JOB_LEASE_MS,
  MAX_DELIVERY_ATTEMPTS,
  PRINT_JOB_DAY_CLOSED,
  PRINT_RETRY_MAX_WAIT_MS,
  PULL_BATCH_LIMIT,
  claimPrintJobs,
  NEVER_CONNECTED,
  endKitchenPaperBefore,
  reportPrintJob,
  runAgentOnce,
} from "./runtime.js";
export {
  PRINTER_DELETED,
  endDeletedPrinterJobs,
  readPrinterDeleteJobIds,
} from "./printer-delete-jobs.js";
export type { AgentRunResult, AgentRuntimeDeps, ClaimedJob, JobOutcome } from "./runtime.js";
