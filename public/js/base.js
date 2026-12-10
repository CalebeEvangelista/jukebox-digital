// Base compartilhada do EsquentaRadio (cliente, ADM e TV). Não editar nas páginas.
// Fala com o servidor do Morpheus: chamadas em POST /api/call/<nome> (sessão por cookie)
// e dados em tempo real por um único EventSource em /api/stream.
import qrcode from "./vendor/qrcode.mjs";

/** Chama uma operação do servidor. Lança Error com .message em português e .code. */
export async function call(nome, dados = {}) {
  let r;
  try {
    r = await fetch(`/api/call/${encodeURIComponent(nome)}`, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify(dados ?? {}) });
  } catch {
    throw Object.assign(new Error("Sem conexão com o servidor. Confira o Wi-Fi da loja."), { code: "unavailable" });
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.erro) throw Object.assign(new Error(j.erro?.message || "Não deu certo agora. Tenta de novo."), { code: j.erro?.code || "internal" });
  return j.resultado;
}

// ---- tempo real ----
const escutas = new Map(); // chave -> { nome, params, cb, err }
const conexao = new Set();
let fonteSSE = null, sid = null, contador = 0, online = false;
function avisarConexao(v) { online = v; conexao.forEach((cb) => { try { cb(v); } catch { /* escuta da tela */ } }); }
async function postar(caminho, corpo) {
  const r = await fetch(caminho, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify(corpo) });
  if (r.status === 410) { sid = null; fonteSSE?.close(); fonteSSE = null; conectar(); }
}
function assinar(chave, e) { if (sid) postar("/api/sub", { sid, chave, nome: e.nome, params: e.params }).catch(() => {}); }
function conectar() {
  if (fonteSSE) return;
  fonteSSE = new EventSource("/api/stream");
  fonteSSE.addEventListener("ola", (ev) => {
    sid = JSON.parse(ev.data).sid;
    avisarConexao(true);
    for (const [chave, e] of escutas) assinar(chave, e);
  });
  fonteSSE.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    const e = escutas.get(m.chave);
    if (!e) return;
    if (m.erro) e.err?.(Object.assign(new Error(m.erro.message), { code: m.erro.code }));
    else e.cb(m.valor);
  };
  // O EventSource reconecta sozinho; ao voltar, o "ola" reassina tudo.
  fonteSSE.onerror = () => { sid = null; avisarConexao(false); };
}
/** Escuta um dado do servidor (nomes em servidor/src/escutas.js). Retorna a função de cancelar. */
export function ouvir(nome, params, cb, err) {
  const chave = `e${++contador}`;
  const e = { nome, params: params || {}, cb, err };
  escutas.set(chave, e);
  conectar();
  assinar(chave, e);
  return () => { escutas.delete(chave); if (sid) postar("/api/unsub", { sid, chave }).catch(() => {}); };
}
/** Avisa quando a conexão em tempo real cai ou volta (true/false). */
export function ouvirConexao(cb) { conexao.add(cb); if (fonteSSE) cb(online); return () => conexao.delete(cb); }

// ---- conta ----
/** Quem está logado neste aparelho: { uid, admin, cliente, adminNome, email, haAdmins, whatsappLigado }. */
export const eu = () => call("eu");
export async function sair() { await call("sair"); }

