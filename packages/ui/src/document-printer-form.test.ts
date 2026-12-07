import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  DeliveryResult,
  DocumentOffers,
  InvoiceSaveResult,
  OperationResult,
  RoutingOrigin,
} from "@waitron/shared";
import { DocumentDeliveryRecovery } from "./document-delivery-recovery.js";
import {
  DocumentPrinterForm,
  type DocumentDeliveryApi,
  type InvoiceChoiceApi,
} from "./document-printer-form.js";
const origin: RoutingOrigin = {
  applianceId: "20000000-0000-4000-8000-000000000001",
  nodeId: "20000000-0000-4000-8000-000000000002",
  recoveryEpoch: "20000000-0000-4000-8000-000000000003",
};
const saleId = "20000000-0000-4000-8000-000000000004";
const a = "20000000-0000-4000-8000-000000000005";
const b = "20000000-0000-4000-8000-000000000006";
const deviceId = "20000000-0000-4000-8000-000000000007";
const profileId = "20000000-0000-4000-8000-000000000008";
function offers(overrides: Partial<DocumentOffers> = {}): DocumentOffers {
  return {
    origin,
    applianceId: origin.applianceId,
    saleId,
    invoiceType: "F1",
    invoiceNumber: "F/1042",
    documents: ["receipt", "invoice"],
    languages: ["es"],
    language: "es",
    context: { surface: "dashboard", deviceId: null, profileId: null },
    designation: "duplicate",
    printers: [
      { id: a, name: "Bar", kind: "receipt" },
      { id: b, name: "Office", kind: "a4" },
    ],
    chosenPrinterId: null,
    defaultPrinterId: null,
    invoiceRevision: null,
    actions: { print: true, email: true, replacesAttemptId: null, retryAttemptId: null },
    ...overrides,
  };
}
function result(key: string, overrides: Partial<DeliveryResult> = {}): DeliveryResult {
  return {
    origin,
    applianceId: origin.applianceId,
    requestKey: key,
    saleId,
    document: "receipt",
    designation: "duplicate",
    acceptanceOrder: "1",
    printerId: a,
    work: { kind: "receipt-job", id: crypto.randomUUID() },
    auditId: null,
    ...overrides,
  };
}
function seat(overrides: Partial<DocumentDeliveryApi> = {}): DocumentDeliveryApi {
  return {
    inventory: async () => [],
    recover: async () => ({ state: "fenced", code: "document_delivery.request_unavailable" }),
    acknowledge: async () => {},
    prepare: async () => ({ state: "prepared" }),
    accept: async (operation) => ({ state: "accepted", result: result(operation.key) }),
    ...overrides,
  };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
const stores: DocumentDeliveryRecovery[] = [];
async function form(document: "receipt" | "invoice" = "receipt") {
  const recovery = await DocumentDeliveryRecovery.open(origin.applianceId);
  stores.push(recovery);
  await recovery.qualifyOrigin(origin);
  return { recovery, model: new DocumentPrinterForm(recovery, document) };
}
afterEach(async () => {
  vi.restoreAllMocks();
  for (const store of stores.splice(0)) store?.close();
  await new Promise<void>((resolve, reject) => {
    const q = indexedDB.deleteDatabase("waitron-document-routing-v1");
    q.onsuccess = () => resolve();
    q.onerror = () => reject(q.error);
    q.onblocked = () => reject(new Error("database left open"));
  });
});

describe("document selection", () => {
  it("preselects eligible dashboard memory, else sole offer, else requires a deliberate choice", async () => {
    const { model } = await form();
    model.open(offers(), b);
    expect(model.printerId).toBe(b);
    model.open(offers(), null);
    expect(model.printerId).toBeNull();
    expect(model.canPrint).toBe(false);
    expect(model.unavailablePreference).toBe(false);
    model.open(offers({ printers: [offers().printers[0]!] }), b);
    expect(model.printerId).toBe(a);
    expect(model.unavailablePreference).toBe(true);
  });
  it("device Invoice uses saved choice then profile default, never sole-offer or dashboard memory fallback", async () => {
    const { model } = await form("invoice");
    const context = { surface: "till", deviceId, profileId } as const;
    model.open(offers({ context, chosenPrinterId: a, defaultPrinterId: b, invoiceRevision: 0 }), b);
    expect(model.printerId).toBe(a);
    model.open(offers({ context, defaultPrinterId: b, invoiceRevision: 0 }), a);
    expect(model.printerId).toBe(b);
    model.open(offers({ context, printers: [offers().printers[0]!], invoiceRevision: 0 }), a);
    expect(model.printerId).toBeNull();
  });
  it("device Receipt consumes only effective Equipment choice, including switched-off chosen Receipt", async () => {
    const { model } = await form();
    const context = { surface: "till", deviceId, profileId } as const;
    model.open(offers({ context, chosenPrinterId: a, invoiceRevision: 0 }), b);
    expect(model.printerId).toBe(a);
    model.open(
      offers({
        context,
        chosenPrinterId: a,
        defaultPrinterId: null,
        printers: [offers().printers[1]!],
        invoiceRevision: 0,
      }),
      b,
    );
    expect(model.printerId).toBeNull();
  });
  it("keeps selection by id on reorder and requires reselection when withdrawn even with one remaining", async () => {
    const { model } = await form();
    model.open(offers(), a);
    model.applyOffers(offers({ printers: [...offers().printers].reverse() }));
    expect(model.printerId).toBe(a);
    model.applyOffers(offers({ printers: [offers().printers[1]!] }));
    expect(model.printerId).toBeNull();
    expect(model.selectionWithdrawn).toBe(true);
    model.selectPrinter(b);
    expect(model.printerId).toBe(b);
  });
  it("distinguishes loading, failed read and empty read; refresh never selects the returned sole printer", async () => {
    const { model } = await form();
    const token = model.beginLoad();
    expect(model.state).toBe("loading");
    model.readFailed(token);
    expect(model.state).toBe("read-failed");
    model.open(offers({ printers: [] }), null);
    expect(model.state).toBe("empty");
    expect(model.canPrint).toBe(false);
    model.applyOffers(offers({ printers: [offers().printers[0]!] }));
    expect(model.state).toBe("ready");
    expect(model.printerId).toBeNull();
  });
  it("selection, refusal, cancellation and empty offers never change accepted browser memory", async () => {
    const { model, recovery } = await form();
    await recovery.rememberAccepted(result(crypto.randomUUID()));
    const token = model.open(offers(), a);
    model.selectPrinter(b);
    await model.applyResult({ state: "refused", code: "printer.unavailable" }, token);
    model.close();
    model.open(offers({ printers: [] }), null);
    expect(await recovery.readPreference("receipt")).toBe(a);
  });
  it("freezes every submitted fact and cannot submit without recovered identity", async () => {
    const { model } = await form();
    const view = offers();
    model.open(view, a);
    expect(() => model.freezeIntent()).toThrow("recovery");
    await model.recover(seat());
    const intent = model.freezeIntent();
    view.printers[0]!.id = b;
    view.context.deviceId = deviceId;
    expect(intent).toEqual({
      medium: "print",
      origin,
      applianceId: origin.applianceId,
      saleId,
      document: "receipt",
      printerId: a,
      language: "es",
      context: { surface: "dashboard", deviceId: null, profileId: null },
      shownDesignation: "duplicate",
      replacesAttemptId: null,
    });
  });
  it("the submitted intent cannot be changed through what the form hands out", async () => {
    const { model } = await form();
    model.open(offers(), a);
    await model.recover(seat());
    await model.submit(seat());
    model.intent!.language = "en";
    expect(model.intent!.language).toBe("es");
  });
});

describe("explicit document operation", () => {
  it("persists before prepare, sends the same key to accept and remembers acceptance before acknowledgement", async () => {
    const { model, recovery } = await form();
    const calls: unknown[] = [];
    let acceptedKey = "";
    const api = seat({
      prepare: async (operation, intent) => {
        calls.push(["prepare", operation, intent]);
        expect(recovery.canSubmit({ kind: "sale", id: saleId })).toBe(false);
        return { state: "prepared" };
      },
      accept: async (operation) => {
        acceptedKey = operation.key;
        calls.push(["accept", operation]);
        return { state: "accepted", result: result(operation.key) };
      },
      acknowledge: async () => {
        calls.push(["ack", await recovery.readPreference("receipt")]);
      },
    });
    model.open(offers(), a);
    await model.recover(api);
    await model.submit(api);
    expect(model.state).toBe("accepted");
    expect(calls).toHaveLength(3);
    expect(calls[0]).toEqual(["prepare", { origin, key: acceptedKey }, model.intent]);
    expect(calls[1]).toEqual(["accept", { origin, key: acceptedKey }]);
    expect(calls[2]).toEqual(["ack", a]);
    model.statusUnavailable();
    expect(model.state).toBe("status-unavailable");
    expect(await recovery.readPreference("receipt")).toBe(a);
    expect(() => model.freezeIntent()).toThrow();
  });
  it("holds unknown acceptance until same-key fencing and never blindly accepts during recovery", async () => {
    const { model } = await form();
    let key = "";
    let accepts = 0;
    const resolutions: unknown[] = [];
    const api = seat({
      accept: async (operation) => {
        key = operation.key;
        accepts++;
        throw new Error("lost response");
      },
      recover: async (...args) => {
        resolutions.push(args);
        return { state: "fenced", code: "document_delivery.request_unavailable" };
      },
    });
    model.open(offers(), a);
    await model.recover(api);
    await model.submit(api);
    expect(model.state).toBe("unknown");
    expect(model.canPrint).toBe(false);
    await model.recover(api);
    expect(resolutions).toEqual([[{ origin, key }, { kind: "sale", id: saleId }, "fence"]]);
    expect(accepts).toBe(1);
    expect(model.canPrint).toBe(true);
  });
  it("retains late print acceptance without applying it to a reopened or logged-out form", async () => {
    const { model, recovery } = await form();
    const delayed = deferred<OperationResult<DeliveryResult>>();
    let key = "";
    const api = seat({
      accept: async (operation) => {
        key = operation.key;
        return delayed.promise;
      },
    });
    model.open(offers(), a);
    await model.recover(api);
    const sending = model.submit(api);
    await vi.waitFor(() => expect(key).not.toBe(""));
    model.close();
    model.open(offers({ saleId: b }), null);
    delayed.resolve({ state: "accepted", result: result(key) });
    await sending;
    expect(model.state).toBe("ready");
    expect(model.printerId).toBeNull();
    expect(await recovery.readPreference("receipt")).toBe(a);
  });
  it("old opening read and recovery cannot release the new opening gate", async () => {
    const { model } = await form();
    const inventory = deferred<[]>();
    const api = seat({ inventory: async () => inventory.promise });
    const old = model.open(offers(), a);
    const recovering = model.recover(api);
    model.close();
    model.open(offers({ saleId: b }), null);
    model.readFailed(old);
    model.applyOffers(offers(), old);
    inventory.resolve([]);
    await recovering;
    expect(model.saleId).toBe(b);
    expect(model.state).toBe("ready");
    expect(model.canPrint).toBe(false);
  });
  it("accepted preparation replay never dispatches acceptance a second time", async () => {
    const { model } = await form();
    let accepts = 0;
    const api = seat({
      prepare: async (operation) => ({ state: "accepted", result: result(operation.key) }),
      accept: async () => {
        accepts++;
        throw new Error("duplicate");
      },
    });
    model.open(offers(), a);
    await model.recover(api);
    await model.submit(api);
    expect(model.state).toBe("accepted");
    expect(accepts).toBe(0);
  });
  it("failed operation durability prevents any prepare or acceptance", async () => {
    const { model, recovery } = await form();
    let sends = 0;
    const api = seat({
      prepare: async () => {
        sends++;
        return { state: "prepared" };
      },
    });
    model.open(offers(), a);
    await model.recover(api);
    vi.spyOn(IDBDatabase.prototype, "transaction").mockImplementation(() => {
      throw new Error("quota");
    });
    await model.submit(api);
    expect(sends).toBe(0);
    expect(recovery.identityWarning).toBe(true);
    expect(model.canPrint).toBe(false);
  });
});

describe("Invoice Equipment save", () => {
  it("holds Print while selection save is unknown and preserves saved choice when refresh fails", async () => {
    const { model } = await form("invoice");
    let saveId = "";
    const api: InvoiceChoiceApi = {
      inventory: async () => [],
      recover: async (operation) => ({
        state: "accepted",
        result: {
          origin,
          saveId: operation.key,
          deviceId,
          revision: 2,
          chosenId: b,
          resolvedId: b,
        },
      }),
      acknowledge: async () => {},
      prepare: async (save) => {
        saveId = save.saveId;
        return { state: "prepared" };
      },
      accept: async () => {
        throw new Error("lost save response");
      },
    };
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 1,
      }),
      null,
    );
    await model.recover(seat());
    await model.saveInvoice(b, api);
    expect(saveId).not.toBe("");
    expect(model.state).toBe("unknown");
    expect(model.canPrint).toBe(false);
    await model.recoverInvoice(api);
    expect(model.printerId).toBe(b);
    expect(model.canPrint).toBe(true);
    model.readFailed(model.generation);
    expect(model.printerId).toBe(b);
    expect(model.savedRefreshUnavailable).toBe(true);
  });
  it("restores authoritative prior choice after definitive save refusal and allows valid Print", async () => {
    const { model } = await form("invoice");
    const api: InvoiceChoiceApi = {
      inventory: async () => [],
      recover: async () => ({ state: "fenced", code: "device.invoice_save_unavailable" }),
      acknowledge: async () => {},
      prepare: async () => ({ state: "refused", code: "printer.unavailable" }),
      accept: async () => {
        throw new Error("must not accept");
      },
    };
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 0,
      }),
      null,
    );
    await model.recover(seat());
    await model.saveInvoice(b, api);
    expect(model.printerId).toBe(a);
    expect(model.refusal).toBe("printer.unavailable");
    expect(model.canPrint).toBe(true);
  });
  it("late save after opening another sale is retained without changing its selection or gate", async () => {
    const { model } = await form("invoice");
    const delayed = deferred<OperationResult<InvoiceSaveResult>>();
    let key = "";
    const api: InvoiceChoiceApi = {
      inventory: async () => [],
      recover: async () => ({ state: "fenced", code: "device.invoice_save_unavailable" }),
      acknowledge: async () => {},
      prepare: async (save) => {
        key = save.saveId;
        return { state: "prepared" };
      },
      accept: async () => delayed.promise,
    };
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 0,
      }),
      null,
    );
    await model.recover(seat());
    const saving = model.saveInvoice(b, api);
    await vi.waitFor(() => expect(key).not.toBe(""));
    model.open(offers({ saleId: b }), a);
    delayed.resolve({
      state: "accepted",
      result: { origin, saveId: key, deviceId, revision: 1, chosenId: b, resolvedId: b },
    });
    await saving;
    expect(model.saleId).toBe(b);
    expect(model.printerId).toBe(a);
    expect(model.canPrint).toBe(false);
  });
});

