import { describe, it, expect } from "vitest";
import { generateSalesJournalEntry } from "../src/accounting/journal.ts";
import { computeInvoiceTotals } from "../src/domain/invoice.ts";
import type { Invoice } from "../src/domain/types.ts";

function makeInvoice(): Invoice {
  const t = computeInvoiceTotals([
    { description: "Servicii", quantity: 1, unitPriceMinor: 10000, vatRate: 21 },
  ]);
  return {
    id: "i1", number: "CAI-2026-0001", issueDate: "2026-07-06", dueDate: "2026-08-05",
    currency: "RON", supplierId: "s1", customerId: "c1",
    lines: t.lines, vatBreakdown: t.vatBreakdown,
    totalNetMinor: t.totalNetMinor, totalVatMinor: t.totalVatMinor,
    totalGrossMinor: t.totalGrossMinor, status: "issued",
    createdAt: "x", updatedAt: "x",
  };
}

describe("nota contabila automata (vanzare)", () => {
  const entry = generateSalesJournalEntry(makeInvoice());

  it("este echilibrata (debit = credit)", () => {
    expect(entry.balanced).toBe(true);
    const debit = entry.lines.reduce((s, l) => s + l.debitMinor, 0);
    const credit = entry.lines.reduce((s, l) => s + l.creditMinor, 0);
    expect(debit).toBe(credit);
    expect(debit).toBe(12100); // 121.00
  });

  it("debiteaza 411 Clienti cu totalul brut", () => {
    const c411 = entry.lines.find((l) => l.account === "411")!;
    expect(c411.debitMinor).toBe(12100);
  });

  it("crediteaza 704 Venituri cu baza si 4427 TVA cu TVA-ul", () => {
    const rev = entry.lines.find((l) => l.account === "704")!;
    const vat = entry.lines.find((l) => l.account === "4427")!;
    expect(rev.creditMinor).toBe(10000);
    expect(vat.creditMinor).toBe(2100);
  });

  it("nu genereaza linie de TVA cand TVA = 0", () => {
    const t = computeInvoiceTotals([
      { description: "Scutit", quantity: 1, unitPriceMinor: 10000, vatRate: 0 },
    ]);
    const inv = { ...makeInvoice(), lines: t.lines, vatBreakdown: t.vatBreakdown,
      totalNetMinor: t.totalNetMinor, totalVatMinor: t.totalVatMinor,
      totalGrossMinor: t.totalGrossMinor };
    const e = generateSalesJournalEntry(inv);
    expect(e.lines.find((l) => l.account === "4427")).toBeUndefined();
    expect(e.balanced).toBe(true);
  });
});
