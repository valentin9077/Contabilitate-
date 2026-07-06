/**
 * Bootstrap server HTTP (Fastify).
 * Expune API-ul REST + serveste UI-ul web static.
 *
 * Autentificare: in Faza 0 folosim un header X-Tenant-Id pentru izolarea multi-tenant.
 * In Faza 1 se inlocuieste cu OIDC/JWT (tenantId din token).
 */

import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import { Store, DEFAULT_DB_PATH } from "./db/store.ts";
import { createAnafClient } from "./anaf/client.ts";
import {
  InvoiceService,
  ValidationError,
  partyInputSchema,
  invoiceInputSchema,
} from "./service/invoiceService.ts";
import { seedDemoData } from "./service/seed.ts";
import { formatMinor } from "./domain/invoice.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));

export function buildServer(dbPath = DEFAULT_DB_PATH) {
  const store = new Store(dbPath);
  const anaf = createAnafClient();
  const service = new InvoiceService(store, anaf);

  const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? "info" } });

  // Rezolva tenantId (header sau implicit "demo").
  const tenantOf = (headers: Record<string, unknown>): string =>
    (headers["x-tenant-id"] as string) || "demo";

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ValidationError) {
      return reply.status(400).send({ error: err.message });
    }
    if ((err as { validation?: unknown }).validation) {
      return reply.status(400).send({ error: err.message });
    }
    app.log.error(err);
    return reply.status(500).send({ error: "Eroare interna" });
  });

  app.get("/api/health", async () => ({ status: "ok", ts: new Date().toISOString() }));

  // --- Parteneri ---
  app.get("/api/parties", async (req) => service["store"].listParties(tenantOf(req.headers)));

  app.post("/api/parties", async (req, reply) => {
    const input = partyInputSchema.parse(req.body);
    const party = service.createParty(tenantOf(req.headers), input);
    return reply.status(201).send(party);
  });

  // --- Facturi ---
  app.get("/api/invoices", async (req) => {
    const list = service["store"].listInvoices(tenantOf(req.headers));
    return list.map((i) => ({
      id: i.id,
      number: i.number,
      issueDate: i.issueDate,
      status: i.status,
      currency: i.currency,
      totalNet: formatMinor(i.totalNetMinor),
      totalVat: formatMinor(i.totalVatMinor),
      totalGross: formatMinor(i.totalGrossMinor),
      anafUploadId: i.anafUploadId,
    }));
  });

  app.get("/api/invoices/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const inv = service["store"].getInvoice(tenantOf(req.headers), id);
    if (!inv) return reply.status(404).send({ error: "Factura inexistenta" });
    return inv;
  });

  app.post("/api/invoices", async (req, reply) => {
    const input = invoiceInputSchema.parse(req.body);
    const invoice = service.createInvoice(tenantOf(req.headers), input);
    return reply.status(201).send(invoice);
  });

  // e-Factura UBL 2.1 CIUS-RO (XML)
  app.get("/api/invoices/:id/ubl", async (req, reply) => {
    const { id } = req.params as { id: string };
    const xml = service.getUblXml(tenantOf(req.headers), id);
    return reply.header("Content-Type", "application/xml; charset=utf-8").send(xml);
  });

  // Nota contabila automata
  app.get("/api/invoices/:id/journal", async (req) => {
    const { id } = req.params as { id: string };
    return service.getJournalEntry(tenantOf(req.headers), id);
  });

  // Trimitere la ANAF (simulator)
  app.post("/api/invoices/:id/send", async (req) => {
    const { id } = req.params as { id: string };
    return service.sendToAnaf(tenantOf(req.headers), id);
  });

  // UI static
  app.register(fastifyStatic, { root: join(__dirname, "..", "public"), prefix: "/" });

  return { app, store, service };
}

async function main() {
  const dbPath = process.env.DB_PATH ?? DEFAULT_DB_PATH;
  const { app, store, service } = buildServer(dbPath);
  seedDemoData(store, service);

  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST ?? "0.0.0.0";
  await app.listen({ port, host });
  app.log.info(`ContAI pornit pe http://${host}:${port}`);
}

// Ruleaza doar cand e invocat direct, nu la import (teste).
const invokedDirectly =
  process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (invokedDirectly) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
