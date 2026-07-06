/**
 * Serviciu de facturare: orchestrarea creare factura -> calcul -> persistenta,
 * generare UBL, generare nota contabila, trimitere la ANAF (simulator).
 */

import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Invoice, InvoiceLineInput, Party } from "../domain/types.ts";
import { computeInvoiceTotals } from "../domain/invoice.ts";
import { allowedVatRatesAt } from "../domain/vat.ts";
import { generateSalesJournalEntry, type JournalEntry } from "../accounting/journal.ts";
import { generateUblXml } from "../ubl/generate.ts";
import { AnafClient, type AnafUploadResult } from "../anaf/client.ts";
import { Store } from "../db/store.ts";

export const partyInputSchema = z.object({
  name: z.string().min(1),
  taxId: z.string().min(1),
  registrationId: z.string().optional(),
  country: z.string().length(2).default("RO"),
  county: z.string().optional(),
  city: z.string().min(1),
  address: z.string().min(1),
  zip: z.string().optional(),
  email: z.string().email().optional(),
  iban: z.string().optional(),
  vatPayer: z.boolean().default(true),
});
export type PartyInput = z.infer<typeof partyInputSchema>;

export const lineInputSchema = z.object({
  description: z.string().min(1),
  quantity: z.number().positive(),
  unitCode: z.string().optional(),
  unitPriceMinor: z.number().int().nonnegative(),
  vatRate: z.number().min(0),
  vatCategory: z.enum(["S", "AE", "Z", "E", "O"]).optional(),
});

export const invoiceInputSchema = z.object({
  supplierId: z.string().min(1),
  customerId: z.string().min(1),
  series: z.string().min(1).default("CAI-2026"),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  currency: z.enum(["RON", "EUR", "USD"]).default("RON"),
  notes: z.string().optional(),
  lines: z.array(lineInputSchema).min(1),
});
export type InvoiceInput = z.infer<typeof invoiceInputSchema>;

export class InvoiceService {
  constructor(
    private readonly store: Store,
    private readonly anaf: AnafClient,
  ) {}

  createParty(tenantId: string, input: PartyInput): Party {
    const party: Party = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      ...input,
    };
    return this.store.addParty(tenantId, party);
  }

  createInvoice(tenantId: string, input: InvoiceInput): Invoice {
    const supplier = this.store.getParty(tenantId, input.supplierId);
    const customer = this.store.getParty(tenantId, input.customerId);
    if (!supplier) throw new ValidationError("Furnizor inexistent");
    if (!customer) throw new ValidationError("Client inexistent");

    // Validare cote TVA vs. legislatia la data emiterii.
    const allowed = allowedVatRatesAt(input.issueDate);
    for (const line of input.lines) {
      const cat = line.vatCategory ?? (line.vatRate > 0 ? "S" : "Z");
      if (cat === "S" && !allowed.includes(line.vatRate)) {
        throw new ValidationError(
          `Cota TVA ${line.vatRate}% nu este valabila la ${input.issueDate}. Cote permise: ${allowed.join(", ")}%`,
        );
      }
    }

    const totals = computeInvoiceTotals(input.lines as InvoiceLineInput[]);
    const now = new Date().toISOString();
    const invoice: Invoice = {
      id: randomUUID(),
      number: this.store.nextNumber(tenantId, input.series),
      issueDate: input.issueDate,
      dueDate: input.dueDate,
      currency: input.currency,
      supplierId: supplier.id,
      customerId: customer.id,
      lines: totals.lines,
      vatBreakdown: totals.vatBreakdown,
      totalNetMinor: totals.totalNetMinor,
      totalVatMinor: totals.totalVatMinor,
      totalGrossMinor: totals.totalGrossMinor,
      status: "issued",
      notes: input.notes,
      createdAt: now,
      updatedAt: now,
    };
    return this.store.addInvoice(tenantId, invoice);
  }

  getUblXml(tenantId: string, invoiceId: string): string {
    const { invoice, supplier, customer } = this.resolve(tenantId, invoiceId);
    return generateUblXml({ invoice, supplier, customer });
  }

  getJournalEntry(tenantId: string, invoiceId: string): JournalEntry {
    const { invoice } = this.resolve(tenantId, invoiceId);
    return generateSalesJournalEntry(invoice);
  }

  async sendToAnaf(tenantId: string, invoiceId: string): Promise<AnafUploadResult> {
    const { invoice, supplier, customer } = this.resolve(tenantId, invoiceId);
    const xml = generateUblXml({ invoice, supplier, customer });
    const cif = supplier.taxId.replace(/^RO/i, "");
    const result = await this.anaf.upload(cif, xml);

    invoice.status =
      result.state === "ok"
        ? "anaf_accepted"
        : result.state === "nok"
          ? "anaf_rejected"
          : "sent_to_anaf";
    if (result.uploadId) invoice.anafUploadId = result.uploadId;
    invoice.updatedAt = new Date().toISOString();
    this.store.updateInvoice(tenantId, invoice);
    return result;
  }

  private resolve(tenantId: string, invoiceId: string) {
    const invoice = this.store.getInvoice(tenantId, invoiceId);
    if (!invoice) throw new ValidationError("Factura inexistenta");
    const supplier = this.store.getParty(tenantId, invoice.supplierId);
    const customer = this.store.getParty(tenantId, invoice.customerId);
    if (!supplier || !customer) throw new ValidationError("Parteneri lipsa pentru factura");
    return { invoice, supplier, customer };
  }
}

export class ValidationError extends Error {}
