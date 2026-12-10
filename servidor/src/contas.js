'use strict';

// Contas locais (sem Firebase Auth): e-mail + senha para cliente e equipe, sessão por cookie.
// Coleções: contas/{uid} {email, senhaHash}, emails/{email} {uid}, whatsapps/{numero} {uid},
// sessoes/{sha256(token)} {uid, criadoEm}, verificacoes/{uid} {codigoHash, expiraEm, tentativas, envios}.
// O bônus de cadastro só cai depois que o WhatsApp é validado (código no zap ou pelo balcão).
const { scryptSync, randomBytes, randomInt, createHash, timingSafeEqual } = require('node:crypto');
const { db, ref, timestamp, novoId } = require('./banco');
const { falhar, configurar } = require('./regras');
const { texto } = require('./acesso');
const { lancar } = require('./fila');
const whatsapp = require('./whatsapp');

const DIA = 86400000;
const sha = (s) => createHash('sha256').update(String(s)).digest('hex');

function hashSenha(senha) {
  const sal = randomBytes(16);
  return `scrypt$${sal.toString('hex')}$${scryptSync(senha, sal, 64).toString('hex')}`;
}
function conferirSenha(senha, guardado) {
  const [tipo, sal, hash] = String(guardado || '').split('$');
  if (tipo !== 'scrypt' || !sal || !hash) return false;
  const calc = scryptSync(String(senha), Buffer.from(sal, 'hex'), 64);
  const esperado = Buffer.from(hash, 'hex');
  return esperado.length === calc.length && timingSafeEqual(calc, esperado);
}
function email(valor) {
  const e = texto(valor, 'E-mail', 3, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) falhar('invalid-argument', 'Informe um e-mail válido.');
  return e;
}
function senha(valor) {
  if (typeof valor !== 'string' || valor.length < 6 || valor.length > 200) falhar('invalid-argument', 'A senha precisa ter pelo menos 6 caracteres.');
  return valor;
}
function numeroWhatsapp(valor) {
  let n = texto(valor, 'WhatsApp', 8, 25).replace(/\D/g, '');
  if (n.startsWith('55') && n.length > 11) n = n.slice(2);
  if (!/^\d{10,11}$/.test(n)) falhar('invalid-argument', 'Informe o WhatsApp com DDD.');
  return n;
}
function nascimento(valor) {
  if (valor == null || valor === '') return null;
  const s = texto(valor, 'Nascimento', 10, 10);
  const d = new Date(`${s}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== s || s > new Date().toISOString().slice(0, 10) || s < '1900-01-01') falhar('invalid-argument', 'Informe uma data de nascimento válida.');
  return s;
}

// ---- sessões ----
async function criarSessao(uid) {
  const token = randomBytes(32).toString('base64url');
  await ref('sessoes', sha(token)).set({ uid, criadoEm: timestamp() });
  return token;
}
function lerSessao(token) {
  if (!token || typeof token !== 'string' || token.length > 100) return null;
  const s = ref('sessoes', sha(token)).lerAgora();
  if (!s || s.criadoEm < Date.now() - 180 * DIA) return null;
  return ref('contas', s.uid).lerAgora() ? s.uid : null;
}
async function encerrarSessao(token) { if (token) await ref('sessoes', sha(token)).delete(); }
async function encerrarSessoesDe(uid, manter) {
  const lote = db.batch();
  for (const s of db.collection('sessoes').where('uid', '==', uid).lerAgora()) if (s.id !== manter) lote.delete(ref('sessoes', s.id));
  await lote.commit();
}

// ---- tentativas de login (em memória; zera ao reiniciar) ----
const erros = new Map();
function freio(chave) {
  const e = erros.get(chave);
  if (e && e.ate > Date.now()) falhar('resource-exhausted', 'Muitas tentativas. Espere alguns minutos e tente de novo.');
}
function errou(chave) {
  const e = erros.get(chave) || { n: 0, ate: 0 };
  e.n += 1;
  if (e.n >= 8) { e.ate = Date.now() + 10 * 60000; e.n = 0; }
  erros.set(chave, e);
}

async function entrar({ email: e, senha: s } = {}, ip = '') {
  const mail = email(e);
  freio(`${ip}|${mail}`);
  const indice = ref('emails', mail).lerAgora();
  const conta = indice && ref('contas', indice.uid).lerAgora();
  if (!conta || !conferirSenha(s, conta.senhaHash)) { errou(`${ip}|${mail}`); falhar('unauthenticated', 'E-mail ou senha não conferem.'); }
  erros.delete(`${ip}|${mail}`);
  return { uid: conta.id, token: await criarSessao(conta.id) };
}

// Cria a conta (e-mail único) dentro de uma transação já aberta.
function prepararConta(tx, { uid, mail, hash }) {
  tx.create(ref('emails', mail), { uid });
  tx.create(ref('contas', uid), { email: mail, senhaHash: hash, criadoEm: timestamp() });
}

async function cadastrar(d = {}) {
  const apelido = texto(d.apelido, 'Apelido', 2, 20);
  const mail = email(d.email);
  const zap = numeroWhatsapp(d.whatsapp);
  const nasc = nascimento(d.nascimento);
  if (typeof d.aceitaMarketing !== 'boolean') falhar('invalid-argument', 'Informe sua escolha de consentimento.');
  const hash = hashSenha(senha(d.senha));
  const uid = novoId();
  await db.runTransaction(async (tx) => {
    const [emailUsado, zapUsado, conf] = await Promise.all([tx.get(ref('emails', mail)), tx.get(ref('whatsapps', zap)), tx.get(ref('config', 'geral'))]);
    if (emailUsado.exists) falhar('already-exists', 'Este e-mail já tem cadastro. Entre com a sua senha.');
    if (zapUsado.exists) falhar('already-exists', 'Este WhatsApp já tem cadastro. Entre na conta dele ou fale com o balcão.');
    const config = configurar(conf.data());
    const em = timestamp();
    prepararConta(tx, { uid, mail, hash });
    tx.create(ref('whatsapps', zap), { uid });
    tx.create(ref('usuarios', uid), {
      nome: apelido, apelido, email: mail, whatsapp: zap, nascimento: nasc, fotoUrl: '',
      creditos: 0, bonusPendente: config.bonusCadastro, whatsappVerificado: false,
      ultimoGratisEm: null, bloqueado: false, criadoEm: em, favoritos: [], perfilCompleto: true,
      consentimentoMarketing: { aceito: d.aceitaMarketing, em, versaoTexto: 'v1' },
      ultimoAcessoEm: em, visitas: 1,
    });
  });
  const token = await criarSessao(uid);
  let codigoEnviado = false;
  try { codigoEnviado = (await enviarCodigo(uid)).enviado; } catch { /* Sem zap agora: o cliente pede de novo ou o balcão valida. */ }
  return { uid, token, codigoEnviado };
}

// ---- validação do WhatsApp ----
async function enviarCodigo(uid) {
  const usuario = ref('usuarios', uid).lerAgora();
  if (!usuario) falhar('not-found', 'Cadastro não encontrado.');
  if (usuario.whatsappVerificado) return { enviado: false, jaValidado: true };
  if (!whatsapp.ligado()) falhar('failed-precondition', 'O código pelo WhatsApp ainda não está ligado. Peça ao balcão para validar seu cadastro.');
  const v = ref('verificacoes', uid).lerAgora() || {};
  const agora = Date.now();
  const envios = (v.envios || []).filter((t) => t > agora - DIA);
  if (envios.length && envios.at(-1) > agora - 60000) falhar('resource-exhausted', 'Espere um minuto para pedir outro código.');
  if (envios.length >= 5) falhar('resource-exhausted', 'Muitos códigos hoje. Fale com o balcão para validar.');
  const codigo = String(randomInt(0, 1000000)).padStart(6, '0');
  await ref('verificacoes', uid).set({ codigoHash: sha(`${uid}:${codigo}`), expiraEm: agora + 10 * 60000, tentativas: 0, envios: [...envios, agora] });
  await whatsapp.enviar(usuario.whatsapp, `EsquentaRadio: seu código é ${codigo}. Vale por 10 minutos. Se não foi você, ignore.`);
  return { enviado: true };
}

// Libera o bônus de cadastro uma vez só (lançamento com id fixo).
async function liberarBonus(tx, uid, usuario, adminUid) {
  const lancamento = await tx.get(ref('transacoes', `cadastro_${uid}`));
  const bonus = lancamento.exists ? 0 : Number(usuario.bonusPendente) || 0;
  const creditos = usuario.creditos + bonus;
  tx.update(ref('usuarios', uid), { whatsappVerificado: true, bonusPendente: 0, creditos, whatsappVerificadoEm: timestamp(), ...(adminUid ? { validadoPor: adminUid } : {}) });
  if (bonus) lancar(tx, { uid, delta: bonus, saldoDepois: creditos, motivo: 'bonus_cadastro', ...(adminUid ? { adminUid } : {}) }, timestamp(), `cadastro_${uid}`);
  return { creditos, bonus };
}

async function validarCodigo(uid, codigo) {
  const c = String(codigo ?? '').replace(/\D/g, '');
  if (c.length !== 6) falhar('invalid-argument', 'Digite os 6 números do código.');
  const r = await db.runTransaction(async (tx) => {
    const [u, v] = await Promise.all([tx.get(ref('usuarios', uid)), tx.get(ref('verificacoes', uid))]);
    if (!u.exists) falhar('not-found', 'Cadastro não encontrado.');
    if (u.data().whatsappVerificado) return { creditos: u.data().creditos, bonus: 0 };
    const ver = v.data();
    if (!ver?.codigoHash || ver.expiraEm < Date.now()) falhar('failed-precondition', 'Código vencido. Peça um novo.');
    if (ver.tentativas >= 5) falhar('resource-exhausted', 'Muitas tentativas. Peça um novo código.');
    if (ver.codigoHash !== sha(`${uid}:${c}`)) {
      // Grava a tentativa errada antes de recusar (a transação precisa terminar sem erro).
      tx.update(v.ref, { tentativas: ver.tentativas + 1 });
      return { erro: 'Código não confere.' };
    }
    const r = await liberarBonus(tx, uid, u.data());
    tx.delete(v.ref);
    return r;
  });
  if (r.erro) falhar('invalid-argument', r.erro);
  return r;
}

async function admValidarWhatsapp(adminUid, uid) {
  return db.runTransaction(async (tx) => {
    const u = await tx.get(ref('usuarios', uid));
    if (!u.exists) falhar('not-found', 'Usuário não encontrado.');
    if (u.data().whatsappVerificado) return { creditos: u.data().creditos, bonus: 0 };
    return liberarBonus(tx, uid, u.data(), adminUid);
  });
}

// ---- equipe ----
function haAdmins() { return db.collection('admins').limit(1).lerAgora().length > 0; }

async function primeiroAdmin(d = {}) {
  if (haAdmins()) falhar('permission-denied', 'O primeiro acesso já foi criado. Entre com e-mail e senha.');
  const nome = texto(d.nome, 'Nome', 2, 100);
  const mail = email(d.email);
  const hash = hashSenha(senha(d.senha));
  const uid = novoId();
  await db.runTransaction(async (tx) => {
    const [admins, usado] = await Promise.all([tx.get(db.collection('admins').limit(1)), tx.get(ref('emails', mail))]);
    if (!admins.empty) falhar('permission-denied', 'O primeiro acesso já foi criado. Entre com e-mail e senha.');
    if (usado.exists) falhar('already-exists', 'Este e-mail já tem conta.');
    prepararConta(tx, { uid, mail, hash });
    tx.create(ref('admins', uid), { nome, email: mail, adicionadoPor: uid, criadoEm: timestamp() });
  });
  return { uid, token: await criarSessao(uid) };
}

async function admAdicionar(request) {
  const adminUid = request.auth.uid;
  const mail = email(request.data?.email);
  const nome = texto(request.data?.nome, 'Nome', 2, 100);
  const existente = ref('emails', mail).lerAgora();
  const hash = existente ? null : hashSenha(senha(request.data?.senha));
  const uid = existente?.uid || novoId();
  await db.runTransaction(async (tx) => {
    const [ator, destino, indice] = await Promise.all([tx.get(ref('admins', adminUid)), tx.get(ref('admins', uid)), tx.get(ref('emails', mail))]);
    if (!ator.exists) falhar('permission-denied', 'Seu acesso de administrador foi removido.');
    if (!existente && indice.exists) falhar('already-exists', 'Este e-mail acabou de ser cadastrado. Tente de novo.');
    if (!existente) prepararConta(tx, { uid, mail, hash });
    tx.set(destino.ref, { email: mail, nome, adicionadoPor: destino.data()?.adicionadoPor || adminUid, criadoEm: destino.data()?.criadoEm || timestamp() });
  });
  return { uid, criado: !existente };
}

// O balcão define uma senha nova (cliente que esqueceu, ou alguém da equipe).
async function admSenha(request) {
  const uid = texto(request.data?.uid, 'Conta', 1, 128);
  const hash = hashSenha(senha(request.data?.senha));
  if (!ref('contas', uid).lerAgora()) falhar('not-found', 'Conta não encontrada.');
  await ref('contas', uid).update({ senhaHash: hash, senhaTrocadaEm: timestamp(), senhaTrocadaPor: request.auth.uid });
  await encerrarSessoesDe(uid);
  return { ok: true };
}

async function trocarSenha(uid, d = {}, tokenAtual) {
  const conta = ref('contas', uid).lerAgora();
  if (!conta || !conferirSenha(d.atual, conta.senhaHash)) falhar('permission-denied', 'A senha atual não confere.');
  await ref('contas', uid).update({ senhaHash: hashSenha(senha(d.nova)), senhaTrocadaEm: timestamp() });
  await encerrarSessoesDe(uid, tokenAtual ? sha(tokenAtual) : undefined);
  return { ok: true };
}

module.exports = {
  entrar, cadastrar, enviarCodigo, validarCodigo, admValidarWhatsapp, primeiroAdmin, haAdmins,
  admAdicionar, admSenha, trocarSenha, lerSessao, encerrarSessao, numeroWhatsapp,
};
