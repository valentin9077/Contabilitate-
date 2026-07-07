/**
 * Generare automata a notei contabile (dubla partida) dintr-o factura de vanzare.
 *
 * Aceasta este samburul motorului contabil: transforma un document (factura) in
 * inregistrari contabile fara interventie umana, urmand reguli deterministe.
 * In fazele urmatoare, clasificarea contului de venit (704/707/...) va fi asistata
 * de AI, dar postarea ramane guvernata de acest motor determinist + validare umana.
 */

import { randomUUID } from "node:crypto";
import type { Invoice } from "../domain/types.ts";
import type { PurchaseInvoice } from "../domain/purchase.ts";
import type { CreditNote } from "../domain/creditNote.ts";
import { getAccount } from "./chartOfAccounts.ts";

export interface JournalLine {
  account: string;
  accountName: string;
  debitMinor: number;
  creditMinor: number;
  description: string;
}

export interface JournalEntry {
  id: string;
  date: string;
  reference: string;
  lines: JournalLine[];
  /** Suma debit trebuie sa fie egala cu suma credit. */
  balanced: boolean;
}

export interface SalesJournalOptions {
  /** Cont de venit (704 servicii, 707 marfuri). Implicit 704. */
  revenueAccount?: string;
}

/**
 * Nota contabila pentru o factura de vanzare emisa:
 *   411 Clienti            = %                      (total cu TVA)
 *                            704/707 Venituri       (baza)
 *                            4427 TVA colectata     (TVA)
 */
export function generateSalesJournalEntry(
  invoice: Invoice,
  options: SalesJournalOptions = {},
): JournalEntry {
  const revenueCode = options.revenueAccount ?? "704";
  const clients = getAccount("411");
  const revenue = getAccount(revenueCode);
  const vatCollected = getAccount("4427");

  const lines: JournalLine[] = [
    {
      account: clients.code,
      accountName: clients.name,
      debitMinor: invoice.totalGrossMinor,
      creditMinor: 0,
      description: `Creanta client factura ${invoice.number}`,
    },
    {
      account: revenue.code,
      accountName: revenue.name,
      debitMinor: 0,
      creditMinor: invoice.totalNetMinor,
      description: `Venit factura ${invoice.number}`,
    },
  ];

  if (invoice.totalVatMinor > 0) {
    lines.push({
      account: vatCollected.code,
      accountName: vatCollected.name,
      debitMinor: 0,
      creditMinor: invoice.totalVatMinor,
      description: `TVA colectata factura ${invoice.number}`,
    });
  }

  return finalize(lines, invoice.issueDate, invoice.number);
}

/**
 * Nota contabila pentru o factura de achizitie inregistrata:
 *   %                       = 401 Furnizori          (total cu TVA)
 *   6xx/3xx Cheltuiala/Activ                          (baza, pe cont de linie)
 *   4426 TVA deductibila                              (TVA deductibila)
 */
export function generatePurchaseJournalEntry(purchase: PurchaseInvoice): JournalEntry {
  const suppliers = getAccount("401");
  const vatDeductible = getAccount("4426");

  // Grupam baza pe cont de cheltuiala/activ (o factura poate avea linii pe conturi diferite).
  const byAccount = new Map<string, number>();
  for (const line of purchase.lines) {
    byAccount.set(line.account, (byAccount.get(line.account) ?? 0) + line.lineNetMinor);
  }

  const lines: JournalLine[] = [];
  for (const [code, netMinor] of byAccount) {
    const acc = getAccount(code);
    lines.push({
      account: acc.code,
      accountName: acc.name,
      debitMinor: netMinor,
      creditMinor: 0,
      description: `Achizitie factura ${purchase.supplierNumber}`,
    });
  }

  if (purchase.deductibleVatMinor > 0) {
    lines.push({
      account: vatDeductible.code,
      accountName: vatDeductible.name,
      debitMinor: purchase.deductibleVatMinor,
      creditMinor: 0,
      description: `TVA deductibila factura ${purchase.supplierNumber}`,
    });
  }

  lines.push({
    account: suppliers.code,
    accountName: suppliers.name,
    debitMinor: 0,
    creditMinor: purchase.totalGrossMinor,
    description: `Datorie furnizor factura ${purchase.supplierNumber}`,
  });

  return finalize(lines, purchase.issueDate, purchase.reference);
}

/**
 * Nota contabila de stornare (nota de credit vanzare) — inversul vanzarii:
 *   704/707 Venituri        = %                    (baza)
 *   4427 TVA colectata                              (TVA)
 *                             411 Clienti           (total)
 * Reprezentata cu debit pe venit/TVA si credit pe client.
 */
export function generateCreditNoteJournalEntry(
  creditNote: CreditNote,
  options: SalesJournalOptions = {},
): JournalEntry {
  const revenueCode = options.revenueAccount ?? "704";
  const clients = getAccount("411");
  const revenue = getAccount(revenueCode);
  const vatCollected = getAccount("4427");

  const lines: JournalLine[] = [
    {
      account: revenue.code,
      accountName: revenue.name,
      debitMinor: creditNote.totalNetMinor,
      creditMinor: 0,
      description: `Stornare venit ${creditNote.number} (factura ${creditNote.originalInvoiceNumber})`,
    },
  ];

  if (creditNote.totalVatMinor > 0) {
    lines.push({
      account: vatCollected.code,
      accountName: vatCollected.name,
      debitMinor: creditNote.totalVatMinor,
      creditMinor: 0,
      description: `Stornare TVA colectata ${creditNote.number}`,
    });
  }

  lines.push({
    account: clients.code,
    accountName: clients.name,
    debitMinor: 0,
    creditMinor: creditNote.totalGrossMinor,
    description: `Stornare creanta client ${creditNote.number}`,
  });

  return finalize(lines, creditNote.issueDate, creditNote.number);
}

function finalize(lines: JournalLine[], date: string, reference: string): JournalEntry {
  const totalDebit = lines.reduce((s, l) => s + l.debitMinor, 0);
  const totalCredit = lines.reduce((s, l) => s + l.creditMinor, 0);
  return {
    id: randomUUID(),
    date,
    reference,
    lines,
    balanced: totalDebit === totalCredit,
  };
}
