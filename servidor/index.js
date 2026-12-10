'use strict';

// Servidor do EsquentaRadio (roda no Morpheus, em Docker). Sem dependências: só Node 24.
// Serve as 3 telas (/, /adm, /tv), a API (/api/call/<nome>) e o tempo real por SSE (/api/stream).
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const banco = require('./src/banco');
const { RegraErro, falhar } = require('./src/regras');
const { login, cliente, clienteOuAdmin, administrador } = require('./src/acesso');
const clientes = require('./src/clientes');
const adm = require('./src/admin');
const pix = require('./src/pix');
const contas = require('./src/contas');
const whatsapp = require('./src/whatsapp');
const { ESCUTAS, permitido } = require('./src/escutas');

const PORTA = Number(process.env.PORTA) || 8097;
const PUBLICO = path.resolve(process.env.PUBLICO || path.join(__dirname, '..', 'public'));
const COOKIE = 'er_sessao';
const log = (...a) => console.log(new Date().toISOString(), ...a);

// ---------- operações ----------
const publico = () => null;
const OPS = {
  // contas
  eu: [publico, (r) => {
    const uid = r.auth?.uid;
    if (!uid) return { uid: null, haAdmins: contas.haAdmins() };
    const admin = banco.ref('admins', uid).lerAgora();
    const u = banco.ref('usuarios', uid).lerAgora();
    return { uid, admin: Boolean(admin), adminNome: admin?.nome || null, cliente: Boolean(u), email: banco.ref('contas', uid).lerAgora()?.email || null, haAdmins: true, whatsappLigado: whatsapp.ligado() };
  }],
  entrar: [publico, async (r, res) => { const s = await contas.entrar(r.data, r.ip); definirSessao(res, s.token); return { uid: s.uid }; }],
  cadastrar: [publico, async (r, res) => { limitarCadastro(r.ip); const s = await contas.cadastrar(r.data); definirSessao(res, s.token); return { uid: s.uid, codigoEnviado: s.codigoEnviado }; }],
  primeiroAdmin: [publico, async (r, res) => { const s = await contas.primeiroAdmin(r.data); definirSessao(res, s.token); return { uid: s.uid }; }],
  sair: [publico, async (r, res) => { await contas.encerrarSessao(r.token); definirSessao(res, ''); return { ok: true }; }],
  enviarCodigo: [login, (r) => contas.enviarCodigo(r.auth.uid)],
  validarCodigo: [login, (r) => contas.validarCodigo(r.auth.uid, r.data?.codigo)],
  trocarSenha: [login, (r) => contas.trocarSenha(r.auth.uid, r.data, r.token)],
  // cliente
  favoritos: [login, clientes.favoritos],
  ultimoAcesso: [login, clientes.ultimoAcesso],
  buscar: [clienteOuAdmin, clientes.buscar],
  lerLink: [clienteOuAdmin, clientes.lerLink],
  pedir: [cliente, clientes.pedir],
  tirarMinha: [cliente, clientes.tirarMinha],
  criarRecarga: [cliente, pix.criarRecarga],
  // balcão
  admEntrar: [login, adm.admEntrar],
  playerEvento: [administrador, adm.playerEvento],
  playerAssumir: [administrador, adm.playerAssumir],
  playerBatimento: [administrador, adm.playerBatimento],
  admAcao: [administrador, adm.admAcao],
  admAdicionar: [administrador, adm.admAdicionar],
  admRemover: [administrador, adm.admRemover],
};

const cadastrosPorIp = new Map();
function limitarCadastro(ip) {
  const agora = Date.now();
  const lista = (cadastrosPorIp.get(ip) || []).filter((t) => t > agora - 3600000);
  if (lista.length >= 10) falhar('resource-exhausted', 'Muitos cadastros deste aparelho. Tente mais tarde.');
  lista.push(agora); cadastrosPorIp.set(ip, lista);
}

