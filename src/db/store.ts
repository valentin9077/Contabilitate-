/**
 * Persistenta simpla, multi-tenant, pe fisier JSON, cu scriere atomica.
 * Fara dependinte native -> ruleaza oriunde. In productie (Faza 1) se inlocuieste
 * cu PostgreSQL + RLS, pastrand aceeasi interfata de repository.
 */

import { mkdirSync, readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Invoice, Party } from "../domain/types.ts";
import type { PurchaseInvoice } from "../domain/purchase.ts";
import type { CreditNote } from "../domain/creditNote.ts";

export interface TenantData {
  parties: Party[];
  invoices: Invoice[];
  purchases: PurchaseInvoice[];
  creditNotes: CreditNote[];
  /** Contor de numerotare per serie, ex { "CAI-2026": 5 } */
  counters: Record<string, number>;
}

interface Database {
  /** Cheie = tenantId (izolare multi-tenant) */
  tenants: Record<string, TenantData>;
}

const EMPTY_TENANT: () => TenantData = () => ({
  parties: [],
  invoices: [],
  purchases: [],
  creditNotes: [],
  counters: {},
});

export class Store {
  private db: Database;

  constructor(private readonly filePath: string) {
    mkdirSync(dirname(filePath), { recursive: true });
    if (existsSync(filePath)) {
      this.db = JSON.parse(readFileSync(filePath, "utf8")) as Database;
    } else {
      this.db = { tenants: {} };
      this.persist();
    }
  }

  private persist(): void {
    const tmp = `${this.filePath}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.db, null, 2), "utf8");
    renameSync(tmp, this.filePath); // scriere atomica
  }

  private tenant(tenantId: string): TenantData {
    let t = this.db.tenants[tenantId];
    if (!t) {
      t = EMPTY_TENANT();
      this.db.tenants[tenantId] = t;
    }
    // Compat: backfill campuri adaugate ulterior pe date persistate anterior.
    if (!t.purchases) t.purchases = [];
    if (!t.creditNotes) t.creditNotes = [];
    if (!t.counters) t.counters = {};
    return t;
  }

  listParties(tenantId: string): Party[] {
    return this.tenant(tenantId).parties;
  }

  getParty(tenantId: string, id: string): Party | undefined {
    return this.tenant(tenantId).parties.find((p) => p.id === id);
  }

  addParty(tenantId: string, party: Party): Party {
    this.tenant(tenantId).parties.push(party);
    this.persist();
    return party;
  }

  listInvoices(tenantId: string): Invoice[] {
    return this.tenant(tenantId).invoices;
  }

  getInvoice(tenantId: string, id: string): Invoice | undefined {
    return this.tenant(tenantId).invoices.find((i) => i.id === id);
  }

  addInvoice(tenantId: string, invoice: Invoice): Invoice {
    this.tenant(tenantId).invoices.push(invoice);
    this.persist();
    return invoice;
  }

  updateInvoice(tenantId: string, invoice: Invoice): Invoice {
    const t = this.tenant(tenantId);
    const idx = t.invoices.findIndex((i) => i.id === invoice.id);
    if (idx === -1) throw new Error(`Factura inexistenta: ${invoice.id}`);
    t.invoices[idx] = invoice;
    this.persist();
    return invoice;
  }

  listPurchases(tenantId: string): PurchaseInvoice[] {
    return this.tenant(tenantId).purchases;
  }

  getPurchase(tenantId: string, id: string): PurchaseInvoice | undefined {
    return this.tenant(tenantId).purchases.find((p) => p.id === id);
  }

  addPurchase(tenantId: string, purchase: PurchaseInvoice): PurchaseInvoice {
    this.tenant(tenantId).purchases.push(purchase);
    this.persist();
    return purchase;
  }

  listCreditNotes(tenantId: string): CreditNote[] {
    return this.tenant(tenantId).creditNotes;
  }

  getCreditNote(tenantId: string, id: string): CreditNote | undefined {
    return this.tenant(tenantId).creditNotes.find((c) => c.id === id);
  }

  addCreditNote(tenantId: string, note: CreditNote): CreditNote {
    this.tenant(tenantId).creditNotes.push(note);
    this.persist();
    return note;
  }

  updateCreditNote(tenantId: string, note: CreditNote): CreditNote {
    const t = this.tenant(tenantId);
    const idx = t.creditNotes.findIndex((c) => c.id === note.id);
    if (idx === -1) throw new Error(`Nota de credit inexistenta: ${note.id}`);
    t.creditNotes[idx] = note;
    this.persist();
    return note;
  }

  /** Aloca urmatorul numar dintr-o serie, atomic in memorie + persistat. */
  nextNumber(tenantId: string, series: string): string {
    const t = this.tenant(tenantId);
    const current = t.counters[series] ?? 0;
    const next = current + 1;
    t.counters[series] = next;
    this.persist();
    return `${series}-${next.toString().padStart(4, "0")}`;
  }
}

export const DEFAULT_DB_PATH = join(process.cwd(), "data", "db.json");
