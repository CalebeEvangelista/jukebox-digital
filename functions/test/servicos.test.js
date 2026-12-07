'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ambiente } = require('./suporte');
const { TIPOS } = require('../src/regras');
const req = (uid, data = {}) => ({ auth: { uid, token: { name: `Pessoa ${uid}`, email: `${uid}@example.test` } }, data });
const perfil = (extra = {}) => ({ apelido: 'Pessoa', perfilCompleto: true, bloqueado: false, creditos: 10, ultimoGratisEm: null, ...extra });
const musica = (tipo, extra = {}) => ({ videoId: 'aaaaaaaaaaa', titulo: 'Música antiga', canal: 'Canal', duracaoSeg: 180, thumbUrl: '', uid: 'u', apelido: 'Pessoa', tipo, ...TIPOS[tipo], ordem: Date.now() - 1000, status: 'tocando', criadoEm: Date.now() - 1000, iniciouEm: Date.now() - 500, ...extra });
const estado = (item) => ({ itemAtualId: 'atual', item, pagasSeguidas: 0, segundoAtual: 1, pausado: false, volume: 100, atualizadoEm: Date.now(), ultimoSinalEm: Date.now(), ultimoCorte: null });
const base = (atual) => ({ 'usuarios/u': perfil(), 'usuarios/v': perfil({ apelido: 'Outra' }), ...(atual ? { 'fila/atual': atual, 'player/estado': estado(atual) } : {}) });