describe("late protocol boundaries", () => {
  it("closing before preparation returns leaves recovery work but never sends acceptance", async () => {
    const { model, recovery } = await form();
    const prepared = deferred<OperationResult<DeliveryResult>>();
    let prepares = 0;
    let accepts = 0;
    const api = seat({
      prepare: async () => {
        prepares++;
        return prepared.promise;
      },
      accept: async (operation) => {
        accepts++;
        return { state: "accepted", result: result(operation.key) };
      },
    });
    model.open(offers(), a);
    await model.recover(api);
    const sending = model.submit(api);
    await vi.waitFor(() => expect(prepares).toBe(1));
    model.close();
    prepared.resolve({ state: "prepared" });
    await sending;
    expect(accepts).toBe(0);
    expect(await recovery.readPreference("receipt")).toBeNull();
    model.open(offers(), a);
    await model.recover(api);
    expect(model.canPrint).toBe(true);
  });
  it("acknowledgement failure keeps accepted state and a recoverable result", async () => {
    const { model, recovery } = await form();
    const acceptedWork = crypto.randomUUID();
    const api = seat({
      accept: async (operation) => ({
        state: "accepted",
        result: result(operation.key, { work: { kind: "receipt-job", id: acceptedWork } }),
      }),
      acknowledge: async () => {
        throw new Error("offline");
      },
    });
    model.open(offers(), a);
    await model.recover(api);
    await model.submit(api);
    expect(model.state).toBe("accepted");
    expect(model.canPrint).toBe(false);
    expect(await recovery.readPreference("receipt")).toBe(a);
    await model.recover(
      seat({
        recover: async (operation) => ({
          state: "accepted",
          result: result(operation.key, { work: { kind: "receipt-job", id: acceptedWork } }),
        }),
      }),
    );
    expect(model.state).toBe("accepted");
  });
  it("unknown device Invoice save blocks a reopened form before another selection can print", async () => {
    const { model, recovery } = await form("invoice");
    const pending = {
      kind: "invoice-save",
      operation: { origin, key: crypto.randomUUID() },
      subjectId: deviceId,
      fingerprint: "a".repeat(64),
    } as const;
    await recovery.retainOperation(pending);
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 0,
      }),
      null,
    );
    const api = seat({
      inventory: async (_origin, subject) => {
        if (subject.kind === "device") throw new Error("save history unavailable");
        return [];
      },
    });
    await model.recover(api);
    expect(model.canPrint).toBe(false);
  });
  it("a fenced unknown Invoice save restores the prior choice and permits explicit Print", async () => {
    const { model } = await form("invoice");
    const api: InvoiceChoiceApi = {
      inventory: async () => [],
      recover: async () => ({ state: "fenced", code: "device.invoice_save_unavailable" }),
      acknowledge: async () => {},
      prepare: async () => ({ state: "prepared" }),
      accept: async () => {
        throw new Error("offline");
      },
    };
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 0,
      }),
      null,
    );
    await model.recover(seat());
    await model.saveInvoice(b, api);
    expect(model.state).toBe("unknown");
    await model.recoverInvoice(api);
    expect(model.printerId).toBe(a);
    expect(model.state).toBe("ready");
    expect(model.canPrint).toBe(true);
  });
  it("device Invoice selection cannot bypass its confirmed Equipment save", async () => {
    const { model } = await form("invoice");
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 0,
      }),
      null,
    );
    await model.recover(seat());
    model.selectPrinter(b);
    expect(model.canPrint).toBe(false);
  });
  it("a saved Invoice choice does not hide an unknown later save", async () => {
    const { model } = await form("invoice");
    const api: InvoiceChoiceApi = {
      inventory: async () => [],
      recover: async () => ({ state: "fenced", code: "device.invoice_save_unavailable" }),
      acknowledge: async () => {},
      prepare: async () => ({ state: "prepared" }),
      accept: async (operation) => ({
        state: "accepted",
        result: {
          origin,
          saveId: operation.key,
          deviceId,
          revision: 1,
          chosenId: b,
          resolvedId: b,
        },
      }),
    };
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 0,
      }),
      null,
    );
    await model.recover(seat());
    await model.saveInvoice(b, api);
    expect(model.printerId).toBe(b);
    await model.saveInvoice(a, {
      ...api,
      accept: async () => {
        throw new Error("offline");
      },
    });
    expect(model.state).toBe("unknown");
    expect(model.canPrint).toBe(false);
  });
});

