// UI client vanilla pentru ContAI. Fara framework, fara build.
const $ = (id) => document.getElementById(id);
const api = async (path, opts = {}) => {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json", "X-Tenant-Id": "demo" },
    ...opts,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(data?.error || res.statusText);
  return data;
};

let parties = [];
let selectedInvoiceId = null;

function toast(msg, kind = "ok") {
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

function fillPartySelects() {
  for (const sel of [$("supplier"), $("customer")]) {
    sel.innerHTML = parties
      .map((p) => `<option value="${p.id}">${p.name} (${p.taxId})</option>`)
      .join("");
  }
  if (parties[1]) $("customer").value = parties[1].id;
}

function addLineRow(desc = "Servicii consultanta", qty = 1, price = "100.00", vat = 21) {
  const div = document.createElement("div");
  div.className = "lineRow";
  div.innerHTML = `
    <div><input class="d" value="${desc}" placeholder="Descriere" /></div>
    <div><input class="q" type="number" min="0" step="0.01" value="${qty}" /></div>
    <div><input class="p" type="number" min="0" step="0.01" value="${price}" placeholder="Pret fara TVA" /></div>
    <div>
      <select class="v">
        <option value="21">21%</option><option value="11">11%</option>
        <option value="5">5%</option><option value="0">0%</option>
      </select>
    </div>
    <button class="ghost rm" type="button">×</button>`;
  div.querySelector(".v").value = String(vat);
  div.querySelector(".rm").onclick = () => div.remove();
  $("lines").appendChild(div);
}

function collectLines() {
  return [...document.querySelectorAll(".lineRow")].map((row) => ({
    description: row.querySelector(".d").value,
    quantity: Number(row.querySelector(".q").value),
    unitPriceMinor: Math.round(Number(row.querySelector(".p").value) * 100),
    vatRate: Number(row.querySelector(".v").value),
  }));
}

async function loadInvoices() {
  const rows = await api("/api/invoices");
  $("invoiceRows").innerHTML = rows
    .map(
      (r) => `<tr data-id="${r.id}" style="cursor:pointer">
        <td>${r.number}</td><td>${r.issueDate}</td>
        <td>${r.totalGross} ${r.currency}</td><td>${r.totalVat}</td>
        <td><span class="pill ${r.status}">${r.status}</span></td></tr>`,
    )
    .join("");
  for (const tr of document.querySelectorAll("#invoiceRows tr")) {
    tr.onclick = () => openDetail(tr.dataset.id, tr.children[0].textContent);
  }
}

function openDetail(id, number) {
  selectedInvoiceId = id;
  $("detailCard").style.display = "block";
  $("detailNumber").textContent = number;
  $("detailOutput").textContent = "Selecteaza o actiune…";
}

async function create() {
  try {
    const body = {
      supplierId: $("supplier").value,
      customerId: $("customer").value,
      issueDate: $("issueDate").value,
      dueDate: $("dueDate").value,
      currency: $("currency").value,
      lines: collectLines(),
    };
    const inv = await api("/api/invoices", { method: "POST", body: JSON.stringify(body) });
    toast(`Factura ${inv.number} emisa · total ${(inv.totalGrossMinor / 100).toFixed(2)} ${inv.currency}`);
    await loadInvoices();
    openDetail(inv.id, inv.number);
  } catch (e) {
    toast(e.message, "err");
  }
}

async function showUbl() {
  const res = await fetch(`/api/invoices/${selectedInvoiceId}/ubl`, {
    headers: { "X-Tenant-Id": "demo" },
  });
  $("detailOutput").textContent = await res.text();
}

async function showJournal() {
  const j = await api(`/api/invoices/${selectedInvoiceId}/journal`);
  const fmt = (m) => (m / 100).toFixed(2);
  const lines = j.lines
    .map(
      (l) =>
        `  ${l.account} ${l.accountName.padEnd(28)} D ${fmt(l.debitMinor).padStart(10)}  C ${fmt(l.creditMinor).padStart(10)}`,
    )
    .join("\n");
  $("detailOutput").textContent =
    `Nota contabila ${j.reference} (${j.date})\n` +
    `Echilibrata: ${j.balanced ? "DA ✓" : "NU ✗"}\n\n${lines}`;
}

async function storno() {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const cn = await api("/api/credit-notes", {
      method: "POST",
      body: JSON.stringify({ originalInvoiceId: selectedInvoiceId, issueDate: today, reason: "Stornare factura" }),
    });
    $("detailOutput").textContent =
      `Nota de credit ${cn.number} emisa (storno ${cn.originalInvoiceNumber})\n` +
      `Total stornat: ${(cn.totalGrossMinor / 100).toFixed(2)} ${cn.currency}\n\n` +
      `Endpoint-uri: /api/credit-notes/${cn.id}/ubl · /journal · /send`;
    toast(`Storno ${cn.number} emis`);
  } catch (e) {
    toast(e.message, "err");
  }
}

