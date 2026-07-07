/**
 * Serviciu de facturare: orchestrarea creare factura -> calcul -> persistenta,
 * generare UBL, generare nota contabila, trimitere la ANAF (simulator).
 */

import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Invoice, InvoiceLineInput, Party } from "../domain/types.ts";
import type { PurchaseInvoice, PurchaseLineInput } from "../domain/purchase.ts";
import type { CreditNote } from "../domain/creditNote.ts";
import { computeInvoiceTotals } from "../domain/invoice.ts";
import { computePurchaseTotals } from "../domain/purchase.ts";
import { allowedVatRatesAt } from "../domain/vat.ts";
import {
  generateSalesJournalEntry,
  generatePurchaseJournalEntry,
  generateCreditNoteJournalEntry,
  type JournalEntry,
} from "../accounting/journal.ts";
import {
  collectJournalEntries,
  buildLedger,
  buildTrialBalance,
  buildSalesVatJournal,
  buildPurchaseVatJournal,
  buildVatReturnD300,
  buildD394,
  type Period,
} from "../accounting/reports.ts";
import { generateUblXml, generateCreditNoteUblXml } from "../ubl/generate.ts";
import { parseUblInvoice } from "../ubl/parse.ts";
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

export const purchaseLineInputSchema = z.object({
  description: z.string().min(1),
  quantity: z.number().positive(),
  unitCode: z.string().optional(),
  unitPriceMinor: z.number().int().nonnegative(),
  vatRate: z.number().min(0),
  vatCategory: z.enum(["S", "AE", "Z", "E", "O"]).optional(),
  account: z.string().optional(),
});

export const purchaseInputSchema = z.object({
  supplierId: z.string().min(1),
  supplierNumber: z.string().min(1),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  currency: z.enum(["RON", "EUR", "USD"]).default("RON"),
  source: z.enum(["manual", "efactura", "ocr"]).default("manual"),
  notes: z.string().optional(),
  lines: z.array(purchaseLineInputSchema).min(1),
});
export type PurchaseInput = z.infer<typeof purchaseInputSchema>;

const periodSchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const creditNoteInputSchema = z.object({
  originalInvoiceId: z.string().min(1),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.string().min(1).default("Stornare factura"),
  series: z.string().min(1).default("STORNO-2026"),
  /** Optional: linii partiale de stornat. Absent = storno total (toate liniile). */
  lines: z.array(lineInputSchema).optional(),
});
export type CreditNoteInput = z.infer<typeof creditNoteInputSchema>;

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

  // --- Achizitii ---

  createPurchase(tenantId: string, input: PurchaseInput): PurchaseInvoice {
    const supplier = this.store.getParty(tenantId, input.supplierId);
    if (!supplier) throw new ValidationError("Furnizor inexistent");

    const allowed = allowedVatRatesAt(input.issueDate);
    for (const line of input.lines) {
      const cat = line.vatCategory ?? (line.vatRate > 0 ? "S" : "Z");
      if (cat === "S" && !allowed.includes(line.vatRate)) {
        throw new ValidationError(
          `Cota TVA ${line.vatRate}% nu este valabila la ${input.issueDate}. Cote permise: ${allowed.join(", ")}%`,
        );
      }
    }

    const totals = computePurchaseTotals(input.lines as PurchaseLineInput[]);
    const now = new Date().toISOString();
    const purchase: PurchaseInvoice = {
      id: randomUUID(),
      supplierNumber: input.supplierNumber,
      reference: this.store.nextNumber(tenantId, "ACHIZ-2026"),
      issueDate: input.issueDate,
      dueDate: input.dueDate,
      currency: input.currency,
      supplierId: supplier.id,
      lines: totals.lines,
      vatBreakdown: totals.vatBreakdown,
      totalNetMinor: totals.totalNetMinor,
      totalVatMinor: totals.totalVatMinor,
      totalGrossMinor: totals.totalGrossMinor,
      deductibleVatMinor: totals.deductibleVatMinor,
      status: "recorded",
      source: input.source,
      notes: input.notes,
      createdAt: now,
      updatedAt: now,
    };
    return this.store.addPurchase(tenantId, purchase);
  }

  /**
   * e-Factura inbound: primeste un XML UBL (factura de la furnizor prin SPV),
   * il parseaza si creeaza AUTOMAT factura de achizitie + partenerul furnizor
   * daca nu exista. Aceasta e bucla de automatizare vanzator -> cumparator.
   */
  ingestInboundUbl(tenantId: string, xml: string): { purchase: PurchaseInvoice; supplierCreated: boolean } {
    const parsed = parseUblInvoice(xml);
    if (!parsed.supplier.taxId) throw new ValidationError("Factura primita nu are CIF furnizor");

    // Gaseste furnizorul dupa CIF sau il creeaza.
    const norm = (t: string) => t.replace(/^RO/i, "").trim();
    let supplier = this.store
      .listParties(tenantId)
      .find((p) => norm(p.taxId) === norm(parsed.supplier.taxId));
    let supplierCreated = false;
    if (!supplier) {
      supplier = this.createParty(tenantId, {
        name: parsed.supplier.name || "Furnizor necunoscut",
        taxId: parsed.supplier.taxId,
        country: parsed.supplier.country || "RO",
        city: parsed.supplier.city || "-",
        address: parsed.supplier.address || "-",
        vatPayer: parsed.totalVatMinor > 0,
      });
      supplierCreated = true;
    }

    const purchase = this.createPurchase(tenantId, {
      supplierId: supplier.id,
      supplierNumber: parsed.number,
      issueDate: parsed.issueDate,
      dueDate: parsed.dueDate ?? parsed.issueDate,
      currency: (parsed.currency as "RON" | "EUR" | "USD") ?? "RON",
      source: "efactura",
      lines: parsed.lines.map((l) => ({
        description: l.description,
        quantity: l.quantity,
        unitCode: l.unitCode,
        unitPriceMinor: l.unitPriceMinor,
        vatRate: l.vatRate,
        account: "628",
      })),
    });
    return { purchase, supplierCreated };
  }

  getPurchaseJournalEntry(tenantId: string, purchaseId: string): JournalEntry {
    const p = this.store.getPurchase(tenantId, purchaseId);
    if (!p) throw new ValidationError("Factura de achizitie inexistenta");
    return generatePurchaseJournalEntry(p);
  }

  // --- Storno / Note de credit ---

  createCreditNote(tenantId: string, input: CreditNoteInput): CreditNote {
    const original = this.store.getInvoice(tenantId, input.originalInvoiceId);
    if (!original) throw new ValidationError("Factura originala inexistenta");

    // Storno total: reia liniile facturii. Partial: foloseste liniile din input.
    const lineInputs: InvoiceLineInput[] = input.lines
      ? (input.lines as InvoiceLineInput[])
      : original.lines.map((l) => ({
          description: l.description,
          quantity: l.quantity,
          unitCode: l.unitCode,
          unitPriceMinor: l.unitPriceMinor,
          vatRate: l.vatRate,
          vatCategory: l.vatCategory,
        }));

    const totals = computeInvoiceTotals(lineInputs);
    const now = new Date().toISOString();
    const note: CreditNote = {
      id: randomUUID(),
      number: this.store.nextNumber(tenantId, input.series),
      issueDate: input.issueDate,
      currency: original.currency,
      supplierId: original.supplierId,
      customerId: original.customerId,
      originalInvoiceId: original.id,
      originalInvoiceNumber: original.number,
      originalIssueDate: original.issueDate,
      reason: input.reason,
      lines: totals.lines,
      vatBreakdown: totals.vatBreakdown,
      totalNetMinor: totals.totalNetMinor,
      totalVatMinor: totals.totalVatMinor,
      totalGrossMinor: totals.totalGrossMinor,
      status: "issued",
      createdAt: now,
      updatedAt: now,
    };
    return this.store.addCreditNote(tenantId, note);
  }

  getCreditNoteUbl(tenantId: string, creditNoteId: string): string {
    const { note, supplier, customer } = this.resolveCreditNote(tenantId, creditNoteId);
    return generateCreditNoteUblXml({ creditNote: note, supplier, customer });
  }

  getCreditNoteJournal(tenantId: string, creditNoteId: string): JournalEntry {
    const { note } = this.resolveCreditNote(tenantId, creditNoteId);
    return generateCreditNoteJournalEntry(note);
  }

  async sendCreditNoteToAnaf(tenantId: string, creditNoteId: string): Promise<AnafUploadResult> {
    const { note, supplier, customer } = this.resolveCreditNote(tenantId, creditNoteId);
    const xml = generateCreditNoteUblXml({ creditNote: note, supplier, customer });
    const cif = supplier.taxId.replace(/^RO/i, "");
    const result = await this.anaf.upload(cif, xml);
    note.status =
      result.state === "ok"
        ? "anaf_accepted"
        : result.state === "nok"
          ? "anaf_rejected"
          : "sent_to_anaf";
    if (result.uploadId) note.anafUploadId = result.uploadId;
    note.updatedAt = new Date().toISOString();
    this.store.updateCreditNote(tenantId, note);
    return result;
  }

  private resolveCreditNote(tenantId: string, creditNoteId: string) {
    const note = this.store.getCreditNote(tenantId, creditNoteId);
    if (!note) throw new ValidationError("Nota de credit inexistenta");
    const supplier = this.store.getParty(tenantId, note.supplierId);
    const customer = this.store.getParty(tenantId, note.customerId);
    if (!supplier || !customer) throw new ValidationError("Parteneri lipsa pentru nota de credit");
    return { note, supplier, customer };
  }

  // --- Rapoarte contabile ---

  private data(tenantId: string) {
    return {
      invoices: this.store.listInvoices(tenantId),
      purchases: this.store.listPurchases(tenantId),
      creditNotes: this.store.listCreditNotes(tenantId),
    };
  }

  ledger(tenantId: string, period?: Period) {
    const { invoices, purchases, creditNotes } = this.data(tenantId);
    return buildLedger(collectJournalEntries(invoices, purchases, creditNotes, period));
  }

  trialBalance(tenantId: string, period?: Period) {
    const { invoices, purchases, creditNotes } = this.data(tenantId);
    return buildTrialBalance(collectJournalEntries(invoices, purchases, creditNotes, period));
  }

  journalEntries(tenantId: string, period?: Period): JournalEntry[] {
    const { invoices, purchases, creditNotes } = this.data(tenantId);
    return collectJournalEntries(invoices, purchases, creditNotes, period);
  }

  salesVatJournal(tenantId: string, period?: Period) {
    return buildSalesVatJournal(this.store.listInvoices(tenantId), period);
  }

  purchaseVatJournal(tenantId: string, period?: Period) {
    return buildPurchaseVatJournal(this.store.listPurchases(tenantId), period);
  }

  vatReturnD300(tenantId: string, period: Period) {
    const { invoices, purchases, creditNotes } = this.data(tenantId);
    return buildVatReturnD300(invoices, purchases, period, creditNotes);
  }

  d394(tenantId: string, period: Period) {
    const { invoices, purchases } = this.data(tenantId);
    return buildD394(invoices, purchases, period);
  }

  static parsePeriod(q: unknown): Period {
    return periodSchema.parse(q);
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
