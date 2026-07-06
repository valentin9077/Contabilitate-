/**
 * Tipuri de domeniu pentru facturare + contabilitate (RO).
 * Sumele monetare sunt reprezentate in bani (integer, minor units) pentru a evita
 * erorile de virgula mobila. Ex: 100,00 RON = 10000.
 */

export type Currency = "RON" | "EUR" | "USD";

/** Categorii de TVA conform CIUS-RO / EN 16931 (UNCL5305). */
export type VatCategory =
  | "S" // cota standard / redusa (taxabil normal)
  | "AE" // taxare inversa (reverse charge)
  | "Z" // cota zero
  | "E" // scutit fara drept de deducere
  | "O"; // neinclus in sfera TVA

export interface Party {
  id: string;
  /** Denumire legala */
  name: string;
  /** Cod de identificare fiscala, ex: RO12345678 sau CUI fara prefix */
  taxId: string;
  /** Nr. Registrul Comertului, ex: J40/1234/2020 */
  registrationId?: string;
  country: string; // ISO 3166-1 alpha-2, ex "RO"
  county?: string; // cod judet ISO 3166-2, ex "RO-B"
  city: string;
  address: string;
  zip?: string;
  email?: string;
  iban?: string;
  /** true daca este platitor de TVA */
  vatPayer: boolean;
  createdAt: string;
}

export interface InvoiceLineInput {
  description: string;
  /** Cantitate (poate fi zecimala) */
  quantity: number;
  /** Unitate de masura, cod UN/ECE Rec 20, ex "H87" (bucata), "HUR" (ora) */
  unitCode?: string;
  /** Pret unitar in bani, fara TVA */
  unitPriceMinor: number;
  /** Cota TVA in procente, ex 21, 11, 9, 5, 0 */
  vatRate: number;
  vatCategory?: VatCategory;
}

export interface InvoiceLine extends InvoiceLineInput {
  id: string;
  unitCode: string;
  vatCategory: VatCategory;
  /** Baza impozabila a liniei (cantitate * pret unitar), in bani */
  lineNetMinor: number;
  /** TVA-ul liniei, in bani */
  lineVatMinor: number;
}

/** Subtotal grupat pe cota/categorie de TVA (BG-23 din EN 16931). */
export interface VatBreakdownEntry {
  vatCategory: VatCategory;
  vatRate: number;
  taxableMinor: number;
  vatMinor: number;
}

export type InvoiceStatus =
  | "draft"
  | "issued"
  | "sent_to_anaf"
  | "anaf_accepted"
  | "anaf_rejected"
  | "paid";

export interface Invoice {
  id: string;
  /** Serie + numar, ex "CAI-2026-0001" */
  number: string;
  issueDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  currency: Currency;
  supplierId: string;
  customerId: string;
  lines: InvoiceLine[];
  vatBreakdown: VatBreakdownEntry[];
  totalNetMinor: number;
  totalVatMinor: number;
  totalGrossMinor: number;
  status: InvoiceStatus;
  /** ID incarcare la ANAF (index_incarcare), daca a fost trimisa */
  anafUploadId?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}
