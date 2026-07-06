import { describe, it, expect } from "vitest";
import { computeInvoiceTotals, formatMinor } from "../src/domain/invoice.ts";

describe("calcul factura", () => {
  it("calculeaza totalurile pentru o singura linie cu 21%", () => {
    const t = computeInvoiceTotals([
      { description: "Consultanta", quantity: 2, unitPriceMinor: 10000, vatRate: 21 },
    ]);
    expect(t.totalNetMinor).toBe(20000); // 200.00
    expect(t.totalVatMinor).toBe(4200); // 42.00
    expect(t.totalGrossMinor).toBe(24200); // 242.00
    expect(t.vatBreakdown).toHaveLength(1);
  });

  it("grupeaza TVA pe cote diferite si rotunjeste pe subtotal", () => {
    const t = computeInvoiceTotals([
      { description: "A", quantity: 1, unitPriceMinor: 3333, vatRate: 21 },
      { description: "B", quantity: 1, unitPriceMinor: 3333, vatRate: 21 },
      { description: "C", quantity: 1, unitPriceMinor: 10000, vatRate: 11 },
    ]);
    // Subtotal 21%: baza 66.66 -> TVA 13.9986 -> 14.00 (nu 2x 7.00 pe linie)
    const s21 = t.vatBreakdown.find((b) => b.vatRate === 21)!;
    expect(s21.taxableMinor).toBe(6666);
    expect(s21.vatMinor).toBe(1400);
    const s11 = t.vatBreakdown.find((b) => b.vatRate === 11)!;
    expect(s11.vatMinor).toBe(1100); // 100.00 * 11%
  });

  it("trateaza cota 0 ca fara TVA (categorie Z)", () => {
    const t = computeInvoiceTotals([
      { description: "Export", quantity: 1, unitPriceMinor: 50000, vatRate: 0 },
    ]);
    expect(t.totalVatMinor).toBe(0);
    expect(t.vatBreakdown[0]!.vatCategory).toBe("Z");
  });

  it("respinge factura fara linii", () => {
    expect(() => computeInvoiceTotals([])).toThrow();
  });

  it("formateaza corect banii", () => {
    expect(formatMinor(10000)).toBe("100.00");
    expect(formatMinor(2100)).toBe("21.00");
    expect(formatMinor(5)).toBe("0.05");
  });
});
