// Divisor de Contas — servidor standalone (Node, sem dependências).
// © Victor Ryan Severino de Morais. Todos os direitos reservados.
//
// Entrega o aplicativo (public/, build do espaço Muse divisor-de-contas) e
// implementa as actions que o front chama em POST /actions
// ({ action, args } -> { data } ou { error }), as mesmas do espaço:
// rolês/contas, pessoas, itens (com quem divide) e acertos/pagamentos.
// Os dados ficam num arquivo JSON local (data/divisor-de-contas.json,
// fora do Git). Começa vazio, sem dados inventados.
//
// Limitação honesta: no Render Free o disco é efêmero — restart, deploy ou
// troca de instância pode apagar esse arquivo e zerar os rolês. Para dados
// que precisam durar, seria preciso um banco externo (ex.: Supabase).
import { createServer } from "node:http";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const PORT = Number(process.env.PORT || 8787);
const ROOT = fileURLToPath(new URL(".", import.meta.url));
const PUBLIC_DIR = join(ROOT, "public");
const DATA_FILE = process.env.DATA_FILE || join(ROOT, "data", "divisor-de-contas.json");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

// ---------- estado (arquivo JSON local) ----------
function emptyState() {
  return {
    seq: { bill: 0, person: 0, item: 0, payment: 0 },
    bills: [], // { id, title, mode, tipPercent, createdAt }
    people: [], // { id, billId, name, weight, paidCents }
    items: [], // { id, billId, name, priceCents, qty, payerId, shareIds }
    payments: [], // { id, billId, fromId, toId, amountCents, createdAt }
  };
}

let state = emptyState();
let writeChain = Promise.resolve();

async function loadState() {
  try {
    const parsed = JSON.parse(await readFile(DATA_FILE, "utf8"));
    if (parsed && Array.isArray(parsed.bills)) {
      state = { ...emptyState(), ...parsed, seq: { ...emptyState().seq, ...(parsed.seq || {}) } };
    }
  } catch {
    state = emptyState(); // sem arquivo ainda: começa vazio
  }
}

function saveState() {
  const snapshot = JSON.stringify(state, null, 2);
  writeChain = writeChain.then(async () => {
    await mkdir(dirname(DATA_FILE), { recursive: true });
    await writeFile(DATA_FILE, snapshot, "utf8");
  }).catch((err) => console.error("[divisor-de-contas] salvar:", err));
  return writeChain;
}

// ---------- validação (mesmos limites das actions do espaço) ----------
const MODES = ["igual", "item", "peso"];
function fail(message) { throw new Error(message); }
function reqId(v) {
  if (!Number.isInteger(v) || v <= 0) fail("id inválido.");
  return v;
}
function reqText(v, max, message) {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s || s.length > max) fail(message);
  return s;
}
function reqInt(v, min, max, message) {
  if (!Number.isInteger(v) || v < min || v > max) fail(message);
  return v;
}
function reqNum(v, min, max, message) {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) fail(message);
  return v;
}
function optShareIds(v) {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > 200) fail("Divisão do item inválida.");
  return [...new Set(v.map((id) => reqId(id)))];
}
function findBill(id) {
  const bill = state.bills.find((b) => b.id === id);
  if (!bill) fail("Rolê não encontrado.");
  return bill;
}

