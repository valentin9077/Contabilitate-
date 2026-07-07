/**
 * Parser e-Factura: din UBL 2.1 (Invoice) primit -> structura interna.
 * Folosit la e-Factura inbound: facturile primite de la furnizori prin SPV
 * sunt parsate si transformate automat in facturi de achizitie.
 */

import { XMLParser } from "fast-xml-parser";

export interface ParsedUblParty {
  name: string;
  taxId: string;
  country: string;
  city: string;
  address: string;
}

export interface ParsedUblLine {
  description: string;
  quantity: number;
  unitCode: string;
  unitPriceMinor: number;
  vatRate: number;
}

export interface ParsedUblInvoice {
  number: string;
  issueDate: string;
  dueDate?: string;
  currency: string;
  supplier: ParsedUblParty;
  customer: ParsedUblParty;
  lines: ParsedUblLine[];
  totalNetMinor: number;
  totalVatMinor: number;
  totalGrossMinor: number;
}

/** Converteste un text monetar UBL ("100.00") in bani (integer). */
function toMinor(value: unknown): number {
  const n = Number(typeof value === "object" && value ? (value as any)["#text"] : value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

function text(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "object") return String((value as any)["#text"] ?? "");
  return String(value);
}

function asArray<T>(v: T | T[] | undefined): T[] {
  if (v == null) return [];
  return Array.isArray(v) ? v : [v];
}

function parseParty(partyNode: any): ParsedUblParty {
  const legal = partyNode?.PartyLegalEntity ?? {};
  const taxScheme = partyNode?.PartyTaxScheme ?? {};
  const addr = partyNode?.PostalAddress ?? {};
  return {
    name: text(legal.RegistrationName) || text(partyNode?.PartyName?.Name),
    taxId: text(taxScheme.CompanyID) || text(legal.CompanyID),
    country: text(addr.Country?.IdentificationCode) || "RO",
    city: text(addr.CityName),
    address: text(addr.StreetName),
  };
}

/** Parseaza un XML UBL Invoice in structura interna. Arunca daca nu e Invoice valid. */
export function parseUblInvoice(xml: string): ParsedUblInvoice {
  const parser = new XMLParser({
    ignoreAttributes: false,
    removeNSPrefix: true,
    parseTagValue: false,
  });
  const root = parser.parse(xml);
  const inv = root.Invoice;
  if (!inv) throw new Error("XML-ul nu este o factura UBL (lipseste elementul Invoice)");

  const supplierParty = inv.AccountingSupplierParty?.Party;
  const customerParty = inv.AccountingCustomerParty?.Party;
  if (!supplierParty || !customerParty) {
    throw new Error("Factura UBL nu contine furnizor/cumparator");
  }

  const lines: ParsedUblLine[] = asArray<any>(inv.InvoiceLine).map((l) => {
    const qtyNode = l.InvoicedQuantity;
    const priceNode = l.Price?.PriceAmount;
    const taxCat = l.Item?.ClassifiedTaxCategory;
    return {
      description: text(l.Item?.Name),
      quantity: Number(text(qtyNode)) || 0,
      unitCode:
        (typeof qtyNode === "object" && qtyNode?.["@_unitCode"]) || "H87",
      unitPriceMinor: toMinor(priceNode),
      vatRate: Number(text(taxCat?.Percent)) || 0,
    };
  });

  const totals = inv.LegalMonetaryTotal ?? {};
  const taxTotal = inv.TaxTotal ?? {};

  return {
    number: text(inv.ID),
    issueDate: text(inv.IssueDate),
    dueDate: text(inv.DueDate) || undefined,
    currency: text(inv.DocumentCurrencyCode) || "RON",
    supplier: parseParty(supplierParty),
    customer: parseParty(customerParty),
    lines,
    totalNetMinor: toMinor(totals.TaxExclusiveAmount),
    totalVatMinor: toMinor(taxTotal.TaxAmount),
    totalGrossMinor: toMinor(totals.TaxInclusiveAmount),
  };
}
