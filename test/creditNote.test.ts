import { describe, it, expect } from "vitest";
import { XMLValidator, XMLParser } from "fast-xml-parser";
import { generateCreditNoteUblXml } from "../src/ubl/generate.ts";
import { generateCreditNoteJournalEntry } from "../src/accounting/journal.ts";
import { buildVatReturnD300 } from "../src/accounting/reports.ts";
import { computeInvoiceTotals } from "../src/domain/invoice.ts";
import type { CreditNote } from "../src/domain/creditNote.ts";
import type { Invoice, Party } from "../src/domain/types.ts";

const supplier: Party = {
  id: "s1", name: "Furnizor SRL", taxId: "RO40000001", country: "RO",
  city: "Bucuresti", address: "Str. A", vatPayer: true, createdAt: "x",
};
const customer: Party = {
  id: "c1", name: "Client SRL", taxId: "RO40000002", country: "RO",
  city: "Cluj", address: "Str. B", vatPayer: true, createdAt: "x",
};

function makeCreditNote(): CreditNote {
  const t = computeInvoiceTotals([
    { description: "Storno consultanta", quantity: 1, unitPriceMinor: 100000, vatRate: 21 },
  ]);
  return {
    id: "cn1", number: "STORNO-2026-0001", issueDate: "2026-07-10", currency: "RON",
    supplierId: "s1", customerId: "c1", originalInvoiceId: "i1",
    originalInvoiceNumber: "CAI-2026-0001", originalIssueDate: "2026-07-06",
    reason: "Retur marfa", lines: t.lines, vatBreakdown: t.vatBreakdown,
    totalNetMinor: t.totalNetMinor, totalVatMinor: t.totalVatMinor,
    totalGrossMinor: t.totalGrossMinor, status: "issued", createdAt: "x", updatedAt: "x",
  };
}

function saleFromCn(cn: CreditNote): Invoice {
  return {
    id: "i1", number: cn.originalInvoiceNumber, issueDate: cn.originalIssueDate,
    dueDate: cn.originalIssueDate, currency: "RON", supplierId: "s1", customerId: "c1",
    lines: cn.lines, vatBreakdown: cn.vatBreakdown, totalNetMinor: cn.totalNetMinor,
    totalVatMinor: cn.totalVatMinor, totalGrossMinor: cn.totalGrossMinor,
    status: "issued", createdAt: "x", updatedAt: "x",
  };
}

describe("storno / nota de credit", () => {
  const cn = makeCreditNote();
  const xml = generateCreditNoteUblXml({ creditNote: cn, supplier, customer });

  it("genereaza UBL CreditNote valid", () => {
    expect(XMLValidator.validate(xml)).toBe(true);
    const p = new XMLParser({ ignoreAttributes: false, removeNSPrefix: true, parseTagValue: false });
    const doc = p.parse(xml).CreditNote;
    expect(doc).toBeDefined();
    expect(doc.CreditNoteTypeCode).toBe("381");
    expect(doc.ID).toBe("STORNO-2026-0001");
  });

  it("refera factura originala (BillingReference)", () => {
    expect(xml).toContain("BillingReference");
    expect(xml).toContain("CAI-2026-0001");
  });

  it("nota contabila de stornare este echilibrata si inversa vanzarii", () => {
    const e = generateCreditNoteJournalEntry(cn);
    expect(e.balanced).toBe(true);
    // 704 D 100.00, 4427 D 21.00, 411 C 121.00
    expect(e.lines.find((l) => l.account === "704")!.debitMinor).toBe(100000);
    expect(e.lines.find((l) => l.account === "4427")!.debitMinor).toBe(21000);
    expect(e.lines.find((l) => l.account === "411")!.creditMinor).toBe(121000);
  });

  it("stornul reduce TVA colectata in D300", () => {
    const sale = saleFromCn(cn);
    const period = { from: "2026-07-01", to: "2026-07-31" };
    const withoutStorno = buildVatReturnD300([sale], [], period);
    const withStorno = buildVatReturnD300([sale], [], period, [cn]);
    expect(withoutStorno.outputVatMinor).toBe(21000);
    expect(withStorno.outputVatMinor).toBe(0); // stornat integral
    expect(withStorno.netVatMinor).toBe(0);
  });
});
