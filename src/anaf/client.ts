/**
 * Client ANAF e-Factura (SPV).
 *
 * In Faza 0 ruleaza in mod "simulator": nu atinge SPV real (nu avem certificat digital),
 * dar respecta EXACT forma fluxului real, ca sa comutam pe endpoint-urile reale in Faza 1
 * schimband doar baseUrl + auth.
 *
 * Flux real ANAF:
 *   1. OAuth2 (client_credentials cu certificat digital calificat) -> access_token
 *   2. POST {base}/upload?standard=UBL&cif={cif}   (body = XML) -> index_incarcare
 *   3. GET  {base}/stareMesaj?id_incarcare={id}     -> stare (in prelucrare / ok / nok)
 *   4. GET  {base}/descarcare?id={id}               -> zip cu factura + semnatura ANAF
 */

import { randomUUID } from "node:crypto";

export type AnafUploadState = "in_prelucrare" | "ok" | "nok";

export interface AnafUploadResult {
  uploadId: string;
  state: AnafUploadState;
  message: string;
}

export interface AnafClientConfig {
  baseUrl: string;
  /** true = mod simulator (implicit). false = SPV real (necesita token). */
  simulate: boolean;
  accessToken?: string;
}

export class AnafClient {
  constructor(private readonly config: AnafClientConfig) {}

  /**
   * Incarca o factura UBL la ANAF. In simulator, valideaza superficial XML-ul si
   * intoarce un index_incarcare determinist ca in fluxul real.
   */
  async upload(cif: string, ublXml: string): Promise<AnafUploadResult> {
    if (this.config.simulate) {
      return this.simulateUpload(cif, ublXml);
    }
    // Faza 1: apel real catre SPV.
    const url = `${this.config.baseUrl}/upload?standard=UBL&cif=${encodeURIComponent(cif)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain",
        Authorization: `Bearer ${this.config.accessToken ?? ""}`,
      },
      body: ublXml,
    });
    const text = await res.text();
    if (!res.ok) {
      return { uploadId: "", state: "nok", message: `HTTP ${res.status}: ${text}` };
    }
    // ANAF raspunde cu XML continand index_incarcare.
    const match = /index_incarcare="(\d+)"/.exec(text);
    return {
      uploadId: match?.[1] ?? "",
      state: "in_prelucrare",
      message: "Incarcare acceptata, in prelucrare la ANAF",
    };
  }

  private simulateUpload(cif: string, ublXml: string): AnafUploadResult {
    const errors: string[] = [];
    if (!ublXml.includes("CIUS-RO")) errors.push("Lipseste CustomizationID CIUS-RO");
    if (!ublXml.includes("<cbc:ID>")) errors.push("Lipseste numarul facturii (BT-1)");
    if (!ublXml.includes("AccountingSupplierParty")) errors.push("Lipseste furnizorul");
    if (!ublXml.includes("AccountingCustomerParty")) errors.push("Lipseste cumparatorul");
    if (!cif) errors.push("CIF furnizor lipsa");

    if (errors.length > 0) {
      return {
        uploadId: "",
        state: "nok",
        message: `Respins de simulator: ${errors.join("; ")}`,
      };
    }
    return {
      uploadId: randomUUID().replace(/\D/g, "").slice(0, 10) || "1000000001",
      state: "ok",
      message: "Acceptat de simulatorul ANAF (validare structurala CIUS-RO trecuta)",
    };
  }
}

export function createAnafClient(): AnafClient {
  return new AnafClient({
    baseUrl: process.env.ANAF_BASE_URL ?? "https://api.anaf.ro/test/FCTEL/rest",
    simulate: process.env.ANAF_SIMULATE !== "false",
    accessToken: process.env.ANAF_ACCESS_TOKEN,
  });
}
