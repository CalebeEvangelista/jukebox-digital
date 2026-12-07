// Base compartilhada do EsquentaRadio (cliente, ADM e TV). Não editar nas páginas.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, connectAuthEmulator } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, connectFirestoreEmulator, doc, onSnapshot } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { getFunctions, connectFunctionsEmulator, httpsCallable } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js";
import { firebaseConfig } from "./firebase-config.js";

export const SDK = "https://www.gstatic.com/firebasejs/10.14.1";
export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const fns = getFunctions(app, "southamerica-east1");

const host = location.hostname;
export const EMULADOR = host === "localhost" || host === "127.0.0.1" || new URLSearchParams(location.search).has("emu");
if (EMULADOR) {
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, host, 8080);
  connectFunctionsEmulator(fns, host, 5001);
}

/** Chama uma Cloud Function callable. Lança Error com .message em português e .code. */
export async function call(nome, dados = {}) {
  try {
    const r = await httpsCallable(fns, nome)(dados);
    return r.data;
  } catch (e) {
    const err = new Error(e?.message || "Não deu certo agora. Tenta de novo.");
    err.code = (e?.code || "").replace("functions/", "");
    throw err;
  }
}

export const CONFIG_PADRAO = {
  minutosEntreGratis: 5, maxGratisNaFilaPorPessoa: 0, maxPagasSeguidas: 3, duracaoMaxSeg: 480,
  janelaRepeticaoMin: 60, filaMax: 30, bonusCadastro: 10, palavrasBloqueadas: [],
  pacotesPix: [5, 10, 20, 50], pixHabilitado: false, playlistAtiva: "auto_semana",
  urlApp: "", nomeCasa: "Esquenta do Povo", volumeMax: 100,
};

/** Escuta config/geral já mesclada com os padrões. Retorna a função de cancelar. */
export function ouvirConfig(cb) {
  return onSnapshot(doc(db, "config", "geral"), (s) => cb({ ...CONFIG_PADRAO, ...(s.exists() ? s.data() : {}) }),
    () => cb({ ...CONFIG_PADRAO }));
}
/** Escuta player/estado. */
export function ouvirEstado(cb) {
  return onSnapshot(doc(db, "player", "estado"), (s) => cb(s.exists() ? s.data() : null));
}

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
