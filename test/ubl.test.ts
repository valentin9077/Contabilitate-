import { describe, it, expect } from "vitest";
import { XMLValidator, XMLParser } from "fast-xml-parser";
import { generateUblXml } from "../src/ubl/generate.ts";
import { computeInvoiceTotals } from "../src/domain/invoice.ts";
import type { Invoice, Party } from "../src/domain/types.ts";

const supplier: Party = {
  id: "s1", name: "Furnizor SRL", taxId: "RO40000001", registrationId: "J40/1/2026",
  country: "RO", county: "RO-B", city: "Bucuresti", address: "Str. A nr. 1",
  zip: "010101", iban: "RO49AAAA1B31007593840000", vatPayer: true,
  createdAt: "2026-01-01T00:00:00Z",
};
const customer: Party = {
  id: "c1", name: "Client SRL", taxId: "RO40000002", country: "RO",
  county: "RO-CJ", city: "Cluj", address: "Str. B nr. 2", vatPayer: true,
  createdAt: "2026-01-01T00:00:00Z",
};

function makeInvoice(): Invoice {
  const t = computeInvoiceTotals([
    { description: "Servicii consultanta", quantity: 1, unitPriceMinor: 10000, vatRate: 21 },
  ]);
  return {
    id: "i1", number: "CAI-2026-0001", issueDate: "2026-07-06", dueDate: "2026-08-05",
    currency: "RON", supplierId: "s1", customerId: "c1",
    lines: t.lines, vatBreakdown: t.vatBreakdown,
    totalNetMinor: t.totalNetMinor, totalVatMinor: t.totalVatMinor,
    totalGrossMinor: t.totalGrossMinor, status: "issued",
    createdAt: "2026-07-06T00:00:00Z", updatedAt: "2026-07-06T00:00:00Z",
  };
}

describe("generator UBL 2.1 CIUS-RO", () => {
  const xml = generateUblXml({ invoice: makeInvoice(), supplier, customer });

  it("produce XML valid sintactic", () => {
    expect(XMLValidator.validate(xml)).toBe(true);
  });

  it("include CustomizationID CIUS-RO", () => {
    expect(xml).toContain("efactura.mfinante.ro:CIUS-RO:1.0.1");
  });

  it("contine campurile obligatorii EN 16931", () => {
    const p = new XMLParser({ ignoreAttributes: false, removeNSPrefix: true, parseTagValue: false });
    const doc = p.parse(xml).Invoice;
    expect(doc.ID).toBe("CAI-2026-0001");
    expect(doc.IssueDate).toBe("2026-07-06");
    expect(doc.InvoiceTypeCode).toBe("380");
    expect(doc.DocumentCurrencyCode).toBe("RON");
    expect(doc.AccountingSupplierParty).toBeDefined();
    expect(doc.AccountingCustomerParty).toBeDefined();
  });

  it("totalizeaza corect in LegalMonetaryTotal", () => {
    const p = new XMLParser({ ignoreAttributes: false, removeNSPrefix: true, parseTagValue: false });
    const totals = p.parse(xml).Invoice.LegalMonetaryTotal;
    expect(totals.TaxExclusiveAmount["#text"]).toBe("100.00");
    expect(totals.TaxInclusiveAmount["#text"]).toBe("121.00");
    expect(totals.PayableAmount["#text"]).toBe("121.00");
  });

  it("include numarul de TVA al furnizorului platitor", () => {
    expect(xml).toContain("RO40000001");
  });
});
