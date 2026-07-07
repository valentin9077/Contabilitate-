import { describe, it, expect } from "vitest";
import { generateUblXml } from "../src/ubl/generate.ts";
import { parseUblInvoice } from "../src/ubl/parse.ts";
import { computeInvoiceTotals } from "../src/domain/invoice.ts";
import type { Invoice, Party } from "../src/domain/types.ts";

const supplier: Party = {
  id: "s1", name: "Furnizor SRL", taxId: "RO40000001", registrationId: "J40/1/2026",
  country: "RO", county: "RO-B", city: "Bucuresti", address: "Str. A nr. 1",
  iban: "RO49AAAA1B31007593840000", vatPayer: true, createdAt: "x",
};
const customer: Party = {
  id: "c1", name: "Client SRL", taxId: "RO40000002", country: "RO",
  city: "Cluj", address: "Str. B nr. 2", vatPayer: true, createdAt: "x",
};

function makeInvoice(): Invoice {
  const t = computeInvoiceTotals([
    { description: "Servicii consultanta", quantity: 2, unitPriceMinor: 10000, vatRate: 21 },
    { description: "Licenta software", quantity: 1, unitPriceMinor: 50000, vatRate: 11 },
  ]);
  return {
    id: "i1", number: "CAI-2026-0042", issueDate: "2026-07-06", dueDate: "2026-08-05",
    currency: "RON", supplierId: "s1", customerId: "c1", lines: t.lines,
    vatBreakdown: t.vatBreakdown, totalNetMinor: t.totalNetMinor,
    totalVatMinor: t.totalVatMinor, totalGrossMinor: t.totalGrossMinor,
    status: "issued", createdAt: "x", updatedAt: "x",
  };
}

describe("parser e-Factura (round-trip UBL)", () => {
  const inv = makeInvoice();
  const xml = generateUblXml({ invoice: inv, supplier, customer });
  const parsed = parseUblInvoice(xml);

  it("recupereaza antetul facturii", () => {
    expect(parsed.number).toBe("CAI-2026-0042");
    expect(parsed.issueDate).toBe("2026-07-06");
    expect(parsed.currency).toBe("RON");
  });

  it("recupereaza furnizorul si cumparatorul", () => {
    expect(parsed.supplier.name).toBe("Furnizor SRL");
    expect(parsed.supplier.taxId).toBe("RO40000001");
    expect(parsed.customer.name).toBe("Client SRL");
  });

  it("recupereaza liniile si preturile", () => {
    expect(parsed.lines).toHaveLength(2);
    expect(parsed.lines[0]!.description).toBe("Servicii consultanta");
    expect(parsed.lines[0]!.quantity).toBe(2);
    expect(parsed.lines[0]!.unitPriceMinor).toBe(10000);
    expect(parsed.lines[0]!.vatRate).toBe(21);
    expect(parsed.lines[1]!.vatRate).toBe(11);
  });

  it("recupereaza totalurile (fidelitate cu originalul)", () => {
    expect(parsed.totalNetMinor).toBe(inv.totalNetMinor);
    expect(parsed.totalVatMinor).toBe(inv.totalVatMinor);
    expect(parsed.totalGrossMinor).toBe(inv.totalGrossMinor);
  });

  it("respinge XML care nu e Invoice", () => {
    expect(() => parseUblInvoice("<foo/>")).toThrow();
  });
});
