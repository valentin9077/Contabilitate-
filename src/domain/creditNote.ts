/**
 * Nota de credit / factura storno (corectie).
 * Referinta la factura originala (obligatoriu in CIUS-RO: BillingReference).
 * Sumele sunt pozitive; semnificatia de "reducere" e data de tipul documentului (381).
 */

import type { Currency, InvoiceLine, VatBreakdownEntry } from "./types.ts";

export type CreditNoteStatus =
  | "issued"
  | "sent_to_anaf"
  | "anaf_accepted"
  | "anaf_rejected";

export interface CreditNote {
  id: string;
  number: string;
  issueDate: string;
  currency: Currency;
  supplierId: string;
  customerId: string;
  /** Factura originala stornata. */
  originalInvoiceId: string;
  originalInvoiceNumber: string;
  originalIssueDate: string;
  /** Motivul stornarii (BT-, apare ca Note). */
  reason: string;
  lines: InvoiceLine[];
  vatBreakdown: VatBreakdownEntry[];
  totalNetMinor: number;
  totalVatMinor: number;
  totalGrossMinor: number;
  status: CreditNoteStatus;
  anafUploadId?: string;
  createdAt: string;
  updatedAt: string;
}
