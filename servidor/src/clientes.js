'use strict';

const { db, ref, timestamp } = require('./banco');
const { login, validarUsuario, lerConfig } = require('./acesso');
const { configurar, validarPedido, decidirPedido, filtrarResultado, falhar, ordenarFila } = require('./regras');
const { lerVideo, buscarVideos, videoDoLink } = require('./youtube');
const { carregarContexto, criarItem, gravarEstado, tocar, cortar, lancar, proximaDaFila } = require('./fila');

// Favoritos e "última visita" eram gravados direto pelo navegador no Firebase; agora passam por aqui.
async function favoritos(request) {
  const uid = login(request);
  const lista = request.data?.favoritos;
  if (!Array.isArray(lista) || lista.length > 30) falhar('invalid-argument', 'Até 30 favoritos.');
  const limpos = lista.map((v) => Object.fromEntries(['videoId', 'titulo', 'canal', 'duracaoSeg', 'thumbUrl'].map((k) => [k, typeof v?.[k] === 'string' ? v[k].slice(0, 300) : Number.isFinite(v?.[k]) ? v[k] : null])))
    .filter((v) => /^[\w-]{11}$/.test(v.videoId || ''));
  await ref('usuarios', uid).update({ favoritos: limpos });
  return { ok: true };
}
async function ultimoAcesso(request) {
  const uid = login(request);
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref('usuarios', uid));
    if (!s.exists) return;
    // Conta uma visita nova a cada 6 horas sem aparecer.
    const nova = Date.now() - (s.data().ultimoAcessoEm || 0) > 6 * 3600000;
    tx.update(s.ref, { ultimoAcessoEm: timestamp(), ...(nova ? { visitas: (s.data().visitas || 0) + 1 } : {}) });
  });
  return { ok: true };
}
async function buscar(request) {
  return buscarVideos(request.data?.termo, await lerConfig());
}
async function lerLink(request) {
  return { video: filtrarResultado(await videoDoLink(request.data?.url), await lerConfig()) };
}
async function pedir(request) {
  const uid = login(request);
  const d = request.data || {};
  const video = await lerVideo(d.videoId, d);
  const itemRef = db.collection('fila').doc();
  return db.runTransaction(async (tx) => {
    const ctx = await carregarContexto(tx, { uid, videoId: video.videoId });
    validarPedido({ video, tipo: d.tipo, usuario: ctx.usuario, uid, fila: [...ctx.fila, ...(ctx.atual ? [ctx.atual] : [])], historico: ctx.historico, config: ctx.config, agora: ctx.agora });
    const decisao = decidirPedido({ tipo: d.tipo, estado: ctx.estado, atual: ctx.atual, fila: ctx.fila, config: ctx.config, agora: ctx.agora });
    const { acao, ...campos } = decisao;
    const item = criarItem(video, { ...campos, tipo: d.tipo, uid, apelido: ctx.usuario.apelido, status: acao === 'enfileirar' ? 'na_fila' : 'tocando' }, ctx);
    const creditos = ctx.usuario.creditos - item.custo;
    const mudancas = { creditos };
    if (d.tipo === 'gratis') mudancas.ultimoGratisEm = ctx.em;
    tx.update(ref('usuarios', uid), mudancas);
    if (item.custo) lancar(tx, { uid, delta: -item.custo, saldoDepois: creditos, motivo: d.tipo, itemId: itemRef.id }, ctx.em, `pedido_${itemRef.id}`);
    tx.create(itemRef, item);
    if (acao === 'enfileirar') gravarEstado(tx, ctx);
    else {
      const extra = acao === 'cortar' ? cortar(tx, ctx, { uid, apelido: item.apelido }, { cliente: true, tipo: d.tipo }) : {};
      tocar(tx, ctx, itemRef.id, item, extra);
    }
    return { itemId: itemRef.id, acao: acao === 'enfileirar' ? 'enfileirou' : 'tocando', posicao: acao === 'enfileirar' ? ordenarFila([...ctx.fila, { ...item, id: itemRef.id }]).findIndex((x) => x.id === itemRef.id) + 1 : 0, creditos };
  });
}
async function tirarMinha(request) {
  const uid = login(request);
  return db.runTransaction(async (tx) => {
    const ctx = await carregarContexto(tx, { uid, avancar: true });
    validarUsuario(ctx.usuario);
    if (!ctx.atual || ctx.atual.uid !== uid) falhar('failed-precondition', 'Só é possível tirar a sua música que está tocando.');
    tx.update(ref('fila', ctx.atual.id), { status: 'tirada', terminouEm: ctx.em });
    return { estado: proximaDaFila(tx, ctx) };
  });
}
module.exports = { favoritos, ultimoAcesso, buscar, lerLink, pedir, tirarMinha };