async function sendAnaf() {
  try {
    const r = await api(`/api/invoices/${selectedInvoiceId}/send`, { method: "POST" });
    $("detailOutput").textContent = JSON.stringify(r, null, 2);
    toast(r.state === "ok" ? `ANAF: acceptat (index ${r.uploadId})` : `ANAF: ${r.state}`,
      r.state === "ok" ? "ok" : "err");
    await loadInvoices();
  } catch (e) {
    toast(e.message, "err");
  }
}

// --- Achizitii ---
function fillPurchaseSupplier() {
  $("pSupplier").innerHTML = parties
    .map((p) => `<option value="${p.id}">${p.name} (${p.taxId})</option>`)
    .join("");
}

function addPurchaseLine(desc = "Chirie birou", qty = 1, price = "500.00", vat = 21, acc = "612") {
  const div = document.createElement("div");
  div.className = "lineRow";
  div.innerHTML = `
    <div><input class="d" value="${desc}" placeholder="Descriere" /></div>
    <div><input class="q" type="number" min="0" step="0.01" value="${qty}" /></div>
    <div><input class="p" type="number" min="0" step="0.01" value="${price}" /></div>
    <div>
      <select class="v"><option value="21">21%</option><option value="11">11%</option>
        <option value="5">5%</option><option value="0">0%</option></select>
    </div>
    <button class="ghost rm" type="button">×</button>`;
  div.querySelector(".v").value = String(vat);
  // camp cont contabil, adaugat inaintea butonului
  const accInput = document.createElement("input");
  accInput.className = "acc";
  accInput.value = acc;
  accInput.title = "Cont contabil";
  accInput.style.maxWidth = "70px";
  div.insertBefore(accInput, div.querySelector(".rm"));
  div.querySelector(".rm").onclick = () => div.remove();
  $("pLines").appendChild(div);
}

function collectPurchaseLines() {
  return [...document.querySelectorAll("#pLines .lineRow")].map((row) => ({
    description: row.querySelector(".d").value,
    quantity: Number(row.querySelector(".q").value),
    unitPriceMinor: Math.round(Number(row.querySelector(".p").value) * 100),
    vatRate: Number(row.querySelector(".v").value),
    account: row.querySelector(".acc").value || "628",
  }));
}

async function loadPurchases() {
  const rows = await api("/api/purchases");
  $("purchaseRows").innerHTML = rows
    .map(
      (r) => `<tr><td>${r.reference}</td><td>${r.supplierNumber}</td>
        <td>${r.issueDate}</td><td>${r.totalGross}</td></tr>`,
    )
    .join("");
}

