'use strict';

// Ponta a ponta contra o servidor de verdade (banco em memória, YouTube e WhatsApp simulados).
// Cobre as regras da fila que já passavam no emulador + cadastro, validação, Pix e tempo real.
process.env.BANCO = ':memory:';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const fetchReal = globalThis.fetch;
globalThis.fetch = async (url, opt) => {
  const u = String(url);
  if (u.startsWith('https://www.youtube.com/oembed')) {
    const id = new URL(u).searchParams.get('url').split('v=')[1];
    return new Response(JSON.stringify({ title: `Música ${id}`, author_name: 'Canal' }), { status: 200 });
  }
  return fetchReal(url, opt);
};
const mensagens = [];
const ponte = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { mensagens.push(JSON.parse(b)); res.end('{"ok":true}'); }); });

const banco = require('../src/banco');
banco.abrir(':memory:');
const { servidor } = require('../index.js');
let BASE;

class Cliente {
  constructor() { this.cookie = ''; }
  async call(nome, dados = {}) {
    const r = await fetchReal(`${BASE}/api/call/${nome}`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: this.cookie }, body: JSON.stringify(dados) });
    const sc = r.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const j = await r.json();
    return j.erro ? { erro: j.erro, status: r.status } : j.resultado;
  }
}
const V = (n) => `vid${String(n).padStart(8, '0')}`;
const doc = (c, id) => banco.ref(c, id).lerAgora();
const ultimoCodigo = () => mensagens.at(-1).texto.match(/\d{6}/)[0];

test.before(async () => {
  await new Promise((ok) => ponte.listen(0, '127.0.0.1', ok));
  process.env.WHATSAPP_URL = `http://127.0.0.1:${ponte.address().port}/send`;
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  BASE = `http://127.0.0.1:${servidor.address().port}`;
});
test.after(() => { servidor.close(); ponte.close(); setImmediate(() => process.exit(0)); });

const adm = new Cliente(), ana = new Cliente(), beto = new Cliente(), caio = new Cliente();
const ids = {};

test('primeiro acesso do balcão só uma vez; equipe entra com e-mail e senha', async () => {
  assert.equal((await adm.call('eu')).haAdmins, false);
  const r = await adm.call('primeiroAdmin', { nome: 'Calebe', email: 'dono@esquenta.test', senha: 'senha123' });
  assert.ok(r.uid);
  assert.equal((await adm.call('admEntrar')).admin, true);
  const outro = new Cliente();
  assert.equal((await outro.call('primeiroAdmin', { nome: 'X', email: 'x@x.test', senha: 'senha123' })).erro.code, 'permission-denied');
  const z = await adm.call('admAdicionar', { nome: 'Zé do Caixa', email: 'ze@esquenta.test', senha: 'caixa123' });
  assert.equal(z.criado, true);
  const ze = new Cliente();
  assert.equal((await ze.call('entrar', { email: 'ze@esquenta.test', senha: 'errada1' })).erro.code, 'unauthenticated');
  await ze.call('entrar', { email: 'ze@esquenta.test', senha: 'caixa123' });
  assert.equal((await ze.call('admEntrar')).admin, true);
});

test('cadastro: e-mail e WhatsApp únicos, bônus só depois do código do zap', async () => {
  for (const [c, nome, zap] of [[ana, 'Ana', '83999990001'], [beto, 'Beto', '83999990002'], [caio, 'Caio', '83999990003']]) {
    const r = await c.call('cadastrar', { apelido: nome, email: `${nome.toLowerCase()}@t.test`, senha: 'senha123', whatsapp: zap, aceitaMarketing: true });
    assert.equal(r.codigoEnviado, true, JSON.stringify(r));
    ids[nome] = r.uid;
    assert.equal(doc('usuarios', r.uid).creditos, 0);
    assert.equal(mensagens.at(-1).numero, `55${zap}`);
    assert.equal((await c.call('validarCodigo', { codigo: ultimoCodigo() === '000000' ? '111111' : '000000' })).erro.code, 'invalid-argument');
    assert.equal((await c.call('validarCodigo', { codigo: ultimoCodigo() })).creditos, 10);
  }
  const dup = await new Cliente().call('cadastrar', { apelido: 'Ana2', email: 'outra@t.test', senha: 'senha123', whatsapp: '(83) 99999-0001', aceitaMarketing: false });
  assert.equal(dup.erro.code, 'already-exists', 'mesmo WhatsApp não ganha bônus de novo');
  const dupMail = await new Cliente().call('cadastrar', { apelido: 'Ana3', email: 'ANA@t.test', senha: 'senha123', whatsapp: '83999990009', aceitaMarketing: false });
  assert.equal(dupMail.erro.code, 'already-exists');
  assert.equal((await ana.call('validarCodigo', { codigo: '123456' })).creditos, 10, 'validar de novo não dá bônus de novo');
});

