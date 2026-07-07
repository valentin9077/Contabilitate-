/**
 * Generator e-Factura RO: UBL 2.1 in profil CIUS-RO (conform EN 16931 + reguli BR-RO).
 *
 * Produce XML-ul pe care il cere ANAF pentru sistemul e-Factura (RO_CIUS).
 * Structura urmareste ordonarea impusa de schema UBL Invoice-2.
 *
 * Referinte:
 *  - EN 16931 (semantic data model)
 *  - CIUS-RO (customization) urn:cen.eu:en16931:2017#compliant#urn:efactura.mfinante.ro:CIUS-RO:1.0.1
 */

import { XMLBuilder } from "fast-xml-parser";
import type { Invoice, Party, InvoiceLine, VatBreakdownEntry, Currency } from "../domain/types.ts";
import type { CreditNote } from "../domain/creditNote.ts";
import { formatMinor } from "../domain/invoice.ts";

const CUSTOMIZATION_ID =
  "urn:cen.eu:en16931:2017#compliant#urn:efactura.mfinante.ro:CIUS-RO:1.0.1";
const PROFILE_ID = "urn:cen.eu:en16931:2017";

/** Codul tarii -> prefix schema pentru CompanyID de TVA (RO). */
function vatSchemeId(party: Party): string {
  const id = party.taxId.toUpperCase().startsWith(party.country)
    ? party.taxId.toUpperCase()
    : `${party.country}${party.taxId.replace(/^RO/i, "")}`;
  return id;
}

function buildParty(party: Party) {
  const postalAddress = {
    "cbc:StreetName": party.address,
    "cbc:CityName": party.city,
    ...(party.zip ? { "cbc:PostalZone": party.zip } : {}),
    ...(party.county ? { "cbc:CountrySubentity": party.county } : {}),
    "cac:Country": { "cbc:IdentificationCode": party.country },
  };

  const partyNode: Record<string, unknown> = {
    "cac:PostalAddress": postalAddress,
    "cac:PartyLegalEntity": {
      "cbc:RegistrationName": party.name,
      ...(party.registrationId
        ? { "cbc:CompanyID": party.registrationId }
        : {}),
    },
    "cac:PartyName": { "cbc:Name": party.name },
  };

  // Numar de TVA doar pentru platitorii de TVA (BT-31 / BT-48).
  if (party.vatPayer) {
    partyNode["cac:PartyTaxScheme"] = {
      "cbc:CompanyID": vatSchemeId(party),
      "cac:TaxScheme": { "cbc:ID": "VAT" },
    };
  }

  if (party.email) {
    partyNode["cac:Contact"] = { "cbc:ElectronicMail": party.email };
  }

  return partyNode;
}

export interface UblContext {
  invoice: Invoice;
  supplier: Party;
  customer: Party;
}