describe("offer refresh and unavailable protocol states", () => {
  it("a freshly constructed form reports nothing loaded and nothing chosen", async () => {
    const { model } = await form();
    expect(model.state).toBe("loading");
    expect(model.printerId).toBeNull();
    expect(model.unavailablePreference).toBe(false);
    expect(model.selectionWithdrawn).toBe(false);
    expect(model.refusal).toBeNull();
    expect(model.savedRefreshUnavailable).toBe(false);
    expect(model.saleId).toBeNull();
    expect(model.intent).toBeNull();
    expect(model.canPrint).toBe(false);
  });
  it.each([
    ["applianceId", (o: DocumentOffers): DocumentOffers => ({ ...o, applianceId: b })],
    [
      "origin.nodeId",
      (o: DocumentOffers): DocumentOffers => ({ ...o, origin: { ...o.origin, nodeId: b } }),
    ],
    [
      "origin.recoveryEpoch",
      (o: DocumentOffers): DocumentOffers => ({ ...o, origin: { ...o.origin, recoveryEpoch: b } }),
    ],
    [
      "context.surface",
      (o: DocumentOffers): DocumentOffers => ({
        ...o,
        context: { surface: "till", deviceId, profileId },
      }),
    ],
    [
      "context.deviceId",
      (o: DocumentOffers): DocumentOffers => ({
        ...o,
        context: { surface: "dashboard", deviceId: b, profileId },
      }),
    ],
    [
      "context.profileId",
      (o: DocumentOffers): DocumentOffers => ({
        ...o,
        context: { surface: "dashboard", deviceId, profileId: b },
      }),
    ],
  ])("a refresh that changes only %s is a new context", async (_field, change) => {
    const { model } = await form();
    const before = offers({
      context: { surface: "dashboard", deviceId, profileId },
      chosenPrinterId: a,
      invoiceRevision: 0,
    });
    model.open(before, null);
    await model.recover(seat());
    expect(model.printerId).toBe(a);
    expect(model.canPrint).toBe(true);
    const generation = model.generation;
    model.applyOffers(change(before));
    expect(model.generation).toBe(generation + 1);
    expect(model.printerId).toBeNull();
    expect(model.selectionWithdrawn).toBe(true);
    expect(model.state).toBe("ready");
    expect(model.canPrint).toBe(false);
  });
  it("a new authorized context invalidates the old selection and late acceptance callback", async () => {
    const { model } = await form();
    model.open(offers(), a);
    await model.recover(seat());
    const generation = model.generation;
    model.applyOffers(offers({ saleId: b }));
    await model.applyResult({ state: "accepted", result: result(crypto.randomUUID()) }, generation);
    expect(model.saleId).toBe(b);
    expect(model.printerId).toBeNull();
    expect(model.selectionWithdrawn).toBe(true);
    expect(model.state).toBe("ready");
    expect(model.canPrint).toBe(false);
  });
  it("unknown preparation or still-prepared acceptance remains recoverable without a new confirmation", async () => {
    const { model } = await form();
    model.open(offers(), a);
    await model.recover(seat());
    await model.submit(seat({ accept: async () => ({ state: "prepared" }) }));
    expect(model.state).toBe("unknown");
    expect(model.canPrint).toBe(false);
    model.readFailed(model.generation);
    model.statusUnavailable();
    expect(model.state).toBe("unknown");
    model.applyOffers(offers({ printers: [] }));
    expect(model.state).toBe("unknown");
    await model.recover(seat());
    expect(model.state).toBe("empty");
    expect(model.canPrint).toBe(false);
  });
  it("invalid printer choices and unavailable reads never become executable", async () => {
    const { model } = await form();
    expect(model.saleId).toBeNull();
    await expect(model.recover(seat())).rejects.toThrow("offers");
    model.open(offers(), a);
    await model.recover(seat());
    model.selectPrinter(crypto.randomUUID());
    expect(model.printerId).toBe(a);
    model.readFailed(model.generation);
    model.selectPrinter(b);
    expect(model.printerId).toBe(a);
    expect(model.canPrint).toBe(false);
    model.applyOffers(offers({ printers: [] }));
    expect(model.state).toBe("empty");
    await model.applyResult(
      { state: "fenced", code: "document_delivery.request_unavailable" },
      model.generation,
    );
    expect(model.state).toBe("empty");
  });
  it("failed recovery remains unknown and a stale failed read cannot overwrite a new opening", async () => {
    const { model } = await form();
    model.open(offers(), a);
    await model.recover(
      seat({
        inventory: async () => {
          throw new Error("offline");
        },
      }),
    );
    expect(model.state).toBe("unknown");
    let fail!: (error: Error) => void;
    const old = model.recover(
      seat({
        inventory: async () =>
          new Promise((_resolve, reject) => {
            fail = reject;
          }),
      }),
    );
    await vi.waitFor(() => expect(fail).toBeTypeOf("function"));
    model.open(offers({ saleId: b }), a);
    fail(new Error("offline"));
    await old;
    expect(model.state).toBe("ready");
    expect(model.saleId).toBe(b);
  });
  it("cannot start Invoice selection saves without a device, revision and eligible choice", async () => {
    const { model } = await form("invoice");
    const api: InvoiceChoiceApi = {
      ...seat(),
      prepare: async () => ({ state: "prepared" }),
      accept: async () => ({ state: "prepared" }),
    };
    model.open(offers(), a);
    await expect(model.saveInvoice(b, api)).rejects.toThrow("unavailable");
    model.open(
      offers({ context: { surface: "till", deviceId, profileId }, invoiceRevision: 1 }),
      null,
    );
    await expect(model.saveInvoice(crypto.randomUUID(), api)).rejects.toThrow("unavailable");
  });
  it("a still-prepared Invoice save holds selection until it can be reconciled", async () => {
    const { model } = await form("invoice");
    const api: InvoiceChoiceApi = {
      ...seat(),
      prepare: async () => ({ state: "prepared" }),
      accept: async () => ({ state: "prepared" }),
    };
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 0,
      }),
      null,
    );
    await model.recover(seat());
    await model.saveInvoice(b, api);
    expect(model.state).toBe("unknown");
    expect(model.canPrint).toBe(false);
  });
});

