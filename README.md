# ContAI — Facturare & Contabilitate automată (RO)

Nucleu funcțional (MVP, Faza 0) al unei platforme SaaS de **facturare + contabilitate automată** pentru România. Rulează local fără servicii externe (fără Postgres/Redis) și demonstrează fluxul central:

**Emitere factură → calcul TVA (RO, versionat pe dată) → e-Factura UBL 2.1 CIUS-RO → notă contabilă automată → trimitere la ANAF (simulator).**

> Plan strategic complet (poziționare, roadmap, pricing, go-to-market): vezi documentul de plan al proiectului.

## Ce face

- **Facturare**: parteneri (furnizor/client), emitere facturi cu numerotare pe serie, calcul determinist al TVA și totalurilor.
- **TVA RO versionat pe dată**: 19% până la 31.07.2025, 21% de la 01.08.2025, cote reduse 11%/5%. Regulile sunt date cu perioadă de valabilitate (`src/domain/vat.ts`), nu hardcodate — pregătit pentru „legislative watch”.
- **e-Factura UBL 2.1 CIUS-RO**: generare XML conform EN 16931 + customizare CIUS-RO (`src/ubl/generate.ts`).
- **Contabilitate automată**: generare notă contabilă (dublă partidă) din factură — `411 = %  /  704  /  4427` (`src/accounting/journal.ts`).
- **Integrare ANAF**: client cu formă identică fluxului real SPV, rulând în mod **simulator** în Faza 0 (`src/anaf/client.ts`).
- **UI web** + **API REST** + **multi-tenant** (izolare pe `X-Tenant-Id`).

## Rulare

```bash
npm install
npm test          # ruleaza suita de teste (TVA, UBL, factura, nota contabila)
npm run dev       # porneste serverul pe http://localhost:3000
```

Deschide `http://localhost:3000` — vin populate date demo (o firmă furnizor + un client). Emite o factură, apoi vezi UBL-ul, nota contabilă și trimite la simulatorul ANAF.

## API

| Metodă | Rută | Descriere |
|---|---|---|
| GET | `/api/health` | status |
| GET/POST | `/api/parties` | listare / creare parteneri |
| GET/POST | `/api/invoices` | listare / emitere facturi |
| GET | `/api/invoices/:id` | detaliu factură |
| GET | `/api/invoices/:id/ubl` | e-Factura UBL 2.1 CIUS-RO (XML) |
| GET | `/api/invoices/:id/journal` | nota contabilă automată (vânzare) |
| POST | `/api/invoices/:id/send` | trimitere la ANAF (simulator) |
| GET/POST | `/api/purchases` | listare / înregistrare facturi achiziție |
| GET | `/api/purchases/:id/journal` | nota contabilă automată (cumpărare) |
| GET/POST | `/api/credit-notes` | listare / emitere storno (notă de credit) |
| GET | `/api/credit-notes/:id/ubl` | UBL CreditNote 2.1 CIUS-RO (tip 381) |
| GET | `/api/credit-notes/:id/journal` | notă contabilă de stornare |
| POST | `/api/credit-notes/:id/send` | trimitere storno la ANAF (simulator) |
| POST | `/api/inbound/efactura` | primește UBL → creează automat achiziția + furnizorul |
| GET | `/api/reports/ledger` | carte mare (mișcări + solduri pe cont) |
| GET | `/api/reports/trial-balance` | balanță de verificare |
| GET | `/api/reports/journal` | registru jurnal (toate notele) |
| GET | `/api/reports/vat/sales` | jurnal TVA vânzări |
| GET | `/api/reports/vat/purchases` | jurnal TVA cumpărări |
| GET | `/api/reports/vat/d300?from=&to=` | decont TVA D300 (draft) |
| GET | `/api/reports/d394?from=&to=` | D394 (draft) |

Rapoartele acceptă opțional `?from=YYYY-MM-DD&to=YYYY-MM-DD` (D300/D394 le cer obligatoriu). Toate rutele acceptă header `X-Tenant-Id` (implicit `demo`).

## Arhitectură (mapare la plan)

```
src/
  domain/       tipuri, reguli TVA, motor de calcul factura
  accounting/   plan de conturi RO (OMFP 1802/2014), generare note contabile
  ubl/          generator e-Factura UBL 2.1 CIUS-RO
  anaf/         client SPV (simulator -> real in Faza 1)
  db/           persistenta (JSON acum -> PostgreSQL+RLS in Faza 1)
  service/      orchestrare + validare (zod) + seed
  index.ts      server Fastify (API + UI static)
public/         UI web (SPA vanilla)
test/           teste vitest
```

## e-Factura inbound (automatizare)

Bucla vânzător→cumpărător: `POST /api/inbound/efactura` cu `{ "xml": "<UBL...>" }` parsează factura primită și **creează automat** factura de achiziție + partenerul furnizor (dacă nu există). Aceasta e baza „contabilului automat" — documentele primite prin SPV devin înregistrări contabile fără muncă manuală.

## CI

`.github/workflows/ci.yml` rulează `typecheck` + `test` pe fiecare push și PR (Node 22).

## Ce urmează (Faza 1)

- Conectare SPV real ANAF (OAuth2 + certificat digital per-tenant).
- Validare Schematron CIUS-RO completă înainte de trimitere.
- Persistență PostgreSQL cu RLS (aceeași interfață `Store`).
- Descărcare facturi primite + reconciliere.
- Plăți online (Stripe/Netopia).

## Sume monetare

Toate sumele sunt stocate în **bani (integer minor units)** pentru a evita erorile de virgulă mobilă. Ex: `10000` = `100,00 RON`.
