'use strict';

const { db, ref, timestamp } = require('./firebase');
const { login, validarUsuario, texto, lerConfig } = require('./acesso');
const { configurar, validarPedido, decidirPedido, filtrarResultado, falhar, ordenarFila } = require('./regras');
const { lerVideo, buscarVideos, videoDoLink } = require('./youtube');
const { carregarContexto, criarItem, gravarEstado, tocar, cortar, lancar, proximaDaFila } = require('./fila');

async function completarPerfil(request) {
  const uid = login(request);
  const d = request.data || {};
  const apelido = texto(d.apelido, 'Apelido', 2, 20);
  let whatsapp = texto(d.whatsapp, 'WhatsApp', 10, 20).replace(/\D/g, '');
  if (whatsapp.startsWith('55') && whatsapp.length > 11) whatsapp = whatsapp.slice(2);
  if (!/^\d{10,11}$/.test(whatsapp)) falhar('invalid-argument', 'Informe o WhatsApp com DDD.');
  const nascimento = texto(d.nascimento, 'Nascimento', 10, 10);
  const data = new Date(`${nascimento}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(nascimento) || !Number.isFinite(data.getTime()) || data.toISOString().slice(0, 10) !== nascimento || nascimento > new Date().toISOString().slice(0, 10) || nascimento < '1900-01-01') falhar('invalid-argument', 'Informe uma data de nascimento válida.');
  if (typeof d.aceitaMarketing !== 'boolean') falhar('invalid-argument', 'Informe sua escolha de consentimento.');
  return db.runTransaction(async (tx) => {
    const [s, conf] = await Promise.all([tx.get(ref('usuarios', uid)), tx.get(ref('config', 'geral'))]);
    const config = configurar(conf.data());
    const atual = s.data();
    const primeiro = !s.exists;
    const em = timestamp();
    const creditos = primeiro ? config.bonusCadastro : atual.creditos;
    tx.set(s.ref, {
      ...(primeiro ? { creditos, ultimoGratisEm: null, bloqueado: false, criadoEm: em, favoritos: [] } : {}),
      nome: String(request.auth.token.name || ''), email: String(request.auth.token.email || ''), fotoUrl: String(request.auth.token.picture || ''),
      apelido, whatsapp, nascimento, perfilCompleto: true,
      consentimentoMarketing: { aceito: d.aceitaMarketing, em, versaoTexto: 'v1' },
      ultimoAcessoEm: em, visitas: (atual?.visitas || 0) + 1,
    }, { merge: true });
    if (primeiro) lancar(tx, { uid, delta: creditos, saldoDepois: creditos, motivo: 'bonus_cadastro' }, em, `cadastro_${uid}`);
    return { creditos };
  });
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
module.exports = { completarPerfil, buscar, lerLink, pedir, tirarMinha };