it("a reconciliation that is still prepared stays visibly unknown and cannot release Print", async () => {
  const { model } = await form();
  const api = seat({
    accept: async () => ({ state: "prepared" }),
    recover: async () => ({ state: "prepared" }),
  });
  model.open(offers(), a);
  await model.recover(api);
  await model.submit(api);
  expect(model.state).toBe("unknown");
  await model.recover(api);
  expect(model.state).toBe("unknown");
  expect(model.canPrint).toBe(false);
});

it("known acceptance recovered from inventory stays accepted when its acknowledgement is offline", async () => {
  const { model, recovery } = await form();
  const operation = { origin, key: crypto.randomUUID() };
  const accepted = result(operation.key);
  const api = seat({
    inventory: async () => [
      {
        operation,
        subjectId: saleId,
        fingerprint: "a".repeat(64),
        rememberPreference: true,
        outcome: { state: "accepted", result: accepted },
      },
    ],
    acknowledge: async () => {
      throw new Error("offline");
    },
  });
  model.open(offers(), a);
  await model.recover(api);
  expect(model.state).toBe("accepted");
  expect(model.canPrint).toBe(false);
  expect(await recovery.readPreference("receipt")).toBe(a);
});

describe("review: Invoice and stale callback races", () => {
  it("H1: another tab's unanswered device save holds Invoice Print", async () => {
    const { model } = await form("invoice");
    const other = await DocumentDeliveryRecovery.open(origin.applianceId);
    stores.push(other);
    await other.qualifyOrigin(origin);
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 0,
      }),
      null,
    );
    await model.recover(seat());
    expect(model.canPrint).toBe(true);
    await other.retainOperation({
      kind: "invoice-save",
      operation: { origin, key: crypto.randomUUID() },
      subjectId: deviceId,
      fingerprint: "a".repeat(64),
    });
    await vi.waitFor(() => expect(model.canPrint).toBe(false));
  });
  it("H2: another recovery cannot confirm an Invoice selection that was never saved", async () => {
    const { model } = await form("invoice");
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 0,
      }),
      null,
    );
    await model.recover(seat());
    model.selectPrinter(b);
    expect(model.canPrint).toBe(false);
    await model.recover(seat());
    expect(model.canPrint).toBe(false);
  });
  it("H3: older accepted Invoice recovery cannot replace newer offered revision", async () => {
    const { model } = await form("invoice");
    const operation = { origin, key: crypto.randomUUID() };
    const api = seat({
      inventory: async (_origin, subject) =>
        subject.kind === "device"
          ? [
              {
                operation,
                subjectId: deviceId,
                fingerprint: "a".repeat(64),
                outcome: {
                  state: "accepted",
                  result: {
                    origin,
                    saveId: operation.key,
                    deviceId,
                    revision: 5,
                    chosenId: a,
                    resolvedId: a,
                  },
                },
              },
            ]
          : [],
    });
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: b,
        invoiceRevision: 7,
      }),
      null,
    );
    await model.recover(api);
    expect(model.printerId).toBe(b);
    expect(model.canPrint).toBe(true);
  });
  it("H4: late print acceptance is retained without acknowledgement after reopening the same sale", async () => {
    const { model, recovery } = await form();
    const delayed = deferred<OperationResult<DeliveryResult>>();
    let key = "";
    let acknowledgements = 0;
    const acceptedWork = crypto.randomUUID();
    const api = seat({
      accept: async (operation) => {
        key = operation.key;
        return delayed.promise;
      },
      recover: async (operation) => ({
        state: "accepted",
        result: result(operation.key, { work: { kind: "receipt-job", id: acceptedWork } }),
      }),
      acknowledge: async () => {
        acknowledgements++;
      },
    });
    model.open(offers(), a);
    await model.recover(api);
    const sending = model.submit(api);
    await vi.waitFor(() => expect(key).not.toBe(""));
    model.open(offers(), a);
    delayed.resolve({
      state: "accepted",
      result: result(key, { work: { kind: "receipt-job", id: acceptedWork } }),
    });
    await sending;
    expect(acknowledgements).toBe(0);
    expect(model.state).toBe("ready");
    expect(model.canPrint).toBe(false);
    const retained = await recovery.recoverOutstanding({ kind: "sale", id: saleId }, api);
    expect(retained.map((entry) => entry.operation.key)).toEqual([key]);
  });
  it("H6: an Invoice preparation that returns after close never sends acceptance", async () => {
    const { model } = await form("invoice");
    const prepared = deferred<OperationResult<InvoiceSaveResult>>();
    let prepares = 0;
    let accepts = 0;
    const api: InvoiceChoiceApi = {
      ...seat(),
      prepare: async () => {
        prepares++;
        return prepared.promise;
      },
      accept: async () => {
        accepts++;
        return { state: "prepared" };
      },
    };
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 0,
      }),
      null,
    );
    await model.recover(seat());
    const saving = model.saveInvoice(b, api);
    await vi.waitFor(() => expect(prepares).toBe(1));
    model.close();
    prepared.resolve({ state: "prepared" });
    await saving;
    expect(accepts).toBe(0);
  });
  it("M1: refused save cannot restore a printer withdrawn during the save", async () => {
    const { model } = await form("invoice");
    const response = deferred<OperationResult<InvoiceSaveResult>>();
    let sent = false;
    const api: InvoiceChoiceApi = {
      ...seat(),
      prepare: async () => {
        sent = true;
        return response.promise;
      },
      accept: async () => ({ state: "prepared" }),
    };
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 0,
      }),
      null,
    );
    await model.recover(seat());
    const saving = model.saveInvoice(b, api);
    await vi.waitFor(() => expect(sent).toBe(true));
    model.applyOffers(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 0,
        printers: [offers().printers[1]!],
      }),
    );
    response.resolve({ state: "refused", code: "printer.unavailable" });
    await saving;
    expect(model.printerId).toBeNull();
    expect(model.canPrint).toBe(false);
  });
  it("M2: context replacement during prepare clears its old saving state and gate", async () => {
    const { model } = await form();
    const prepared = deferred<OperationResult<DeliveryResult>>();
    let sent = false;
    const api = seat({
      prepare: async () => {
        sent = true;
        return prepared.promise;
      },
    });
    model.open(offers(), a);
    await model.recover(api);
    const sending = model.submit(api);
    await vi.waitFor(() => expect(sent).toBe(true));
    model.applyOffers(offers({ saleId: b }));
    prepared.resolve({ state: "prepared" });
    await sending;
    await model.recover(seat());
    expect(model.state).toBe("ready");
    expect(model.canPrint).toBe(false);
  });
  it("M4: Receipt with no chosen printer consumes the eligible profile default", async () => {
    const { model } = await form();
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: null,
        defaultPrinterId: b,
        invoiceRevision: 0,
      }),
      null,
    );
    expect(model.printerId).toBe(b);
  });
  it("L3: accepting a device Receipt changes no dashboard printer memory", async () => {
    const { model, recovery } = await form();
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 0,
      }),
      null,
    );
    await model.recover(seat());
    await model.submit(seat());
    expect(model.state).toBe("accepted");
    expect(await recovery.readPreference("receipt")).toBeNull();
  });
});

