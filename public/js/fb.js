// Camada Firebase do EsquentaRadio: login, saldo, fila e pedidos.
// Sem Cloud Functions: as regras do Firestore (firestore.rules) fazem a checagem.
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import { getFirestore, doc, collection, getDoc, onSnapshot, serverTimestamp, writeBatch, query, where, setDoc, increment, updateDoc } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";
import { firebaseConfig, YOUTUBE_KEY } from "./config.js";
import { brCode } from "./pix.js";

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

// Preço fixo por tipo (igual às regras): grátis 0 (1 a cada 5 min), topo 1, tocar agora 3, derrubar 5.
export const CUSTO = { gratis: 0, topo: 1, tocarAgora: 3, derrubar: 5 };
// Prioridade fixa por tipo (igual às regras): quem paga mais toca antes.
const PRIORIDADE = { gratis: 0, topo: 1, tocarAgora: 5, derrubar: 5 };
const CINCO_MIN = 5 * 60 * 1000;

// ---------- conta ----------
export function entrar(email, senha) {
  return signInWithEmailAndPassword(auth, email, senha);
}

export async function cadastrar({ apelido, email, senha, whatsapp }) {
  const numero = String(whatsapp || "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  if (!/^\d{10,11}$/.test(numero)) throw new Error("Confere o WhatsApp com DDD.");
  if (!String(apelido || "").trim()) throw new Error("Escolhe um apelido.");
  if (String(senha || "").length < 6) throw new Error("A senha precisa de pelo menos 6 caracteres.");
  const cred = await createUserWithEmailAndPassword(auth, email, senha);
  const uid = cred.user.uid;
  const lote = writeBatch(db);
  lote.set(doc(db, "emails", email.trim().toLowerCase()), { uid });
  lote.set(doc(db, "whatsapps", numero), { uid });
  lote.set(doc(db, "usuarios", uid), {
    apelido: apelido.trim(), email: email.trim().toLowerCase(), whatsapp: numero,
    creditos: 0, bonusPendente: 10, whatsappVerificado: false,
    ultimoGratisEm: null, favoritos: [], criadoEm: serverTimestamp(),
  });
  await lote.commit();
  return uid;
}

export const sair = () => signOut(auth);

/** Quem está logado: { uid, email, apelido, creditos, whatsappVerificado, bonusPendente, admin } ou null. */
export function ouvirEu(cb) {
  let parar = null;
  const parou = onAuthStateChanged(auth, async (user) => {
    parar?.();
    parar = null;
    if (!user) return cb(null);
    const admin = (await getDoc(doc(db, "admins", user.uid))).exists();
    parar = onSnapshot(doc(db, "usuarios", user.uid), (s) => {
      cb(s.exists() ? { uid: user.uid, email: user.email, admin, ...s.data() } : { uid: user.uid, email: user.email, admin, sem_perfil: true });
    }, (e) => cb({ erro: e.message }));
  });
  return () => { parou(); parar?.(); };
}

// ---------- dados em tempo real ----------
export function ouvirConfig(cb) {
  return onSnapshot(doc(db, "config", "geral"), (s) => cb(s.data() || {}));
}

/** A fila de quem está esperando, em ordem (prioridade, depois chegada). Ordenação no navegador: evita índice composto. */
export function ouvirFila(cb) {
  return onSnapshot(collection(db, "fila"), (snap) => {
    const itens = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((i) => i.status === "na_fila" || i.status === "tocando");
    itens.sort((a, b) => (b.prioridade ?? 0) - (a.prioridade ?? 0) || (a.ordem ?? 0) - (b.ordem ?? 0));
    cb(itens);
  }, () => cb([]));
}

// ---------- busca e link ----------
const ISO = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/;
const segundos = (iso) => { const m = ISO.exec(iso || ""); return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0; };

async function videosPorId(ids) {
  if (!ids.length) return [];
  const u = `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails&id=${ids.join(",")}&key=${YOUTUBE_KEY}`;
  const j = await (await fetch(u)).json();
  if (j.error) throw new Error("A busca está indisponível agora. Tenta o link do vídeo.");
  return (j.items || []).map((v) => ({
    videoId: v.id, titulo: v.snippet.title, canal: v.snippet.channelTitle,
    duracaoSeg: segundos(v.contentDetails.duration), thumbUrl: v.snippet.thumbnails?.medium?.url || `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`,
  }));
}

/** Procura pelo nome (cache de 24 h neste aparelho). Só vídeos de até 8 minutos. */
export async function buscarPorNome(termo) {
  const q = String(termo || "").trim();
  if (q.length < 2) throw new Error("Digita pelo menos 2 letras.");
  const chave = "busca:" + q.toLowerCase();
  const guardado = JSON.parse(localStorage.getItem(chave) || "null");
  if (guardado && Date.now() - guardado.em < 24 * 3600 * 1000) return guardado.itens;
  const u = `https://www.googleapis.com/youtube/v3/search?part=id&type=video&maxResults=10&q=${encodeURIComponent(q + " música")}&key=${YOUTUBE_KEY}`;
  const j = await (await fetch(u)).json();
  if (j.error) throw new Error("A busca está indisponível agora. Tenta o link do vídeo.");
  const ids = (j.items || []).map((i) => i.id.videoId).filter(Boolean);
  const itens = (await videosPorId(ids)).filter((v) => v.duracaoSeg > 0 && v.duracaoSeg <= 480);
  localStorage.setItem(chave, JSON.stringify({ em: Date.now(), itens }));
  return itens;
}

/** Extrai o id de um link do YouTube (ou aceita o id puro). */
export function videoIdDoLink(txt) {
  const s = String(txt || "").trim();
  const m = s.match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/) || s.match(/^([\w-]{11})$/);
  return m ? m[1] : null;
}

