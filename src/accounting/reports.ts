/**
 * Rapoarte contabile derivate din facturi (vanzari) + achizitii:
 *  - registru jurnal (toate notele contabile)
 *  - carte mare (miscari + solduri pe cont)
 *  - balanta de verificare
 *  - jurnale TVA (vanzari / cumparari)
 *  - decont TVA D300 (draft)
 *  - D394 (draft) — declaratie informativa livrari/achizitii interne
 *
 * Toate functiile sunt pure (fara efecte secundare) -> testabile si deterministe.
 */

import type { Invoice } from "../domain/types.ts";
import type { PurchaseInvoice } from "../domain/purchase.ts";
import type { CreditNote } from "../domain/creditNote.ts";
import { getAccount } from "./chartOfAccounts.ts";
import {
  generateSalesJournalEntry,
  generatePurchaseJournalEntry,
  generateCreditNoteJournalEntry,
  type JournalEntry,
} from "./journal.ts";

export interface Period {
  /** YYYY-MM-DD inclusiv */
  from: string;
  /** YYYY-MM-DD inclusiv */
  to: string;
}

function inPeriod(date: string, period?: Period): boolean {
  if (!period) return true;
  return date >= period.from && date <= period.to;
}

/** Colecteaza toate notele contabile (vanzari + achizitii + storno) dintr-o perioada. */
export function collectJournalEntries(
  invoices: Invoice[],
  purchases: PurchaseInvoice[],
  creditNotes: CreditNote[] = [],
  period?: Period,
): JournalEntry[] {
  const entries: JournalEntry[] = [];
  for (const inv of invoices) {
    if (inPeriod(inv.issueDate, period)) entries.push(generateSalesJournalEntry(inv));
  }
  for (const p of purchases) {
    if (inPeriod(p.issueDate, period)) entries.push(generatePurchaseJournalEntry(p));
  }
  for (const cn of creditNotes) {
    if (inPeriod(cn.issueDate, period)) entries.push(generateCreditNoteJournalEntry(cn));
  }
  return entries.sort((a, b) => a.date.localeCompare(b.date));
}

// --- Carte mare ---

export interface LedgerAccount {
  account: string;
  accountName: string;
  totalDebitMinor: number;
  totalCreditMinor: number;
  /** Sold: pozitiv = debitor, negativ = creditor (conventie interna). */
  balanceMinor: number;
  movements: number;
}

export function buildLedger(entries: JournalEntry[]): LedgerAccount[] {
  const map = new Map<string, LedgerAccount>();
  for (const entry of entries) {
    for (const line of entry.lines) {
      let acc = map.get(line.account);
      if (!acc) {
        acc = {
          account: line.account,
          accountName: line.accountName,
          totalDebitMinor: 0,
          totalCreditMinor: 0,
          balanceMinor: 0,
          movements: 0,
        };
        map.set(line.account, acc);
      }
      acc.totalDebitMinor += line.debitMinor;
      acc.totalCreditMinor += line.creditMinor;
      acc.movements += 1;
    }
  }
  const rows = [...map.values()];
  for (const acc of rows) acc.balanceMinor = acc.totalDebitMinor - acc.totalCreditMinor;
  return rows.sort((a, b) => a.account.localeCompare(b.account));
}

// --- Balanta de verificare ---

export interface TrialBalanceRow {
  account: string;
  accountName: string;
  debitMinor: number;
  creditMinor: number;
  debitBalanceMinor: number;
  creditBalanceMinor: number;
}

export interface TrialBalance {
  rows: TrialBalanceRow[];
  totalDebitMinor: number;
  totalCreditMinor: number;
  totalDebitBalanceMinor: number;
  totalCreditBalanceMinor: number;
  /** Rulaje egale SI solduri egale -> balanta corecta. */
  balanced: boolean;
}

export function buildTrialBalance(entries: JournalEntry[]): TrialBalance {
  const ledger = buildLedger(entries);
  const rows: TrialBalanceRow[] = ledger.map((acc) => ({
    account: acc.account,
    accountName: acc.accountName,
    debitMinor: acc.totalDebitMinor,
    creditMinor: acc.totalCreditMinor,
    debitBalanceMinor: acc.balanceMinor > 0 ? acc.balanceMinor : 0,
    creditBalanceMinor: acc.balanceMinor < 0 ? -acc.balanceMinor : 0,
  }));
  const sum = (f: (r: TrialBalanceRow) => number) => rows.reduce((s, r) => s + f(r), 0);
  const totalDebitMinor = sum((r) => r.debitMinor);
  const totalCreditMinor = sum((r) => r.creditMinor);
  const totalDebitBalanceMinor = sum((r) => r.debitBalanceMinor);
  const totalCreditBalanceMinor = sum((r) => r.creditBalanceMinor);
  return {
    rows,
    totalDebitMinor,
    totalCreditMinor,
    totalDebitBalanceMinor,
    totalCreditBalanceMinor,
    balanced:
      totalDebitMinor === totalCreditMinor &&
      totalDebitBalanceMinor === totalCreditBalanceMinor,
  };
}

// --- Jurnale TVA ---

export interface VatJournalRow {
  date: string;
  document: string;
  partner: string;
  baseMinor: number;
  vatMinor: number;
  grossMinor: number;
  /** Detaliere pe cote, ex { "21": {base, vat}, "11": {...} } */
  byRate: Record<string, { baseMinor: number; vatMinor: number }>;
}

