(() => {
"use strict";
const CFG = window.CA_CONFIG || {};
const CORE = window.CA_CORE;
const { parseInputAmount, SHEET } = CORE;
const CATEGORIE = ["Bisogno", "Desiderio"];
// Nel codice non c'è niente di personale: il foglio lo crea l'app al primo avvio (o lo ritrova su Drive dopo il login) e il suo ID resta solo sul dispositivo.
const sheetId = () => store.get("ca-sheet");
const nome = () => store.get("ca-nome") || "";
const SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";
const DRIVE = "https://www.googleapis.com/drive/v3/files";
const API = () => SHEETS + "/" + sheetId();
// Solo i file creati dall'app: niente accesso al resto di Drive.
const SCOPE = "https://www.googleapis.com/auth/drive.file";
const MESI = ["gennaio","febbraio","marzo","aprile","maggio","giugno","luglio","agosto","settembre","ottobre","novembre","dicembre"];
const MESI_B = ["gen","feb","mar","apr","mag","giu","lug","ago","set","ott","nov","dic"];

/* ---------- utilità ---------- */
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Separatore delle migliaia sempre presente (l'italiano di serie non lo mette sotto 10.000).
const group = s => s.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const fmt2 = n => { const [i, d] = Math.abs(n).toFixed(2).split("."); return group(i) + "," + d; };
const eur = n => (n < 0 ? "−" : "") + "€ " + fmt2(n);
const eur0 = n => (n < 0 ? "−" : "") + "€ " + group(String(Math.abs(Math.round(n))));
const eurK = n => n >= 1000 ? "€ " + Math.round(n / 1000).toLocaleString("it-IT") + "k" : eur0(n);
const COLORI = [["verde", "Verde", "#1E5C48"], ["rosa", "Rosa", "#C72A66"], ["blu", "Blu", "#2459A8"], ["viola", "Viola", "#6B3FB0"], ["arancio", "Arancio", "#B3470F"]];
const coloreOk = c => COLORI.some(x => x[0] === c) ? c : "verde";
const setAccent = c => document.documentElement.setAttribute("data-accent", coloreOk(c));
const isHidden = () => !store.get("ca-show");
const M = n => isHidden() ? "€ ••••" : eur(n);
const M0 = n => isHidden() ? "€ ••••" : eur0(n);
const MK = n => isHidden() ? "€ ••••" : eurK(n);
const axisK = v => v >= 1000 ? (v / 1000).toLocaleString("it-IT", { maximumFractionDigits: 1 }) + "k" : String(Math.round(v));
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};
const num = v => {
  if (typeof v === "number") return v;
  let s = String(v ?? "").replace(/[^\d,.\-]/g, "");
  if (!s) return 0;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = parseFloat(s); return isNaN(n) ? 0 : n;
};
// Le quote non sono mai a migliaia: il punto è sempre un decimale ("1.164" = 1,164). Fino a 6 decimali; NaN se non è un numero.
const parseQuote = s => {
  let t = String(s || "").trim().replace(/\s/g, "");
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  return /^\d+(\.\d+)?$/.test(t) ? Math.round(parseFloat(t) * 1e6) / 1e6 : NaN;
};
const toDate = v => {
  if (typeof v === "number") { const d = new Date(1899, 11, 30); d.setDate(d.getDate() + Math.floor(v)); return d; }
  const m = String(v || "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null;
};
const sheetDate = d => String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0") + "/" + d.getFullYear();
const isoDate = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const fromIso = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const monthStart = d => new Date(d.getFullYear(), d.getMonth(), 1);
const addMonths = (d, n) => new Date(d.getFullYear(), d.getMonth() + n, 1);
const sameMonth = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
const dayLabel = d => { const s = d.toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" }); return s.charAt(0).toUpperCase() + s.slice(1); };
const shortDay = d => d.getDate() + " " + MESI_B[d.getMonth()];

/* ---------- stato ---------- */
const S = {
  tab: "home", loading: false, loadedAt: null, error: null,
  mov: [], conti: [], totale: 0, pac: [],
  set: CORE.parseSettings([]),
  movMonth: monthStart(new Date()), movFilter: "tutti", movQuery: "",
  chartMonth: monthStart(new Date()),
  pacForm: false, valForm: false,
  finding: false, firstRun: false, creating: false,
};

/* ---------- accesso Google ---------- */
class AuthError extends Error {}
const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, "");
function token() {
  const t = store.get("ca-token");
  return t && t.exp > Date.now() + 30000 ? t.value : null;
}
function login(silent) {
  if (!CFG.clientId || CFG.clientId.startsWith("DA_INSERIRE")) { S.error = { code: "config" }; render(); return; }
  if (!navigator.onLine) { S.error = { code: "offline" }; render(); return; }
  const state = Math.random().toString(36).slice(2) + Date.now().toString(36);
  store.set("ca-oauth-state", { state, silent: !!silent, at: Date.now() });
  const p = new URLSearchParams({
    client_id: CFG.clientId, redirect_uri: redirectUri(), response_type: "token",
    scope: SCOPE, include_granted_scopes: "true", state,
  });
  if (silent) p.set("prompt", "none");
  location.replace("https://accounts.google.com/o/oauth2/v2/auth?" + p.toString());
}
function handleRedirect() {
  if (!location.hash || location.hash.length < 2) return null;
  const h = new URLSearchParams(location.hash.slice(1));
  if (!h.has("access_token") && !h.has("error")) return null;
  history.replaceState(null, "", location.pathname + location.search);
  const saved = store.get("ca-oauth-state");
  store.del("ca-oauth-state");
  if (!saved || saved.state !== h.get("state")) return { error: "state" };
  if (h.get("error")) return { error: h.get("error"), silent: saved.silent };
  const scopes = (h.get("scope") || "").split(" ");
  if (!scopes.includes(SCOPE)) return { error: "scope" };
  store.set("ca-token", { value: h.get("access_token"), exp: Date.now() + (parseInt(h.get("expires_in"), 10) || 3600) * 1000 });
  return { ok: true };
}
function logout() {
  // La coda di un account non deve finire nel foglio di un altro: prima si chiede.
  const q = Q.all();
  if (q.length && !confirm("Ci sono " + q.length + " movimenti non ancora salvati: se esci li perdi. Esci lo stesso?")) return;
  const t = store.get("ca-token");
  store.del("ca-queue"); store.del("ca-sheet"); store.del("ca-nome"); store.del("ca-tagged");
  store.del("ca-token"); store.del("ca-cache"); store.del("ca-known");
  S.firstRun = false; S.finding = false; S.creating = false; S.error = null; S.setup = newSetup();
  if (t) fetch("https://oauth2.googleapis.com/revoke?token=" + encodeURIComponent(t.value), { method: "POST" }).catch(() => {});
  store.del("ca-colore"); setAccent("verde"); S.set = CORE.parseSettings([]); S.cfg = null; S.tab = "home";
  S.mov = []; S.conti = []; S.totale = 0; S.pac = []; S.loadedAt = null;
  render();
}

/* ---------- Sheets e Drive ---------- */
// Richiesta autenticata a un indirizzo completo; api() è la scorciatoia per il foglio collegato.
async function req(url, opts = {}) {
  const t = token();
  if (!t) throw new AuthError("no token");
  let res;
  try {
    res = await fetch(url, { ...opts, headers: { "Authorization": "Bearer " + t, "Content-Type": "application/json", ...(opts.headers || {}) } });
  } catch (e) { const err = new Error("rete"); err.code = "offline"; throw err; }
  if (res.status === 401) { store.del("ca-token"); throw new AuthError("expired"); }
  if (!res.ok) {
    let msg = res.statusText;
    try { msg = (await res.json()).error.message; } catch {}
    const err = new Error(msg); err.code = res.status === 403 ? "forbidden" : res.status === 404 ? "notfound" : "http"; throw err;
  }
  return res.json();
}
const api = (path, opts) => req(API() + path, opts);

// Il foglio dell'app si riconosce dalla proprietà nascosta contabile=1; se sono più d'uno vince il modificato più di recente.
async function findSheet() {
  const p = new URLSearchParams({ q: "appProperties has { key='contabile' and value='1' } and trashed=false", orderBy: "modifiedTime desc", fields: "files(id)" });
  const r = await req(DRIVE + "?" + p.toString());
  return (r.files && r.files[0] && r.files[0].id) || null;
}
async function tagSheet(id) {
  await req(DRIVE + "/" + encodeURIComponent(id), { method: "PATCH", body: JSON.stringify({ appProperties: { contabile: "1" } }) });
  if (sheetId() === id) store.set("ca-tagged", id);
}
// Crea il foglio e lo collega subito: se il segno su Drive non arriva, si riprova al prossimo avvio (ca-tagged diverso).
async function createSheet(input) {
  const r = await req(SHEETS, { method: "POST", body: JSON.stringify(CORE.buildCreateBody(input)) });
  const id = r.spreadsheetId;
  store.set("ca-sheet", id);
  try { await req(SHEETS + "/" + id + ":batchUpdate", { method: "POST", body: JSON.stringify({ requests: CORE.buildFormatRequests() }) }); } catch {} // solo estetica
  try { await tagSheet(id); } catch {}
  return id;
}
// Dopo il login: foglio già noto → carico (e ripeto il segno su Drive se era mancato); altrimenti lo cerco; nessuno → primo avvio.
async function ensureSheet() {
  if (sheetId()) {
    const id = sheetId();
    if (token() && store.get("ca-tagged") !== id) tagSheet(id).catch(() => {});
    return loadAll();
  }
  if (S.finding) return;
  if (!navigator.onLine) { S.error = { code: "offline" }; render(); return; }
  if (!token()) { login(true); return; }
  S.finding = true; S.error = null; render();
  try {
    const id = await findSheet();
    if (id) { store.set("ca-sheet", id); store.set("ca-tagged", id); S.firstRun = false; }
    else { S.firstRun = true; S.setup.step = Math.max(S.setup.step, 2); }
  } catch (e) {
    if (e instanceof AuthError) { S.finding = false; login(true); return; }
    S.error = e;
  } finally { S.finding = false; render(); }
  if (sheetId()) loadAll();
}
// Un foglio che questo account non vede (altro account, foglio cestinato) si dimentica e si cerca di nuovo.
// Una volta sola per foglio: se anche quello ritrovato non si apre, resta l'errore con "Riprova".
const lostSheets = new Set();
function forgetSheet() {
  store.del("ca-sheet"); store.del("ca-cache"); store.del("ca-tagged"); // la coda ca-queue resta: partirà sul foglio giusto
  S.mov = []; S.conti = []; S.totale = 0; S.pac = []; S.set = CORE.parseSettings([]); S.loadedAt = null;
}
let reloadAfter = false;
async function loadAll() {
  if (!sheetId()) return;
  // Se un caricamento è già in corso, ne faccio ripartire uno appena finisce: i dati appena scritti non vanno persi.
  if (S.loading) { reloadAfter = true; return; }
  if (!navigator.onLine) { S.error = { code: "offline" }; render(); return; }
  if (!token()) { login(true); return; }
  S.loading = true; spin(true);
  try {
    await flush();
    if (!token()) return;
    const ranges = ["Movimenti!A2:G", "Impostazioni!A1:M60", "PAC!A2:F"].map(r => "ranges=" + encodeURIComponent(r)).join("&");
    const p = await api("/values:batchGet?" + ranges + "&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER");
    const [mov, imp, pac] = p.valueRanges.map(v => v.values || []);
    const raw = { mov, imp, pac };
    apply(raw);
    if (!nome() && S.set.kv.nome) store.set("ca-nome", S.set.kv.nome); // foglio ritrovato su un telefono nuovo
    S.error = null; S.loadedAt = Date.now();
    store.set("ca-cache", { raw, at: S.loadedAt });
  } catch (e) {
    if (e instanceof AuthError) { S.loading = false; spin(false); login(true); return; }
    const id = sheetId();
    if ((e.code === "forbidden" || e.code === "notfound") && id && !lostSheets.has(id)) {
      lostSheets.add(id); forgetSheet(); S.error = null; reloadAfter = false;
      S.loading = false; spin(false); ensureSheet(); return;
    }
    S.error = e;
  } finally {
    S.loading = false; spin(false); render();
    if (reloadAfter) { reloadAfter = false; loadAll(); }
  }
}
function apply({ mov, imp, pac }) {
  const imp0 = CORE.parseSettings(imp);
  S.mov = CORE.normalizeMov(mov.map((r, i) => ({ row: i + 2, d: toDate(r[0]), tipo: r[1] || "", tip: r[2] || "", imp: num(r[3]), cat: r[4] || "", conto: r[5] || "", desc: r[6] || "" }))
    .filter(m => m.d && m.imp), imp0);
  S.set = imp0;
  const col = coloreOk(S.set.kv.colore);
  setAccent(col); if (store.get("ca-colore") !== col) store.set("ca-colore", col);
  const b = CORE.computeBalances(S.mov, S.set);
  S.conti = b.conti; S.totale = b.totale;
  S.pac = pac.map(r => ({ d: toDate(r[0]), etf: r[1] || "", imp: num(r[2]), quote: r[3] === "" || r[3] === undefined ? null : num(r[3]) })).filter(p => p.d && p.imp);
}
// Il PAC è acceso solo se nelle impostazioni è così; l'ETF è scelto da una lista fissa (kv.etf è l'id).
const pacOn = () => S.set.kv.pac === true;
function pacEtf() {
  const k = S.set.kv, info = CORE.ETF_LIST.find(x => x.id === k.etf);
  const valore = k.quote != null && k.prezzo != null ? Math.round(k.quote * k.prezzo * 100) / 100 : null;
  return { nome: info ? info.nome : k.etf, isin: info ? info.isin : "", mensile: k.importo_pac, valore };
}
// OVERWRITE scrive nelle righe vuote già formattate: con INSERT_ROWS le righe nuove nascevano senza formato data/euro.
const append = (range, values) => api("/values/" + encodeURIComponent(range) + ":append?valueInputOption=USER_ENTERED&insertDataOption=OVERWRITE", { method: "POST", body: JSON.stringify({ values }) });

/* ---------- coda offline ----------
   Senza rete (o con l'accesso Google scaduto) un movimento finisce qui, salvato sul telefono,
   e parte appena possibile. Ogni elemento ha una o più scritture (ops); "done" ricorda quante
   sono già arrivate al foglio, così un versamento PAC non viene scritto due volte. */
const Q = {
  all() { return store.get("ca-queue") || []; },
  save(q) { store.set("ca-queue", q); },
  add(it) { const q = Q.all(); q.push(it); Q.save(q); },
  put(it) { Q.save(Q.all().map(x => x.id === it.id ? it : x)); },
  remove(id) { Q.save(Q.all().filter(x => x.id !== id)); },
};
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
let flushing = false;
async function flush() {
  const q = Q.all();
  if (flushing || !q.length || !navigator.onLine) return 0;
  if (!token()) { login(true); return 0; }
  flushing = true;
  let sent = 0;
  try {
    for (const it of q) {
      try {
        for (let k = it.done || 0; k < it.ops.length; k++) {
          await append(it.ops[k].range, it.ops[k].rows);
          it.done = k + 1; delete it.error; Q.put(it);
        }
        Q.remove(it.id); sent++;
      } catch (e) {
        if (e instanceof AuthError) { flushing = false; login(true); return sent; }
        // Foglio non raggiungibile: non è colpa del movimento, resta in coda e loadAll ritrova il foglio.
        if (e.code !== "offline" && e.code !== "forbidden" && e.code !== "notfound") { it.error = e.message; Q.put(it); }
        break;
      }
    }
  } finally { flushing = false; }
  if (sent) toast(sent === 1 ? "1 movimento in attesa inviato al foglio" : sent + " movimenti in attesa inviati al foglio");
  return sent;
}
// I movimenti in coda compaiono nelle liste, segnati "in attesa"; saldi e totali arrivano dal foglio dopo l'invio.
function pendingMov() {
  const out = [];
  Q.all().forEach((it, i) => it.ops.forEach((op, j) => {
    if (!op.range.startsWith("Movimenti") || j < (it.done || 0)) return;
    op.rows.forEach((r, k) => out.push({ pending: true, qid: it.id, row: 1e9 + i * 10 + k, d: toDate(r[0]), tipo: r[1], tip: r[2], imp: num(r[3]), cat: r[4], conto: r[5], desc: r[6] }));
  }));
  return out.filter(m => m.d);
}
function pendingBanner() {
  const q = Q.all(); if (!q.length) return "";
  const err = q.find(x => x.error);
  const n = q.length === 1 ? "1 movimento in attesa di invio" : q.length + " movimenti in attesa di invio";
  const msg = err ? "Il foglio ha rifiutato l'invio: " + esc(err.error) + ". Controlla il foglio e riprova."
    : navigator.onLine ? "Sono salvati sul telefono. Li invio adesso." : "Sono salvati sul telefono e partono appena torna la rete. Saldi e totali si aggiornano dopo l'invio.";
  return `<div class="card" style="gap:8px;border-color:var(--warn)"><b style="font-weight:600">${n}</b><span class="sub">${msg}</span>${navigator.onLine ? `<button class="btn ghost" id="flushBtn">Invia ora</button>` : ""}${err ? `<button class="btn ghost" id="discardBtn" data-id="${esc(err.id)}">Scarta il movimento rifiutato</button>` : ""}</div>`;
}

// Se sul conto del PAC c'è meno della rata mensile, il prossimo versamento non può partire: avviso di ricaricare.
function pacWarn() {
  if (!pacOn()) return "";
  const plan = S.set.kv.importo_pac, da = S.set.kv.conto_pac;
  const c = S.conti.find(x => x.nome === da);
  if (!plan || !c || c.saldo >= plan) return "";
  const np = nextPac(), hide = isHidden();
  const msg = hide ? `Il saldo non basta per il versamento del ${np.d.getDate()} ${MESI[np.d.getMonth()]}.`
    : `Ci sono ${eur(c.saldo)}, ma il versamento del ${np.d.getDate()} ${MESI[np.d.getMonth()]} ne preleva ${eur(plan)}. Aggiungi almeno ${eur(plan - c.saldo)}.`;
  return `<div class="card" role="alert" style="gap:6px;border-color:var(--warn)"><b style="font-weight:600">Ricarica ${esc(da)}</b><span class="sub">${msg}</span></div>`;
}

/* ---------- calcoli ---------- */
const isTr = m => m.tip === "Trasferimenti";
// Una spesa che copre più mesi (es. abbonamento trimestrale) ha nella descrizione "[3 mesi]".
// Solo i grafici la dividono tra i mesi; saldi e patrimonio restano con l'importo intero nel giorno pagato.
const SPREAD_RE = /\s*\[(\d{1,2}) mesi\]/i;
const spreadOf = m => { const r = SPREAD_RE.exec(m.desc || ""); const n = r ? +r[1] : 1; return n > 1 && n <= 24 ? n : 1; };
// Il marcatore vale solo se è tra 2 e 24; altrimenti resta nel testo e non lo tocco.
const cleanDesc = d => String(d || "").replace(SPREAD_RE, (t, n) => +n > 1 && +n <= 24 ? "" : t).trim();
function stats(month, spread) {
  const part = m => {
    const n = spread && m.tipo === "Spesa" ? spreadOf(m) : 1;
    const k = (month.getFullYear() - m.d.getFullYear()) * 12 + month.getMonth() - m.d.getMonth();
    return k >= 0 && k < n ? m.imp / n : 0;
  };
  const ms = S.mov.filter(m => !isTr(m)).map(m => ({ ...m, imp: part(m) })).filter(m => m.imp);
  const sp = ms.filter(m => m.tipo === "Spesa");
  const ent = ms.filter(m => m.tipo === "Entrata").reduce((a, m) => a + m.imp, 0);
  const usc = sp.reduce((a, m) => a + m.imp, 0);
  const bis = sp.filter(m => m.cat === "Bisogno").reduce((a, m) => a + m.imp, 0);
  const des = sp.filter(m => m.cat === "Desiderio").reduce((a, m) => a + m.imp, 0);
  const group = list => { const by = {}; list.forEach(m => by[m.tip] = (by[m.tip] || 0) + m.imp); return Object.entries(by).sort((a, b) => b[1] - a[1]); };
  return { ent, usc, net: ent - usc, bis, des, byTip: group(sp), byEnt: group(ms.filter(m => m.tipo === "Entrata")) };
}
// Un trasferimento è salvato come due righe (uscita dal conto A, entrata sul conto B): in lista le mostro come una.
function pairTransfers(list) {
  const used = new Set(), out = [];
  list.forEach((m, i) => {
    if (used.has(i)) return;
    if (isTr(m)) {
      // Più trasferimenti uguali nello stesso giorno: scelgo la riga attaccata (l'app le scrive in coppia) e, a parità, quella con "Verso/Da" coerente.
      let j = -1, best = -1;
      list.forEach((o, k) => {
        if (k === i || used.has(k) || !isTr(o) || o.tipo === m.tipo || o.imp !== m.imp || o.d.getTime() !== m.d.getTime()) return;
        const [u, e] = m.tipo === "Spesa" ? [m, o] : [o, m];
        const score = (Math.abs(o.row - m.row) === 1 ? 2 : 0) + (/^verso /i.test(u.desc) ? /^verso (.*)$/i.exec(u.desc)[1] === e.conto : /^da /i.test(e.desc) && e.desc.slice(3) === u.conto) * 1;
        if (score > best) { best = score; j = k; }
      });
      if (j >= 0) {
        used.add(i); used.add(j);
        const out1 = m.tipo === "Spesa" ? m : list[j], in1 = m.tipo === "Spesa" ? list[j] : m;
        out.push({ kind: "tr", d: m.d, imp: m.imp, da: out1.conto, a: in1.conto, desc: out1.desc && !/^verso /i.test(out1.desc) ? out1.desc : "", row: Math.max(m.row, list[j].row), pending: m.pending || list[j].pending, parts: [out1, in1] });
        return;
      }
    }
    used.add(i); out.push(m);
  });
  return out;
}
const byDateDesc = arr => arr.slice().sort((a, b) => b.d - a.d || b.row - a.row);
// Abbino i trasferimenti su TUTTI i movimenti, prima di tagliare o filtrare la lista:
// così le due metà restano sempre insieme (in Home, nella ricerca, nei filtri) e si modificano o eliminano insieme.
const allItems = () => byDateDesc(pairTransfers(byDateDesc(S.mov.concat(pendingMov()))));
// Una riga "Trasferimenti" rimasta senza l'altra metà (es. dopo un'eliminazione fatta nel foglio).
const isOrphanTr = m => m.kind !== "tr" && isTr(m);

/* ---------- pezzi di interfaccia ---------- */
const ICON = {
  refresh: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>',
  prev: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M15 6l-6 6 6 6"/></svg>',
  next: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 6l6 6-6 6"/></svg>',
  search: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  eye: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-2.6 3.5M6.6 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="M3 3l18 18"/></svg>',
  swap: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h14l-3-3M20 16H6l3 3"/></svg>',
  google: '<svg aria-hidden="true" viewBox="0 0 48 48"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>',
};
const ICON_TIP = {
  spesa: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 9h14l-1.5 9a2 2 0 0 1-2 1.7h-7a2 2 0 0 1-2-1.7L5 9z M9 9l3-5 3 5"/></svg>',
  benzina: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 20V5a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v15 M3 20h12 M7.5 8h3 M13 9h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V8l-3-3"/></svg>',
  pasti: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3v6a2 2 0 0 0 4 0V3 M8 11v10 M17 21V3c-2 1-3.5 4-3.5 8H17"/></svg>',
  treno: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3h8a2 2 0 0 1 2 2v9a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V5a2 2 0 0 1 2-2z M6 10h12 M9 21l2-4 M15 21l-2-4"/></svg>',
  sport: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10v4 M6 7v10 M18 7v10 M21 10v4 M6 12h12"/></svg>',
  regali: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11h16v9H4z M3 7h18v4H3z M12 7v13 M12 7c-2-4-6-3-5 0 M12 7c2-4 6-3 5 0"/></svg>',
  vestiti: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3L3 7l3 3 2-1v11h8V9l2 1 3-3-5-4a4 4 0 0 1-8 0z"/></svg>',
  festa: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l11-2v13 M9 18a3 3 0 1 1-3-3 M20 16a3 3 0 1 1-3-3"/></svg>',
  abbonamenti: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z M3 10h18 M8 3v4 M16 3v4"/></svg>',
  viaggi: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 3L10 14 M21 3l-7 18-4-7-7-4z"/></svg>',
  entrata: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v12 M7 11l5 5 5-5 M5 20h14"/></svg>',
  altro: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12l8-8h8v8l-8 8z"/></svg>',
};
const tipIcon = m => ICON_TIP[(m.tip || "").toLowerCase()] || (m.tipo === "Entrata" ? ICON_TIP.entrata : ICON_TIP.altro);
const catDot = m => m.tipo === "Spesa" && !isTr(m) && m.cat ? `<span class="dot ${m.cat === "Desiderio" ? "des" : ""}" role="img" style="background:var(${m.cat === "Desiderio" ? "--s2" : "--s1"})" aria-label="${esc(m.cat)}"></span>` : "";
const pendTag = m => m.pending ? `<span class="pend">in attesa</span>` : "";
// Ogni riga mostrata è un pulsante: toccandola si apre il dettaglio. VIEW ricorda quale movimento c'è dietro.
const VIEW = new Map();
function rowHtml(m, withDate) {
  const v = (m.kind === "tr" ? "t" : "r") + m.row;
  VIEW.set(v, m);
  if (m.kind === "tr") {
    return `<button class="mv" data-view="${v}"><span class="badge" aria-hidden="true">${ICON.swap}</span>
      <span class="t"><b><span class="tt">${esc(m.da)} → ${esc(m.a)}</span>${pendTag(m)}</b><span>${["Trasferimento", m.desc && m.desc !== "Trasferimento" ? esc(m.desc) : "", withDate ? shortDay(m.d) : ""].filter(Boolean).join(" · ")}</span></span>
      <span class="a tr">${M(m.imp)}</span></button>`;
  }
  const inc = m.tipo === "Entrata";
  const n = spreadOf(m);
  // Quello che ricordi è la descrizione: guida la riga. Tipologia e conto vanno sotto.
  const desc = cleanDesc(m.desc);
  const title = desc || m.tip || "Movimento";
  const sub = [isOrphanTr(m) ? "Trasferimento incompleto" : desc ? m.tip : "", n > 1 ? "su " + n + " mesi" : "", m.conto, withDate ? shortDay(m.d) : ""].filter(Boolean).join(" · ");
  return `<button class="mv" data-view="${v}"><span class="badge ${inc ? "in" : ""}" aria-hidden="true">${tipIcon(m)}</span>
    <span class="t"><b><span class="tt">${esc(title)}</span>${pendTag(m)}</b><span>${catDot(m)}${esc(sub)}</span></span>
    <span class="a ${isTr(m) ? "" : inc ? "pos" : "out"}">${inc ? "+" : "−"}${M(m.imp)}</span></button>`;
}
function grouped(items) {
  if (!items.length) return `<div class="empty">Nessun movimento.</div>`;
  let out = "", last = "", open = false;
  items.forEach(m => {
    const k = m.d.toDateString();
    if (k !== last) { if (open) out += "</div>"; out += `<div class="day">${dayLabel(m.d)}</div><div class="list">`; open = true; last = k; }
    out += rowHtml(m, false);
  });
  return out + (open ? "</div>" : "");
}
function banner() {
  const e = S.error; if (!e) return "";
  let msg, action = "";
  if (e.code === "reauth") {
    return `<div class="banner" role="alert"><span>L'accesso a Google è scaduto. Accedi di nuovo per vedere i dati aggiornati.</span><button class="gbtn" id="loginBtn">${ICON.google}Accedi con Google</button></div>`;
  }
  if (e.code === "config") msg = "Manca il Client ID di Google in config.js. Segui la guida per crearlo e incollalo nel file.";
  else if (e.code === "offline") msg = S.mov.length ? "Sei offline: vedi gli ultimi dati scaricati." : "Sei offline e non ho ancora dati salvati sul telefono.";
  else if (e.code === "forbidden" || e.code === "notfound") msg = "Non riesco ad aprire il tuo foglio con questo account Google. Riprova; se continua, esci e accedi con l'account con cui l'hai creato.";
  else if (e.code === "access_denied") msg = "Non hai dato il permesso di usare il foglio. Senza, l'app non può leggere i dati.";
  else msg = "Il foglio non ha risposto: " + esc(e.message || "errore sconosciuto") + ".";
  if (e.code !== "config") action = `<button class="btn ghost" id="retry">Riprova</button>`;
  return `<div class="banner" role="alert"><span>${msg}</span>${action}</div>`;
}

/* ---------- schermate ---------- */
function vWelcome() {
  const logged = !!token();
  const st = S.setup;
  const inSetup = logged && !S.finding && (S.firstRun || S.creating);
  if (inSetup && st.step >= 2) return `<section class="wizard">${vSetup()}</section>`;
  let body;
  if (!logged) body = `<button class="gbtn" id="loginBtn">${ICON.google}Entra con Google</button>
    <span class="sub">Google ti avviserà che l'app non è verificata: tocca "Avanzate" e poi "Vai a Conti in tasca".</span>
    <span class="sub">L'app vede solo il foglio che crea lei nel tuo Google Drive. I dati restano nel tuo account.</span>`;
  else if (S.finding) body = `<span class="sub" role="status">Cerco il tuo foglio…</span>`;
  else if (inSetup) body = `<button class="btn" data-setup="next">Continua</button>`;
  else body = S.error ? "" : `<button class="btn" id="findBtn">Cerca il mio foglio</button>`;
  return `<section class="welcome">
    <img class="logo" src="icons/icon-192.png" alt="">
    <div class="stack" style="gap:8px"><h1 class="h1" style="font-size:32px">Conti in tasca</h1>
      <span class="sub" style="font-size:15px">Spese, entrate e conti, salvati in un foglio Google tutto tuo.</span></div>
    ${S.error && S.error.code !== "reauth" ? banner() : ""}
    ${body}
  </section>`;
}

/* ---------- primo avvio: 5 passi (S.setup vive in memoria, non nel foglio) ---------- */
const SETUP_CONTI = ["Contanti", "Banca", "PayPal", "Revolut", "Postepay"];
const SETUP_SPESE = ["Spesa", "Benzina", "Pasti", "Treno", "Sport", "Regali", "Vestiti", "Svago", "Abbonamenti", "Viaggi", "Casa", "Salute"];
const SETUP_ENTRATE = ["Stipendio", "Regali", "Rimborsi", "Altro"];
const newSetup = () => ({
  step: 1, nome: nome(), err: "", failed: false, adding: null, addText: "", addErr: "",
  conti: SETUP_CONTI.map(n => ({ nome: n, on: false, iniz: "" })),
  spesa: SETUP_SPESE.map(n => ({ nome: n, on: false })),
  entrata: SETUP_ENTRATE.map(n => ({ nome: n, on: false })),
});
S.setup = newSetup();
const setupChips = key => `<div class="chips">${S.setup[key].map((c, i) => `<button type="button" class="chip" data-sk="${key}" data-si="${i}" aria-pressed="${c.on}">${esc(c.nome)}</button>`).join("")}${S.setup.adding === key ? "" : `<button type="button" class="chip more" data-sadd="${key}">+ Aggiungi</button>`}</div>`;
const setupAddRow = key => S.setup.adding !== key ? "" : `<div class="addrow"><div class="field"><label for="addIn" class="sr">Nome</label>
    <input class="inp" id="addIn" maxlength="40" autocomplete="off" placeholder="Nome" value="${esc(S.setup.addText)}"></div>
    <button type="button" class="btn ghost" data-sdo="add">Aggiungi</button></div>
    <span class="err" role="alert">${esc(S.setup.addErr)}</span>`;
function vSetup() {
  const st = S.setup, back = `<button type="button" class="btn ghost" data-setup="back">Indietro</button>`;
  const head = (n, t) => `<div class="stack" style="gap:6px"><span class="eyebrow">Passo ${n} di 4</span><h1 class="h1">${t}</h1></div>`;
  const err = `<span class="err" role="alert">${esc(st.err)}</span>`;
  if (st.step === 5) {
    if (S.creating) return `<div class="stack" style="gap:10px;padding-top:30vh;text-align:center"><span class="h1" style="font-size:22px" role="status">Sto preparando il tuo foglio…</span></div>`;
    return `<div class="stack" style="gap:14px;padding-top:20vh"><span class="err" role="alert">Non sono riuscito a creare il foglio. Riprova.</span>
      <button class="btn" data-setup="retry">Riprova</button>${back}</div>`;
  }
  if (st.step === 2) return `<form class="stack" style="gap:16px" data-setupform novalidate>${head(1, "Come ti chiami?")}
    <div class="field"><label for="nomeIn">Il tuo nome</label>
      <input class="inp" id="nomeIn" maxlength="30" autocomplete="given-name" value="${esc(st.nome)}"></div>${err}
    <button class="btn" type="submit">Avanti</button>${back}</form>`;
  if (st.step === 3) {
    const on = st.conti.filter(c => c.on);
    return `<form class="stack" style="gap:16px" data-setupform novalidate>${head(2, "I tuoi conti")}
      <span class="sub">Tocca i conti che usi.</span>${setupChips("conti")}${setupAddRow("conti")}
      ${on.map(c => `<div class="field"><label for="in-${st.conti.indexOf(c)}">${esc(c.nome)}: quanto c'è oggi?</label>
        <input class="inp" id="in-${st.conti.indexOf(c)}" data-siniz="${st.conti.indexOf(c)}" autocomplete="off" autocapitalize="off" placeholder="0,00" value="${esc(c.iniz)}"></div>`).join("")}
      ${on.length ? `<span class="sub">Lasciare vuoto vale 0. Se sei in rosso scrivi un numero negativo, per esempio -50.</span>` : ""}${err}
      <button class="btn" type="submit">Avanti</button>${back}</form>`;
  }
  return `<form class="stack" style="gap:16px" data-setupform novalidate>${head(3, "Cosa vuoi registrare?")}
    <div class="field"><span class="lab">Spese</span>${setupChips("spesa")}${setupAddRow("spesa")}</div>
    <div class="field"><span class="lab">Entrate</span>${setupChips("entrata")}${setupAddRow("entrata")}</div>${err}
    <button class="btn" type="submit">Crea il mio foglio</button>${back}</form>`;
}
function setupSubmit() {
  const st = S.setup; st.err = "";
  if (st.step === 2) {
    const e = CORE.validateName(st.nome, []);
    if (e) { st.err = e; return render(); }
    st.nome = st.nome.trim(); store.set("ca-nome", st.nome); st.step = 3;
  } else if (st.step === 3) {
    const on = st.conti.filter(c => c.on);
    if (!on.length) { st.err = "Scegli almeno un conto."; return render(); }
    const bad = on.find(c => c.iniz.trim() && isNaN(CORE.parseSignedAmount(c.iniz)));
    if (bad) { st.err = "Controlla la cifra di " + bad.nome + ": scrivi solo numeri."; return render(); }
    st.step = 4;
  } else if (st.step === 4) {
    if (!st.spesa.some(c => c.on)) { st.err = "Scegli almeno una spesa."; return render(); }
    if (!st.entrata.some(c => c.on)) { st.err = "Scegli almeno una entrata."; return render(); }
    return setupCreate();
  }
  st.adding = null; st.addText = ""; st.addErr = "";
  render(); window.scrollTo(0, 0);
}
async function setupCreate() {
  const st = S.setup;
  st.step = 5; st.failed = false; S.creating = true; S.error = null; render();
  const input = {
    nome: st.nome,
    conti: st.conti.filter(c => c.on).map(c => ({ nome: c.nome, iniziale: c.iniz.trim() ? CORE.parseSignedAmount(c.iniz) : 0 })),
    spesa: st.spesa.filter(c => c.on).map(c => c.nome),
    entrata: st.entrata.filter(c => c.on).map(c => c.nome),
    colore: "verde",
  };
  try {
    // Un ultimo controllo: se intanto un foglio c'è già (creato da un altro dispositivo) uso quello, senza farne un secondo.
    const found = await findSheet();
    if (found) { store.set("ca-sheet", found); store.set("ca-tagged", found); }
    else await createSheet(input);
    S.firstRun = false; S.creating = false; S.setup = newSetup();
  } catch (e) {
    S.creating = false;
    if (e instanceof AuthError) { render(); login(true); return; }
    st.failed = true;
  }
  render();
  if (sheetId()) loadAll();
}
function setupBind() {
  const st = S.setup;
  $$("[data-setup]").forEach(b => b.addEventListener("click", () => {
    const a = b.dataset.setup;
    if (a === "next") { st.step = Math.max(st.step, 2); render(); }
    else if (a === "retry") setupCreate();
    else if (a === "back") { st.err = ""; st.adding = null; st.step = st.step === 5 ? 4 : Math.max(1, st.step - 1); render(); window.scrollTo(0, 0); }
  }));
  const form = $("[data-setupform]"); if (form) form.addEventListener("submit", ev => { ev.preventDefault(); setupSubmit(); });
  const nin = $("#nomeIn"); if (nin) nin.addEventListener("input", () => { st.nome = nin.value; });
  $$("[data-siniz]").forEach(i => i.addEventListener("input", () => { st.conti[+i.dataset.siniz].iniz = i.value; }));
  $$("[data-sk]").forEach(b => b.addEventListener("click", () => { const c = st[b.dataset.sk][+b.dataset.si]; c.on = !c.on; st.err = ""; render(); }));
  $$("[data-sadd]").forEach(b => b.addEventListener("click", () => { st.adding = b.dataset.sadd; st.addText = ""; st.addErr = ""; render(); const i = $("#addIn"); if (i) i.focus(); }));
  const ain = $("#addIn");
  if (ain) {
    ain.addEventListener("input", () => { st.addText = ain.value; });
    // Invio aggiunge il nome, senza inviare il passo intero.
    ain.addEventListener("keydown", ev => { if (ev.key === "Enter") { ev.preventDefault(); ev.stopPropagation(); setupAdd(); } });
  }
  const add = $('[data-sdo="add"]'); if (add) add.addEventListener("click", setupAdd);
}
function setupAdd() {
  const st = S.setup, key = st.adding; if (!key) return;
  const e = CORE.validateName(st.addText, st[key].map(c => c.nome));
  if (e) { st.addErr = e; render(); const i = $("#addIn"); if (i) { i.focus(); const l = i.value.length; try { i.setSelectionRange(l, l); } catch {} } return; }
  st[key].push(key === "conti" ? { nome: st.addText.trim(), on: true, iniz: "" } : { nome: st.addText.trim(), on: true });
  st.adding = null; st.addText = ""; st.addErr = ""; st.err = ""; render();
}
// Andamento del patrimonio: si parte dal saldo di oggi e si tolgono, giorno per giorno all'indietro, i movimenti dei conti liquidi.
// I trasferimenti verso l'ETF abbassano la liquidità, come nel totale. Con le cifre nascoste resta solo la forma della linea.
let TREND = null;
const PERIODI = [["1m", "1 mese", 30], ["6m", "6 mesi", 182], ["1a", "1 anno", 365]];
function trendHtml(names, tot) {
  const per = PERIODI.find(p => p[0] === store.get("ca-per")) || PERIODI[1];
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const delta = new Map();
  let first = 0;
  S.mov.forEach(m => {
    if (!names.has(m.conto)) return;
    const k = Math.round((new Date(m.d.getFullYear(), m.d.getMonth(), m.d.getDate()) - today) / 864e5);
    if (k > 0) return;
    delta.set(k, (delta.get(k) || 0) + (m.tipo === "Entrata" ? m.imp : -m.imp));
    if (k < first) first = k;
  });
  const start = Math.max(-per[2], first - 1);
  if (start > -2) return "";
  const vals = [tot];
  for (let k = 0; k > start; k--) vals.push(vals[vals.length - 1] - (delta.get(k) || 0));
  vals.reverse();
  const step = Math.max(1, Math.ceil(vals.length / 120));
  const pts = vals.map((v, i) => ({ v, i })).filter(p => p.i % step === 0 || p.i === vals.length - 1);
  const lo = Math.min(...pts.map(p => p.v)), hi = Math.max(...pts.map(p => p.v)), W = 300, H = isHidden() ? 44 : 84, pad = 8;
  const xy = pts.map((p, i) => [i / (pts.length - 1) * W, hi === lo ? H / 2 : pad + (hi - p.v) / (hi - lo) * (H - 2 * pad)]);
  const line = xy.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
  const from = new Date(today.getFullYear(), today.getMonth(), today.getDate() + start);
  const hide = isHidden(), d = tot - vals[0];
  const cap = shortDay(from) + " – oggi" + (hide ? "" : " · " + (d >= 0 ? "+" : "") + eur(d));
  const [lx, ly] = xy[xy.length - 1];
  TREND = { pts, xy, from, W, H };
  return `<div class="trend">
    <div class="cap" id="cap"><span class="sub">${cap}</span></div>
    <div class="scrub" id="plot">
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Andamento del patrimonio, ${per[1]}${hide ? ". Cifre nascoste" : ""}. Scorri il dito per leggere un giorno"><path d="${line} L${W} ${H} L0 ${H}Z" fill="rgba(255,255,255,.14)"/><path d="${line}" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="3.5" fill="#fff"/><line id="trLine" y1="0" y2="${H}" stroke="#fff" stroke-opacity=".55" stroke-width="1" visibility="hidden"/><circle id="trDot" r="5.5" fill="#fff" stroke="var(--hero)" stroke-width="2.5" visibility="hidden"/></svg></div>
    <div class="per" role="group" aria-label="Periodo">${PERIODI.map(p => `<button type="button" data-per="${p[0]}" aria-pressed="${p === per}">${p[1]}</button>`).join("")}</div>
  </div>`;
}
// Toccando o scorrendo il dito sul grafico, sopra il grafico (non sotto il dito) compaiono il giorno, il patrimonio
// di quel punto e la differenza da oggi. Il grafico blocca lo scorrimento della pagina (touch-action: none), così
// un dito che scivola in verticale non interrompe la lettura.
function bindScrub() {
  const plot = $("#plot"); if (!plot || !TREND) return;
  const cap = $("#cap"), base = cap.innerHTML, line = $("#trLine"), dot = $("#trDot"), svg = plot.querySelector("svg");
  const now = TREND.pts[TREND.pts.length - 1].v;
  const show = e => {
    const r = svg.getBoundingClientRect(), { pts, xy, from } = TREND;
    const f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const j = Math.round(f * (pts.length - 1)), [x, y] = xy[j];
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + pts[j].i);
    line.setAttribute("x1", x); line.setAttribute("x2", x); dot.setAttribute("cx", x); dot.setAttribute("cy", y);
    line.setAttribute("visibility", "visible"); dot.setAttribute("visibility", "visible");
    const diff = pts[j].v - now;
    const df = isHidden() ? "" : diff === 0 ? "oggi" : eur(Math.abs(diff)) + (diff > 0 ? " sopra oggi" : " sotto oggi");
    cap.innerHTML = "<div class=\"rd\"><span>" + d.toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) + "</span><b>" + M(pts[j].v) + "</b></div>" + (df ? "<span class=\"df\">" + df + "</span>" : "");
    cap.classList.add("on");
  };
  const end = () => { cap.innerHTML = base; cap.classList.remove("on"); line.setAttribute("visibility", "hidden"); dot.setAttribute("visibility", "hidden"); };
  plot.addEventListener("pointerdown", e => { plot.setPointerCapture?.(e.pointerId); show(e); });
  plot.addEventListener("pointermove", e => { if (e.pointerType !== "mouse" || e.buttons || cap.classList.contains("on")) show(e); });
  ["pointerup", "pointercancel"].forEach(t => plot.addEventListener(t, end));
  plot.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") end(); });
  plot.addEventListener("contextmenu", e => e.preventDefault());
}
function vHome() {
  const now = new Date();
  // Il conto investimenti (ETF) non entra nel patrimonio e non compare in Home: si vede nella schermata PAC.
  const inv = S.set.kv.conto_inv;
  const liquid = S.conti.filter(c => c.nome !== inv);
  const counted = liquid.filter(c => c.totale);
  const tot = S.totale;
  const st = stats(now);
  const spT = st.bis + st.des, pb = spT ? st.bis / spT * 100 : 0;
  const recent = allItems().slice(0, 4);
  const time = S.loadedAt ? new Date(S.loadedAt).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" }) : "";
  // Occhio: nasconde le cifre del patrimonio quando mostri l'app a qualcuno. La scelta resta salvata sul telefono.
  const hide = isHidden();
  const money = M;
  return `
  <div class="top">
    <div class="stack"><span class="eyebrow">${MESI[now.getMonth()]} ${now.getFullYear()}</span><h1 class="h1">${nome() ? "Ciao " + esc(nome()) : "Ciao"}</h1></div>
    <button class="round-btn ${S.loading ? "spin" : ""}" id="refresh" aria-label="Aggiorna dal foglio">${ICON.refresh}</button>
  </div>
  ${banner()}
  ${pendingBanner()}
  ${pacWarn()}
  <section class="hero" aria-label="Patrimonio">
    <div class="top" style="align-items:flex-start"><div class="stack"><span class="eyebrow">Patrimonio</span>
      <span class="big">${liquid.length ? money(tot) : "—"}</span>
      <span class="sub">su ${counted.length} ${counted.length === 1 ? "conto" : "conti"}${time ? " · aggiornato alle " + time : ""}</span></div>
      <button class="eye" id="toggleHide" aria-pressed="${hide}" aria-label="${hide ? "Mostra le cifre" : "Nascondi le cifre"}">${hide ? ICON.eyeOff : ICON.eye}</button></div>
    ${trendHtml(new Set(counted.map(c => c.nome)), tot)}
    ${hide ? "" : `<div class="tiles">${liquid.slice().sort((a, b) => b.saldo - a.saldo).map(c => `<div class="tile"><span>${esc(c.nome)}</span><b>${money(c.saldo)}</b></div>`).join("")}</div>`}
  </section>
  <section class="card">
    <div class="row"><span class="eyebrow">Questo mese</span><span class="sub" style="font-size:12px">trasferimenti esclusi</span></div>
    <div class="trio">
      <div class="stack"><span class="sub">Entrate</span><b class="pos">${M(st.ent)}</b></div>
      <div class="stack"><span class="sub">Uscite</span><b class="out">${M(st.usc)}</b></div>
      <div class="stack"><span class="sub">Netto</span><b class="${hide ? "" : st.net >= 0 ? "pos" : ""}">${hide ? "" : st.net >= 0 ? "+" : ""}${M(st.net)}</b></div>
    </div>
    ${spT ? `<div class="split" role="img" aria-label="Bisogno ${Math.round(pb)}%, desiderio ${Math.round(100 - pb)}%">${st.bis ? `<i style="width:${pb}%;background:var(--s1)"></i>` : ""}${st.des ? `<i class="des" style="width:${100 - pb}%;background:var(--s2)"></i>` : ""}</div>
    <div class="legend"><span><i class="sw" style="background:var(--s1)"></i>Bisogno ${M0(st.bis)} · ${Math.round(pb)}%</span><span><i class="sw des" style="background:var(--s2)"></i>Desiderio ${M0(st.des)} · ${Math.round(100 - pb)}%</span></div>`
      : `<span class="empty">Nessuna spesa questo mese. Tocca + per aggiungerne una.</span>`}
  </section>
  <section class="card" style="padding-bottom:8px;gap:4px">
    <div class="row"><span class="eyebrow">Ultimi movimenti</span><button class="link" data-goto="mov">Vedi tutti</button></div>
    ${recent.length ? `<div class="list">${recent.map(m => rowHtml(m, true)).join("")}</div>` : `<span class="empty">Ancora nessun movimento.</span>`}
  </section>`;
}
function vMov() {
  const q = S.movQuery.trim().toLowerCase();
  let items = allItems().filter(m => sameMonth(m.d, S.movMonth));
  const trish = m => m.kind === "tr" || isTr(m);
  if (S.movFilter === "spese") items = items.filter(m => !trish(m) && m.tipo === "Spesa");
  if (S.movFilter === "entrate") items = items.filter(m => !trish(m) && m.tipo === "Entrata");
  if (S.movFilter === "trasf") items = items.filter(trish);
  // Un trasferimento compare se una delle due metà corrisponde alla ricerca (es. cercando uno dei due conti).
  if (q) items = items.filter(it => partsOf(it).some(m => [m.tip, m.desc, m.conto, m.cat, it.kind === "tr" ? "trasferimento" : ""].join(" ").toLowerCase().includes(q)));
  const chip = (id, l) => `<button class="chip" data-filter="${id}" aria-pressed="${S.movFilter === id}">${l}</button>`;
  return `
  ${banner()}
  ${pendingBanner()}
  <label class="search">${ICON.search}<input id="q" type="search" placeholder="Cerca descrizione, tipologia, conto" value="${esc(S.movQuery)}" aria-label="Cerca movimenti" autocomplete="off"></label>
  <div class="chips">${chip("tutti", "Tutti")}${chip("spese", "Spese")}${chip("entrate", "Entrate")}${chip("trasf", "Trasferimenti")}</div>
  <section class="card" style="padding-top:6px;padding-bottom:6px;gap:0">${grouped(items)}</section>
  <span class="sub">Tocca un movimento per leggerlo tutto, modificarlo o eliminarlo.</span>
  <div class="monthdock" role="group" aria-label="Mese">
    <button class="round-btn" id="prevM" aria-label="Mese precedente">${ICON.prev}</button>
    <span class="label">${MESI[S.movMonth.getMonth()]} ${S.movMonth.getFullYear()}</span>
    <button class="round-btn" id="nextM" aria-label="Mese successivo">${ICON.next}</button>
  </div>
  <div style="height:120px" aria-hidden="true"></div>`;
}
function barsChart(rows, pick) {
  const max = (() => { const v = Math.max(1, ...rows.map(r => Math.max(r.a, r.b))); const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 4 ? 4 : n <= 5 ? 5 : 10) * p; })();
  const H = 110;
  const cols = rows.map((r, i) => {
    const ha = r.a / max * H, hb = r.b / max * H;
    return `<button class="col" data-cm="${isoDate(r.m)}" aria-pressed="${i === pick}" aria-label="${MESI[r.m.getMonth()]}: entrate ${M(r.a)}, uscite ${M(r.b)}"><i class="bar" style="width:12px;height:${ha.toFixed(1)}px;background:var(--in)"></i><i class="bar" style="width:12px;height:${hb.toFixed(1)}px;background:var(--out)"></i></button>`;
  }).join("");
  const nasc = isHidden();
  return `<div class="chart">${nasc ? "" : `<div class="yax"><span>${axisK(max)}</span><span>${axisK(max / 2)}</span><span>0</span></div>`}
    <div class="plot"><span class="g" style="top:0"></span><span class="g" style="top:${H / 2}px"></span><span class="base"></span>${cols}</div></div>
    <div class="xax ${nasc ? "nolab" : ""}">${rows.map((x, i) => `<span class="${i === pick ? "on" : ""}">${MESI_B[x.m.getMonth()]}</span>`).join("")}</div>`;
}
function hbars(list, color, emptyMsg) {
  const max = list[0]?.[1] || 1;
  return list.length ? list.map(([k, v]) => `<div class="hbar"><span class="nm">${esc(k)}</span><span class="tr"><i style="width:${Math.max(2, v / max * 100)}%;background:var(${color})"></i></span><span>${M(v)}</span></div>`).join("") : `<span class="empty">${emptyMsg}</span>`;
}
function vCharts() {
  const now = monthStart(new Date());
  const months = [5, 4, 3, 2, 1, 0].map(i => addMonths(now, -i));
  const all = months.map(m => ({ m, ...stats(m, true) }));
  const avg = all.reduce((a, s) => a + s.usc, 0) / all.length;
  // Si può andare avanti fino all'ultimo mese coperto da una spesa divisa su più mesi.
  const last = S.mov.reduce((a, m) => { const n = m.tipo === "Spesa" ? spreadOf(m) : 1; const e = addMonths(monthStart(m.d), n - 1); return e > a ? e : a; }, now);
  // Un solo mese scelto per tutta la schermata: si cambia con le frecce o toccando una colonna del grafico.
  const sel = S.chartMonth, st = stats(sel, true), name = MESI[sel.getMonth()];
  const pick = months.findIndex(m => sameMonth(m, sel));
  return `
  <div class="top"><div class="stack"><span class="eyebrow">${MESI[months[0].getMonth()]} – ${MESI[now.getMonth()]} ${now.getFullYear()}</span><h1 class="h1">Grafici</h1></div></div>
  ${banner()}
  <section class="card">
    <div class="row"><span class="eyebrow">Entrate e uscite</span><span class="sub">uscite medie ${M0(avg)}</span></div>
    ${barsChart(all.map(s => ({ m: s.m, a: s.ent, b: s.usc })), pick)}
    <div class="legend"><span><i class="sw" style="background:var(--in)"></i>Entrate</span><span><i class="sw" style="background:var(--out)"></i>Uscite</span></div>
  </section>
  <div class="monthbar">
    <button class="round-btn" id="prevC" aria-label="Mese precedente">${ICON.prev}</button>
    <span class="label">${name} ${sel.getFullYear()}</span>
    <button class="round-btn" id="nextC" aria-label="Mese successivo" ${sel >= last ? "disabled" : ""}>${ICON.next}</button>
  </div>
  <section class="card">
    <div class="row"><span class="eyebrow">Spese per tipologia</span><b class="out" style="font-weight:600">${M(st.usc)}</b></div>
    ${hbars(st.byTip, "--out", "Nessuna spesa a " + name + ".")}
  </section>
  <section class="card">
    <div class="row"><span class="eyebrow">Entrate per tipologia</span><b class="pos" style="font-weight:600">${M(st.ent)}</b></div>
    ${hbars(st.byEnt, "--in", "Nessuna entrata a " + name + ".")}
  </section>
  <span class="sub">Trasferimenti tra conti esclusi. Le spese che coprono più mesi sono divise tra quei mesi.</span>`;
}
function nextPac() {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  let d = new Date(t.getFullYear(), t.getMonth(), S.set.kv.giorno_pac);
  if (d < t) d = new Date(t.getFullYear(), t.getMonth() + 1, S.set.kv.giorno_pac);
  return { d, days: Math.round((d - t) / 864e5) };
}
// Parte PAC della scheda Profilo: compare solo con il piano acceso.
function vPac() {
  const e = pacEtf(), k = S.set.kv, plan = e.mensile;
  const totV = S.pac.reduce((a, p) => a + p.imp, 0);
  const np = nextPac();
  const bal = n => S.conti.find(c => c.nome === n)?.saldo;
  const hist = byDateDesc(S.pac.map((p, i) => ({ ...p, row: i }))).slice(0, 12);
  const qFmt = (q, d) => q.toLocaleString("it-IT", { maximumFractionDigits: d });
  return `
  ${pacWarn()}
  <section class="hero" aria-label="Prossimo versamento">
    <div class="stack"><span class="eyebrow">PAC · prossimo versamento</span>
      <span class="big" style="font-size:34px;line-height:1.1">${np.d.getDate()} ${MESI[np.d.getMonth()]}</span>
      <span class="sub">${np.days === 0 ? "oggi" : np.days === 1 ? "domani" : "tra " + np.days + " giorni"} · ${M(plan)} da ${esc(k.conto_pac)}</span></div>
    <div class="tiles two">
      <div class="tile"><span>${e.valore != null ? "Valore attuale" : "Conto " + esc(k.conto_inv)}</span><b>${e.valore != null ? M(e.valore) : (bal(k.conto_inv) != null ? M(bal(k.conto_inv)) : "—")}</b></div>
      <div class="tile"><span>${e.valore != null ? "Versato" : "Liquidità " + esc(k.conto_pac)}</span><b>${e.valore != null ? M(totV) : (bal(k.conto_pac) != null ? M(bal(k.conto_pac)) : "—")}</b></div>
    </div>
  </section>
  <section class="card">
    <span class="eyebrow">Il tuo ETF</span>
    <div class="etf">
      <div class="row"><span class="nm">${esc(e.nome)}</span><b style="white-space:nowrap">${M0(plan)}/mese</b></div>
      ${e.isin ? `<div class="row sub"><span>${esc(e.isin)}</span></div>` : ""}
      ${e.valore != null ? `<div class="row sub"><span>valore ${M(e.valore)}</span><span class="${e.valore - totV >= 0 ? "pos" : ""}">${e.valore - totV >= 0 ? "+" : ""}${M(e.valore - totV)}</span></div>` : ""}
      ${k.quote != null ? `<div class="row sub"><span>${qFmt(k.quote, 6)} quote${k.prezzo != null ? " · " + M(k.prezzo) + " a quota" : ""}</span></div>` : ""}
    </div>
    <button class="btn ghost" id="toggleVal">${S.valForm ? "Chiudi" : "Aggiorna quote possedute"}</button>
    ${S.valForm ? `<form id="valForm" class="stack" style="gap:12px">
      <div class="field"><label for="quoteIn">Quote totali che vedi su ${esc(k.conto_pac || "il broker")}</label><input class="inp" id="quoteIn" inputmode="decimal" placeholder="es. 1,164669" value="${k.quote != null ? qFmt(k.quote, 6) : ""}"></div>
      <span class="sub" style="font-size:13px">Il valore si calcola da solo: quote × prezzo di oggi.</span>
      <span class="err" id="valErr" role="alert"></span>
      <button class="btn" type="submit" id="valSave">Salva quote</button></form>` : ""}
  </section>
  <section class="card">
    <div class="row"><span class="eyebrow">Versamenti</span><span class="sub">${S.pac.length === 1 ? "1 registrato" : S.pac.length + " registrati"}</span></div>
    ${hist.length ? `<div class="list">${hist.map(p => `<div class="mv single"><div class="t"><b>${p.d.getDate()} ${MESI[p.d.getMonth()]} ${p.d.getFullYear()}</b>${p.quote ? `<span>${qFmt(p.quote, 4)} quote</span>` : ""}</div>
      <span class="a">${M(p.imp)}</span></div>`).join("")}</div>` : `<span class="sub" style="font-size:14px">Il primo arriva il ${np.d.getDate()} ${MESI[np.d.getMonth()]}. Registralo qui quando il broker lo esegue.</span>`}
    <button class="btn ghost" id="togglePac">${S.pacForm ? "Chiudi" : "Registra versamento"}</button>
    ${S.pacForm ? `<form id="pacForm" class="stack" style="gap:12px">
      <div class="field"><label for="pacDate">Data</label><input class="inp" type="date" id="pacDate" value="${isoDate(new Date())}"></div>
      <div class="field"><span class="lab">${esc(e.nome)}</span><div class="pair" style="grid-template-columns:1fr 1fr">
        <input class="inp" id="pacAmt" inputmode="decimal" value="${fmt2(plan)}" aria-label="Importo">
        <input class="inp" id="pacQ" inputmode="decimal" placeholder="quote, se le sai" aria-label="Quote"></div></div>
      <label class="check"><input type="checkbox" id="pacTr" checked><span>Registra anche il trasferimento ${esc(k.conto_pac)} → ${esc(k.conto_inv)}, così i saldi dei conti restano giusti</span></label>
      <span class="err" id="pacErr" role="alert"></span>
      <button class="btn" type="submit" id="pacSave">Salva versamento</button></form>` : ""}
  </section>
  <section class="card">
    <details class="more"><summary>Versato se continui<span>5, 10, 20, 40 anni</span></summary>
      <div class="stack" style="gap:10px">
        <div class="kv4">${[5, 10, 20, 40].map(y => `<div><span class="sub" style="font-size:12px">${y} anni</span><b>${MK(plan * 12 * y)}</b></div>`).join("")}</div>
        <span class="sub" style="font-size:12px">Solo la somma dei versamenti, senza rendimento.</span>
      </div>
    </details>
  </section>`;
}
// Profilo: il PAC (se acceso), il foglio, le impostazioni e l'accesso. Così la barra ha sempre 5 voci e il "+" sta al centro.
function vProfile() {
  const agg = S.loadedAt ? new Date(S.loadedAt).toLocaleString("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
  return `
  <div class="top"><div class="stack"><span class="eyebrow">${pacOn() ? "PAC e account" : "Account"}</span><h1 class="h1">Profilo</h1></div></div>
  ${banner()}
  ${pacOn() ? vPac() : ""}
  <section class="det" aria-label="Il tuo foglio">
    <div><span>Nome</span><b>${esc(nome()) || "—"}</b></div>
    <div><span>Ultimo aggiornamento</span><b>${agg}</b></div>
  </section>
  <a class="btn ghost" href="https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId() || "")}/edit" target="_blank" rel="noopener">Apri il foglio Google</a>
  <button class="btn ghost" data-goto="settings">Impostazioni</button>
  <div class="stack" style="gap:10px;padding-bottom:16px">
    <button class="btn danger" id="logoutAsk" data-ask="Tocca ancora per uscire">Esci dall'account Google</button>
    <span class="sub">I dati restano nel tuo foglio Google: uscendo si cancella solo la copia su questo telefono.</span>
    <span class="sub" id="ver"></span>
  </div>`;
}
/* ---------- render ---------- */
function render() {
  const authed = !!sheetId() && (!!token() || S.mov.length > 0);
  const app = $("#app");
  if (!authed) { $("#nav").hidden = true; app.innerHTML = vWelcome(); bind(); return; }
  $("#nav").hidden = false;
  VIEW.clear();
  // Quello che hai scritto nei moduli PAC non si perde se la schermata si ridisegna (aggiornamento in background).
  const typed = {};
  $$("#pacForm input, #valForm input").forEach(i => { if (i.id) typed[i.id] = i.type === "checkbox" ? i.checked : i.value; });
  // Le Impostazioni si aprono dal Profilo: resta acceso quello.
  const cur = S.tab === "settings" ? "prof" : S.tab;
  $$(".tab").forEach(t => t.setAttribute("aria-current", t.dataset.tab === cur ? "page" : "false"));
  app.innerHTML = S.tab === "home" ? vHome() : S.tab === "mov" ? vMov() : S.tab === "charts" ? vCharts() : S.tab === "settings" ? vSettings() : vProfile();
  bind();
  if (S.tab === "settings") bindSettings();
  document.body.classList.toggle("has-dock", S.tab === "mov");
  Object.entries(typed).forEach(([id, v]) => { const el = document.getElementById(id); if (!el) return; if (el.type === "checkbox") el.checked = v; else el.value = v; });
}
function spin(on) { const b = $("#refresh"); if (b) b.classList.toggle("spin", on); }
function bind() {
  const on = (sel, ev, fn) => { const el = $(sel); if (el) el.addEventListener(ev, fn); };
  on("#loginBtn", "click", () => login(false));
  on("#retry", "click", () => { S.error = null; lostSheets.clear(); ensureSheet(); });
  on("#refresh", "click", () => loadAll());
  on("#toggleHide", "click", () => { if (store.get("ca-show")) store.del("ca-show"); else store.set("ca-show", true); render(); });
  on("#prevM", "click", () => { S.movMonth = addMonths(S.movMonth, -1); render(); });
  on("#nextM", "click", () => { S.movMonth = addMonths(S.movMonth, 1); render(); });
  on("#q", "input", e => { S.movQuery = e.target.value; const pos = e.target.selectionStart; render(); const n = $("#q"); n.focus(); try { n.setSelectionRange(pos, pos); } catch {} });
  $$("[data-filter]").forEach(b => b.addEventListener("click", () => { S.movFilter = b.dataset.filter; render(); }));
  bindScrub();
  if (window.caches && $("#ver")) caches.keys().then(k => { const v = k.filter(x => /^ca-v\d+$/.test(x)).sort((a, b) => +b.slice(4) - +a.slice(4))[0]; if (v && $("#ver")) $("#ver").textContent = "Versione dell'app: " + v.slice(4); }).catch(() => {});
  $$("[data-per]").forEach(b => b.addEventListener("click", () => { store.set("ca-per", b.dataset.per); render(); }));
  $$("[data-goto]").forEach(b => b.addEventListener("click", () => go(b.dataset.goto)));
  $$("[data-view]").forEach(b => b.addEventListener("click", () => openDetail(VIEW.get(b.dataset.view))));
  $$("[data-cm]").forEach(b => b.addEventListener("click", () => { S.chartMonth = fromIso(b.dataset.cm); render(); }));
  on("#prevC", "click", () => { S.chartMonth = addMonths(S.chartMonth, -1); render(); });
  on("#nextC", "click", () => { S.chartMonth = addMonths(S.chartMonth, 1); render(); });
  on("#togglePac", "click", () => { S.pacForm = !S.pacForm; render(); });
  on("#toggleVal", "click", () => { S.valForm = !S.valForm; render(); });
  on("#pacForm", "submit", savePac);
  on("#valForm", "submit", saveVal);
  on("#logout", "click", logout);
  // Azioni che cancellano la copia sul telefono: il secondo tocco conferma, la richiesta scade dopo 4 secondi.
  [["#logoutAsk", logout]].forEach(([sel, fn]) => {
    const b = $(sel); if (!b) return;
    b.addEventListener("click", () => {
      if (b.dataset.armed) { fn(); return; }
      const old = b.textContent; b.dataset.armed = "1"; b.textContent = b.dataset.ask; b.classList.add("armed");
      setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = old; b.classList.remove("armed"); } }, 4000);
    });
  });
  setupBind();
  on("#findBtn", "click", () => ensureSheet());
  on("#flushBtn", "click", () => { flush().then(() => loadAll()); });
  const dis = $("#discardBtn");
  if (dis) {
    // Come Elimina: primo tocco chiede conferma, secondo (dopo mezzo secondo) scarta; la conferma scade dopo 4 secondi.
    const part = (Q.all().find(x => x.id === dis.dataset.id) || {}).done > 0;
    let armedAt = 0;
    dis.addEventListener("click", () => {
      if (!dis.classList.contains("armed")) {
        dis.classList.add("armed"); armedAt = Date.now();
        dis.textContent = part ? "Una parte è già nel foglio. Tocca di nuovo per scartare il resto" : "Tocca di nuovo per scartarlo";
        setTimeout(() => { if (dis.isConnected) { dis.classList.remove("armed"); dis.textContent = "Scarta il movimento rifiutato"; } }, 4000);
        return;
      }
      if (Date.now() - armedAt < 600) return;
      Q.remove(dis.dataset.id); render(); toast("Movimento rifiutato scartato"); loadAll();
    });
  }
}
function go(tab) { if (tab === "settings" && S.tab !== "settings") S.cfg = newCfg(); if (tab !== "settings") S.cfg = null; S.tab = tab; render(); window.scrollTo(0, 0); }