it("review L4: save fingerprints use normalized field order even when origin fields arrive reversed", async () => {
  const { model, recovery } = await form("invoice");
  let saveId = "";
  const reversed = {
    recoveryEpoch: origin.recoveryEpoch,
    nodeId: origin.nodeId,
    applianceId: origin.applianceId,
  };
  const api: InvoiceChoiceApi = {
    ...seat(),
    prepare: async (save) => {
      saveId = save.saveId;
      return { state: "prepared" };
    },
    accept: async () => ({ state: "prepared" }),
    recover: async () => ({ state: "prepared" }),
  };
  model.open(
    offers({
      origin: reversed,
      context: { surface: "till", deviceId, profileId },
      chosenPrinterId: a,
      invoiceRevision: 0,
    }),
    null,
  );
  await model.recover(seat());
  await model.saveInvoice(b, api);
  const canonical = `{"origin":{"applianceId":"${origin.applianceId}","nodeId":"${origin.nodeId}","recoveryEpoch":"${origin.recoveryEpoch}"},"applianceId":"${origin.applianceId}","saveId":"${saveId}","deviceId":"${deviceId}","expectedRevision":0,"selection":{"id":"${b}"}}`;
  const expected = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical))),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
  const retained = await recovery.recoverOutstanding({ kind: "device", id: deviceId }, api);
  expect(retained[0]?.fingerprint).toBe(expected);
});