async function createPurchase() {
  try {
    const body = {
      supplierId: $("pSupplier").value,
      supplierNumber: $("pNumber").value || "FURN-" + Date.now(),
      issueDate: $("pIssueDate").value,
      dueDate: $("pDueDate").value,
      lines: collectPurchaseLines(),
    };
    const p = await api("/api/purchases", { method: "POST", body: JSON.stringify(body) });
    toast(`Achizitie ${p.reference} inregistrata`);
    await loadPurchases();
  } catch (e) {
    toast(e.message, "err");
  }
}

// --- Rapoarte ---
function periodQuery() {
  const f = $("rFrom").value, t = $("rTo").value;
  return f && t ? `?from=${f}&to=${t}` : "";
}
const money = (m) => (m / 100).toFixed(2);

async function report(path, render) {
  try {
    const data = await api(path);
    $("reportOutput").textContent = render(data);
  } catch (e) {
    $("reportOutput").textContent = "Eroare: " + e.message;
  }
}

function renderTB(t) {
  const head = `BALANTA DE VERIFICARE  (echilibrata: ${t.balanced ? "DA ✓" : "NU ✗"})\n` +
    `Cont  Denumire                        Rulaj D      Rulaj C      Sold D      Sold C\n`;
  const rows = t.rows.map((r) =>
    `${r.account.padEnd(5)} ${r.accountName.slice(0, 30).padEnd(31)} ${money(r.debitMinor).padStart(10)} ${money(r.creditMinor).padStart(12)} ${money(r.debitBalanceMinor).padStart(11)} ${money(r.creditBalanceMinor).padStart(11)}`,
  ).join("\n");
  const tot = `\nTOTAL${" ".repeat(31)} ${money(t.totalDebitMinor).padStart(10)} ${money(t.totalCreditMinor).padStart(12)}`;
  return head + rows + tot;
}

function renderD300(d) {
  return `DECONT TVA D300 — ${d.period.from} … ${d.period.to}\n\n` +
    `TVA colectata (vanzari):     ${money(d.outputVatMinor).padStart(12)}\n` +
    `TVA deductibila (achizitii): ${money(d.inputVatMinor).padStart(12)}\n` +
    `${"-".repeat(40)}\n` +
    `Rezultat: ${d.netVatMinor >= 0 ? "TVA DE PLATA" : "TVA DE RECUPERAT"}  ${money(Math.abs(d.netVatMinor))}\n` +
    `Cont: ${d.resultAccount} (${d.resultLabel})`;
}

async function init() {
  const today = new Date().toISOString().slice(0, 10);
  const due = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const monthStart = today.slice(0, 8) + "01";
  $("issueDate").value = today; $("dueDate").value = due;
  $("pIssueDate").value = today; $("pDueDate").value = due;
  $("rFrom").value = monthStart; $("rTo").value = today;
  parties = await api("/api/parties");
  fillPartySelects();
  fillPurchaseSupplier();
  addLineRow();
  addPurchaseLine();
  await loadInvoices();
  await loadPurchases();
  $("addLine").onclick = () => addLineRow("", 1, "0.00", 21);
  $("create").onclick = create;
  $("btnUbl").onclick = showUbl;
  $("btnJournal").onclick = showJournal;
  $("btnSend").onclick = sendAnaf;
  $("btnStorno").onclick = storno;
  $("pAddLine").onclick = () => addPurchaseLine("", 1, "0.00", 21, "628");
  $("pCreate").onclick = createPurchase;
  $("rTB").onclick = () => report(`/api/reports/trial-balance${periodQuery()}`, renderTB);
  $("rD300").onclick = () => report(`/api/reports/vat/d300${periodQuery()}`, renderD300);
  $("rD394").onclick = () => report(`/api/reports/d394${periodQuery()}`, (d) => JSON.stringify(d, null, 2));
  $("rVatS").onclick = () => report(`/api/reports/vat/sales${periodQuery()}`, (d) => JSON.stringify(d, null, 2));
  $("rVatP").onclick = () => report(`/api/reports/vat/purchases${periodQuery()}`, (d) => JSON.stringify(d, null, 2));
}
init().catch((e) => toast(e.message, "err"));