export interface VatJournal {
  rows: VatJournalRow[];
  totalBaseMinor: number;
  totalVatMinor: number;
}

function byRateOf(
  breakdown: { vatRate: number; taxableMinor: number; vatMinor: number }[],
): Record<string, { baseMinor: number; vatMinor: number }> {
  const out: Record<string, { baseMinor: number; vatMinor: number }> = {};
  for (const b of breakdown) {
    const key = String(b.vatRate);
    const cur = out[key] ?? { baseMinor: 0, vatMinor: 0 };
    cur.baseMinor += b.taxableMinor;
    cur.vatMinor += b.vatMinor;
    out[key] = cur;
  }
  return out;
}

export function buildSalesVatJournal(invoices: Invoice[], period?: Period): VatJournal {
  const rows: VatJournalRow[] = invoices
    .filter((i) => inPeriod(i.issueDate, period))
    .map((i) => ({
      date: i.issueDate,
      document: i.number,
      partner: i.customerId,
      baseMinor: i.totalNetMinor,
      vatMinor: i.totalVatMinor,
      grossMinor: i.totalGrossMinor,
      byRate: byRateOf(i.vatBreakdown),
    }));
  return aggregateJournal(rows);
}

export function buildPurchaseVatJournal(
  purchases: PurchaseInvoice[],
  period?: Period,
): VatJournal {
  const rows: VatJournalRow[] = purchases
    .filter((p) => inPeriod(p.issueDate, period))
    .map((p) => ({
      date: p.issueDate,
      document: p.supplierNumber,
      partner: p.supplierId,
      baseMinor: p.totalNetMinor,
      vatMinor: p.deductibleVatMinor,
      grossMinor: p.totalGrossMinor,
      byRate: byRateOf(p.vatBreakdown),
    }));
  return aggregateJournal(rows);
}

function aggregateJournal(rows: VatJournalRow[]): VatJournal {
  return {
    rows,
    totalBaseMinor: rows.reduce((s, r) => s + r.baseMinor, 0),
    totalVatMinor: rows.reduce((s, r) => s + r.vatMinor, 0),
  };
}

// --- Decont TVA (D300) ---

export interface VatReturnD300 {
  period: Period;
  /** TVA colectata (din vanzari) */
  outputVatMinor: number;
  /** TVA deductibila (din achizitii) */
  inputVatMinor: number;
  /** Baza livrari taxabile */
  taxableSalesMinor: number;
  /** Baza achizitii */
  taxablePurchasesMinor: number;
  /** > 0 = TVA de plata (cont 4423); < 0 = TVA de recuperat (cont 4424) */
  netVatMinor: number;
  resultAccount: "4423" | "4424";
  resultLabel: string;
}

export function buildVatReturnD300(
  invoices: Invoice[],
  purchases: PurchaseInvoice[],
  period: Period,
  creditNotes: CreditNote[] = [],
): VatReturnD300 {
  const sales = buildSalesVatJournal(invoices, period);
  const buys = buildPurchaseVatJournal(purchases, period);
  // Stornarile reduc TVA colectata si baza vanzarilor.
  const stornoVat = creditNotes
    .filter((c) => inPeriod(c.issueDate, period))
    .reduce((s, c) => s + c.totalVatMinor, 0);
  const stornoBase = creditNotes
    .filter((c) => inPeriod(c.issueDate, period))
    .reduce((s, c) => s + c.totalNetMinor, 0);
  const outputVatMinor = sales.totalVatMinor - stornoVat;
  const netVatMinor = outputVatMinor - buys.totalVatMinor;
  const dePlata = netVatMinor >= 0;
  return {
    period,
    outputVatMinor,
    inputVatMinor: buys.totalVatMinor,
    taxableSalesMinor: sales.totalBaseMinor - stornoBase,
    taxablePurchasesMinor: buys.totalBaseMinor,
    netVatMinor,
    resultAccount: dePlata ? "4423" : "4424",
    resultLabel: dePlata ? getAccount("4423").name : getAccount("4424").name,
  };
}

// --- D394 (draft) ---

export interface D394PartnerRow {
  partnerId: string;
  /** "livrari" (vanzari) sau "achizitii" (cumparari) */
  kind: "livrari" | "achizitii";
  baseMinor: number;
  vatMinor: number;
  documents: number;
}

export interface D394 {
  period: Period;
  rows: D394PartnerRow[];
}

/** Grupeaza pe partener livrarile si achizitiile interne (cerinta D394). */
export function buildD394(
  invoices: Invoice[],
  purchases: PurchaseInvoice[],
  period: Period,
): D394 {
  const map = new Map<string, D394PartnerRow>();
  const add = (
    partnerId: string,
    kind: "livrari" | "achizitii",
    baseMinor: number,
    vatMinor: number,
  ) => {
    const key = `${kind}:${partnerId}`;
    const cur =
      map.get(key) ?? { partnerId, kind, baseMinor: 0, vatMinor: 0, documents: 0 };
    cur.baseMinor += baseMinor;
    cur.vatMinor += vatMinor;
    cur.documents += 1;
    map.set(key, cur);
  };
  for (const i of invoices)
    if (inPeriod(i.issueDate, period)) add(i.customerId, "livrari", i.totalNetMinor, i.totalVatMinor);
  for (const p of purchases)
    if (inPeriod(p.issueDate, period))
      add(p.supplierId, "achizitii", p.totalNetMinor, p.deductibleVatMinor);
  return { period, rows: [...map.values()] };
}
