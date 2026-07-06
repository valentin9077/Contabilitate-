/**
 * Motor de calcul al facturii: din linii brute -> linii calculate, subtotaluri TVA,
 * totaluri. Determinist, testabil, fara efecte secundare.
 */

import { randomUUID } from "node:crypto";
import type {
  InvoiceLine,
  InvoiceLineInput,
  VatBreakdownEntry,
  VatCategory,
} from "./types.ts";
import { computeVatMinor } from "./vat.ts";

export interface ComputedInvoiceTotals {
  lines: InvoiceLine[];
  vatBreakdown: VatBreakdownEntry[];
  totalNetMinor: number;
  totalVatMinor: number;
  totalGrossMinor: number;
}

function defaultCategory(vatRate: number, explicit?: VatCategory): VatCategory {
  if (explicit) return explicit;
  return vatRate > 0 ? "S" : "Z";
}

/** Calculeaza o linie: baza impozabila si TVA-ul ei. */
export function computeLine(input: InvoiceLineInput): InvoiceLine {
  if (input.quantity <= 0) throw new Error("Cantitatea trebuie sa fie pozitiva");
  if (input.unitPriceMinor < 0) throw new Error("Pretul unitar nu poate fi negativ");
  if (input.vatRate < 0) throw new Error("Cota TVA nu poate fi negativa");

  const category = defaultCategory(input.vatRate, input.vatCategory);
  // Baza impozabila rotunjita la ban.
  const lineNetMinor = Math.round(input.unitPriceMinor * input.quantity);
  // Pentru taxare inversa / scutit / zero, TVA-ul liniei este 0.
  const effectiveRate = category === "S" ? input.vatRate : 0;
  const lineVatMinor = computeVatMinor(lineNetMinor, effectiveRate);

  return {
    ...input,
    id: randomUUID(),
    unitCode: input.unitCode ?? "H87",
    vatCategory: category,
    lineNetMinor,
    lineVatMinor,
  };
}

/**
 * Agrega liniile in subtotaluri pe (categorie, cota) si calculeaza totalurile.
 * TVA-ul se rotunjeste pe subtotal de cota (conform EN 16931 BR-CO-17), nu pe linie.
 */
export function computeInvoiceTotals(inputs: InvoiceLineInput[]): ComputedInvoiceTotals {
  if (inputs.length === 0) throw new Error("Factura trebuie sa aiba cel putin o linie");

  const lines = inputs.map(computeLine);

  const groups = new Map<string, VatBreakdownEntry>();
  for (const line of lines) {
    const key = `${line.vatCategory}:${line.vatRate}`;
    const existing = groups.get(key);
    if (existing) {
      existing.taxableMinor += line.lineNetMinor;
    } else {
      groups.set(key, {
        vatCategory: line.vatCategory,
        vatRate: line.vatRate,
        taxableMinor: line.lineNetMinor,
        vatMinor: 0,
      });
    }
  }

  const vatBreakdown: VatBreakdownEntry[] = [];
  for (const entry of groups.values()) {
    const effectiveRate = entry.vatCategory === "S" ? entry.vatRate : 0;
    entry.vatMinor = computeVatMinor(entry.taxableMinor, effectiveRate);
    vatBreakdown.push(entry);
  }
  vatBreakdown.sort((a, b) => a.vatRate - b.vatRate || a.vatCategory.localeCompare(b.vatCategory));

  const totalNetMinor = vatBreakdown.reduce((s, e) => s + e.taxableMinor, 0);
  const totalVatMinor = vatBreakdown.reduce((s, e) => s + e.vatMinor, 0);

  return {
    lines,
    vatBreakdown,
    totalNetMinor,
    totalVatMinor,
    totalGrossMinor: totalNetMinor + totalVatMinor,
  };
}

/** Formateaza bani (integer minor units) ca string cu 2 zecimale, ex 10000 -> "100.00". */
export function formatMinor(minor: number): string {
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  const whole = Math.floor(abs / 100);
  const cents = abs % 100;
  return `${sign}${whole}.${cents.toString().padStart(2, "0")}`;
}