/** Construieste obiectul JS ce reprezinta documentul UBL Invoice, apoi il serializeaza. */
export function buildUblObject({ invoice, supplier, customer }: UblContext): unknown {
  const currency = invoice.currency;

  const taxSubtotals = invoice.vatBreakdown.map((b) => ({
    "cbc:TaxableAmount": {
      "@_currencyID": currency,
      "#text": formatMinor(b.taxableMinor),
    },
    "cbc:TaxAmount": {
      "@_currencyID": currency,
      "#text": formatMinor(b.vatMinor),
    },
    "cac:TaxCategory": {
      "cbc:ID": b.vatCategory,
      "cbc:Percent": b.vatRate.toFixed(2),
      "cac:TaxScheme": { "cbc:ID": "VAT" },
    },
  }));

  const invoiceLines = invoice.lines.map((line, idx) => ({
    "cbc:ID": idx + 1,
    "cbc:InvoicedQuantity": {
      "@_unitCode": line.unitCode,
      "#text": line.quantity.toString(),
    },
    "cbc:LineExtensionAmount": {
      "@_currencyID": currency,
      "#text": formatMinor(line.lineNetMinor),
    },
    "cac:Item": {
      "cbc:Name": line.description,
      "cac:ClassifiedTaxCategory": {
        "cbc:ID": line.vatCategory,
        "cbc:Percent": line.vatRate.toFixed(2),
        "cac:TaxScheme": { "cbc:ID": "VAT" },
      },
    },
    "cac:Price": {
      "cbc:PriceAmount": {
        "@_currencyID": currency,
        "#text": formatMinor(line.unitPriceMinor),
      },
    },
  }));

  const invoiceNode: Record<string, unknown> = {
    "@_xmlns": "urn:oasis:names:specification:ubl:schema:xsd:Invoice-2",
    "@_xmlns:cac":
      "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2",
    "@_xmlns:cbc":
      "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2",
    "cbc:CustomizationID": CUSTOMIZATION_ID,
    "cbc:ProfileID": PROFILE_ID,
    "cbc:ID": invoice.number,
    "cbc:IssueDate": invoice.issueDate,
    "cbc:DueDate": invoice.dueDate,
    // 380 = factura comerciala (UNCL1001)
    "cbc:InvoiceTypeCode": 380,
    "cbc:DocumentCurrencyCode": currency,
    ...(invoice.notes ? { "cbc:Note": invoice.notes } : {}),
    "cac:AccountingSupplierParty": { "cac:Party": buildParty(supplier) },
    "cac:AccountingCustomerParty": { "cac:Party": buildParty(customer) },
    ...(supplier.iban
      ? {
          "cac:PaymentMeans": {
            // 31 = transfer bancar (UNCL4461)
            "cbc:PaymentMeansCode": 31,
            "cac:PayeeFinancialAccount": { "cbc:ID": supplier.iban },
          },
        }
      : {}),
    "cac:TaxTotal": {
      "cbc:TaxAmount": {
        "@_currencyID": currency,
        "#text": formatMinor(invoice.totalVatMinor),
      },
      "cac:TaxSubtotal": taxSubtotals,
    },
    "cac:LegalMonetaryTotal": {
      "cbc:LineExtensionAmount": {
        "@_currencyID": currency,
        "#text": formatMinor(invoice.totalNetMinor),
      },
      "cbc:TaxExclusiveAmount": {
        "@_currencyID": currency,
        "#text": formatMinor(invoice.totalNetMinor),
      },
      "cbc:TaxInclusiveAmount": {
        "@_currencyID": currency,
        "#text": formatMinor(invoice.totalGrossMinor),
      },
      "cbc:PayableAmount": {
        "@_currencyID": currency,
        "#text": formatMinor(invoice.totalGrossMinor),
      },
    },
    "cac:InvoiceLine": invoiceLines,
  };

  return { "?xml": { "@_version": "1.0", "@_encoding": "UTF-8" }, Invoice: invoiceNode };
}

// --- Helperi comuni (partajati intre Invoice si CreditNote) ---

function buildTaxSubtotals(breakdown: VatBreakdownEntry[], currency: Currency) {
  return breakdown.map((b) => ({
    "cbc:TaxableAmount": { "@_currencyID": currency, "#text": formatMinor(b.taxableMinor) },
    "cbc:TaxAmount": { "@_currencyID": currency, "#text": formatMinor(b.vatMinor) },
    "cac:TaxCategory": {
      "cbc:ID": b.vatCategory,
      "cbc:Percent": b.vatRate.toFixed(2),
      "cac:TaxScheme": { "cbc:ID": "VAT" },
    },
  }));
}

function buildMonetaryTotal(
  netMinor: number,
  grossMinor: number,
  currency: Currency,
) {
  return {
    "cbc:LineExtensionAmount": { "@_currencyID": currency, "#text": formatMinor(netMinor) },
    "cbc:TaxExclusiveAmount": { "@_currencyID": currency, "#text": formatMinor(netMinor) },
    "cbc:TaxInclusiveAmount": { "@_currencyID": currency, "#text": formatMinor(grossMinor) },
    "cbc:PayableAmount": { "@_currencyID": currency, "#text": formatMinor(grossMinor) },
  };
}

