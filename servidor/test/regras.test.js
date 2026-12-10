'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { TIPOS, extrairVideoId, filtrarResultado, validarPedido, decidirPedido, escolherProxima, escolherDaCasa } = require('../src/regras');
const AGORA = 1800000000000;
const video = { videoId: 'aaaaaaaaaaa', titulo: 'Uma música', canal: 'Canal', duracaoSeg: 240, thumbUrl: '' };
const usuario = { perfilCompleto: true, bloqueado: false, creditos: 10, ultimoGratisEm: null };
const item = (tipo, id = tipo, ordem = 1) => ({ ...video, ...TIPOS[tipo], id, tipo, uid: 'outro', ordem, status: 'na_fila' });
const validar = (extra = {}) => validarPedido({ video, tipo: 'gratis', usuario, uid: 'eu', agora: AGORA, ...extra });
const decidir = (tipo, atualTipo, extra = {}) => decidirPedido({ tipo, atual: { ...item(atualTipo), status: 'tocando' }, estado: { itemAtualId: 'atual', pagasSeguidas: 0 }, agora: AGORA, ...extra });
function recusa(fn, codigo, mensagem) {
  assert.throws(fn, (e) => e.code === codigo && (!mensagem || mensagem.test(e.message)));
}
test('aceite 2: grátis no fim; recusa antes dos cinco minutos e libera no limite', () => {
  assert.equal(validar().custo, 0);
  assert.equal(decidir('gratis', 'gratis').acao, 'enfileirar');
  assert.equal(escolherProxima([item('gratis', 'nova', 2), item('gratis', 'antiga', 1)]).id, 'antiga');
  recusa(() => validar({ usuario: { ...usuario, ultimoGratisEm: AGORA - 60000 } }), 'resource-exhausted', /4:00/);
  assert.equal(validar({ usuario: { ...usuario, ultimoGratisEm: AGORA - 300000 } }).custo, 0);
});
test('grátis: segundos restantes e limite opcional por pessoa', () => {
  recusa(() => validar({ usuario: { ...usuario, ultimoGratisEm: AGORA - 299001 } }), 'resource-exhausted', /0:01/);
  const fila = [{ ...item('gratis'), uid: 'eu', videoId: 'bbbbbbbbbbb' }];
  validar({ fila });
  recusa(() => validar({ fila, config: { maxGratisNaFilaPorPessoa: 1 } }), 'resource-exhausted');
});
test('aceite 3: topo antes de grátis, topo por ordem; três antes dos topo', () => {
  const fila = [item('gratis', 'gratis', 1), item('topo', 'topo2', 3), item('topo', 'topo1', 2)];
  assert.equal(escolherProxima(fila).id, 'topo1');
  assert.equal(escolherProxima(fila.filter((x) => x.id !== 'topo1')).id, 'topo2');
  assert.equal(escolherProxima([...fila, item('agora')]).tipo, 'agora');
  assert.equal(decidir('topo', 'gratis').acao, 'enfileirar');
});
test('aceite 4: três cortam grátis e topo, com proteção três', () => {
  for (const tipo of ['gratis', 'topo']) {
    const d = decidir('agora', tipo);
    assert.equal(d.acao, 'cortar'); assert.equal(d.protecao, 3); assert.equal(d.custo, 3);
  }
});
test('aceite 5: três nunca cortam três ou cinco', () => {
  assert.equal(decidir('agora', 'agora').acao, 'enfileirar');
  assert.equal(decidir('agora', 'derrubar').acao, 'enfileirar');
});
test('aceite 6: cinco cortam três e nunca cortam cinco', () => {
  assert.equal(decidir('derrubar', 'agora').acao, 'cortar');
  const d = decidir('derrubar', 'derrubar');
  assert.equal(d.acao, 'enfileirar'); assert.equal(d.prioridade, 4); assert.equal(d.protecao, 5);
});
test('aceite 7: cliente só pode escolher os quatro pedidos previstos', () => {
  for (const tipo of ['pular', 'adm', 'casa', '__proto__']) recusa(() => validar({ tipo }), 'invalid-argument');
});
test('aceite 8: três protegidas forçam melhor normal e impedem novo corte', () => {
  const fila = [item('derrubar'), item('agora'), item('gratis'), item('topo')];
  const estado = { itemAtualId: 'atual', pagasSeguidas: 3 };
  assert.equal(escolherProxima(fila, estado).tipo, 'topo');
  assert.equal(escolherProxima(fila, { pagasSeguidas: 2 }).tipo, 'derrubar');
  assert.equal(decidir('derrubar', 'agora', { estado, fila }).acao, 'enfileirar');
  assert.equal(decidir('agora', 'gratis', { estado, fila }).acao, 'enfileirar');
  assert.equal(escolherProxima(fila, estado, { maxPagasSeguidas: 0 }).tipo, 'derrubar');
});
test('proteção contra domínio só atua quando existe normal esperando', () => {
  assert.equal(escolherProxima([item('agora')], { pagasSeguidas: 8 }).tipo, 'agora');
  assert.equal(decidir('derrubar', 'agora', { estado: { itemAtualId: 'a', pagasSeguidas: 3 }, fila: [] }).acao, 'cortar');
});
test('aceite 9: recusa vinte minutos; aceita oito minutos e duração desconhecida', () => {
  recusa(() => validar({ video: { ...video, duracaoSeg: 1200 } }), 'failed-precondition');
  validar({ video: { ...video, duracaoSeg: 480 } });
  validar({ video: { ...video, duracaoSeg: null } });
  assert.equal(filtrarResultado({ ...video, embeddable: false }).permitido, false);
});
test('palavras bloqueadas sem diferenciar maiúsculas', () => {
  assert.equal(filtrarResultado({ ...video, titulo: 'Mix PROIBIDO ao vivo' }, { palavrasBloqueadas: ['proibido'] }).permitido, false);
  assert.equal(filtrarResultado(video).permitido, true);
});
test('repetição: histórico recente e fila/atual mesmo antigos', () => {
  for (const status of ['tocada', 'cortada', 'tirada']) recusa(() => validar({ historico: [{ ...video, status, criadoEm: AGORA - 1000 }] }), 'already-exists');
  for (const status of ['na_fila', 'tocando']) recusa(() => validar({ fila: [{ ...video, status, criadoEm: AGORA - 86400000 }] }), 'already-exists');
  for (const status of ['erro', 'vetada']) validar({ historico: [{ ...video, status, criadoEm: AGORA - 1000 }] });
  validar({ historico: [{ ...video, status: 'tocada', criadoEm: AGORA - 3600000 }] });
});
test('fila cheia: recusa grátis e permite todos os pagos', () => {
  const fila = Array.from({ length: 30 }, (_, n) => ({ ...item('gratis', String(n)), videoId: 'bbbbbbbbbbb' }));
  recusa(() => validar({ fila }), 'resource-exhausted');
  for (const tipo of ['topo', 'agora', 'derrubar']) validar({ tipo, fila });
});
test('saldo, bloqueio e perfil são validados', () => {
  recusa(() => validar({ tipo: 'derrubar', usuario: { ...usuario, creditos: 4 } }), 'failed-precondition');
  recusa(() => validar({ usuario: { ...usuario, bloqueado: true } }), 'permission-denied');
  recusa(() => validar({ usuario: { ...usuario, perfilCompleto: false } }), 'failed-precondition');
});
test('regra extra: qualquer pedido inicia sem atual mesmo havendo normal esperando', () => {
  for (const tipo of Object.keys(TIPOS)) assert.equal(decidirPedido({ tipo, agora: AGORA, estado: { itemAtualId: null, pagasSeguidas: 9 }, fila: [item('gratis')] }).acao, 'tocar');
});
test('regra extra: qualquer pedido corta casa, inclusive grátis/topo e limite atingido', () => {
  for (const tipo of Object.keys(TIPOS)) {
    const d = decidirPedido({ tipo, agora: AGORA, atual: { tipo: 'casa', protecao: -1 }, estado: { itemAtualId: 'casa', pagasSeguidas: 9 }, fila: [item('gratis')] });
    assert.equal(d.acao, 'cortar'); assert.equal(d.ordem, AGORA);
  }
});
test('aceite 11 (parte pura): depois de um três cortar, o segundo espera', () => {
  assert.equal(decidir('agora', 'gratis').acao, 'cortar');
  assert.equal(decidir('agora', 'agora').acao, 'enfileirar');
});
test('aceite 13 (parte pura): seleção mantém fila e ordem após reconexão', () => {
  const fila = [item('gratis', 'g', 1), item('topo', 't', 2)];
  const antes = JSON.stringify(fila);
  assert.equal(escolherProxima(fila).id, 't'); assert.equal(JSON.stringify(fila), antes);
  assert.equal(escolherProxima([]), null);
});
test('links válidos: youtu.be, watch, shorts, music, embed, live e ID', () => {
  for (const link of ['https://youtu.be/aaaaaaaaaaa?t=10', 'https://www.youtube.com/watch?list=X&v=aaaaaaaaaaa', 'https://youtube.com/shorts/aaaaaaaaaaa', 'https://music.youtube.com/watch?v=aaaaaaaaaaa', 'https://m.youtube.com/embed/aaaaaaaaaaa', 'youtube.com/live/aaaaaaaaaaa', 'aaaaaaaaaaa']) assert.equal(extrairVideoId(link), 'aaaaaaaaaaa');
  for (const link of ['https://youtube.com.evil.test/watch?v=aaaaaaaaaaa', 'https://evil.test/youtu.be/aaaaaaaaaaa', 'https://youtube.com/watch?v=curto', 'javascript:aaaaaaaaaaa', null]) assert.equal(extrairVideoId(link), null);
});
test('casa: sorteio, janela de duas horas e fallbacks', () => {
  const playlists = { manual: { itens: [video] }, auto_semana: { itens: [{ ...video, videoId: 'bbbbbbbbbbb' }] }, auto_mes: { itens: [{ ...video, videoId: 'ccccccccccc' }] } };
  const historico = [{ ...video, status: 'cortada', iniciouEm: AGORA - 1000 }];
  assert.equal(escolherDaCasa(playlists, historico, { playlistAtiva: 'manual' }, AGORA, 0).videoId, 'bbbbbbbbbbb');
  assert.equal(escolherDaCasa(playlists, [{ ...video, status: 'tocada', terminouEm: AGORA - 7200000 }], { playlistAtiva: 'manual' }, AGORA, 0).videoId, 'aaaaaaaaaaa');
  assert.equal(escolherDaCasa({}, [], {}, AGORA, 0), null);
});
