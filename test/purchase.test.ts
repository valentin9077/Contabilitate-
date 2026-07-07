import { describe, it, expect } from "vitest";
import { computePurchaseTotals } from "../src/domain/purchase.ts";
import { generatePurchaseJournalEntry } from "../src/accounting/journal.ts";
import type { PurchaseInvoice } from "../src/domain/purchase.ts";

function makePurchase(): PurchaseInvoice {
  const t = computePurchaseTotals([
    { description: "Chirie birou", quantity: 1, unitPriceMinor: 100000, vatRate: 21, account: "612" },
    { description: "Consumabile", quantity: 1, unitPriceMinor: 20000, vatRate: 21, account: "302" },
  ]);
  return {
    id: "p1", supplierNumber: "FURN-555", reference: "ACHIZ-2026-0001",
    issueDate: "2026-07-06", dueDate: "2026-08-05", currency: "RON", supplierId: "s1",
    lines: t.lines, vatBreakdown: t.vatBreakdown,
    totalNetMinor: t.totalNetMinor, totalVatMinor: t.totalVatMinor,
    totalGrossMinor: t.totalGrossMinor, deductibleVatMinor: t.deductibleVatMinor,
    status: "recorded", source: "manual", createdAt: "x", updatedAt: "x",
  };
}

describe("facturi de achizitie", () => {
  it("calculeaza TVA deductibila corect", () => {
    const t = computePurchaseTotals([
      { description: "Serviciu", quantity: 1, unitPriceMinor: 100000, vatRate: 21 },
    ]);
    expect(t.totalNetMinor).toBe(100000); // 1000.00
    expect(t.totalVatMinor).toBe(21000); // 210.00
    expect(t.deductibleVatMinor).toBe(21000);
    expect(t.lines[0]!.account).toBe("628"); // cont implicit
  });

  it("respecta contul specificat pe linie", () => {
    const t = computePurchaseTotals([
      { description: "Marfa", quantity: 1, unitPriceMinor: 50000, vatRate: 21, account: "371" },
    ]);
    expect(t.lines[0]!.account).toBe("371");
  });

  it("genereaza nota contabila echilibrata cu conturi multiple", () => {
    const e = generatePurchaseJournalEntry(makePurchase());
    expect(e.balanced).toBe(true);
    // 612 (100000) + 302 (20000) + 4426 (25200) = 401 (145200)
    const c612 = e.lines.find((l) => l.account === "612")!;
    const c302 = e.lines.find((l) => l.account === "302")!;
    const c4426 = e.lines.find((l) => l.account === "4426")!;
    const c401 = e.lines.find((l) => l.account === "401")!;
    expect(c612.debitMinor).toBe(100000);
    expect(c302.debitMinor).toBe(20000);
    expect(c4426.debitMinor).toBe(25200); // 21% din 120000
    expect(c401.creditMinor).toBe(145200);
  });
});
