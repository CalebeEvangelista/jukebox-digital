// Código do WhatsApp do EsquentaRadio. Roda no Morpheus, perto da ponte do WhatsApp.
// Fluxo: o cliente pede código -> gera 6 dígitos -> manda pela ponte -> o cliente digita -> libera o bônus.
// Só guarda o código em forma de hash, e só o Firebase Admin lê/escreve (as regras não se aplicam aqui).
import http from "node:http";
import { createHash, randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import admin from "firebase-admin";

const PORTA = Number(process.env.PORTA) || 8098;
const WHATSAPP_URL = process.env.WHATSAPP_URL || "";         // ex.: http://<ponte>/send
const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN || "";     // opcional
const ORIGENS = (process.env.ORIGENS || "https://calebeevangelista.github.io").split(",");
const SEGREDO = process.env.SEGREDO_CODIGO || "";            // sal do hash, obrigatório
if (!SEGREDO) { console.error("Defina SEGREDO_CODIGO."); process.exit(1); }

// Conta de serviço do Firebase: vem de uma variável (JSON) ou de um arquivo fora do repositório.
const chave = JSON.parse(process.env.FIREBASE_CHAVE || readFileSync(process.env.FIREBASE_CHAVE_ARQUIVO || "/dados/firebase.json", "utf8"));
admin.initializeApp({ credential: admin.credential.cert(chave), projectId: chave.project_id });
const db = admin.firestore();
const auth = admin.auth();
const { FieldValue } = admin.firestore;

const MIN_REENVIO = 60 * 1000;      // 1 minuto entre envios
const VALIDADE = 10 * 60 * 1000;    // 10 minutos
const MAX_TENT = 5;                 // tentativas por código
const MAX_DIA = 5;                  // códigos por dia, por cliente

const hash = (uid, codigo) => createHash("sha256").update(`${SEGREDO}:${uid}:${codigo}`).digest("hex");
const diaDeHoje = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10); // dia em Brasília

class Erro extends Error {
  constructor(status, msg) { super(msg); this.status = status; }
}

async function quemEh(req) {
  const t = (req.headers.authorization || "").replace(/^Bearer /, "");
  if (!t) throw new Erro(401, "Entra na sua conta antes.");
  try { return (await auth.verifyIdToken(t)).uid; }
  catch { throw new Erro(401, "Sua sessão venceu. Entra de novo."); }
}

async function enviar(uid) {
  const u = (await db.doc(`usuarios/${uid}`).get()).data();
  if (!u) throw new Erro(400, "Seu perfil ainda não existe.");
  if (u.whatsappVerificado) return { jaValidado: true };
  if (!WHATSAPP_URL) throw new Erro(503, "A validação pelo WhatsApp ainda não está ligada. Passa no caixa.");

  const codigo = String(randomInt(0, 1000000)).padStart(6, "0");
  const ref = db.doc(`codigos/${uid}`);
  await db.runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data() || {};
    const agora = Date.now();
    const hojeEnvios = d.dia === diaDeHoje() ? d.enviadosHoje || 0 : 0;
    if (d.ultimoEnvioEm && agora - d.ultimoEnvioEm < MIN_REENVIO) throw new Erro(429, "Espera 1 minuto para pedir outro código.");
    if (hojeEnvios >= MAX_DIA) throw new Erro(429, "Você já pediu muitos códigos hoje. Tenta amanhã ou passa no caixa.");
    tx.set(ref, { hash: hash(uid, codigo), expiraEm: agora + VALIDADE, tentativas: 0, ultimoEnvioEm: agora, dia: diaDeHoje(), enviadosHoje: hojeEnvios + 1 });
  });

  let r;
  try {
    r = await fetch(WHATSAPP_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(WHATSAPP_TOKEN ? { Authorization: `Bearer ${WHATSAPP_TOKEN}` } : {}) },
      body: JSON.stringify({ numero: "55" + u.whatsapp, texto: `EsquentaRadio: seu código é ${codigo}. Vale 10 minutos. Não passe para ninguém.` }),
      signal: AbortSignal.timeout(15000),
    });
  } catch { r = { ok: false }; }
  if (!r.ok) {
    await ref.update({ ultimoEnvioEm: 0 }); // não trava o próximo pedido por causa de uma falha da ponte
    throw new Erro(502, "Não consegui mandar o código agora. Tenta de novo em instantes.");
  }
  return { enviado: true };
}

async function validar(uid, codigo) {
  if (!/^\d{6}$/.test(String(codigo ?? ""))) throw new Erro(400, "O código tem 6 números.");
  const ref = db.doc(`codigos/${uid}`);
  const uref = db.doc(`usuarios/${uid}`);
  const out = await db.runTransaction(async (tx) => {
    const [s, us] = await Promise.all([tx.get(ref), tx.get(uref)]);
    const d = s.data();
    const u = us.data();
    if (!u) return { status: 400, msg: "Seu perfil ainda não existe." };
    if (u.whatsappVerificado) return { ok: true, bonus: 0, creditos: u.creditos || 0 };
    if (!d) return { status: 400, msg: "Pede um código novo." };
    if (Date.now() > d.expiraEm) return { status: 400, msg: "Esse código venceu. Pede outro." };
    if (d.tentativas >= MAX_TENT) return { status: 429, msg: "Muitas tentativas. Pede um código novo." };
    if (d.hash !== hash(uid, codigo)) {
      tx.update(ref, { tentativas: d.tentativas + 1 });
      return { status: 400, msg: "Código errado. Confere os números." };
    }
    const bonus = Number(u.bonusPendente) || 0;
    const creditos = (u.creditos || 0) + bonus;
    tx.update(uref, { whatsappVerificado: true, bonusPendente: 0, creditos, whatsappVerificadoEm: FieldValue.serverTimestamp() });
    if (bonus) tx.set(db.collection("transacoes").doc(), { uid, delta: bonus, motivo: "bonus_cadastro", criadoEm: FieldValue.serverTimestamp() });
    tx.delete(ref);
    return { ok: true, bonus, creditos };
  });
  if (!out.ok) throw new Erro(out.status, out.msg);
  return out;
}

const lerCorpo = (req) => new Promise((ok) => {
  let s = "";
  req.on("data", (c) => { s += c; if (s.length > 10000) req.destroy(); });
  req.on("end", () => { try { ok(JSON.parse(s || "{}")); } catch { ok({}); } });
});

const servidor = http.createServer(async (req, res) => {
  const origem = req.headers.origin;
  if (origem && ORIGENS.includes(origem)) { res.setHeader("Access-Control-Allow-Origin", origem); res.setHeader("Vary", "Origin"); }
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  if (req.method === "OPTIONS") return res.writeHead(204).end();
  try {
    if (req.method !== "POST") throw new Erro(405, "Use POST.");
    const uid = await quemEh(req);
    const corpo = await lerCorpo(req);
    let resposta;
    if (req.url === "/codigo/enviar") resposta = await enviar(uid);
    else if (req.url === "/codigo/validar") resposta = await validar(uid, corpo.codigo);
    else throw new Erro(404, "Não existe.");
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(resposta));
  } catch (e) {
    const status = e.status || 500;
    if (!e.status) console.error(e);
    res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify({ erro: status === 500 ? "Erro interno. Tenta de novo." : e.message }));
  }
});
servidor.listen(PORTA, () => console.log(`Código do WhatsApp na porta ${PORTA}`));
