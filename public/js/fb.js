// Camada Firebase do EsquentaRadio: login, saldo, fila e pedidos.
// Sem Cloud Functions: as regras do Firestore (firestore.rules) fazem a checagem.
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import { getFirestore, doc, collection, getDoc, onSnapshot, serverTimestamp, writeBatch, query, where, setDoc } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";
import { firebaseConfig, YOUTUBE_KEY } from "./config.js";
import { brCode } from "./pix.js";

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

// Preço fixo por tipo (igual às regras): grátis 0 (1 a cada 5 min), topo 1, tocar agora 3, derrubar 5.
export const CUSTO = { gratis: 0, topo: 1, tocarAgora: 3, derrubar: 5 };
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
 * Pede uma música. Grátis: 1 a cada 5 minutos, fim da fila.
 * Pago: desconta o preço e cria a música no mesmo lote (as regras conferem o valor).
 */
export async function pedirMusica(usuario, video, tipo) {
  if (!usuario?.uid) throw new Error("Entra na sua conta antes de pedir.");
  const custo = CUSTO[tipo];
  if (custo === undefined) throw new Error("Tipo de pedido inválido.");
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
  lote.set(doc(collection(db, "fila")), {
    ...video, uid: usuario.uid, apelido: usuario.apelido || "Cliente", tipo: "cliente", custo,
    prioridade: custo > 0 ? 1 : 0, ordem: Date.now(), status: "na_fila", criadoEm: serverTimestamp(),
  });
  await lote.commit();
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
