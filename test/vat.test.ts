import { describe, it, expect } from "vitest";
import {
  standardVatRateAt,
  allowedVatRatesAt,
  computeVatMinor,
} from "../src/domain/vat.ts";

describe("reguli TVA RO versionate pe data", () => {
  it("aplica 19% inainte de 01.08.2025", () => {
    expect(standardVatRateAt("2025-07-31")).toBe(19);
  });

  it("aplica 21% de la 01.08.2025", () => {
    expect(standardVatRateAt("2025-08-01")).toBe(21);
    expect(standardVatRateAt("2026-07-06")).toBe(21);
  });

  it("expune cotele permise la o data", () => {
    const rates = allowedVatRatesAt("2026-07-06");
    expect(rates).toContain(21);
    expect(rates).toContain(11);
    expect(rates).toContain(5);
    expect(rates).toContain(0);
    // 19% nu mai e valabil in 2026
    expect(rates).not.toContain(19);
  });

  it("calculeaza TVA cu rotunjire half-up pe bani", () => {
    // 100.00 RON * 21% = 21.00
    expect(computeVatMinor(10000, 21)).toBe(2100);
    // 33.33 * 21% = 6.9993 -> 7.00
    expect(computeVatMinor(3333, 21)).toBe(700);
  });
});