test('aceite 1: duas conclusões de perfil dão somente um bônus', async () => {
  const a = ambiente();
  const r = req('u', { apelido: 'Cliente', whatsapp: '(83) 99999-8888', nascimento: '2000-02-29', aceitaMarketing: false });
  await Promise.all([a.carregar('clientes').completarPerfil(r), a.carregar('clientes').completarPerfil(r)]);
  assert.equal(a.dados('usuarios/u').creditos, 10);
  assert.equal(a.dados('usuarios/u').consentimentoMarketing.aceito, false);
  assert.equal(a.colecao('transacoes').length, 1);
  await assert.rejects(a.carregar('clientes').completarPerfil(req('v', { ...r.data, nascimento: '2000-02-30' })), { code: 'invalid-argument' });
});
test('grátis inicia player vazio, grava último grátis e recusa novo sem escrever', async () => {
  const a = ambiente(base()); const c = a.carregar('clientes');
  const primeiro = await c.pedir(req('u', { videoId: 'bbbbbbbbbbb', tipo: 'gratis' }));
  assert.equal(primeiro.acao, 'tocando'); assert.equal(primeiro.creditos, 10);
  assert.ok(a.dados('usuarios/u').ultimoGratisEm);
  await assert.rejects(c.pedir(req('u', { videoId: 'ccccccccccc', tipo: 'gratis' })), { code: 'resource-exhausted' });
  assert.equal(a.colecao('fila').length, 1); assert.equal(a.colecao('transacoes').length, 0);
});
test('aceite 4: corte por cliente registra aviso, saldoDepois e não reembolsa topo', async () => {
  const a = ambiente(base(musica('topo')));
  const r = await a.carregar('clientes').pedir(req('v', { videoId: 'bbbbbbbbbbb', tipo: 'agora' }));
  assert.equal(r.acao, 'tocando'); assert.equal(a.dados('fila/atual').status, 'cortada');
  assert.equal(a.dados('fila/atual').cortadaPor.uid, 'v');
  assert.equal(a.dados('player/estado').ultimoCorte.porApelido, 'Outra');
  assert.equal(a.dados('usuarios/u').creditos, 10); assert.equal(a.dados('usuarios/v').creditos, 7);
  assert.equal(a.colecao('transacoes')[0].saldoDepois, 7);
});
test('aceite 11: dois pedidos de três serializados cobram uma vez e só um corta', async () => {
  const a = ambiente(base(musica('gratis'))); const c = a.carregar('clientes');
  const r = await Promise.all([c.pedir(req('u', { videoId: 'bbbbbbbbbbb', tipo: 'agora' })), c.pedir(req('v', { videoId: 'ccccccccccc', tipo: 'agora' }))]);
  assert.deepEqual(r.map((x) => x.acao).sort(), ['enfileirou', 'tocando']);
  assert.equal(a.colecao('fila').filter((x) => x.status === 'tocando').length, 1);
  assert.equal(a.colecao('transacoes').length, 2);
  assert.equal(a.dados('usuarios/u').creditos, 7); assert.equal(a.dados('usuarios/v').creditos, 7);
});
test('casa cortada por grátis não gera ultimoCorte nem reembolso', async () => {
  const casa = musica('gratis', { tipo: 'casa', custo: 0, prioridade: 0, protecao: -1, uid: null, apelido: 'EsquentaRadio' });
  const a = ambiente(base(casa));
  await a.carregar('clientes').pedir(req('u', { videoId: 'bbbbbbbbbbb', tipo: 'gratis' }));
  assert.equal(a.dados('fila/atual').status, 'cortada');
  assert.equal(a.dados('player/estado').ultimoCorte, null);
  assert.equal(a.dados('player/estado').pagasSeguidas, 0);
});
test('aceite 8: avanço escolhe topo normal e zera sequência de protegidas', async () => {
  const atual = musica('derrubar');
  const a = ambiente({ ...base(atual), 'player/estado': { ...estado(atual), pagasSeguidas: 3 }, 'fila/paga': musica('derrubar', { videoId: 'bbbbbbbbbbb', status: 'na_fila' }), 'fila/normal': musica('topo', { videoId: 'ccccccccccc', status: 'na_fila' }) });
  await a.carregar('admin').playerEvento(req('adm', { tipo: 'fim', itemId: 'atual' }));
  assert.equal(a.dados('player/estado').itemAtualId, 'normal');
  assert.equal(a.dados('player/estado').pagasSeguidas, 0); assert.equal(a.dados('fila/atual').status, 'tocada');
});
test('aceite 10: veto repetido devolve uma vez e registra saldoDepois', async () => {
  const a = ambiente({ ...base(), 'usuarios/u': perfil({ creditos: 7 }), 'fila/espera': musica('agora', { status: 'na_fila' }) });
  const adm = a.carregar('admin'); const r = req('adm', { acao: 'vetar', itemId: 'espera' });
  await adm.admAcao(r); await adm.admAcao(r);
  assert.equal(a.dados('fila/espera').status, 'vetada'); assert.equal(a.dados('usuarios/u').creditos, 10);
  assert.equal(a.colecao('transacoes').length, 1); assert.equal(a.colecao('transacoes')[0].saldoDepois, 10);
});
test('ADM pula e insere agora com reembolso; dono tira sem reembolso', async () => {
  for (const acao of ['pular', 'inserir', 'tirarMinha']) {
    const a = ambiente({ ...base(musica('agora')), 'usuarios/u': perfil({ creditos: 7 }) });
    if (acao === 'tirarMinha') await a.carregar('clientes').tirarMinha(req('u'));
    else await a.carregar('admin').admAcao(req('adm', { acao, videoId: 'bbbbbbbbbbb', posicao: 'agora' }));
    assert.equal(a.dados('usuarios/u').creditos, acao === 'tirarMinha' ? 7 : 10);
    assert.equal(a.dados('fila/atual').status, acao === 'inserir' ? 'cortada' : 'tirada');
    assert.equal(a.colecao('transacoes').length, acao === 'tirarMinha' ? 0 : 1);
  }
});
test('aceite 9: erro repetido reembolsa uma vez; evento antigo não avança atual nova', async () => {
  const a = ambiente({ ...base(musica('agora')), 'usuarios/u': perfil({ creditos: 7 }), 'fila/proxima': musica('gratis', { videoId: 'bbbbbbbbbbb', status: 'na_fila' }) });
  const adm = a.carregar('admin');
  await adm.playerEvento(req('adm', { tipo: 'erro', itemId: 'atual', motivo: 'Código 150' }));
  await adm.playerEvento(req('adm', { tipo: 'erro', itemId: 'atual' }));
  assert.equal(a.dados('usuarios/u').creditos, 10); assert.equal(a.colecao('transacoes').length, 1);
  assert.equal(a.dados('player/estado').itemAtualId, 'proxima'); assert.equal(a.dados('fila/atual').motivoErro, 'Código 150');
});
test('início repetido preserva tempo e evento de outro item é ignorado', async () => {
  const a = ambiente(base(musica('gratis'))); const adm = a.carregar('admin');
  await adm.playerEvento(req('adm', { tipo: 'inicio', itemId: 'atual', segundo: 12 }));
  const antes = a.dados('player/estado');
  await adm.playerEvento(req('adm', { tipo: 'inicio', itemId: 'atual', segundo: 0 }));
  await adm.playerEvento(req('adm', { tipo: 'fim', itemId: 'antigo' }));
  assert.deepEqual(a.dados('player/estado'), antes);
});
test('aceite 12: webhook Pix repetido credita uma única vez e ignora valores inválidos', async () => {
  const a = ambiente({ ...base(), 'pagamentos/pix1': { uid: 'u', valor: 5, creditos: 5, gateway: 'mercadopago', gatewayId: null, status: 'pendente' } });
  const pix = a.carregar('pix');
  const p = { id: 123, external_reference: 'pix1', status: 'approved', payment_method_id: 'pix', currency_id: 'BRL', transaction_amount: 50 };
  a.setPagamento(p); await pix.processarPagamento('123'); assert.equal(a.dados('usuarios/u').creditos, 10);
  a.setPagamento({ ...p, transaction_amount: 5 });
  await Promise.all([pix.processarPagamento('123'), pix.processarPagamento('123')]);
  assert.equal(a.dados('usuarios/u').creditos, 15); assert.equal(a.dados('pagamentos/pix1').status, 'pago');
  assert.equal(a.colecao('transacoes').length, 1); assert.equal(a.colecao('transacoes')[0].saldoDepois, 15);
});
test('ADM: ajuste de crédito nunca deixa saldo negativo; bloqueio e config validam tipos', async () => {
  const a = ambiente(base()); const adm = a.carregar('admin');
  await adm.admAcao(req('adm', { acao: 'creditos', uid: 'u', delta: 4, obs: 'Bônus do balcão' }));
  await assert.rejects(adm.admAcao(req('adm', { acao: 'creditos', uid: 'u', delta: -15, obs: 'Ajuste' })), { code: 'failed-precondition' });
  assert.equal(a.dados('usuarios/u').creditos, 14);
  await adm.admAcao(req('adm', { acao: 'bloquear', uid: 'u', bloqueado: true }));
  await assert.rejects(a.carregar('clientes').pedir(req('u', { videoId: 'bbbbbbbbbbb', tipo: 'gratis' })), { code: 'permission-denied' });
  await adm.admAcao(req('adm', { acao: 'config', campos: { volumeMax: 80, maxPagasSeguidas: 3 } }));
  await assert.rejects(adm.admAcao(req('adm', { acao: 'config', campos: { precoAgora: 0 } })), { code: 'invalid-argument' });
  await assert.rejects(adm.admAcao(req('adm', { acao: 'config', campos: { volumeMax: 101 } })), { code: 'invalid-argument' });
  assert.equal(a.dados('config/geral').volumeMax, 80);
});
test('ADM: mover troca prioridade/ordem do vizinho e inserir fim conserva posição', async () => {
  const a = ambiente({ ...base(musica('agora')), 'fila/a': musica('topo', { status: 'na_fila', ordem: 1 }), 'fila/b': musica('gratis', { status: 'na_fila', ordem: 2 }) });
  const adm = a.carregar('admin');
  await adm.admAcao(req('adm', { acao: 'mover', itemId: 'b', direcao: 'cima' }));
  assert.equal(a.dados('fila/b').prioridade, 2); assert.equal(a.dados('fila/a').prioridade, 1);
  const r = await adm.admAcao(req('adm', { acao: 'inserir', videoId: 'bbbbbbbbbbb', posicao: 'fim' }));
  assert.equal(r.acao, 'enfileirou'); assert.equal(a.dados(`fila/${r.itemId}`).tipo, 'adm');
});
test('ADM: bootstrap só FIRST_ADMIN_UID, adicionar e remover sem remover a si mesmo', async () => {
  const a = ambiente(); const adm = a.carregar('admin');
  assert.equal((await adm.admEntrar(req('outro'))).admin, false);
  assert.equal((await adm.admEntrar(req('dono'))).admin, true);
  assert.equal((await adm.admEntrar(req('outro'))).admin, false);
  const novo = await adm.admAdicionar(req('dono', { email: 'balcao@example.test', nome: 'Balcão' }));
  assert.equal(novo.criado, true);
  await assert.rejects(adm.admRemover(req('dono', { uid: 'dono' })), { code: 'failed-precondition' });
  await adm.admRemover(req('dono', { uid: novo.uid })); assert.equal(a.colecao('admins').length, 1);
});
test('playlists: ranking exclui casa, janela semana/mês, CRUD manual e fallback da ativa', async () => {
  const agora = Date.now();
  const a = ambiente({ 'fila/a': musica('gratis', { status: 'tocada', terminouEm: agora - 1000 }), 'fila/b': musica('topo', { status: 'tocada', terminouEm: agora - 8 * 86400000, videoId: 'bbbbbbbbbbb' }), 'fila/c': musica('gratis', { tipo: 'casa', status: 'tocada', terminouEm: agora - 1000, videoId: 'ccccccccccc' }) });
  const adm = a.carregar('admin'); await adm.recalcularPlaylists();
  assert.equal(a.dados('playlistsCasa/auto_semana').itens.length, 1);
  assert.equal(a.dados('playlistsCasa/auto_mes').itens.length, 2);
  const p = await adm.admAcao(req('adm', { acao: 'salvarPlaylist', nome: 'Sexta', itens: [{ videoId: 'ddddddddddd' }] }));
  await adm.admAcao(req('adm', { acao: 'playlistAtiva', id: p.id }));
  await adm.admAcao(req('adm', { acao: 'excluirPlaylist', id: p.id }));
  assert.equal(a.dados('config/geral').playlistAtiva, 'auto_semana');
  await assert.rejects(adm.admAcao(req('adm', { acao: 'excluirPlaylist', id: 'auto_mes' })), { code: 'permission-denied' });
});
test('proximaDaFila cria casa e evita repetir dentro de duas horas', async () => {
  const v = musica('gratis', { videoId: 'bbbbbbbbbbb' });
  const a = ambiente({ 'playlistsCasa/auto_semana': { itens: [v] } }); const adm = a.carregar('admin');
  await adm.playerEvento(req('adm', { tipo: 'proxima' }));
  const id = a.dados('player/estado').itemAtualId;
  assert.equal(a.dados(`fila/${id}`).tipo, 'casa');
  await adm.playerEvento(req('adm', { tipo: 'inicio', itemId: id }));
  await adm.playerEvento(req('adm', { tipo: 'fim', itemId: id }));
  assert.equal(a.dados('player/estado').itemAtualId, null);
});

test('evento proxima reenviado com itemId null não abandona a casa recém-selecionada', async () => {
  const a = ambiente({ 'playlistsCasa/auto_semana': { itens: [musica('gratis')] } });
  const adm = a.carregar('admin');
  await Promise.all([adm.playerEvento(req('adm', { tipo: 'proxima', itemId: null })), adm.playerEvento(req('adm', { tipo: 'proxima', itemId: null }))]);
  assert.equal(a.colecao('fila').length, 1);
  assert.ok(a.dados('player/estado').itemAtualId);
});
test('webhook sempre responde 200 mesmo com ID inválido ou dados incompletos', async () => {
  const a = ambiente(); const pix = a.carregar('pix'); let codigo; let texto;
  const res = { status(c) { codigo = c; return this; }, send(t) { texto = t; } };
  await pix.webhookPix({ body: { data: { id: 'abc' } }, query: {} }, res);
  assert.equal(codigo, 200); assert.equal(texto, 'ok');
  await pix.webhookPix({ body: { data: { id: 123 } }, query: {} }, res);
  assert.equal(codigo, 200);
});