/** QR code em SVG (texto qualquer: link do app ou Pix copia e cola). */
export function qrSvg(texto, { cor = "#121110", fundo = "#FFFFFF", margem = 2 } = {}) {
  const q = qrcode(0, "M");
  q.addData(String(texto || " "));
  q.make();
  const n = q.getModuleCount(), t = n + margem * 2;
  let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + margem} ${y + margem}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${t} ${t}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="${t}" height="${t}" fill="${fundo}"/><path d="${d}" fill="${cor}"/></svg>`;
}
/** Endereço que o cliente abre no celular (config.urlApp ou o próprio servidor). */
export const urlDoApp = (config) => (config?.urlApp || location.origin).replace(/\/+$/, "") + "/";

export const CONFIG_PADRAO = {
  minutosEntreGratis: 5, maxGratisNaFilaPorPessoa: 0, maxPagasSeguidas: 3, duracaoMaxSeg: 480,
  janelaRepeticaoMin: 60, filaMax: 30, bonusCadastro: 10, palavrasBloqueadas: [],
  pacotesPix: [5, 10, 20, 50], pixHabilitado: false, playlistAtiva: "auto_semana",
  urlApp: "", nomeCasa: "Esquenta do Povo", volumeMax: 100,
  pixChave: "", pixNome: "ESQUENTA DO POVO", pixCidade: "CAMPINA GRANDE", pixMaximo: 200,
};

/** Escuta config/geral já mesclada com os padrões. Retorna a função de cancelar. */
export function ouvirConfig(cb, err) { return ouvir("config", {}, (v) => cb({ ...CONFIG_PADRAO, ...(v || {}) }), err); }
/** Escuta player/estado. */
export function ouvirEstado(cb, err) { return ouvir("estado", {}, cb, err); }
/** Fila na ordem do servidor (prioridade desc, ordem asc). */
export function ouvirFila(cb, err) { return ouvir("fila", {}, cb, err); }

/** Metadados de cada tipo de pedido (texto e classe do selo em marca.css). */
export const TIPOS = {
  gratis:   { nome: "Grátis",      preco: 0, selo: "selo selo-gratis",   curto: "Grátis",      efeito: "Vai pro fim da fila · 1 a cada 5 min" },
  topo:     { nome: "Topo",        preco: 1, selo: "selo selo-topo",     curto: "Topo 1cr",    efeito: "Passa na frente das grátis (sem garantia de ser a próxima)" },
  agora:    { nome: "Tocar agora", preco: 3, selo: "selo selo-agora",    curto: "🛡️ 3cr",      efeito: "Corta a música atual e toca na hora · só um 5 corta a sua" },
  derrubar: { nome: "Derrubar",    preco: 5, selo: "selo selo-derrubar", curto: "⚔️ 5cr",      efeito: "Corta até quem pagou 3 · ninguém corta a sua" },
  casa:     { nome: "Da casa",     preco: 0, selo: "selo selo-casa",     curto: "Da casa",     efeito: "Playlist da casa" },
  adm:      { nome: "Balcão",      preco: 0, selo: "selo selo-casa",     curto: "Balcão",      efeito: "Inserida pelo balcão" },
};

const ms = (t) => (t ? (typeof t.toMillis === "function" ? t.toMillis() : (t instanceof Date ? t.getTime() : Number(t))) : 0);
export const millis = ms;

/** Segundo atual da música tocando, estimado a partir do último batimento do player. */
export function tempoAtual(estado, agora = Date.now()) {
  if (!estado || !estado.item) return 0;
  let s = Number(estado.segundoAtual) || 0;
  const base = ms(estado.atualizadoEm) || ms(estado.ultimoSinalEm);
  if (!estado.pausado && base) s += Math.max(0, (agora - base) / 1000);
  const d = Number(estado.item.duracaoSeg) || 0;
  return d ? Math.min(s, d) : s;
}

/** Espera estimada (segundos) de cada item da fila ordenada (prioridade desc, ordem asc). */
export function esperas(estado, fila, agora = Date.now()) {
  const dur = (x) => Number(x?.duracaoSeg) || 240;
  let acc = estado?.item ? Math.max(0, dur(estado.item) - tempoAtual(estado, agora)) : 0;
  return fila.map((it) => { const e = acc; acc += dur(it); return e; });
}

/** Ordena itens na_fila como o servidor (prioridade desc, ordem asc). */
export function ordenarFila(itens) {
  return [...itens].sort((a, b) => (b.prioridade - a.prioridade) || (a.ordem - b.ordem));
}

export const mmss = (seg) => { seg = Math.max(0, Math.round(seg || 0)); return `${Math.floor(seg / 60)}:${String(seg % 60).padStart(2, "0")}`; };
export const esperaTexto = (seg) => (seg < 60 ? "agora" : `~${Math.round(seg / 60)} min`);
export const reais = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const thumb = (videoId) => `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;

/** Extrai o videoId de um link do YouTube (ou null). */
export function videoIdDoLink(txt) {
  const s = String(txt || "").trim();
  const m = s.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|music\.youtube\.com\/watch\?(?:.*&)?v=)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : (/^[A-Za-z0-9_-]{11}$/.test(s) ? s : null);
}

/** Toast simples (usa .toast de marca.css). */
export function avisar(msg, tipo = "info", ms = 3500) {
  let box = document.querySelector(".toasts");
  if (!box) { box = document.createElement("div"); box.className = "toasts"; document.body.appendChild(box); }
  const t = document.createElement("div"); t.className = `toast toast-${tipo}`; t.textContent = msg;
  box.appendChild(t); setTimeout(() => t.remove(), ms);
}
