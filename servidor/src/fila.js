'use strict';

const { db, ref, timestamp } = require('./banco');
const { configurar, millis, ordenarFila, escolherProxima, escolherDaCasa, falhar } = require('./regras');
const dados = (snapshot) => snapshot.docs.map((s) => ({ ...s.data(), id: s.id }));
const PLAYER_PADRAO = { itemAtualId: null, item: null, iniciouEm: null, segundoAtual: 0, pausado: false, volume: 100, pagasSeguidas: 0, ultimoSinalEm: null, playerSessao: null, ultimoCorte: null };

// Todas as leituras são preparadas antes de qualquer escrita da transação.
async function carregarContexto(tx, { uid, videoId, avancar = false } = {}) {
  const agora = Date.now();
  const [config, estado, fila, usuario, historico] = await Promise.all([
    tx.get(ref('config', 'geral')), tx.get(ref('player', 'estado')),
    tx.get(db.collection('fila').where('status', '==', 'na_fila').orderBy('prioridade', 'desc').orderBy('ordem', 'asc')),
    uid ? tx.get(ref('usuarios', uid)) : null,
    videoId ? tx.get(db.collection('fila').where('videoId', '==', videoId)) : null,
  ]);
  const ctx = { agora, em: timestamp(agora), config: configurar(config.data()), estado: { ...PLAYER_PADRAO, ...estado.data() }, fila: dados(fila), usuario: usuario?.data() || null, historico: historico ? dados(historico) : [], atual: null };
  if (ctx.estado.itemAtualId) {
    const s = await tx.get(ref('fila', ctx.estado.itemAtualId));
    ctx.atual = s.exists ? { ...s.data(), id: s.id } : null;
  }
  if (avancar) {
    const ids = [...new Set([ctx.config.playlistAtiva, 'auto_semana', 'auto_mes'])];
    const [playlists, recentesInicio, recentesFim] = await Promise.all([
      Promise.all(ids.map((id) => tx.get(ref('playlistsCasa', id)))),
      tx.get(db.collection('fila').where('iniciouEm', '>=', timestamp(agora - 2 * 3600000))),
      tx.get(db.collection('fila').where('terminouEm', '>=', timestamp(agora - 2 * 3600000))),
    ]);
    ctx.playlists = Object.fromEntries(playlists.map((s) => [s.id, s.data() || {}]));
    ctx.recentes = [...dados(recentesInicio), ...dados(recentesFim), ...(ctx.atual ? [ctx.atual] : [])];
  }
  return ctx;
}
function copiarItem(item) {
  return Object.fromEntries(['videoId', 'titulo', 'canal', 'duracaoSeg', 'thumbUrl', 'apelido', 'uid', 'tipo', 'protecao'].map((k) => [k, item[k] ?? null]));
}
function criarItem(video, campos, ctx) {
  return { ...Object.fromEntries(['videoId', 'titulo', 'canal', 'duracaoSeg', 'thumbUrl'].map((k) => [k, video[k] ?? null])), uid: null, apelido: 'Balcão', custo: 0, protecao: 0, prioridade: 1, ordem: ctx.agora, status: 'na_fila', criadoEm: ctx.em, iniciouEm: null, terminouEm: null, cortadaPor: null, motivoErro: null, ...campos };
}
function gravarEstado(tx, ctx, campos = {}) {
  // Atualizações da fila também serializam pelo player. Conservamos o tempo estimado.
  let segundo = ctx.estado.segundoAtual || 0;
  if (ctx.estado.item && !ctx.estado.pausado && millis(ctx.estado.atualizadoEm)) segundo += Math.max(0, (ctx.agora - millis(ctx.estado.atualizadoEm)) / 1000);
  if (ctx.estado.item?.duracaoSeg) segundo = Math.min(segundo, ctx.estado.item.duracaoSeg);
  ctx.estado = { ...ctx.estado, segundoAtual: segundo, ...campos, atualizadoEm: ctx.em };
  tx.set(ref('player', 'estado'), ctx.estado);
  return ctx.estado;
}
function tocar(tx, ctx, id, item, extra = {}) {
  return gravarEstado(tx, ctx, { itemAtualId: id, item: copiarItem(item), iniciouEm: null, segundoAtual: 0, pagasSeguidas: item.protecao >= 3 ? (ctx.estado.pagasSeguidas || 0) + 1 : 0, ...extra });
}
function proximaDaFila(tx, ctx) {
  const proxima = escolherProxima(ctx.fila, ctx.estado, ctx.config);
  if (proxima) {
    tx.update(ref('fila', proxima.id), { status: 'tocando', iniciouEm: null });
    return tocar(tx, ctx, proxima.id, proxima);
  }
  const video = escolherDaCasa(ctx.playlists || {}, ctx.recentes || [], ctx.config, ctx.agora);
  if (video) {
    const doc = db.collection('fila').doc();
    const item = criarItem(video, { tipo: 'casa', apelido: 'EsquentaRadio', prioridade: 0, protecao: -1, status: 'tocando' }, ctx);
    tx.create(doc, item);
    return tocar(tx, ctx, doc.id, item);
  }
  return gravarEstado(tx, ctx, { itemAtualId: null, item: null, iniciouEm: null, segundoAtual: 0, pagasSeguidas: 0 });
}
function lancar(tx, { uid, delta, saldoDepois, motivo, ...extra }, em = timestamp(), id) {
  tx.create(id ? ref('transacoes', id) : db.collection('transacoes').doc(), { uid, delta, saldoDepois, motivo, ...extra, criadoEm: em });
}
async function prepararReembolso(tx, item, adminUid) {
  if (!item?.uid || !(item.custo > 0)) return () => {};
  const id = `reembolso_${item.id}`;
  const [usuario, lancamento] = await Promise.all([tx.get(ref('usuarios', item.uid)), tx.get(ref('transacoes', id))]);
  if (lancamento.exists) return () => {};
  if (!usuario.exists) falhar('failed-precondition', 'Não foi possível localizar o dono do pedido para reembolsar.');
  const saldoDepois = usuario.data().creditos + item.custo;
  if (!Number.isSafeInteger(saldoDepois) || saldoDepois < 0) falhar('failed-precondition', 'Saldo inválido para reembolso. Fale com o balcão.');
  return () => {
    tx.update(usuario.ref, { creditos: saldoDepois });
    lancar(tx, { uid: item.uid, delta: item.custo, saldoDepois, motivo: 'reembolso', itemId: item.id, ...(adminUid ? { adminUid } : {}) }, timestamp(), id);
  };
}
function cortar(tx, ctx, por, { cliente = false, tipo = 'adm' } = {}) {
  if (!ctx.atual) return {};
  tx.update(ref('fila', ctx.atual.id), { status: 'cortada', terminouEm: ctx.em, cortadaPor: por });
  if (cliente && ctx.atual.tipo !== 'casa') {
    return { ultimoCorte: { porApelido: por.apelido, cortadaApelido: ctx.atual.apelido, tipo, titulo: ctx.atual.titulo, em: ctx.em } };
  }
  return {};
}
module.exports = { PLAYER_PADRAO, dados, carregarContexto, criarItem, gravarEstado, tocar, proximaDaFila, lancar, prepararReembolso, cortar, ordenarFila };
