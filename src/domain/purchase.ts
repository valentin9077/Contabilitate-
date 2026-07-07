/**
 * Facturi de achizitie (de la furnizori).
 * Reutilizeaza motorul de calcul TVA din invoice.ts (aceeasi matematica),
 * dar modeleaza perspectiva de cumparator: TVA deductibila, cont de cheltuiala/activ.
 */

import type {
  Currency,
  InvoiceLine,
  InvoiceLineInput,
  VatBreakdownEntry,
} from "./types.ts";
import { computeLine } from "./invoice.ts";
import { computeVatMinor } from "./vat.ts";

export type PurchaseStatus = "recorded" | "paid" | "cancelled";

export interface PurchaseLineInput extends InvoiceLineInput {
  /** Cont de cheltuiala sau activ debitat, ex "628", "301", "371". Implicit 628. */
  account?: string;
}

export interface PurchaseLine extends InvoiceLine {
  account: string;
}

export interface PurchaseInvoice {
  id: string;
  /** Numarul facturii asa cum apare la furnizor (BT-1 din documentul primit). */
  supplierNumber: string;
  /** Referinta noastra interna de inregistrare. */
  reference: string;
  issueDate: string;
  dueDate: string;
  currency: Currency;
  /** Partenerul furnizor (din registrul de parteneri). */
  supplierId: string;
  lines: PurchaseLine[];
  vatBreakdown: VatBreakdownEntry[];
  totalNetMinor: number;
  totalVatMinor: number;
  totalGrossMinor: number;
  /** TVA deductibila (poate diferi de totalVat la pro-rata; acum = totalVat pt cat S). */
  deductibleVatMinor: number;
  status: PurchaseStatus;
  /** Sursa: manual, e-Factura primita, OCR. */
  source: "manual" | "efactura" | "ocr";
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ComputedPurchaseTotals {
  lines: PurchaseLine[];
  vatBreakdown: VatBreakdownEntry[];
  totalNetMinor: number;
  totalVatMinor: number;
  totalGrossMinor: number;
  deductibleVatMinor: number;
}

/**
 * Calculeaza o factura de achizitie: linii (cu cont), subtotaluri TVA, totaluri.
 * TVA-ul se rotunjeste pe subtotal de cota (ca la vanzari).
 */
export function computePurchaseTotals(inputs: PurchaseLineInput[]): ComputedPurchaseTotals {
  if (inputs.length === 0) throw new Error("Factura de achizitie trebuie sa aiba cel putin o linie");

  const lines: PurchaseLine[] = inputs.map((input) => {
    const base = computeLine(input);
    return { ...base, account: input.account ?? "628" };
  });

  const groups = new Map<string, VatBreakdownEntry>();
  for (const line of lines) {
    const key = `${line.vatCategory}:${line.vatRate}`;
    const existing = groups.get(key);
    if (existing) existing.taxableMinor += line.lineNetMinor;
    else
      groups.set(key, {
        vatCategory: line.vatCategory,
        vatRate: line.vatRate,
        taxableMinor: line.lineNetMinor,
        vatMinor: 0,
      });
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
  // Pentru moment, TVA integral deductibila (fara pro-rata). Pro-rata vine ulterior.
  const deductibleVatMinor = totalVatMinor;

  return {
    lines,
    vatBreakdown,
    totalNetMinor,
    totalVatMinor,
    totalGrossMinor: totalNetMinor + totalVatMinor,
    deductibleVatMinor,
  };
}