test('balcão valida o WhatsApp de quem não recebeu o código', async () => {
  const dani = new Cliente();
  const salvo = process.env.WHATSAPP_URL; delete process.env.WHATSAPP_URL;
  const r = await dani.call('cadastrar', { apelido: 'Dani', email: 'dani@t.test', senha: 'senha123', whatsapp: '83999990004', aceitaMarketing: false });
  process.env.WHATSAPP_URL = salvo;
  assert.equal(r.codigoEnviado, false);
  assert.equal((await dani.call('admAcao', { acao: 'validarWhatsapp', uid: r.uid })).erro.code, 'permission-denied');
  assert.equal((await adm.call('admAcao', { acao: 'validarWhatsapp', uid: r.uid })).creditos, 10);
  assert.equal((await adm.call('admAcao', { acao: 'validarWhatsapp', uid: r.uid })).bonus, 0);
});

test('regras da fila: grátis, topo, 3 corta, 5 derruba, 5 não corta 5, saldo', async () => {
  let p = await ana.call('pedir', { videoId: V(1), tipo: 'gratis' });
  assert.equal(p.acao, 'tocando', JSON.stringify(p));
  const id1 = doc('player', 'estado').itemAtualId;
  assert.ok((await ana.call('pedir', { videoId: V(2), tipo: 'gratis' })).erro, '2º grátis em menos de 5 min');
  assert.equal((await beto.call('pedir', { videoId: V(3), tipo: 'gratis' })).acao, 'enfileirou');
  p = await caio.call('pedir', { videoId: V(4), tipo: 'topo' });
  assert.equal(p.acao, 'enfileirou'); assert.equal(p.creditos, 9);
  assert.ok((await beto.call('pedir', { videoId: V(3), tipo: 'topo' })).erro, 'vídeo repetido');
  p = await beto.call('pedir', { videoId: V(5), tipo: 'agora' });
  assert.equal(p.acao, 'tocando'); assert.equal(p.creditos, 7);
  assert.equal(doc('fila', id1).status, 'cortada');
  assert.ok(doc('player', 'estado').ultimoCorte);
  assert.equal((await caio.call('pedir', { videoId: V(6), tipo: 'agora' })).acao, 'enfileirou', '3 não corta 3');
  p = await ana.call('pedir', { videoId: V(7), tipo: 'derrubar' });
  assert.equal(p.acao, 'tocando'); assert.equal(p.creditos, 5);
  p = await caio.call('pedir', { videoId: V(8), tipo: 'derrubar' });
  assert.equal(p.acao, 'enfileirou'); assert.equal(p.creditos, 1);
  assert.ok((await caio.call('pedir', { videoId: V(9), tipo: 'derrubar' })).erro, 'saldo insuficiente');
  const seq = [];
  for (let i = 0; i < 4; i++) {
    await adm.call('playerEvento', { tipo: 'fim', itemId: doc('player', 'estado').itemAtualId });
    seq.push(doc('player', 'estado').item?.videoId);
  }
  assert.deepEqual(seq, [V(8), V(4), V(6), V(3)], 'derrubar > (limite de pagas seguidas) topo > agora > grátis');
  const atual = doc('player', 'estado').itemAtualId;
  await adm.call('playerEvento', { tipo: 'fim', itemId: 'nao-e-o-atual' });
  assert.equal(doc('player', 'estado').itemAtualId, atual, 'evento antigo é ignorado');
  assert.ok((await ana.call('admAcao', { acao: 'pular' })).erro, 'cliente não usa admAcao');
});

