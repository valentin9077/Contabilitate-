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

  const totalDebit = lines.reduce((s, l) => s + l.debitMinor, 0);
  const totalCredit = lines.reduce((s, l) => s + l.creditMinor, 0);

  return {
    id: randomUUID(),
    date: invoice.issueDate,
    reference: invoice.number,
    lines,
    balanced: totalDebit === totalCredit,
  };
}