function buildDocLine(line: InvoiceLine, idx: number, currency: Currency, quantityTag: string) {
  return {
    "cbc:ID": idx + 1,
    [quantityTag]: { "@_unitCode": line.unitCode, "#text": line.quantity.toString() },
    "cbc:LineExtensionAmount": { "@_currencyID": currency, "#text": formatMinor(line.lineNetMinor) },
    "cac:Item": {
      "cbc:Name": line.description,
      "cac:ClassifiedTaxCategory": {
        "cbc:ID": line.vatCategory,
        "cbc:Percent": line.vatRate.toFixed(2),
        "cac:TaxScheme": { "cbc:ID": "VAT" },
      },
    },
    "cac:Price": {
      "cbc:PriceAmount": { "@_currencyID": currency, "#text": formatMinor(line.unitPriceMinor) },
    },
  };
}

const xmlBuilder = () =>
  new XMLBuilder({
    attributeNamePrefix: "@_",
    ignoreAttributes: false,
    format: true,
    indentBy: "  ",
    suppressEmptyNode: true,
    textNodeName: "#text",
  });

function serialize(obj: Record<string, unknown>): string {
  const xml = xmlBuilder().build(obj);
  return xml.startsWith("<?xml") ? xml : `<?xml version="1.0" encoding="UTF-8"?>\n${xml}`;
}

/** Serializeaza factura in XML UBL 2.1 CIUS-RO. */
export function generateUblXml(ctx: UblContext): string {
  return serialize(buildUblObject(ctx) as Record<string, unknown>);
}

// --- CreditNote (storno) ---

export interface CreditNoteContext {
  creditNote: CreditNote;
  supplier: Party;
  customer: Party;
}

/** Construieste documentul UBL CreditNote 2.1 CIUS-RO pentru o storno. */
export function buildCreditNoteObject({ creditNote, supplier, customer }: CreditNoteContext): unknown {
  const currency = creditNote.currency;
  const node: Record<string, unknown> = {
    "@_xmlns": "urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2",
    "@_xmlns:cac": "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2",
    "@_xmlns:cbc": "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2",
    "cbc:CustomizationID": CUSTOMIZATION_ID,
    "cbc:ProfileID": PROFILE_ID,
    "cbc:ID": creditNote.number,
    "cbc:IssueDate": creditNote.issueDate,
    // 381 = nota de credit (UNCL1001)
    "cbc:CreditNoteTypeCode": 381,
    "cbc:Note": creditNote.reason,
    "cbc:DocumentCurrencyCode": currency,
    // Referinta obligatorie la factura originala (BG-3 / BT-25).
    "cac:BillingReference": {
      "cac:InvoiceDocumentReference": {
        "cbc:ID": creditNote.originalInvoiceNumber,
        "cbc:IssueDate": creditNote.originalIssueDate,
      },
    },
    "cac:AccountingSupplierParty": { "cac:Party": buildParty(supplier) },
    "cac:AccountingCustomerParty": { "cac:Party": buildParty(customer) },
    "cac:TaxTotal": {
      "cbc:TaxAmount": { "@_currencyID": currency, "#text": formatMinor(creditNote.totalVatMinor) },
      "cac:TaxSubtotal": buildTaxSubtotals(creditNote.vatBreakdown, currency),
    },
    "cac:LegalMonetaryTotal": buildMonetaryTotal(
      creditNote.totalNetMinor,
      creditNote.totalGrossMinor,
      currency,
    ),
    "cac:CreditNoteLine": creditNote.lines.map((l, i) =>
      buildDocLine(l, i, currency, "cbc:CreditedQuantity"),
    ),
  };
  return { "?xml": { "@_version": "1.0", "@_encoding": "UTF-8" }, CreditNote: node };
}

export function generateCreditNoteUblXml(ctx: CreditNoteContext): string {
  return serialize(buildCreditNoteObject(ctx) as Record<string, unknown>);
}