// ---------- actions (mesmos nomes/formatos do espaço Muse) ----------
const actions = {
  getState() {
    return {
      bills: [...state.bills].sort((a, b) => b.id - a.id),
      people: [...state.people].sort((a, b) => a.id - b.id),
      items: [...state.items].sort((a, b) => a.id - b.id),
      payments: [...state.payments].sort((a, b) => a.id - b.id),
    };
  },

  createBill(args) {
    const title = reqText(args.title, 80, "Dá um nome pro rolê.");
    const mode = args.mode === undefined ? "igual" : args.mode;
    if (!MODES.includes(mode)) fail("Modo de divisão inválido.");
    const bill = {
      id: ++state.seq.bill,
      title,
      mode,
      tipPercent: 0,
      createdAt: new Date().toISOString(),
    };
    state.bills.push(bill);
    return { id: bill.id };
  },

  updateBill(args) {
    const bill = findBill(reqId(args.id));
    if (args.title !== undefined) bill.title = reqText(args.title, 80, "Dá um nome pro rolê.");
    if (args.mode !== undefined) {
      if (!MODES.includes(args.mode)) fail("Modo de divisão inválido.");
      bill.mode = args.mode;
    }
    if (args.tipPercent !== undefined) {
      bill.tipPercent = reqNum(args.tipPercent, 0, 100, "Taxa de serviço inválida.");
    }
    return { ok: true };
  },

  deleteBill(args) {
    const id = reqId(args.id);
    state.items = state.items.filter((i) => i.billId !== id);
    state.people = state.people.filter((p) => p.billId !== id);
    state.payments = state.payments.filter((p) => p.billId !== id);
    state.bills = state.bills.filter((b) => b.id !== id);
    return { ok: true };
  },

  addPerson(args) {
    const billId = reqId(args.billId);
    findBill(billId);
    const person = {
      id: ++state.seq.person,
      billId,
      name: reqText(args.name, 60, "Coloca o nome da pessoa."),
      weight: args.weight === undefined ? 1 : reqNum(args.weight, 0, 100, "Peso inválido."),
      paidCents: args.paidCents === undefined
        ? 0
        : reqInt(args.paidCents, 0, 100_000_000, "Valor adiantado inválido."),
    };
    state.people.push(person);
    return { id: person.id };
  },

  updatePerson(args) {
    const person = state.people.find((p) => p.id === reqId(args.id));
    if (!person) fail("Pessoa não encontrada.");
    if (args.name !== undefined) person.name = reqText(args.name, 60, "Coloca o nome da pessoa.");
    if (args.weight !== undefined) person.weight = reqNum(args.weight, 0, 100, "Peso inválido.");
    if (args.paidCents !== undefined) {
      person.paidCents = reqInt(args.paidCents, 0, 100_000_000, "Valor adiantado inválido.");
    }
    return { ok: true };
  },

  deletePerson(args) {
    const id = reqId(args.id);
    for (const item of state.items) {
      if (item.payerId === id) item.payerId = null;
      item.shareIds = item.shareIds.filter((personId) => personId !== id);
    }
    state.payments = state.payments.filter((p) => p.fromId !== id && p.toId !== id);
    state.people = state.people.filter((p) => p.id !== id);
    return { ok: true };
  },

  addItem(args) {
    const billId = reqId(args.billId);
    findBill(billId);
    const item = {
      id: ++state.seq.item,
      billId,
      name: reqText(args.name, 80, "Coloca o nome do item."),
      priceCents: reqInt(args.priceCents, 0, 100_000_000, "Preço inválido."),
      qty: args.qty === undefined ? 1 : reqInt(args.qty, 1, 999, "Quantidade inválida."),
      payerId: args.payerId == null ? null : reqId(args.payerId),
      shareIds: optShareIds(args.shareIds),
    };
    state.items.push(item);
    return { id: item.id };
  },

  updateItem(args) {
    const item = state.items.find((i) => i.id === reqId(args.id));
    if (!item) fail("Item não encontrado.");
    item.name = reqText(args.name, 80, "Coloca o nome do item.");
    item.priceCents = reqInt(args.priceCents, 0, 100_000_000, "Preço inválido.");
    item.qty = reqInt(args.qty, 1, 999, "Quantidade inválida.");
    item.payerId = args.payerId == null ? null : reqId(args.payerId);
    item.shareIds = optShareIds(args.shareIds);
    return { ok: true };
  },

  deleteItem(args) {
    const id = reqId(args.id);
    state.items = state.items.filter((i) => i.id !== id);
    return { ok: true };
  },

  addPayment(args) {
    const billId = reqId(args.billId);
    findBill(billId);
    const payment = {
      id: ++state.seq.payment,
      billId,
      fromId: reqId(args.fromId),
      toId: reqId(args.toId),
      amountCents: reqInt(args.amountCents, 1, 100_000_000, "Valor do acerto inválido."),
      createdAt: new Date().toISOString(),
    };
    state.payments.push(payment);
    return { id: payment.id };
  },

  deletePayment(args) {
    const id = reqId(args.id);
    state.payments = state.payments.filter((p) => p.id !== id);
    return { ok: true };
  },

  // Repete um rolê com as mesmas pessoas e itens, acertos e adiantados zerados.
  duplicateBill(args) {
    const bill = findBill(reqId(args.id));
    const copy = {
      id: ++state.seq.bill,
      title: bill.title,
      mode: bill.mode,
      tipPercent: bill.tipPercent,
      createdAt: new Date().toISOString(),
    };
    state.bills.push(copy);
    const personMap = new Map();
    for (const person of state.people.filter((p) => p.billId === bill.id)) {
      const row = {
        id: ++state.seq.person,
        billId: copy.id,
        name: person.name,
        weight: person.weight,
        paidCents: 0,
      };
      state.people.push(row);
      personMap.set(person.id, row.id);
    }
    for (const item of state.items.filter((i) => i.billId === bill.id)) {
      state.items.push({
        id: ++state.seq.item,
        billId: copy.id,
        name: item.name,
        priceCents: item.priceCents,
        qty: item.qty,
        payerId: null,
        shareIds: item.shareIds.map((id) => personMap.get(id)).filter((id) => id != null),
      });
    }
    return { id: copy.id };
  },

  // Importa rolês de uma cópia exportada, sempre como rolês novos (nada é apagado).
  importBills(args) {
    if (!Array.isArray(args.bills) || args.bills.length < 1 || args.bills.length > 200) {
      fail("Cópia inválida.");
    }
    let count = 0;
    for (const bill of args.bills) {
      if (!bill || typeof bill !== "object") fail("Cópia inválida.");
      if (!MODES.includes(bill.mode)) fail("Modo de divisão inválido.");
      const copy = {
        id: ++state.seq.bill,
        title: reqText(bill.title, 80, "Dá um nome pro rolê."),
        mode: bill.mode,
        tipPercent: reqNum(bill.tipPercent, 0, 100, "Taxa de serviço inválida."),
        createdAt: new Date().toISOString(),
      };
      state.bills.push(copy);
      const people = Array.isArray(bill.people) ? bill.people : [];
      const items = Array.isArray(bill.items) ? bill.items : [];
      const payments = Array.isArray(bill.payments) ? bill.payments : [];
      if (people.length > 200 || items.length > 1000 || payments.length > 1000) {
        fail("Cópia grande demais.");
      }
      const personMap = new Map();
      for (const person of people) {
        const row = {
          id: ++state.seq.person,
          billId: copy.id,
          name: reqText(person?.name, 60, "Coloca o nome da pessoa."),
          weight: reqNum(person?.weight, 0, 100, "Peso inválido."),
          paidCents: reqInt(person?.paidCents, 0, 100_000_000, "Valor adiantado inválido."),
        };
        state.people.push(row);
        if (Number.isInteger(person?.key)) personMap.set(person.key, row.id);
      }
      for (const item of items) {
        state.items.push({
          id: ++state.seq.item,
          billId: copy.id,
          name: reqText(item?.name, 80, "Coloca o nome do item."),
          priceCents: reqInt(item?.priceCents, 0, 100_000_000, "Preço inválido."),
          qty: reqInt(item?.qty, 1, 999, "Quantidade inválida."),
          payerId: item?.payerKey != null ? (personMap.get(item.payerKey) ?? null) : null,
          shareIds: [...new Set(Array.isArray(item?.shareKeys) ? item.shareKeys : [])]
            .map((key) => personMap.get(key))
            .filter((id) => id != null),
        });
      }
      for (const payment of payments) {
        const fromId = personMap.get(payment?.fromKey);
        const toId = personMap.get(payment?.toKey);
        if (fromId == null || toId == null || fromId === toId) continue;
        state.payments.push({
          id: ++state.seq.payment,
          billId: copy.id,
          fromId,
          toId,
          amountCents: reqInt(payment?.amountCents, 1, 100_000_000, "Valor do acerto inválido."),
          createdAt: new Date().toISOString(),
        });
      }
      count += 1;
    }
    return { count };
  },
};