test('veto devolve crédito', async () => {
  await adm.call('admAcao', { acao: 'creditos', uid: ids.Beto, delta: 5, obs: 'teste' });
  const antes = doc('usuarios', ids.Beto).creditos;
  const p = await beto.call('pedir', { videoId: V(10), tipo: 'topo' });
  await adm.call('admAcao', { acao: 'vetar', itemId: p.itemId });
  assert.equal(doc('usuarios', ids.Beto).creditos, antes);
});

test('Pix copia e cola válido, crédito só com confirmação do caixa; venda em dinheiro', async () => {
  await adm.call('admAcao', { acao: 'config', campos: { pixChave: '00000000000', pixHabilitado: true } });
  const r = await ana.call('criarRecarga', { creditos: 15 });
  assert.match(r.qrCode, /^000201.*br\.gov\.bcb\.pix011100000000000.*540515\.00.*6304[0-9A-F]{4}$/);
  const { crc16 } = require('../src/pix');
  assert.equal(r.qrCode.slice(-4), crc16(r.qrCode.slice(0, -4)), 'CRC do BR Code');
  assert.equal((await ana.call('criarRecarga', { creditos: 15 })).pagamentoId, r.pagamentoId, 'mesmo valor reaproveita o Pix');
  const antes = doc('usuarios', ids.Ana).creditos;
  assert.equal(doc('pagamentos', r.pagamentoId).status, 'pendente');
  assert.equal((await ana.call('admAcao', { acao: 'confirmarPagamento', pagamentoId: r.pagamentoId })).erro.code, 'permission-denied');
  await adm.call('admAcao', { acao: 'confirmarPagamento', pagamentoId: r.pagamentoId });
  await adm.call('admAcao', { acao: 'confirmarPagamento', pagamentoId: r.pagamentoId });
  assert.equal(doc('usuarios', ids.Ana).creditos, antes + 15, 'confirmar duas vezes credita uma vez');
  const v = await adm.call('admAcao', { acao: 'vender', uid: ids.Caio, creditos: 10, metodo: 'dinheiro' });
  assert.equal(v.creditos, doc('usuarios', ids.Caio).creditos);
  const c = await beto.call('criarRecarga', { creditos: 5 });
  await adm.call('admAcao', { acao: 'cancelarPagamento', pagamentoId: c.pagamentoId });
  assert.equal((await adm.call('admAcao', { acao: 'confirmarPagamento', pagamentoId: c.pagamentoId })).erro.code, 'failed-precondition');
  await adm.call('admAcao', { acao: 'config', campos: { pixHabilitado: false } });
  assert.equal((await ana.call('criarRecarga', { creditos: 5 })).erro.code, 'failed-precondition');
});

test('tempo real: fila chega por SSE; cliente não assina dados do balcão', async () => {
  const ctrl = new AbortController();
  const r = await fetchReal(`${BASE}/api/stream`, { signal: ctrl.signal, headers: { cookie: ana.cookie } });
  const leitor = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
  const proxima = async (filtro) => {
    for (;;) {
      const fim = buf.indexOf('\n\n');
      if (fim >= 0) { const bloco = buf.slice(0, fim); buf = buf.slice(fim + 2); const dados = bloco.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join(''); if (dados) { const m = JSON.parse(dados); if (filtro(m)) return m; } continue; }
      const { value } = await leitor.read(); buf += dec.decode(value, { stream: true });
    }
  };
  const { sid } = await proxima((m) => m.sid);
  const sub = (chave, nome) => fetchReal(`${BASE}/api/sub`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: ana.cookie }, body: JSON.stringify({ sid, chave, nome }) });
  await sub('f', 'fila');
  const inicial = await proxima((m) => m.chave === 'f');
  await sub('u', 'usuarios');
  assert.equal((await proxima((m) => m.chave === 'u')).erro.code, 'permission-denied');
  await caio.call('pedir', { videoId: V(11), tipo: 'topo' });
  const depois = await proxima((m) => m.chave === 'f');
  assert.equal(depois.valor.length, inicial.valor.length + 1);
  ctrl.abort();
});

test('senha: balcão redefine e a sessão antiga cai', async () => {
  await adm.call('admAcao', { acao: 'senha', uid: ids.Beto, senha: 'nova1234' });
  assert.equal((await beto.call('pedir', { videoId: V(12), tipo: 'gratis' })).erro.code, 'unauthenticated');
  const b2 = new Cliente();
  assert.ok((await b2.call('entrar', { email: 'beto@t.test', senha: 'nova1234' })).uid);
});