// ---------- http ----------
function cookies(req) {
  return Object.fromEntries(String(req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter(([k]) => k).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
}
function definirSessao(res, token) {
  res.setHeader('Set-Cookie', `${COOKIE}=${token ? encodeURIComponent(token) : ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${token ? 15552000 : 0}`);
}
function json(res, status, corpo) {
  const txt = JSON.stringify(corpo);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(txt);
}
function lerCorpo(req, max = 256 * 1024) {
  return new Promise((ok, falha) => {
    let tam = 0; const partes = [];
    req.on('data', (c) => { tam += c.length; if (tam > max) { falha(new RegraErro('invalid-argument', 'Dados grandes demais.')); req.destroy(); } else partes.push(c); });
    req.on('end', () => {
      if (!partes.length) return ok({});
      try { ok(JSON.parse(Buffer.concat(partes).toString('utf8'))); } catch { falha(new RegraErro('invalid-argument', 'Dados da chamada inválidos.')); }
    });
    req.on('error', falha);
  });
}
const STATUS = { 'invalid-argument': 400, 'failed-precondition': 412, unauthenticated: 401, 'permission-denied': 403, 'not-found': 404, 'already-exists': 409, 'resource-exhausted': 429, unavailable: 503 };
function sessaoDe(req) {
  const token = cookies(req)[COOKIE] || '';
  return { token, uid: contas.lerSessao(token) };
}
const ipDe = (req) => String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');

async function chamar(req, res, nome) {
  const op = Object.hasOwn(OPS, nome) ? OPS[nome] : null;
  if (!op || req.method !== 'POST') return json(res, 404, { erro: { code: 'not-found', message: 'Operação desconhecida.' } });
  if (!String(req.headers['content-type'] || '').includes('application/json')) return json(res, 415, { erro: { code: 'invalid-argument', message: 'Envie JSON.' } });
  try {
    const data = await lerCorpo(req);
    if (data == null || typeof data !== 'object' || Array.isArray(data)) falhar('invalid-argument', 'Dados da chamada inválidos.');
    const { token, uid } = sessaoDe(req);
    const request = { data, auth: uid ? { uid } : null, token, ip: ipDe(req) };
    await op[0](request);
    const resultado = await op[1](request, res);
    json(res, 200, { resultado: resultado ?? null });
  } catch (e) {
    if (e instanceof RegraErro) return json(res, STATUS[e.code] || 400, { erro: { code: e.code, message: e.message } });
    log('ERRO', nome, e?.stack || e);
    json(res, 500, { erro: { code: 'internal', message: 'Não foi possível concluir agora. Tente novamente.' } });
  }
}

// ---------- tempo real (SSE) ----------
const streams = new Map(); // sid -> { res, subs: Map<chave, {nome, params, uid, ultimo}> }
function enviarSSE(st, evento, dados) { st.res.write(`${evento ? `event: ${evento}\n` : ''}data: ${JSON.stringify(dados)}\n\n`); }
function calcular(st, chave, sub, forcar = false) {
  const escuta = ESCUTAS[sub.nome];
  let msg;
  try {
    if (!permitido(escuta, sub.uid)) msg = { chave, erro: { code: 'permission-denied', message: 'Sem acesso a estes dados.' } };
    else msg = { chave, valor: escuta.calc(sub.uid, sub.params) ?? null };
  } catch (e) {
    log('ERRO escuta', sub.nome, e?.message);
    msg = { chave, erro: { code: 'internal', message: 'Falha ao ler os dados.' } };
  }
  const txt = JSON.stringify(msg);
  if (!forcar && txt === sub.ultimo) return;
  sub.ultimo = txt;
  st.res.write(`data: ${txt}\n\n`);
}
function abrirStream(req, res) {
  const sid = randomUUID();
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write('retry: 3000\n\n');
  const st = { res, subs: new Map() };
  streams.set(sid, st);
  enviarSSE(st, 'ola', { sid });
  req.on('close', () => streams.delete(sid));
}
async function assinar(req, res, desfazer) {
  try {
    const d = await lerCorpo(req, 8192);
    const st = streams.get(String(d.sid || ''));
    if (!st) return json(res, 410, { erro: { code: 'not-found', message: 'Conexão em tempo real encerrada.' } });
    const chave = String(d.chave || '').slice(0, 40);
    if (desfazer) { st.subs.delete(chave); return json(res, 200, { resultado: { ok: true } }); }
    if (!Object.hasOwn(ESCUTAS, d.nome)) return json(res, 404, { erro: { code: 'not-found', message: 'Escuta desconhecida.' } });
    if (st.subs.size >= 60) return json(res, 429, { erro: { code: 'resource-exhausted', message: 'Escutas demais.' } });
    const sub = { nome: d.nome, params: d.params && typeof d.params === 'object' ? d.params : {}, uid: sessaoDe(req).uid };
    st.subs.set(chave, sub);
    calcular(st, chave, sub, true);
    json(res, 200, { resultado: { ok: true } });
  } catch (e) { json(res, 400, { erro: { code: 'invalid-argument', message: e.message } }); }
}
// Recalcula só as escutas que dependem das coleções que mudaram (juntando mudanças próximas).
let sujas = new Set(); let agendado = false;
banco.mudancas.on('mudou', (colecoes) => {
  for (const c of colecoes) sujas.add(c);
  if (agendado) return;
  agendado = true;
  setTimeout(() => {
    const cols = sujas; sujas = new Set(); agendado = false;
    for (const st of streams.values()) for (const [chave, sub] of st.subs) {
      const e = ESCUTAS[sub.nome];
      if (e.colecoes.some((c) => cols.has(c)) || (e.acesso !== 'publico' && (cols.has('admins') || cols.has('sessoes')))) calcular(st, chave, sub);
    }
  }, 40);
});
setInterval(() => {
  for (const st of streams.values()) {
    st.res.write(': ping\n\n');
    for (const [chave, sub] of st.subs) if (ESCUTAS[sub.nome].relogio) calcular(st, chave, sub);
  }
}, 25000).unref();

// ---------- arquivos das telas ----------
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const ROTAS = { '/': 'index.html', '/adm': 'adm/index.html', '/adm/': 'adm/index.html', '/tv': 'tv/index.html', '/tv/': 'tv/index.html', '/privacidade': 'privacidade.html' };
function servirArquivo(req, res, caminho) {
  let rel = ROTAS[caminho] || decodeURIComponent(caminho).replace(/^\/+/, '');
  const arquivo = path.resolve(PUBLICO, rel);
  if (!arquivo.startsWith(PUBLICO + path.sep)) { res.writeHead(403); return res.end(); }
  fs.stat(arquivo, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Não encontrado'); }
    res.writeHead(200, { 'Content-Type': TIPOS[path.extname(arquivo).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(arquivo).pipe(res);
  });
}

const servidor = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://local');
  const p = url.pathname;
  if (p.startsWith('/api/call/')) return chamar(req, res, p.slice('/api/call/'.length));
  if (p === '/api/stream' && req.method === 'GET') return abrirStream(req, res);
  if (p === '/api/sub' && req.method === 'POST') return assinar(req, res, false);
  if (p === '/api/unsub' && req.method === 'POST') return assinar(req, res, true);
  if (p === '/api/saude') return json(res, 200, { ok: true, conexoes: streams.size });
  if (p.startsWith('/api/')) return json(res, 404, { erro: { code: 'not-found', message: 'Rota desconhecida.' } });
  if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405); return res.end(); }
  servirArquivo(req, res, p);
});