describe("states a refresh must not overwrite", () => {
  it("a refresh or failed read leaves a print that is sending, accepted, accepted with its status unreadable, or unknown as it is", async () => {
    const { model } = await form();
    const accepted = deferred<OperationResult<DeliveryResult>>();
    let lost = false;
    let key = "";
    const api = seat({
      accept: async (operation) => {
        key = operation.key;
        return lost ? Promise.reject(new Error("lost response")) : accepted.promise;
      },
    });
    const refreshKeeps = (state: string) => {
      model.applyOffers(offers());
      model.readFailed(model.generation);
      expect(model.state).toBe(state);
    };
    model.open(offers(), a);
    await model.recover(api);
    const sending = model.submit(api);
    refreshKeeps("saving");
    await vi.waitFor(() => expect(key).not.toBe(""));
    accepted.resolve({ state: "accepted", result: result(key) });
    await sending;
    refreshKeeps("accepted");
    model.statusUnavailable();
    refreshKeeps("status-unavailable");
    lost = true;
    model.open(offers(), a);
    await model.recover(api);
    await model.submit(api);
    refreshKeeps("unknown");
  });
});

describe("what Print requires", () => {
  it("a dashboard Invoice prints once recovered and when offered, whichever printer is chosen", async () => {
    const { model } = await form("invoice");
    model.open(offers(), a);
    expect(model.canPrint).toBe(false);
    await model.recover(seat());
    expect(model.canPrint).toBe(true);
    model.selectPrinter(b);
    expect(model.selectionWithdrawn).toBe(false);
    expect(model.canPrint).toBe(true);
    model.open(offers({ actions: { ...offers().actions, print: false } }), a);
    await model.recover(seat());
    expect(model.canPrint).toBe(false);
  });
  it("re-choosing a device Invoice's saved printer, or another printer for a device Receipt, keeps Print", async () => {
    const context = { surface: "till", deviceId, profileId } as const;
    const invoice = (await form("invoice")).model;
    invoice.open(offers({ context, chosenPrinterId: a, invoiceRevision: 0 }), null);
    await invoice.recover(seat());
    invoice.selectPrinter(a);
    expect(invoice.canPrint).toBe(true);
    const receipt = (await form()).model;
    receipt.open(offers({ context, chosenPrinterId: a, invoiceRevision: 0 }), null);
    await receipt.recover(seat());
    receipt.selectPrinter(b);
    expect(receipt.canPrint).toBe(true);
  });
});