/** Busca um vídeo pelo link (oEmbed não precisa de chave) e confere a duração. */
export async function lerLink(link) {
  const id = videoIdDoLink(link);
  if (!id) throw new Error("Esse link não parece do YouTube.");
  const itens = await videosPorId([id]);
  if (!itens.length) throw new Error("Não achei esse vídeo. Ele pode ter sido removido.");
  if (itens[0].duracaoSeg > 480) throw new Error("Esse vídeo passa de 8 minutos. Escolhe outro.");
  return itens[0];
}

// ---------- pedido ----------
/**
 * Pede uma música. Preços e cortes ficam nas regras:
 *   grátis 0 (1 a cada 5 min, fim da fila) · topo 1 · tocar agora 3 · derrubar 5.
 * Tocar agora e derrubar cortam a música que está tocando (se ela custou até 3),
 * no mesmo lote do pagamento. A música cortada não é reembolsada.
 */
export async function pedirMusica(usuario, video, tipo, atual = null) {
  if (!usuario?.uid) throw new Error("Entra na sua conta antes de pedir.");
  const custo = CUSTO[tipo];
  if (custo === undefined) throw new Error("Tipo de pedido inválido.");
  const cortar = (tipo === "tocarAgora" || tipo === "derrubar") && atual?.status === "tocando" && (atual.custo ?? 0) <= 3;
  const lote = writeBatch(db);
  const uref = doc(db, "usuarios", usuario.uid);
  if (custo === 0) {
    const ultimo = usuario.ultimoGratisEm?.toMillis?.() ?? null;
    if (ultimo && Date.now() - ultimo < CINCO_MIN) {
      const falta = Math.ceil((CINCO_MIN - (Date.now() - ultimo)) / 60000);
      throw new Error(`O grátis libera de novo em ~${falta} min. Ou use 1 crédito pra entrar no topo.`);
    }
    lote.update(uref, { ultimoGratisEm: serverTimestamp() });
  } else {
    if ((usuario.creditos || 0) < custo) throw new Error(`Faltam créditos: precisa de ${custo}.`);
    lote.update(uref, { creditos: usuario.creditos - custo });
  }
  const novo = doc(collection(db, "fila"));
  lote.set(novo, {
    ...video, uid: usuario.uid, apelido: usuario.apelido || "Cliente", tipo: "cliente", custo,
    prioridade: PRIORIDADE[tipo], ordem: Date.now(), status: "na_fila", criadoEm: serverTimestamp(),
  });
  if (cortar) {
    lote.update(doc(db, "fila", atual.id), { status: "cortada", terminouEm: serverTimestamp(), cortadaPor: usuario.uid, pedidoCorte: novo.id });
  }
  await lote.commit();
  return { cortou: !!cortar };
}

// ---------- Pix manual ----------
/** Gera o Pix com o valor escolhido (BR Code) e grava o pagamento como pendente, para o caixa confirmar. */
export async function criarPix({ usuario, creditos, config }) {
  if (!usuario?.uid) throw new Error("Entra na sua conta antes.");
  if (!config.pixHabilitado || !config.pixChave) throw new Error("O Pix está desligado agora. Compre os créditos no caixa.");
  const max = Number(config.pixMaximo) || 200;
  const n = Math.floor(Number(creditos));
  if (!(n >= 1 && n <= max)) throw new Error(`Escolhe entre 1 e ${max} créditos.`);
  const ref = doc(collection(db, "pagamentos"));
  const txid = ("ER" + ref.id.slice(0, 20)).replace(/[^A-Za-z0-9]/g, "");
  const qrCode = brCode({ chave: config.pixChave, nome: config.pixNome, cidade: config.pixCidade, valor: n, txid });
  const expiraEm = Date.now() + 30 * 60 * 1000;
  await setDoc(ref, {
    uid: usuario.uid, apelido: usuario.apelido || "", whatsapp: usuario.whatsapp || "",
    valor: n, creditos: n, metodo: "pix", gateway: "manual", txid, qrCode,
    status: "pendente", criadoEm: serverTimestamp(), expiraEm, pagoEm: null, confirmadoPor: null,
  });
  return { id: ref.id, qrCode, valor: n, creditos: n, expiraEm };
}