/* ---------- impostazioni: conti e tipologie ---------- */
// Si lavora su una copia (S.cfg) e si scrive tutto insieme con "Salva": prima le rinomine nei movimenti, poi le Impostazioni.
const CFG_SEC = [["conti", "Conti", "conto"], ["spesa", "Tipologie di spesa", "spesa"], ["entrata", "Tipologie di entrata", "entrata"]];
const newCfg = () => ({
  conti: S.set.conti.map(c => ({ nome: c.nome, orig: c.nome, inizText: String(c.iniziale).replace(".", ","), totale: c.totale, nascosto: c.nascosto })),
  spesa: S.set.spesa.map(c => ({ nome: c.nome, orig: c.nome, nascosta: c.nascosta })),
  entrata: S.set.entrata.map(c => ({ nome: c.nome, orig: c.nome, nascosta: c.nascosta })),
  pac: S.set.kv.pac === true, etf: S.set.kv.etf, impText: S.set.kv.importo_pac ? String(S.set.kv.importo_pac).replace(".", ",") : "",
  giornoText: String(S.set.kv.giorno_pac || 16), contoPac: S.set.kv.conto_pac,
  nome: S.set.kv.nome || nome(), adding: null, addText: "", addErr: "", err: "", saving: false,
});
const isOff = it => !!(it.nascosto || it.nascosta);
const kindOf = key => CFG_SEC.find(x => x[0] === key)[2];
function cfgRow(key, it, i, list) {
  const off = isOff(it);
  const n = list.length;
  const ctl = off
    ? `<button type="button" class="btn ghost small" data-sact="show" data-k="${key}" data-i="${i}">Mostra di nuovo</button>`
    : `<button type="button" class="round-btn small" data-sact="up" data-k="${key}" data-i="${i}" aria-label="Sposta su" ${i === 0 || isOff(list[i - 1]) ? "disabled" : ""}>↑</button>
       <button type="button" class="round-btn small" data-sact="down" data-k="${key}" data-i="${i}" aria-label="Sposta giù" ${i === n - 1 || isOff(list[i + 1]) ? "disabled" : ""}>↓</button>
       <button type="button" class="btn danger small" data-sact="rm" data-k="${key}" data-i="${i}">Togli</button>`;
  const extra = key !== "conti" || off ? "" : `<div class="srow2"><label class="sr" for="in-${i}">Saldo iniziale</label>
      <input class="inp" id="in-${i}" data-f="inizText" data-k="${key}" data-i="${i}" inputmode="decimal" autocomplete="off" placeholder="Saldo iniziale" value="${esc(it.inizText)}">
      <label class="check"><input type="checkbox" data-f="totale" data-k="${key}" data-i="${i}" ${it.totale ? "checked" : ""}><span>Conta nel patrimonio</span></label></div>`;
  return `<div class="srow ${off ? "off" : ""}"><div class="srow1">
      <label class="sr" for="nm-${key}-${i}">Nome</label>
      <input class="inp" id="nm-${key}-${i}" data-f="nome" data-k="${key}" data-i="${i}" maxlength="30" autocomplete="off" value="${esc(it.nome)}" ${off ? "readonly" : ""}>
      <div class="sctl">${ctl}</div></div>${extra}</div>`;
}
function vSettings() {
  const c = S.cfg || (S.cfg = newCfg());
  const sec = CFG_SEC.map(([key, title]) => `<section class="card"><span class="eyebrow">${title}</span>
    <div class="slist">${c[key].map((it, i) => cfgRow(key, it, i, c[key])).join("") || `<span class="empty">Nessuna voce.</span>`}</div>
    ${c.adding === key
      ? `<div class="addrow"><div class="field"><label for="cfgAdd" class="sr">Nome</label><input class="inp" id="cfgAdd" maxlength="30" autocomplete="off" placeholder="Nome" value="${esc(c.addText)}"></div>
         <button type="button" class="btn ghost" data-sact="addok">Aggiungi</button></div><span class="err" role="alert">${esc(c.addErr)}</span>`
      : `<button type="button" class="chip more" data-sact="add" data-k="${key}">+ Aggiungi</button>`}
  </section>`).join("");
  return `<div class="top"><div class="stack"><span class="eyebrow">Impostazioni</span><h1 class="h1">Conti e tipologie</h1></div>
    <button class="round-btn" data-goto="prof" aria-label="Chiudi senza salvare">${ICON.prev}</button></div>
  ${sec}
  <section class="card"><span class="eyebrow">Nome</span>
    <div class="field"><label class="sr" for="cfgNome">Il tuo nome</label><input class="inp" id="cfgNome" maxlength="30" autocomplete="off" value="${esc(c.nome)}"></div></section>
  ${pacSection(c)}
  <section class="card"><span class="eyebrow">Colore</span>
    <div class="swatches" role="group" aria-label="Colore principale">${COLORI.map(([id, nm, hex]) => `<button type="button" class="swatch" data-colore="${id}" style="--sw:${hex}" aria-label="${nm}" aria-pressed="${coloreOk(S.set.kv.colore) === id}"><i></i></button>`).join("")}</div></section>
  <div class="stack" style="gap:10px;padding-bottom:16px"><span class="err" id="cfgErr" role="alert">${esc(c.err)}</span>
    <button class="btn" type="button" id="cfgSave" ${c.saving ? "disabled" : ""}>${c.saving ? "Salvo…" : "Salva"}</button></div>`;
}
// Piano di accumulo (PAC): facoltativo, spento finché non lo accendi qui.
function pacSection(c) {
  const conti = c.conti.filter(it => !it.nascosto && it.nome.trim());
  const body = !c.pac ? "" : `
    <div class="field"><label for="cfgEtf">ETF</label><select class="inp" id="cfgEtf">
      <option value="" ${c.etf ? "" : "selected"}>Scegli un ETF</option>
      ${CORE.ETF_LIST.map(e => `<option value="${e.id}" ${c.etf === e.id ? "selected" : ""}>${esc(e.nome)} (${esc(e.isin)})</option>`).join("")}</select>
      <span class="sub" style="font-size:13px">Il tuo ETF non c'è? Chiedilo a Paolo.</span></div>
    <div class="field"><label for="cfgImp">Importo mensile</label><input class="inp" id="cfgImp" inputmode="decimal" autocomplete="off" placeholder="es. 100" value="${esc(c.impText)}"></div>
    <div class="field"><label for="cfgGiorno">Giorno del mese (da 1 a 28)</label><input class="inp" id="cfgGiorno" inputmode="numeric" autocomplete="off" value="${esc(c.giornoText)}"></div>
    <div class="field"><label for="cfgContoPac">Da quale conto partono i soldi</label><select class="inp" id="cfgContoPac">
      <option value="" ${conti.some(it => (it.orig || it.nome.trim()) === c.contoPac) ? "" : "selected"}>Scegli un conto</option>
      ${conti.map(it => { const v = it.orig || it.nome.trim(); return `<option value="${esc(v)}" ${v === c.contoPac ? "selected" : ""}>${esc(it.nome.trim())}</option>`; }).join("")}</select></div>`;
  return `<section class="card"><span class="eyebrow">Piano di accumulo (PAC)</span>
    <label class="check"><input type="checkbox" id="cfgPac" ${c.pac ? "checked" : ""}><span>Investo ogni mese in un ETF</span></label>${body}</section>`;
}
function bindSettings() {
  const c = S.cfg; if (!c) return;
  const pacIn = (sel, ev, fn) => { const el = $(sel); if (el) el.addEventListener(ev, () => fn(el)); };
  pacIn("#cfgPac", "change", el => { c.pac = el.checked; render(); });
  pacIn("#cfgEtf", "change", el => { c.etf = el.value; });
  pacIn("#cfgImp", "input", el => { c.impText = el.value; });
  pacIn("#cfgGiorno", "input", el => { c.giornoText = el.value; });
  pacIn("#cfgContoPac", "change", el => { c.contoPac = el.value; });
  const focusEl = sel => { const el = $(sel); if (el) el.focus(); return !!el; };
  $$("[data-f]").forEach(el => el.addEventListener("input", () => {
    const it = c[el.dataset.k][+el.dataset.i], f = el.dataset.f;
    it[f] = el.type === "checkbox" ? el.checked : el.value;
  }));
  const nm = $("#cfgNome"); if (nm) nm.addEventListener("input", () => { c.nome = nm.value; });
  const add = $("#cfgAdd");
  if (add) {
    add.addEventListener("input", () => { c.addText = add.value; });
    add.addEventListener("keydown", ev => { if (ev.key === "Enter") { ev.preventDefault(); cfgAddOk(); } });
  }
  $$("[data-sact]").forEach(b => b.addEventListener("click", () => {
    const act = b.dataset.sact, key = b.dataset.k, i = +b.dataset.i;
    if (act === "add") { c.adding = key; c.addText = ""; c.addErr = ""; render(); focusEl("#cfgAdd"); return; }
    if (act === "addok") { cfgAddOk(); return; }
    const list = c[key], it = list[i];
    if (act === "up" || act === "down") {
      const j = act === "up" ? i - 1 : i + 1;
      if (!list[j] || isOff(list[j])) return;
      [list[i], list[j]] = [list[j], list[i]];
      render();
      if (!focusEl(`[data-sact="${act}"][data-k="${key}"][data-i="${j}"]:not([disabled])`)) focusEl(`[data-sact="${act === "up" ? "down" : "up"}"][data-k="${key}"][data-i="${j}"]`);
      return;
    }
    if (act === "show") {
      list.splice(i, 1); if (key === "conti") it.nascosto = false; else it.nascosta = false;
      const at = list.findIndex(isOff);
      list.splice(at < 0 ? list.length : at, 0, it);
      render(); return;
    }
    if (act === "rm") cfgRemove(key, i);
  }));
  $$("[data-colore]").forEach(b => b.addEventListener("click", () => pickColor(b.dataset.colore)));
  const save = $("#cfgSave"); if (save) save.addEventListener("click", cfgSave);
}
// Il colore si applica subito e si salva da solo (una sola cella), senza passare da "Salva".
async function pickColor(id) {
  id = coloreOk(id);
  setAccent(id); store.set("ca-colore", id); S.set.kv.colore = id;
  $$("[data-colore]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.colore === id)));
  if (!navigator.onLine || !token()) { toast("Salvato su questo telefono"); return; }
  try {
    await api("/values/" + encodeURIComponent("Impostazioni!M" + CORE.kvRow("colore")) + "?valueInputOption=RAW", { method: "PUT", body: JSON.stringify({ values: [[id]] }) });
  } catch (e) { toast("Salvato su questo telefono"); }
}
function cfgAddOk() {
  const c = S.cfg, key = c.adding; if (!key) return;
  const e = CORE.validateName(c.addText, c[key].map(x => x.nome));
  if (e) { c.addErr = e; render(); const i = $("#cfgAdd"); if (i) { i.focus(); const l = i.value.length; try { i.setSelectionRange(l, l); } catch {} } return; }
  const it = key === "conti" ? { nome: c.addText.trim(), orig: null, inizText: "0", totale: true, nascosto: false } : { nome: c.addText.trim(), orig: null, nascosta: false };
  const at = c[key].findIndex(isOff);
  c[key].splice(at < 0 ? c[key].length : at, 0, it);
  c.adding = null; c.addText = ""; c.addErr = ""; render();
}
// "Togli": senza movimenti la voce sparisce; con movimenti viene solo nascosta dalle scelte.
function cfgRemove(key, i) {
  const c = S.cfg, list = c[key], it = list[i], kind = kindOf(key);
  const k = S.set.kv;
  if (key === "conti" && it.orig && k.pac && (it.orig === k.conto_pac || it.orig === k.conto_inv)) { toast("Questo conto serve al piano di accumulo: non si può togliere."); return; }
  const n = it.orig ? CORE.usage(S.mov, kind, it.orig) : 0;
  list.splice(i, 1);
  if (n > 0) {
    if (key === "conti") it.nascosto = true; else it.nascosta = true;
    list.push(it);
    toast("È usata in " + n + (n === 1 ? " movimento" : " movimenti") + ": la nascondo dalle scelte, i movimenti restano.");
  }
  render();
}
async function cfgSave() {
  const c = S.cfg, err = $("#cfgErr"), say = m => { c.err = m; if (err) err.textContent = m; };
  say("");
  if (!navigator.onLine) { say("Per cambiare le impostazioni serve la connessione."); return; }
  // Controlli sui nomi: ognuno contro gli altri della stessa lista (se stesso escluso, così "banca" → "Banca" passa).
  const next = { conti: [], spesa: [], entrata: [] };
  for (const [key] of CFG_SEC) {
    const list = c[key];
    for (let i = 0; i < list.length; i++) {
      const it = list[i], nm = it.nome.trim();
      const e = CORE.validateName(nm, list.filter((_, j) => j !== i).map(x => x.nome));
      if (e) { say((nm ? "“" + nm + "”: " : "") + e); return; }
      if (key === "conti") {
        const t = it.inizText.trim(), ini = t === "" ? 0 : CORE.parseSignedAmount(t);
        if (isNaN(ini)) { say("Saldo iniziale di “" + nm + "”: scrivi un numero."); return; }
        next.conti.push({ nome: nm, iniziale: ini, totale: !!it.totale, nascosto: !!it.nascosto });
      } else next[key].push({ nome: nm, nascosta: !!it.nascosta });
    }
  }
  const nomeUtente = c.nome.trim();
  if (!nomeUtente) { say("Scrivi il tuo nome."); return; }
  if (nomeUtente.length > 30) { say("Il nome: al massimo 30 caratteri."); return; }
  // PAC: si controlla solo da acceso; da spento non si toccano né i dati né i versamenti.
  let pacKv = {};
  if (c.pac) {
    if (!CORE.ETF_LIST.some(e => e.id === c.etf)) { say("Piano di accumulo: scegli un ETF."); return; }
    const imp = CORE.parseInputAmount(c.impText.trim());
    if (!(imp > 0)) { say("Piano di accumulo: l'importo mensile deve essere un numero maggiore di zero."); return; }
    const gt = c.giornoText.trim(), giorno = /^\d{1,2}$/.test(gt) ? +gt : NaN;
    if (!(giorno >= 1 && giorno <= 28)) { say("Piano di accumulo: il giorno deve essere tra 1 e 28."); return; }
    const src = c.conti.findIndex(it => !it.nascosto && (it.orig || it.nome.trim()) === c.contoPac);
    if (src < 0) { say("Piano di accumulo: scegli il conto da cui partono i soldi."); return; }
    const contoPac = next.conti[src].nome;
    // Il conto investimenti si riconosce dal nome originale (anche se lo rinomini adesso); "Investimenti" solo alla prima creazione.
    const k0 = S.set.kv.conto_inv;
    let ii = k0 ? c.conti.findIndex(it => it.orig === k0) : -1;
    if (ii < 0) ii = c.conti.findIndex(it => !it.orig ? false : it.orig === "Investimenti");
    let inv = ii >= 0 ? next.conti[ii] : null;
    if (!inv) { inv = { nome: "Investimenti", iniziale: 0, totale: false, nascosto: false }; next.conti.push(inv); }
    else { inv.nascosto = false; inv.totale = false; }
    if (inv.nome === contoPac) { say("Piano di accumulo: scegli un conto diverso da quello degli investimenti (" + inv.nome + ")."); return; }
    pacKv = { pac: true, etf: c.etf, importo_pac: imp, giorno_pac: giorno, conto_pac: contoPac, conto_inv: inv.nome };
  } else pacKv = { pac: false };
  const changes = [];
  for (const [key, , kind] of CFG_SEC) c[key].forEach(it => { const nuovo = it.nome.trim(); if (it.orig && it.orig !== nuovo) changes.push({ key, kind, old: it.orig, new: nuovo }); });
  if (changes.length && Q.all().length) { say("Ci sono movimenti in attesa di essere inviati: aspetta che partano e riprova."); return; }
  // Le tipologie si cambiano riga per riga (lo stesso nome può stare tra spese ed entrate): si rilegge il foglio adesso.
  let fresh = [];
  if (changes.some(ch => ch.kind !== "conto")) {
    try { fresh = (await api("/values/" + encodeURIComponent("Movimenti!A2:C") + "?valueRenderOption=UNFORMATTED_VALUE")).values || []; }
    catch (e) { say(writeError(e) || "Non sono riuscito a leggere il foglio."); return; }
  }
  for (const ch of changes) {
    const n = ch.kind === "conto" ? CORE.usage(S.mov, ch.kind, ch.old) : CORE.rowsToRename(fresh, ch.kind, ch.old).length;
    if (!confirm('Rinomino "' + ch.old + '" in "' + ch.new + '"? Cambiano anche ' + n + (n === 1 ? " movimento." : " movimenti."))) return;
  }
  const kv = { ...S.set.kv, nome: nomeUtente };
  for (const ch of changes) if (ch.kind === "conto") for (const f of ["conto_pac", "conto_inv"]) if (kv[f] === ch.old) kv[f] = ch.new;
  Object.assign(kv, pacKv);
  if (kv.etf !== S.set.kv.etf) kv.quote = null; // le quote erano di un altro ETF
  const requests = [];
  CORE.renameSteps(changes.filter(ch => ch.kind === "conto")).forEach(st => requests.push(...CORE.renameRequests(st.kind, st.old, st.new)));
  // Ogni riga ha un solo nome vecchio e le richieste partono tutte dalla stessa lettura: niente nomi provvisori.
  changes.filter(ch => ch.kind !== "conto").forEach(ch => requests.push(...CORE.renameRowRequests(fresh, ch.kind, ch.old, ch.new)));
  requests.push(CORE.settingsUpdateRequest({ ...next, kv }));
  c.saving = true; render();
  try {
    await api(":batchUpdate", { method: "POST", body: JSON.stringify({ requests }) });
  } catch (e) {
    c.saving = false; c.err = writeError(e) || "Non sono riuscito a salvare."; render(); return;
  }
  store.set("ca-nome", nomeUtente);
  S.cfg = null; S.tab = "prof"; render(); window.scrollTo(0, 0);
  toast("Impostazioni salvate"); loadAll();
}

/* ---------- avvisi ---------- */
let toastT;
function toast(msg, action) {
  const h = $("#toastHost");
  h.innerHTML = `<div class="toast" role="status"><span>${esc(msg)}</span>${action ? `<button id="tAct">${esc(action.label)}</button>` : ""}</div>`;
  if (action) $("#tAct").onclick = () => { h.innerHTML = ""; action.run(); };
  clearTimeout(toastT); toastT = setTimeout(() => h.innerHTML = "", action ? 9000 : 3500);
}

/* ---------- nuovo movimento ---------- */
const A = { tipo: "Spesa", tip: "", cat: "Bisogno", conto: "", da: "", a: "", mesi: "1" };
let OPENER = null; // elemento che aveva il fuoco prima di aprire un foglio
function openAdd(draft) {
  OPENER = document.activeElement;
  const last = store.get("ca-last") || {};
  Object.assign(A, { tipo: "Spesa", tip: "", cat: "Bisogno", conto: last.Spesa || "", da: last.da || "", a: last.a || "", mesi: "1", tipAll: false }, draft ? draft.A : {});
  EDIT = draft?.edit || null;
  // In modifica un trasferimento resta trasferimento (sono due righe) e una spesa o entrata resta una riga sola.
  const tipi = !EDIT ? ["Spesa", "Entrata", "Trasferimento"] : EDIT.kind === "tr" ? [] : ["Spesa", "Entrata"];
  $("#overlay").innerHTML = `<div class="scrim" id="scrim"></div>
  <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="addT"><div class="sheet-in">
    <div class="grab" aria-hidden="true"></div>
    <div class="row" style="align-items:center"><h2 class="h1" id="addT" style="font-size:22px">${EDIT ? "Modifica " + (EDIT.kind === "tr" ? "trasferimento" : "movimento") : "Nuovo movimento"}</h2></div>
    ${tipi.length ? `<div class="seg ${tipi.length === 2 ? "two" : ""}" id="segTipo">${tipi.map(t => `<button type="button" data-tipo="${t}" aria-pressed="${A.tipo === t}">${t}</button>`).join("")}</div>` : ""}
    <label class="amount"><span>€</span><input id="amt" inputmode="decimal" placeholder="0,00" autocomplete="off" aria-label="Importo" value="${esc(draft?.amt || "")}"></label>
    <div id="addFields" class="stack" style="gap:16px"></div>
    <div class="field"><label for="addDesc">Descrizione</label><input class="inp" id="addDesc" placeholder="es. pizza con Paolo" autocomplete="off" value="${esc(draft?.desc || "")}"></div>
    <div id="addFields2" class="stack" style="gap:16px"></div>
    <details class="more" ${EDIT || +A.mesi > 1 ? "open" : ""}><summary>Altro<span>data${EDIT ? "" : ", mesi"}</span></summary>
      <div class="stack" style="gap:16px">
        <div id="addMesi"></div>
        <div class="field"><label for="addDate">Data</label><input class="inp" type="date" id="addDate" value="${esc(draft?.date || isoDate(new Date()))}"></div>
      </div>
    </details>
    <div class="sheet-foot">
      <span class="err" id="addErr" role="alert"></span>
      <button class="btn ghost" type="button" id="closeAdd">Annulla</button>
      <button class="btn" id="saveAdd">${EDIT ? "Salva modifiche" : "Salva"}</button>
    </div>
  </div></div>`;
  document.body.style.overflow = "hidden";
  $(".sheet").classList.add("has-foot");
  $("#scrim").onclick = closeAdd; $("#closeAdd").onclick = closeAdd;
  $$("#segTipo button").forEach(b => b.onclick = () => {
    A.tipo = b.dataset.tipo; A.tip = ""; A.tipAll = false; $("#addErr").textContent = ""; A.conto = (store.get("ca-last") || {})[A.tipo] || "";
    $$("#segTipo button").forEach(x => x.setAttribute("aria-pressed", x === b)); fields();
  });
  $("#saveAdd").onclick = saveAdd;
  fitSheet();
  window.visualViewport?.addEventListener("resize", fitSheet);
  window.visualViewport?.addEventListener("scroll", fitSheet);
  fields();
  if (!draft) setTimeout(() => $("#amt")?.focus(), 80);
}
// Il foglio sta sopra la tastiera: su iPhone la tastiera copre il fondo della pagina, non lo accorcia.
function fitSheet() {
  const sh = $(".sheet"), vv = window.visualViewport; if (!sh || !vv) return;
  sh.style.bottom = Math.max(0, window.innerHeight - vv.height - vv.offsetTop) + "px";
  sh.style.maxHeight = (vv.height - 20) + "px";
  sh.classList.toggle("kb", window.innerHeight - vv.height > 120); // con la tastiera aperta non serve il margine del bordo inferiore
}
// Le tipologie usate più di recente vanno in prima fila; le altre restano nell'ordine del foglio.
function recentFirst(list, tipo) {
  const at = {};
  S.mov.forEach(m => { if (m.tipo === tipo && !isTr(m) && m.d && (!at[m.tip] || m.d > at[m.tip])) at[m.tip] = m.d; });
  const used = list.filter(v => at[v]).sort((a, b) => at[b] - at[a]);
  return used.concat(list.filter(v => !at[v]));
}
function chips(list, cur, key, extra = "") {
  // Un valore già nel foglio ma non tra le scelte (es. "Trasferimenti" in una spesa) resta visibile e selezionato.
  if (cur && !list.includes(cur)) list = list.concat(cur);
  return `<div class="chips">${list.map(v => `<button type="button" class="chip" data-k="${key}" data-v="${esc(v)}" aria-pressed="${v === cur}">${esc(v)}</button>`).join("")}${extra}</div>`;
}
function fields() {
  // Conti nascosti fuori dalle scelte; il conto degli investimenti si usa solo nei trasferimenti (non ci si paga né ci si riceve uno stipendio).
  const nascosti = new Set(S.conti.filter(c => c.nascosto).map(c => c.nome));
  const inv = S.set.kv.conto_inv;
  // A PAC spento il conto investimenti non compare in nessuna scelta (resta nel foglio, con i suoi movimenti).
  const tutti = S.conti.map(c => c.nome).filter(c => !nascosti.has(c) && (pacOn() || c !== inv));
  const fuori = c => c === inv || nascosti.has(c);
  if (A.tipo !== "Trasferimento" && !EDIT && fuori(A.conto)) A.conto = ""; // l'ultimo conto usato può essere uno di quelli esclusi
  // In Modifica, una voce nascosta già usata dal movimento resta visibile e selezionata (lo fa chips()).
  const conti = A.tipo === "Trasferimento" ? tutti : tutti.filter(c => c !== inv);
  const visibili = l => l.filter(v => !v.nascosta).map(v => v.nome);
  let h = "", h2 = "", mesi = "";
  if (A.tipo === "Spesa") {
    const tl = recentFirst(visibili(S.set.spesa), "Spesa"), lungo = tl.length > 6;
    const vis = A.tipAll || !lungo ? tl : tl.slice(0, 5).concat(A.tip && !tl.slice(0, 5).includes(A.tip) ? [A.tip] : []);
    const altre = lungo ? `<button type="button" class="chip more" data-act="tipAll" aria-expanded="${!!A.tipAll}">${A.tipAll ? "Meno" : "Altre " + (tl.length - vis.length)}</button>` : "";
    h += `<div class="field"><span class="lab">Pagato con</span>${chips(conti, A.conto, "conto")}</div>`;
    h += `<div class="field"><span class="lab">Tipologia</span>${chips(vis, A.tip, "tip", altre)}</div>`;
    h2 += `<div class="field"><span class="lab">Bisogno o desiderio?</span><div class="seg two">${CATEGORIE.map((c, i) => `<button type="button" data-k="cat" data-v="${esc(c)}" aria-pressed="${A.cat === c}"><i class="sw ${i ? "des" : ""}" style="width:9px;height:9px;background:var(${i ? "--s2" : "--s1"})"></i>${esc(c)}</button>`).join("")}</div></div>`;
    mesi = `<div class="field"><span class="lab">Quanti mesi copre? (solo per i grafici)</span><div class="seg five">${(["1", "2", "3", "6", "12"].includes(A.mesi) ? ["1", "2", "3", "6", "12"] : ["1", "2", "3", "6", "12", A.mesi]).map(n => `<button type="button" data-k="mesi" data-v="${n}" aria-pressed="${A.mesi === n}">${n}</button>`).join("")}</div></div>`;
  } else if (A.tipo === "Entrata") {
    h += `<div class="field"><span class="lab">Arrivato su</span>${chips(conti, A.conto, "conto")}</div>`;
    h += `<div class="field"><span class="lab">Da chi</span>${chips(recentFirst(visibili(S.set.entrata), "Entrata"), A.tip, "tip")}</div>`;
  } else {
    h += `<div class="field"><span class="lab">Da</span>${chips(conti, A.da, "da")}</div>`;
    h += `<div class="field"><span class="lab">A</span>${chips(conti, A.a, "a")}</div>`;
  }
  $("#addFields").innerHTML = h;
  $("#addFields2").innerHTML = h2;
  $("#addMesi").innerHTML = mesi;
  $$("#addFields [data-act=tipAll]").forEach(b => b.onclick = () => { A.tipAll = !A.tipAll; fields(); });
  $$("#addFields [data-k], #addFields2 [data-k], #addMesi [data-k]").forEach(b => b.onclick = () => { A[b.dataset.k] = b.dataset.v; fields(); });
}
function closeAdd() { window.visualViewport?.removeEventListener("resize", fitSheet); window.visualViewport?.removeEventListener("scroll", fitSheet); $("#overlay").innerHTML = ""; document.body.style.overflow = ""; EDIT = null; if (OPENER && OPENER.isConnected) OPENER.focus?.({ preventScroll: true }); OPENER = null; }
async function saveAdd() {
  const err = $("#addErr"); err.textContent = "";
  const amtRaw = $("#amt").value, imp = parseInputAmount(amtRaw);
  const dRaw = $("#addDate").value, d = fromIso(dRaw || isoDate(new Date()));
  const desc = $("#addDesc").value.trim();
  if (!(imp > 0)) { err.textContent = "Scrivi un importo maggiore di zero."; return; }
  const ds = sheetDate(d);
  let rows;
  if (A.tipo === "Trasferimento") {
    if (!A.da || !A.a) { err.textContent = "Scegli il conto di partenza e quello di arrivo."; return; }
    if (A.da === A.a) { err.textContent = "I due conti devono essere diversi."; return; }
    rows = [[ds, "Spesa", "Trasferimenti", imp, "Bisogno", A.da, desc || "Verso " + A.a], [ds, "Entrata", "Trasferimenti", imp, "", A.a, desc || "Da " + A.da]];
  } else {
    if (!A.tip) { err.textContent = A.tipo === "Spesa" ? "Scegli una tipologia." : "Scegli da chi arriva."; return; }
    if (!A.conto) { err.textContent = "Scegli il conto."; return; }
    const mesi = A.tipo === "Spesa" && +A.mesi > 1 ? " [" + A.mesi + " mesi]" : "";
    rows = [[ds, A.tipo, A.tip, imp, A.tipo === "Spesa" ? A.cat : "", A.conto, (desc + mesi).trim()]];
  }
  if (EDIT) return saveEdit(EDIT, rows);
  const last = store.get("ca-last") || {};
  if (A.tipo === "Trasferimento") { last.da = A.da; last.a = A.a; } else last[A.tipo] = A.conto;
  store.set("ca-last", last);
  const ops = [{ range: "Movimenti!A:G", rows }];
  // Senza rete o senza accesso valido: in coda sul telefono, parte da sola appena possibile.
  if (!navigator.onLine || !token()) { closeAdd(); queueSave(ops); return; }
  const btn = $("#saveAdd"); btn.disabled = true; btn.textContent = "Salvo…";
  try {
    const p = await append("Movimenti!A:G", rows);
    closeAdd();
    const m = (p?.updates?.updatedRange || "").match(/![A-Z]+(\d+):[A-Z]+(\d+)/);
    const what = A.tipo === "Trasferimento" ? "Trasferimento di " + eur(imp) + " salvato" : A.tipo + " di " + eur(imp) + " salvata";
    const written = rows.map((r, i) => ({ row: +m?.[1] + i, d, tipo: r[1], tip: r[2], imp: r[3], cat: r[4], conto: r[5], desc: r[6] }));
    toast(what, m ? { label: "Annulla", run: () => undo(+m[1], +m[2], written) } : null);
    loadAll();
  } catch (e) {
    if (e instanceof AuthError || e.code === "offline") { closeAdd(); queueSave(ops); return; }
    btn.disabled = false; btn.textContent = "Salva";
    err.textContent = "Il foglio ha rifiutato il salvataggio: " + e.message;
  }
}
function queueSave(ops) {
  const it = { id: newId(), ops, done: 0, at: Date.now() };
  Q.add(it);
  render();
  if (navigator.onLine) { toast("Salvato sul telefono: rinnovo l'accesso a Google e lo invio"); setTimeout(() => login(true), 1200); }
  else toast("Sei offline: salvato sul telefono, lo invio appena torna la rete", { label: "Annulla", run: () => { Q.remove(it.id); render(); toast("Movimento tolto dalla coda"); } });
}
async function undo(r1, r2, written) {
  try {
    // Come per Elimina: prima controllo che quelle righe siano ancora il movimento appena scritto.
    await checkRows(written);
    await api(":batchUpdate", { method: "POST", body: JSON.stringify({ requests: [{ deleteDimension: { range: { sheetId: SHEET.mov, dimension: "ROWS", startIndex: r1 - 1, endIndex: r2 } } }] }) });
    toast("Movimento eliminato dal foglio");
  } catch (e) { toast(e.code === "changed" ? "Il foglio è cambiato nel frattempo: non ho toccato niente, eliminalo dal foglio." : "Non sono riuscito ad annullare: eliminalo dal foglio."); }
  loadAll();
}

/* ---------- dettaglio, modifica, eliminazione ----------
   Le righe sono indicate dal numero di riga letto all'ultimo aggiornamento. Prima di scrivere
   rileggo quelle righe dal foglio: se nel frattempo sono cambiate (es. modifiche dal computer)
   non tocco niente, così non rischio di cambiare o cancellare il movimento sbagliato. */
let EDIT = null;
const partsOf = m => m.kind === "tr" ? m.parts : [m];
function detailRows(m) {
  const n = m.kind === "tr" ? 1 : spreadOf(m);
  const desc = m.kind === "tr" ? m.desc : ""; // negli altri casi la descrizione è il titolo del foglio
  const r = [["Data", dayLabel(m.d) + " " + m.d.getFullYear()]];
  if (m.kind === "tr") r.push(["Da", m.da], ["A", m.a]);
  else {
    r.push(["Tipo", m.tipo], ["Tipologia", m.tip]);
    if (m.tipo === "Spesa" && m.cat && !isTr(m)) r.push(["Categoria", m.cat]);
    r.push([m.tipo === "Spesa" ? "Pagato con" : "Arrivato su", m.conto]);
    if (n > 1) r.push(["Nei grafici", "diviso su " + n + " mesi"]);
  }
  return r.map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join("")
    + (desc ? `<div class="long"><span>Descrizione</span><p>${esc(desc)}</p></div>` : "");
}
function openDetail(m) {
  if (!m) return;
  OPENER = document.activeElement;
  const inc = m.kind !== "tr" && m.tipo === "Entrata";
  const dsc = m.kind === "tr" ? "" : cleanDesc(m.desc);
  const title = dsc || (m.kind === "tr" || isTr(m) ? "Trasferimento" : m.tip);
  $("#overlay").innerHTML = `<div class="scrim" id="scrim"></div>
  <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="detT"><div class="sheet-in">
    <div class="grab" aria-hidden="true"></div>
    <div class="row" style="align-items:center"><h2 class="h1" id="detT" style="font-size:${title.length > 60 ? 17 : 22}px;overflow-wrap:anywhere">${esc(title)}</h2></div>
    <span class="big ${isTr(m) || m.kind === "tr" ? "" : inc ? "pos" : "out"}" style="font-size:36px">${m.kind === "tr" ? "" : inc ? "+" : "−"}${eur(m.imp)}</span>
    <div class="det">${detailRows(m)}</div>
    ${isOrphanTr(m) && !m.pending ? `<span class="sub" role="note">Manca l'altra metà di questo trasferimento (${m.tipo === "Spesa" ? "l'entrata sul conto di arrivo" : "l'uscita dal conto di partenza"}). Se è un doppione, eliminalo; altrimenti aggiungi il trasferimento completo e poi elimina questo.</span>` : ""}
    ${m.pending ? `<span class="sub">In attesa di invio al foglio: potrai modificarlo o eliminarlo dopo l'invio.</span>`
      : `<span class="err" id="detErr" role="alert"></span>
    <button class="btn" id="editMv">Modifica</button>`}
    <button class="btn ghost" id="closeAdd">Chiudi</button>
    ${m.pending ? "" : `<button class="btn danger" id="delMv" style="margin-top:14px">Elimina</button>`}
  </div></div>`;
  document.body.style.overflow = "hidden";
  $("#scrim").onclick = closeAdd; $("#closeAdd").onclick = closeAdd;
  if (m.pending) return;
  $("#editMv").onclick = () => {
    const f = m.kind === "tr"
      ? { A: { tipo: "Trasferimento", da: m.da, a: m.a }, desc: m.desc }
      : { A: { tipo: m.tipo, tip: m.tip, cat: m.cat || "Bisogno", conto: m.conto, mesi: String(spreadOf(m)) }, desc: cleanDesc(m.desc) };
    openAdd({ ...f, amt: fmt2(m.imp), date: isoDate(m.d), edit: m });
  };
  const del = $("#delMv");
  $("#closeAdd")?.focus({ preventScroll: true });
  let armedAt = 0;
  del.onclick = () => {
    // Primo tocco: chiede conferma. Secondo tocco: elimina.
    // Un doppio tap veloce non conta: serve un secondo tocco dopo almeno mezzo secondo, e la conferma scade dopo 4 secondi.
    if (!del.classList.contains("armed")) {
      del.classList.add("armed"); del.textContent = "Tocca di nuovo per eliminare"; armedAt = Date.now();
      setTimeout(() => { if (del.isConnected && !del.disabled) { del.classList.remove("armed"); del.textContent = "Elimina"; } }, 4000);
      return;
    }
    if (Date.now() - armedAt < 600) return;
    deleteMv(m);
  };
}
async function checkRows(parts) {
  const ranges = parts.map(p => "ranges=" + encodeURIComponent("Movimenti!A" + p.row + ":G" + p.row)).join("&");
  const res = await api("/values:batchGet?" + ranges + "&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER");
  const same = res.valueRanges.every((vr, i) => {
    const r = (vr.values || [])[0] || [], p = parts[i], d = toDate(r[0]);
    // Come testo: una descrizione tipo "2024" torna dal foglio come numero.
    const s = x => String(x ?? "");
    return d && d.getTime() === p.d.getTime() && s(r[1]) === s(p.tipo) && s(r[2]) === s(p.tip) && s(r[4]) === s(p.cat) && Math.abs(num(r[3]) - p.imp) < 0.005 && s(r[5]) === s(p.conto) && s(r[6]) === s(p.desc);
  });
  if (!same) { const e = new Error("changed"); e.code = "changed"; throw e; }
}
function writeError(e) {
  if (e instanceof AuthError) return "L'accesso a Google è scaduto: chiudi, tocca aggiorna nella Home e riprova.";
  if (e.code === "offline") return "Serve la connessione per modificare il foglio.";
  if (e.code === "changed") { closeAdd(); loadAll(); toast("Il movimento nel foglio è cambiato: ho ricaricato i dati, riaprilo e riprova"); return ""; }
  return "Il foglio ha rifiutato la modifica: " + e.message;
}
async function deleteMv(m) {
  const err = $("#detErr"), del = $("#delMv"); err.textContent = "";
  if (!navigator.onLine) { err.textContent = "Serve la connessione per eliminare."; return; }
  del.disabled = true; del.textContent = "Elimino…";
  try {
    const parts = partsOf(m);
    await checkRows(parts);
    // Dalla riga più in basso, così le altre non cambiano numero.
    const requests = parts.map(p => p.row).sort((a, b) => b - a).map(r => ({ deleteDimension: { range: { sheetId: SHEET.mov, dimension: "ROWS", startIndex: r - 1, endIndex: r } } }));
    await api(":batchUpdate", { method: "POST", body: JSON.stringify({ requests }) });
    closeAdd(); toast((m.kind === "tr" ? "Trasferimento" : "Movimento") + " eliminato"); loadAll();
  } catch (e) {
    del.disabled = false; del.classList.remove("armed"); del.textContent = "Elimina";
    err.textContent = writeError(e);
  }
}
async function saveEdit(m, rows) {
  const err = $("#addErr"), btn = $("#saveAdd");
  if (!navigator.onLine) { err.textContent = "Serve la connessione per salvare le modifiche."; return; }
  btn.disabled = true; btn.textContent = "Salvo…";
  try {
    const parts = partsOf(m);
    await checkRows(parts);
    // Trasferimento con descrizione non toccata: ogni riga tiene il suo testo originale.
    if (m.kind === "tr" && $("#addDesc").value.trim() === m.desc) rows.forEach((r, i) => r[6] = parts[i].desc);
    const data = parts.map((p, i) => ({ range: "Movimenti!A" + p.row + ":G" + p.row, values: [rows[i]] }));
    await api("/values:batchUpdate", { method: "POST", body: JSON.stringify({ valueInputOption: "USER_ENTERED", data }) });
    closeAdd(); toast("Modifiche salvate"); loadAll();
  } catch (e) {
    btn.disabled = false; btn.textContent = "Salva modifiche";
    err.textContent = writeError(e);
  }
}

/* ---------- PAC ---------- */
async function savePac(ev) {
  ev.preventDefault();
  const err = $("#pacErr"); err.textContent = "";
  const d = $("#pacDate").value ? fromIso($("#pacDate").value) : new Date(), ds = sheetDate(d);
  const e = pacEtf(), aRaw = $("#pacAmt").value.trim(), qRaw = $("#pacQ").value.trim();
  const imp = parseInputAmount(aRaw), q = parseQuote(qRaw);
  // Un campo compilato ma non leggibile non si scarta in silenzio: si avvisa.
  if (!(imp > 0)) { err.textContent = aRaw ? "Importo non valido." : "Inserisci l'importo."; return; }
  if (qRaw && !(q > 0)) { err.textContent = "Quote non valide: scrivi solo il numero, per esempio 0,5."; return; }
  const rows = [[ds, e.nome, imp, q > 0 ? q : "", q > 0 ? Math.round(imp / q * 100) / 100 : "", ""]];
  const tot = imp, ops = [{ range: "PAC!A:F", rows }];
  if ($("#pacTr").checked) ops.push({ range: "Movimenti!A:G", rows: [[ds, "Spesa", "Trasferimenti", tot, "Bisogno", S.set.kv.conto_pac, "PAC verso " + S.set.kv.conto_inv], [ds, "Entrata", "Trasferimenti", tot, "", S.set.kv.conto_inv, "PAC da " + S.set.kv.conto_pac]] });
  // Lo passo sempre dalla coda: se la rete cade tra le due scritture, la seconda riparte senza ripetere la prima.
  const it = { id: newId(), ops, done: 0, at: Date.now() };
  Q.add(it);
  S.pacForm = false;
  if (!navigator.onLine || !token()) { render(); queueToast(); return; }
  const btn = $("#pacSave"); btn.disabled = true; btn.textContent = "Salvo…";
  await flush();
  if (!Q.all().some(x => x.id === it.id)) { toast("Versamento di " + eur(tot) + " registrato"); loadAll(); }
  else { render(); queueToast(); }
}
function queueToast() {
  if (navigator.onLine) { toast("Salvato sul telefono: rinnovo l'accesso a Google e lo invio"); setTimeout(() => login(true), 1200); }
  else toast("Sei offline: salvato sul telefono, lo invio appena torna la rete");
}
async function saveVal(ev) {
  ev.preventDefault();
  const err = $("#valErr"); err.textContent = "";
  const q = parseQuote($("#quoteIn").value);
  if (!(q > 0)) { err.textContent = "Scrivi il numero di quote, per esempio 1,164669."; return; }
  const btn = $("#valSave"); btn.disabled = true; btn.textContent = "Salvo…";
  try {
    await api("/values/" + encodeURIComponent("Impostazioni!M" + CORE.kvRow("quote")) + "?valueInputOption=RAW", { method: "PUT", body: JSON.stringify({ values: [[q]] }) });
    S.valForm = false; toast("Quote aggiornate"); loadAll();
  } catch (e) {
    btn.disabled = false; btn.textContent = "Salva quote";
    err.textContent = e instanceof AuthError ? "L'accesso a Google è scaduto: tocca aggiorna nella Home e riprova." : "Non ho potuto salvare: " + e.message;
  }
}

/* ---------- avvio ---------- */
$$(".tab").forEach(t => t.addEventListener("click", () => go(t.dataset.tab)));
$("#openAdd").addEventListener("click", () => openAdd());
document.addEventListener("keydown", e => {
  if (!$("#overlay").innerHTML) return;
  if (e.key === "Escape") { closeAdd(); return; }
  if (e.key !== "Tab") return;
  const f = $$(".sheet button:not([disabled]), .sheet input, .sheet summary").filter(x => x.offsetParent !== null);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (!$(".sheet").contains(document.activeElement)) { e.preventDefault(); first.focus(); }
  else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  if (Q.all().length || (S.loadedAt && Date.now() - S.loadedAt > 5 * 60 * 1000)) loadAll();
});
window.addEventListener("online", () => { if (S.error && S.error.code === "offline") S.error = null; render(); if (token() || sheetId()) ensureSheet(); });
window.addEventListener("offline", () => render());
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

const r = handleRedirect();
if (r && r.ok) store.set("ca-known", true);
const cached = store.get("ca-cache");
if (cached && cached.raw && cached.raw.imp) { try { apply(cached.raw); S.loadedAt = cached.at; } catch {} }
if (r && r.error) {
  store.del("ca-token");
  // Rinnovo silenzioso non riuscito (sessione Google scaduta o più account): serve un accesso con un tocco.
  if (["interaction_required", "login_required", "consent_required", "account_selection_required"].includes(r.error)) S.error = { code: "reauth" };
  else S.error = { code: r.error === "access_denied" ? "access_denied" : "auth", message: "accesso non riuscito (" + r.error + ")" };
}
render();
store.del("ca-draft");
if (token()) ensureSheet();
else if (store.get("ca-known") && !(r && r.error) && navigator.onLine) login(true);
})();