// ---------- HTTP ----------
function sendJson(res, status, body) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(body));
}

async function sendFile(res, filePath) {
  // Logo guardada como texto base64 (public/logo.webp.b64): o push pro
  // GitHub é UTF-8, binário não sobe. Servida como image/webp.
  const data = filePath.endsWith(".webp")
    ? Buffer.from((await readFile(`${filePath}.b64`, "utf8")).replace(/\s+/g, ""), "base64")
    : await readFile(filePath);
  const ext = extname(filePath).toLowerCase();
  const isAsset = filePath.includes(`${join("public", "assets")}`);
  res.writeHead(200, {
    "content-type": MIME[ext] || "application/octet-stream",
    "cache-control": isAsset
      ? "public, max-age=31536000, immutable"
      : "no-cache",
    "x-content-type-options": "nosniff",
  });
  res.end(data);
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", "http://localhost");
    const pathname = decodeURIComponent(url.pathname);

    if (pathname === "/health") {
      return sendJson(res, 200, { ok: true, app: "divisor-de-contas", storage: "json-file" });
    }

    if (pathname === "/actions" && req.method === "POST") {
      let raw = "";
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 1_000_000) return sendJson(res, 413, { error: "pedido grande demais" });
      }
      let body = {};
      try { body = JSON.parse(raw || "{}"); } catch { /* cai no unknown action */ }
      const handler = actions[body?.action];
      if (!handler) {
        return sendJson(res, 404, { error: `unknown action: ${String(body?.action)}` });
      }
      try {
        const data = handler(body.args && typeof body.args === "object" ? body.args : {});
        if (body.action !== "getState") await saveState();
        return sendJson(res, 200, { data });
      } catch (err) {
        return sendJson(res, 400, { error: err instanceof Error ? err.message : "erro" });
      }
    }

    const routes = {
      "/": "index.html",
      "/termos": "termos.html",
      "/privacidade": "privacidade.html",
    };
    const rel = routes[pathname] || pathname.replace(/^\/+/, "");
    const safeRel = normalize(rel);
    if (safeRel.startsWith("..") || safeRel.includes("\0") || safeRel.endsWith(".b64")) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      return res.end("not found");
    }
    const filePath = join(PUBLIC_DIR, safeRel);
    const info = await stat(filePath).catch(() => null);
    if (info?.isFile()) return await sendFile(res, filePath);
    if (safeRel.endsWith(".webp")) {
      const b64Info = await stat(`${filePath}.b64`).catch(() => null);
      if (b64Info?.isFile()) return await sendFile(res, filePath);
    }

    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("not found");
  } catch (err) {
    console.error("[divisor-de-contas]", err);
    if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
    res.end("internal error");
  }
});

await loadState();
server.listen(PORT, "0.0.0.0", () => {
  console.log(`Divisor de Contas standalone on http://localhost:${PORT} (health: /health)`);
});
