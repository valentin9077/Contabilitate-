/**
 * Date demo: firma proprie (furnizor) + un client, ca UI-ul sa fie utilizabil imediat.
 * Idempotent: nu re-adauga daca exista deja parteneri.
 */

import type { Store } from "../db/store.ts";
import type { InvoiceService } from "./invoiceService.ts";

export function seedDemoData(store: Store, service: InvoiceService, tenantId = "demo"): void {
  if (store.listParties(tenantId).length > 0) return;

  service.createParty(tenantId, {
    name: "ContAI Software SRL",
    taxId: "RO40000001",
    registrationId: "J40/1234/2026",
    country: "RO",
    county: "RO-B",
    city: "Bucuresti",
    address: "Str. Exemplu nr. 1",
    zip: "010101",
    email: "facturi@contai.ro",
    iban: "RO49AAAA1B31007593840000",
    vatPayer: true,
  });

  service.createParty(tenantId, {
    name: "Client Demo SRL",
    taxId: "RO40000002",
    registrationId: "J12/567/2024",
    country: "RO",
    county: "RO-CJ",
    city: "Cluj-Napoca",
    address: "Bd. Testului nr. 10",
    zip: "400001",
    email: "office@clientdemo.ro",
    vatPayer: true,
  });
}