// ---------- partida e rotinas ----------
async function semear() {
  // Valores do docker-compose entram só uma vez; depois quem manda é a tela de Configurações.
  const atual = banco.ref('config', 'geral').lerAgora() || {};
  const novo = {};
  if (atual.pixChave === undefined && process.env.PIX_CHAVE) { novo.pixChave = process.env.PIX_CHAVE.trim(); novo.pixHabilitado = true; }
  if (atual.pixNome === undefined && process.env.PIX_NOME) novo.pixNome = process.env.PIX_NOME.trim().slice(0, 25);
  if (atual.pixCidade === undefined && process.env.PIX_CIDADE) novo.pixCidade = process.env.PIX_CIDADE.trim().slice(0, 15);
  if (!atual.urlApp && process.env.URL_APP) novo.urlApp = process.env.URL_APP.trim();
  if (Object.keys(novo).length) await banco.ref('config', 'geral').set(novo, { merge: true });
}
let ultimoDiaPlaylist = '';
async function rotinaDoMinuto() {
  try { await pix.expirarVencidos(); } catch (e) { log('ERRO expirar Pix', e.message); }
  const local = new Date(Date.now() - 3 * 3600000);
  const dia = local.toISOString().slice(0, 10);
  if (local.getUTCHours() >= 5 && dia !== ultimoDiaPlaylist) {
    ultimoDiaPlaylist = dia;
    try {
      await adm.recalcularPlaylists();
      // Faxina: buscas guardadas há mais de 7 dias e sessões com mais de 180 dias.
      const lote = banco.db.batch();
      for (const b of banco.db.collection('buscasCache').where('criadoEm', '<', Date.now() - 7 * 86400000).lerAgora()) lote.delete(banco.ref('buscasCache', b.id));
      for (const s of banco.db.collection('sessoes').where('criadoEm', '<', Date.now() - 180 * 86400000).lerAgora()) lote.delete(banco.ref('sessoes', s.id));
      await lote.commit();
      log('playlists automáticas recalculadas');
    } catch (e) { log('ERRO rotina diária', e.message); }
  }
}

if (require.main === module) {
  const n = banco.abrir();
  semear().then(() => {
    servidor.listen(PORTA, '0.0.0.0', () => log(`EsquentaRadio no ar na porta ${PORTA} (${n} documentos, telas em ${PUBLICO})`));
    setInterval(rotinaDoMinuto, 60000).unref();
    rotinaDoMinuto();
  });
  const parar = () => { log('desligando'); servidor.close(); process.exit(0); };
  process.on('SIGTERM', parar); process.on('SIGINT', parar);
}
module.exports = { servidor, OPS, semear, rotinaDoMinuto };