/** Os pagamentos do próprio cliente, do mais novo para o mais antigo. */
export function ouvirMeusPagamentos(uid, cb) {
  return onSnapshot(query(collection(db, "pagamentos"), where("uid", "==", uid)), (snap) => {
    const lista = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    lista.sort((a, b) => (b.criadoEm?.toMillis?.() ?? b.expiraEm ?? 0) - (a.criadoEm?.toMillis?.() ?? a.expiraEm ?? 0));
    cb(lista);
  }, () => cb([]));
}

// ---------- balcão (administrador) ----------
const porRecente = (a, b) => (b.criadoEm?.toMillis?.() ?? b.expiraEm ?? 0) - (a.criadoEm?.toMillis?.() ?? a.expiraEm ?? 0);

export function ouvirTodosPagamentos(cb) {
  return onSnapshot(collection(db, "pagamentos"), (snap) => {
    cb(snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(porRecente).slice(0, 200));
  }, () => cb([]));
}

export function ouvirUsuarios(cb) {
  return onSnapshot(collection(db, "usuarios"), (snap) => {
    cb(snap.docs.map((d) => ({ uid: d.id, ...d.data() })).sort((a, b) => (a.apelido || "").localeCompare(b.apelido || "")));
  }, () => cb([]));
}

/** Confirma um Pix (ou venda) que chegou: marca como pago e credita o saldo no mesmo lote. */
export async function confirmarPagamento(pag, adminUid) {
  const lote = writeBatch(db);
  lote.update(doc(db, "pagamentos", pag.id), { status: "pago", pagoEm: serverTimestamp(), confirmadoPor: adminUid });
  lote.update(doc(db, "usuarios", pag.uid), { creditos: increment(pag.creditos) });
  lote.set(doc(collection(db, "transacoes")), { uid: pag.uid, delta: pag.creditos, motivo: pag.metodo === "dinheiro" ? "compra_dinheiro" : "compra_pix", pagamentoId: pag.id, adminUid, criadoEm: serverTimestamp() });
  await lote.commit();
}

export async function cancelarPagamento(pag, adminUid) {
  await updateDoc(doc(db, "pagamentos", pag.id), { status: "cancelado", canceladoEm: serverTimestamp(), canceladoPor: adminUid });
}

/** Valida o WhatsApp do cliente (conferido pelo atendente) e libera o bônus de cadastro. */
export async function validarWhatsapp(u, adminUid) {
  const bonus = Number(u.bonusPendente) || 0;
  const lote = writeBatch(db);
  lote.update(doc(db, "usuarios", u.uid), { whatsappVerificado: true, bonusPendente: 0, creditos: increment(bonus), whatsappVerificadoEm: serverTimestamp(), validadoPor: adminUid });
  if (bonus) lote.set(doc(collection(db, "transacoes")), { uid: u.uid, delta: bonus, motivo: "bonus_cadastro", adminUid, criadoEm: serverTimestamp() });
  await lote.commit();
}

/** Soma ou tira créditos (venda no balcão ou ajuste manual). */
export async function ajustarCreditos(uid, delta, motivo, adminUid, obs = "") {
  const n = Math.trunc(Number(delta));
  if (!n) throw new Error("Informe um valor diferente de zero.");
  const lote = writeBatch(db);
  lote.update(doc(db, "usuarios", uid), { creditos: increment(n) });
  lote.set(doc(collection(db, "transacoes")), { uid, delta: n, motivo, obs, adminUid, criadoEm: serverTimestamp() });
  await lote.commit();
}

/** Tira uma música da fila. Com reembolso, devolve o que foi pago. */
export async function vetarItem(item, adminUid, reembolso) {
  const lote = writeBatch(db);
  lote.update(doc(db, "fila", item.id), { status: "vetada", terminouEm: serverTimestamp(), cortadaPor: adminUid });
  if (reembolso && item.custo > 0) {
    lote.update(doc(db, "usuarios", item.uid), { creditos: increment(item.custo) });
    lote.set(doc(collection(db, "transacoes")), { uid: item.uid, delta: item.custo, motivo: "reembolso", itemId: item.id, adminUid, criadoEm: serverTimestamp() });
  }
  await lote.commit();
}

/** Encerra a música que está tocando (se houver) e começa a próxima (se houver). */
export async function tocarProxima(atual, proxima) {
  const lote = writeBatch(db);
  if (atual) lote.update(doc(db, "fila", atual.id), { status: "tocada", terminouEm: serverTimestamp() });
  if (proxima) lote.update(doc(db, "fila", proxima.id), { status: "tocando", iniciouEm: serverTimestamp() });
  await lote.commit();
}

export async function salvarConfig(dados) {
  await setDoc(doc(db, "config", "geral"), dados, { merge: true });
}
