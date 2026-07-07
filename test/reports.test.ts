import { describe, it, expect } from "vitest";
import {
  collectJournalEntries,
  buildTrialBalance,
  buildVatReturnD300,
  buildD394,
} from "../src/accounting/reports.ts";
import { computeInvoiceTotals } from "../src/domain/invoice.ts";
import { computePurchaseTotals } from "../src/domain/purchase.ts";
import type { Invoice } from "../src/domain/types.ts";
import type { PurchaseInvoice } from "../src/domain/purchase.ts";

function sale(net: number, rate: number, date = "2026-07-06"): Invoice {
  const t = computeInvoiceTotals([
    { description: "Serviciu", quantity: 1, unitPriceMinor: net, vatRate: rate },
  ]);
  return {
    id: "i" + net, number: "CAI-" + net, issueDate: date, dueDate: date, currency: "RON",
    supplierId: "s1", customerId: "c1", lines: t.lines, vatBreakdown: t.vatBreakdown,
    totalNetMinor: t.totalNetMinor, totalVatMinor: t.totalVatMinor,
    totalGrossMinor: t.totalGrossMinor, status: "issued", createdAt: "x", updatedAt: "x",
  };
}

function buy(net: number, rate: number, date = "2026-07-06"): PurchaseInvoice {
  const t = computePurchaseTotals([
    { description: "Cheltuiala", quantity: 1, unitPriceMinor: net, vatRate: rate, account: "628" },
  ]);
  return {
    id: "p" + net, supplierNumber: "F" + net, reference: "ACHIZ-" + net,
    issueDate: date, dueDate: date, currency: "RON", supplierId: "sup1",
    lines: t.lines, vatBreakdown: t.vatBreakdown, totalNetMinor: t.totalNetMinor,
    totalVatMinor: t.totalVatMinor, totalGrossMinor: t.totalGrossMinor,
    deductibleVatMinor: t.deductibleVatMinor, status: "recorded", source: "manual",
    createdAt: "x", updatedAt: "x",
  };
}

const period = { from: "2026-07-01", to: "2026-07-31" };

describe("rapoarte contabile", () => {
  it("balanta de verificare este echilibrata", () => {
    const invoices = [sale(100000, 21), sale(50000, 11)];
    const purchases = [buy(30000, 21)];
    const tb = buildTrialBalance(collectJournalEntries(invoices, purchases));
    expect(tb.balanced).toBe(true);
    expect(tb.totalDebitMinor).toBe(tb.totalCreditMinor);
  });

  it("decontul D300 calculeaza TVA de plata", () => {
    // Vanzari: 100000 @21% = 21000 colectat. Achizitii: 30000 @21% = 6300 deductibil.
    const d300 = buildVatReturnD300([sale(100000, 21)], [buy(30000, 21)], period);
    expect(d300.outputVatMinor).toBe(21000);
    expect(d300.inputVatMinor).toBe(6300);
    expect(d300.netVatMinor).toBe(14700); // de plata
    expect(d300.resultAccount).toBe("4423");
  });

  it("decontul D300 detecteaza TVA de recuperat", () => {
    const d300 = buildVatReturnD300([sale(10000, 21)], [buy(100000, 21)], period);
    expect(d300.netVatMinor).toBeLessThan(0);
    expect(d300.resultAccount).toBe("4424");
  });

  it("filtreaza pe perioada", () => {
    const inAug = sale(100000, 21, "2026-08-15");
    const inJul = sale(50000, 21, "2026-07-15");
    const d300 = buildVatReturnD300([inAug, inJul], [], period);
    // doar iulie intra
    expect(d300.taxableSalesMinor).toBe(50000);
  });

  it("D394 grupeaza pe partener si tip", () => {
    const d394 = buildD394([sale(100000, 21)], [buy(30000, 21)], period);
    expect(d394.rows.some((r) => r.kind === "livrari")).toBe(true);
    expect(d394.rows.some((r) => r.kind === "achizitii")).toBe(true);
  });
});
