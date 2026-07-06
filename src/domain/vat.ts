/**
 * Reguli de TVA pentru Romania, versionate pe data.
 *
 * IMPORTANT: cotele NU sunt hardcodate intr-un singur loc de calcul; sunt definite
 * ca reguli cu perioada de valabilitate, ca sa putem servi corect facturi retroactive
 * si sa adaugam usor modificari legislative (vezi §4 din plan - "legislative watch").
 */

export interface VatRateRule {
  /** Cota in procente */
  rate: number;
  /** Valabil de la (inclusiv), YYYY-MM-DD */
  validFrom: string;
  /** Valabil pana la (inclusiv), YYYY-MM-DD. undefined = in vigoare */
  validTo?: string;
  label: string;
}

/**
 * Cotele standard de TVA in RO in timp.
 * 19% pana la 31.07.2025, 21% de la 01.08.2025 (majorarea din 2025).
 */
export const STANDARD_VAT_RULES: VatRateRule[] = [
  { rate: 19, validFrom: "2017-01-01", validTo: "2025-07-31", label: "Cota standard 19%" },
  { rate: 21, validFrom: "2025-08-01", label: "Cota standard 21%" },
];

/** Cotele reduse valabile in prezent (dupa reforma 2025). */
export const REDUCED_VAT_RULES: VatRateRule[] = [
  { rate: 11, validFrom: "2025-08-01", label: "Cota redusa 11%" },
  { rate: 5, validFrom: "2017-01-01", label: "Cota redusa 5%" },
];

/** Toate cotele acceptate la o anumita data. */
export function allowedVatRatesAt(date: string): number[] {
  const rates = new Set<number>([0]);
  for (const r of [...STANDARD_VAT_RULES, ...REDUCED_VAT_RULES]) {
    if (isRuleActive(r, date)) rates.add(r.rate);
  }
  return [...rates].sort((a, b) => a - b);
}

/** Cota standard in vigoare la o data data. */
export function standardVatRateAt(date: string): number {
  const rule = STANDARD_VAT_RULES.find((r) => isRuleActive(r, date));
  if (!rule) throw new Error(`Nu exista cota standard de TVA definita pentru data ${date}`);
  return rule.rate;
}

function isRuleActive(rule: VatRateRule, date: string): boolean {
  if (date < rule.validFrom) return false;
  if (rule.validTo && date > rule.validTo) return false;
  return true;
}

/**
 * Rotunjire TVA "half up" pe suma in bani.
 * ANAF/EN16931 cere rotunjire la 2 zecimale a TVA per subtotal de cota.
 */
export function computeVatMinor(taxableMinor: number, ratePercent: number): number {
  const raw = (taxableMinor * ratePercent) / 100;
  return Math.round(raw);
}