describe("what a new load or a changed sale context resets", () => {
  it("a new load clears the last sale's choice and notices and ignores the old read", async () => {
    const { model } = await form();
    model.open(offers(), null);
    model.applyOffers(offers());
    expect(model.selectionWithdrawn).toBe(false);
    const old = model.open(offers({ printers: [offers().printers[0]!] }), b);
    expect(model.printerId).toBe(a);
    expect(model.unavailablePreference).toBe(true);
    model.beginLoad();
    expect(model.printerId).toBeNull();
    expect(model.unavailablePreference).toBe(false);
    model.open(offers(), a);
    model.applyOffers(offers({ printers: [offers().printers[1]!] }));
    expect(model.selectionWithdrawn).toBe(true);
    const loading = model.beginLoad();
    expect(model.state).toBe("loading");
    expect(model.saleId).toBeNull();
    expect(model.selectionWithdrawn).toBe(false);
    model.readFailed(old);
    expect(model.state).toBe("loading");
    model.readFailed(loading);
    expect(model.state).toBe("read-failed");
  });
  it("after the till moves to another profile, Print waits for a fresh recovery even for the same sale", async () => {
    const { model } = await form();
    const on = (profile: string) =>
      offers({
        context: { surface: "till", deviceId, profileId: profile },
        chosenPrinterId: a,
        invoiceRevision: 0,
      });
    model.beginLoad();
    model.open(on(profileId), null);
    await model.recover(seat());
    expect(model.canPrint).toBe(true);
    model.applyOffers(on(crypto.randomUUID()));
    expect(model.printerId).toBeNull();
    model.selectPrinter(a);
    expect(model.canPrint).toBe(false);
    await model.recover(seat());
    expect(model.canPrint).toBe(true);
  });
  it("after the sale changes, a dashboard Invoice or a device Receipt prints once recovered", async () => {
    const invoice = (await form("invoice")).model;
    invoice.open(offers(), a);
    await invoice.recover(seat());
    invoice.applyOffers(offers({ saleId: b }));
    invoice.selectPrinter(a);
    await invoice.recover(seat());
    expect(invoice.canPrint).toBe(true);
    const context = { surface: "till", deviceId, profileId } as const;
    const receipt = (await form()).model;
    receipt.open(offers({ context, chosenPrinterId: a, invoiceRevision: 0 }), null);
    await receipt.recover(seat());
    receipt.applyOffers(offers({ context, chosenPrinterId: a, invoiceRevision: 0, saleId: b }));
    receipt.selectPrinter(a);
    await receipt.recover(seat());
    expect(receipt.canPrint).toBe(true);
  });
});

describe("a device's saved Invoice choice", () => {
  const context = { surface: "till", deviceId, profileId } as const;
  const sale = (id: string) =>
    offers({ context, saleId: id, chosenPrinterId: a, invoiceRevision: 0 });
  const saveResult = (saveId: string, resolvedId = b): InvoiceSaveResult => ({
    origin,
    saveId,
    deviceId,
    revision: 1,
    chosenId: b,
    resolvedId,
  });
  it("stays unknown when the device's check fails, on opening and after the sale changes", async () => {
    const { model } = await form("invoice");
    const deviceOffline = seat({
      inventory: async (_origin, subject) => {
        if (subject.kind === "device") throw new Error("offline");
        return [];
      },
    });
    model.open(sale(saleId), null);
    await model.recover(deviceOffline);
    expect(model.state).toBe("unknown");
    expect(model.canPrint).toBe(false);
    model.applyOffers(sale(b));
    await model.recover(deviceOffline);
    expect(model.state).toBe("unknown");
  });
  it("a failed check holds the choice as unknown unless a save already confirmed it", async () => {
    const { model } = await form("invoice");
    const offline = seat({
      inventory: async () => {
        throw new Error("offline");
      },
    });
    let during = "";
    const saves: InvoiceChoiceApi = {
      ...seat(),
      prepare: async (save) => {
        during = model.state;
        return { state: "accepted", result: saveResult(save.saveId) };
      },
      accept: async () => ({ state: "prepared" }),
    };
    model.open(sale(saleId), null);
    await model.recover(seat());
    await model.recoverInvoice(offline);
    expect(model.state).toBe("unknown");
    expect(model.canPrint).toBe(false);
    model.open(sale(saleId), null);
    await model.recover(seat());
    await model.saveInvoice(b, saves);
    expect(during).toBe("saving");
    expect(model.printerId).toBe(b);
    expect(model.canPrint).toBe(true);
    await model.recoverInvoice(offline);
    expect(model.state).toBe("ready");
    model.readFailed(model.generation);
    expect(model.savedRefreshUnavailable).toBe(true);
    model.applyOffers(sale(b));
    model.readFailed(model.generation);
    expect(model.state).toBe("read-failed");
    model.beginLoad();
    expect(model.savedRefreshUnavailable).toBe(false);
  });
  it("a confirmed save to a printer this device is not offered leaves no printer chosen", async () => {
    const { model } = await form("invoice");
    model.open(sale(saleId), null);
    await model.recover(seat());
    await model.saveInvoice(b, {
      ...seat(),
      prepare: async (save) => ({
        state: "accepted",
        result: saveResult(save.saveId, crypto.randomUUID()),
      }),
      accept: async () => ({ state: "prepared" }),
    });
    expect(model.printerId).toBeNull();
    expect(model.canPrint).toBe(false);
  });
  it("a save answered after another sale opened changes nothing there and stays unacknowledged", async () => {
    const { model } = await form("invoice");
    const lost = deferred<void>();
    const accepted = deferred<OperationResult<InvoiceSaveResult>>();
    let acks = 0;
    let key = "";
    const api = (prepare: InvoiceChoiceApi["prepare"]): InvoiceChoiceApi => ({
      ...seat({
        acknowledge: async () => {
          acks++;
        },
      }),
      prepare,
      accept: async () => accepted.promise,
    });
    model.open(sale(saleId), null);
    await model.recover(seat());
    const failing = model.saveInvoice(
      b,
      api(async (save) => {
        key = save.saveId;
        await lost.promise;
        throw new Error("lost response");
      }),
    );
    await vi.waitFor(() => expect(key).not.toBe(""));
    model.open(sale(b), null);
    lost.resolve();
    await failing;
    expect(model.state).toBe("ready");
    key = "";
    const saving = model.saveInvoice(
      b,
      api(async (save) => {
        key = save.saveId;
        return { state: "prepared" };
      }),
    );
    await vi.waitFor(() => expect(key).not.toBe(""));
    model.open(sale(saleId), null);
    acks = 0;
    accepted.resolve({ state: "accepted", result: saveResult(key) });
    await saving;
    expect(model.printerId).toBe(a);
    expect(acks).toBe(0);
  });
  it("a check answered after another sale opened changes nothing there", async () => {
    const { model } = await form("invoice");
    const found = deferred<Awaited<ReturnType<DocumentDeliveryApi["inventory"]>>>();
    const key = crypto.randomUUID();
    let acks = 0;
    let fail!: (error: Error) => void;
    const acknowledge = async () => {
      acks++;
    };
    model.open(sale(saleId), null);
    const checking = model.recoverInvoice(seat({ inventory: () => found.promise, acknowledge }));
    model.open(sale(b), null);
    found.resolve([
      {
        operation: { origin, key },
        subjectId: deviceId,
        fingerprint: "a".repeat(64),
        outcome: { state: "accepted", result: saveResult(key) },
      },
    ]);
    await checking;
    expect(model.printerId).toBe(a);
    expect(acks).toBe(0);
    const failing = model.recoverInvoice(
      seat({
        inventory: () =>
          new Promise((_resolve, reject) => {
            fail = reject;
          }),
      }),
    );
    await vi.waitFor(() => expect(fail).toBeTypeOf("function"));
    model.open(sale(saleId), null);
    fail(new Error("offline"));
    await failing;
    expect(model.state).toBe("ready");
  });
  it("a save still undecided keeps the choice unknown; once fenced with no printers left, none is chosen", async () => {
    const { model } = await form("invoice");
    let decided = false;
    const api: InvoiceChoiceApi = {
      ...seat(),
      recover: async () =>
        decided
          ? { state: "fenced", code: "device.invoice_save_unavailable" }
          : { state: "prepared" },
      prepare: async () => ({ state: "prepared" }),
      accept: async () => {
        throw new Error("lost save response");
      },
    };
    model.open(sale(saleId), null);
    await model.recover(seat());
    await model.saveInvoice(b, api);
    await model.recoverInvoice(api);
    expect(model.state).toBe("unknown");
    expect(model.canPrint).toBe(false);
    model.applyOffers(offers({ context, invoiceRevision: 0, printers: [] }));
    decided = true;
    await model.recoverInvoice(api);
    expect(model.state).toBe("empty");
    expect(model.printerId).toBeNull();
  });
  it("is not saved from a Receipt form, before opening, without a device, while unknown or while another save is undecided", async () => {
    let prepares = 0;
    const api: InvoiceChoiceApi = {
      ...seat(),
      recover: async () => ({ state: "prepared" }),
      prepare: async () => {
        prepares++;
        return { state: "prepared" };
      },
      accept: async () => ({ state: "prepared" }),
    };
    const receipt = (await form()).model;
    receipt.open(sale(saleId), null);
    await receipt.recover(seat());
    await expect(receipt.saveInvoice(b, api)).rejects.toThrow("Invoice save unavailable");
    const { model } = await form("invoice");
    await expect(model.saveInvoice(b, api)).rejects.toThrow("Invoice save unavailable");
    model.open(offers(), null);
    await model.recover(seat());
    await expect(model.saveInvoice(b, api)).rejects.toThrow("Invoice save unavailable");
    model.open(sale(saleId), null);
    await model.recover(seat());
    await model.saveInvoice(b, api);
    expect(model.state).toBe("unknown");
    await expect(model.saveInvoice(a, api)).rejects.toThrow("Invoice save unavailable");
    model.open(sale(saleId), null);
    await model.saveInvoice(a, api);
    expect(model.state).toBe("unknown");
    expect(prepares).toBe(1);
  });
});

