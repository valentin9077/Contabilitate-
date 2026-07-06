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

async function init() {
  const today = new Date().toISOString().slice(0, 10);
  $("issueDate").value = today;
  const due = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  $("dueDate").value = due;
  parties = await api("/api/parties");
  fillPartySelects();
  addLineRow();
  await loadInvoices();
  $("addLine").onclick = () => addLineRow("", 1, "0.00", 21);
  $("create").onclick = create;
  $("btnUbl").onclick = showUbl;
  $("btnJournal").onclick = showJournal;
  $("btnSend").onclick = sendAnaf;
}
init().catch((e) => toast(e.message, "err"));
