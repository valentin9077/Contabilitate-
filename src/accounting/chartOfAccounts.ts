/**
 * Extras din Planul de conturi general RO (OMFP 1802/2014).
 * Subset relevant pentru facturare + TVA. Se extinde in fazele urmatoare.
 */

export interface Account {
  code: string;
  name: string;
  type: "activ" | "pasiv" | "bifunctional" | "venit" | "cheltuiala";
}

export const CHART_OF_ACCOUNTS: Record<string, Account> = {
  "411": { code: "411", name: "Clienti", type: "activ" },
  "401": { code: "401", name: "Furnizori", type: "pasiv" },
  "512": { code: "512", name: "Conturi curente la banci", type: "activ" },
  "531": { code: "531", name: "Casa", type: "activ" },
  "704": { code: "704", name: "Venituri din servicii prestate", type: "venit" },
  "707": { code: "707", name: "Venituri din vanzarea marfurilor", type: "venit" },
  "628": {
    code: "628",
    name: "Alte cheltuieli cu serviciile executate de terti",
    type: "cheltuiala",
  },
  "4427": { code: "4427", name: "TVA colectata", type: "pasiv" },
  "4426": { code: "4426", name: "TVA deductibila", type: "activ" },
  "4428": { code: "4428", name: "TVA neexigibila", type: "bifunctional" },
};

export function getAccount(code: string): Account {
  const acc = CHART_OF_ACCOUNTS[code];
  if (!acc) throw new Error(`Cont inexistent in planul de conturi: ${code}`);
  return acc;
}