describe("print answers", () => {
  it("a refused print returns to ready with its reason, and a lost answer after reopening changes nothing", async () => {
    const { model } = await form();
    let fail!: (error: Error) => void;
    model.open(offers(), a);
    await model.recover(seat());
    await model.submit(
      seat({ prepare: async () => ({ state: "refused", code: "printer.unavailable" }) }),
    );
    expect(model.state).toBe("ready");
    expect(model.refusal).toBe("printer.unavailable");
    expect(model.canPrint).toBe(true);
    const sending = model.submit(
      seat({ prepare: () => new Promise((_resolve, reject) => (fail = reject)) }),
    );
    await vi.waitFor(() => expect(fail).toBeTypeOf("function"));
    model.open(offers({ saleId: b }), a);
    fail(new Error("lost response"));
    await sending;
    expect(model.state).toBe("ready");
  });
  it("an accepted dashboard Invoice stays accepted when recovery runs again", async () => {
    const { model } = await form("invoice");
    const api = seat({
      accept: async (operation) => ({
        state: "accepted",
        result: result(operation.key, { document: "invoice" }),
      }),
    });
    model.open(offers(), a);
    await model.recover(api);
    await model.submit(api);
    await model.recover(api);
    expect(model.state).toBe("accepted");
  });
  it("recovery acknowledges a found acceptance, not after reopening, and holds for another tab's undecided print", async () => {
    const { model } = await form();
    const acknowledged: string[] = [];
    const late = deferred<Awaited<ReturnType<DocumentDeliveryApi["inventory"]>>>();
    const found = (key: string, subjectId = saleId, accepted = true) => ({
      operation: { origin, key },
      subjectId,
      fingerprint: "a".repeat(64),
      outcome: accepted
        ? { state: "accepted" as const, result: result(key) }
        : { state: "prepared" as const },
    });
    const acknowledge = async (operation: { key: string }) => {
      acknowledged.push(operation.key);
    };
    const first = crypto.randomUUID();
    model.open(offers(), a);
    await model.recover(seat({ inventory: async () => [found(first)], acknowledge }));
    expect(model.state).toBe("accepted");
    expect(acknowledged).toEqual([first]);
    const recovering = model.recover(seat({ inventory: () => late.promise, acknowledge }));
    model.open(offers({ saleId: b }), a);
    late.resolve([found(crypto.randomUUID())]);
    await recovering;
    expect(model.state).toBe("ready");
    expect(acknowledged).toEqual([first]);
    await model.recover(
      seat({
        inventory: async () => [found(crypto.randomUUID(), b, false)],
        recover: async () => ({ state: "prepared" }),
      }),
    );
    expect(model.state).toBe("unknown");
    expect(model.canPrint).toBe(false);
  });
  it("a dashboard print signed in on a device leaves the dashboard's remembered printer alone", async () => {
    const { model, recovery } = await form();
    model.open(
      offers({
        context: { surface: "dashboard", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 0,
      }),
      null,
    );
    await model.recover(seat());
    await model.submit(seat());
    expect(model.state).toBe("accepted");
    expect(await recovery.readPreference("receipt")).toBeNull();
  });
});
