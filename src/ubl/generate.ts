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
import type { Invoice, Party } from "../domain/types.ts";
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

/** Serializeaza factura in XML UBL 2.1 CIUS-RO. */
export function generateUblXml(ctx: UblContext): string {
  const builder = new XMLBuilder({
    attributeNamePrefix: "@_",
    ignoreAttributes: false,
    format: true,
    indentBy: "  ",
    suppressEmptyNode: true,
    textNodeName: "#text",
  });
  const obj = buildUblObject(ctx) as Record<string, unknown>;
  const xml = builder.build(obj);
  return xml.startsWith("<?xml") ? xml : `<?xml version="1.0" encoding="UTF-8"?>\n${xml}`;
}
