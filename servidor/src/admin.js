'use strict';

const { db, ref, timestamp } = require('./banco');
const { login, administrador, texto, documento, inteiro } = require('./acesso');
const { falhar, millis, extrairVideoId, filtrarResultado } = require('./regras');
const { lerVideo } = require('./youtube');
const { dados, carregarContexto, criarItem, gravarEstado, tocar, cortar, lancar, proximaDaFila, prepararReembolso, ordenarFila, PLAYER_PADRAO } = require('./fila');
const pix = require('./pix');
const contas = require('./contas');

async function admEntrar(request) {
  const uid = login(request);
  const s = ref('admins', uid).lerAgora();
  return s ? { admin: true, nome: s.nome, email: s.email } : { admin: false };
}
// Só um computador toca o som por vez. A posse é da sessão que assumiu por último.
async function playerAssumir(request) {
  const sessao = texto(request.data?.sessao, 'Sessão do player', 8, 200);
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref('player', 'estado'));
    const v = s.data() || {};
    if (!request.data?.forcar && v.playerSessao && v.playerSessao !== sessao && Date.now() - millis(v.ultimoSinalEm) < 15000) return { assumiu: false };
    const agora = Date.now();
    tx.set(ref('player', 'estado'), { ...PLAYER_PADRAO, ...v, playerSessao: sessao, ultimoSinalEm: agora, atualizadoEm: agora });
    return { assumiu: true };
  });
}
async function playerBatimento(request) {
  const d = request.data || {};
  const sessao = texto(d.sessao, 'Sessão do player', 8, 200);
  if (typeof d.segundoAtual !== 'number' || !Number.isFinite(d.segundoAtual) || d.segundoAtual < 0 || d.segundoAtual > 86400) falhar('invalid-argument', 'Tempo do player inválido.');
  if (typeof d.pausado !== 'boolean') falhar('invalid-argument', 'Estado de pausa inválido.');
  const volume = inteiro(Math.round(Number(d.volume)), 'Volume', 0, 100);
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref('player', 'estado'));
    const v = s.data() || {};
    // Outro computador assumiu: este para de mandar sinal (o painel percebe pela escuta do estado).
    if (v.playerSessao && v.playerSessao !== sessao) return { dono: false };
    const agora = Date.now();
    tx.set(ref('player', 'estado'), { ...PLAYER_PADRAO, ...v, segundoAtual: d.segundoAtual, pausado: d.pausado, volume, playerSessao: sessao, ultimoSinalEm: agora, atualizadoEm: agora });
    return { dono: true };
  });
}
async function playerEvento(request) {
  const d = request.data || {};
  if (!['inicio', 'fim', 'erro', 'proxima'].includes(d.tipo)) falhar('invalid-argument', 'Evento do player inválido.');
  if (d.segundo != null && (typeof d.segundo !== 'number' || !Number.isFinite(d.segundo) || d.segundo < 0 || d.segundo > 86400)) falhar('invalid-argument', 'Tempo do player inválido.');
  return db.runTransaction(async (tx) => {
    const ctx = await carregarContexto(tx, { avancar: d.tipo !== 'inicio' });
    if (d.tipo !== 'proxima' && (!ctx.estado.itemAtualId || d.itemId !== ctx.estado.itemAtualId)) return ctx.estado;
    if (d.tipo === 'proxima') {
      if (Object.hasOwn(d, 'itemId') && d.itemId !== ctx.estado.itemAtualId) return ctx.estado;
      if (ctx.estado.itemAtualId && ctx.agora - millis(ctx.estado.ultimoSinalEm) <= 30000) return ctx.estado;
      // Encerramos um item abandonado para não deixar dois documentos tocando.
      const reembolsar = await prepararReembolso(tx, ctx.atual);
      if (ctx.atual) tx.update(ref('fila', ctx.atual.id), { status: 'erro', motivoErro: 'Player sem sinal por mais de 30 segundos.', terminouEm: ctx.em });
      reembolsar();
      return proximaDaFila(tx, ctx);
    }
    if (d.tipo === 'inicio') {
      if (!ctx.atual) return ctx.estado;
      // Reenvio de início não reinicia o relógio nem o documento histórico.
      if (ctx.estado.iniciouEm) return ctx.estado;
      tx.update(ref('fila', ctx.atual.id), { iniciouEm: ctx.em });
      return gravarEstado(tx, ctx, { iniciouEm: ctx.em, segundoAtual: d.segundo || 0, ultimoSinalEm: ctx.em });
    }
    const reembolsar = d.tipo === 'erro' ? await prepararReembolso(tx, ctx.atual) : () => {};
    if (ctx.atual) tx.update(ref('fila', ctx.atual.id), { status: d.tipo === 'fim' ? 'tocada' : 'erro', terminouEm: ctx.em, ...(d.tipo === 'erro' ? { motivoErro: String(d.motivo || 'Vídeo indisponível.').slice(0, 500) } : {}) });
    reembolsar();
    return proximaDaFila(tx, ctx);
  });
}
function validarConfig(campos) {
  if (!campos || typeof campos !== 'object' || Array.isArray(campos)) falhar('invalid-argument', 'Informe as configurações.');
  const limites = {
    minutosEntreGratis: [0, 1440], maxGratisNaFilaPorPessoa: [0, 500], maxPagasSeguidas: [0, 100],
    duracaoMaxSeg: [1, 7200], janelaRepeticaoMin: [0, 43200], filaMax: [1, 500], bonusCadastro: [0, 10000], volumeMax: [0, 100],
  };
  const resultado = {};
  for (const [k, v] of Object.entries(campos)) {
    if (Object.hasOwn(limites, k)) resultado[k] = inteiro(v, k, ...limites[k]);
    else if (k === 'pixHabilitado') {
      if (typeof v !== 'boolean') falhar('invalid-argument', 'pixHabilitado deve ser verdadeiro ou falso.');
      resultado[k] = v;
    } else if (k === 'palavrasBloqueadas') {
      if (!Array.isArray(v) || v.length > 100) falhar('invalid-argument', 'Informe até 100 palavras bloqueadas.');
      resultado[k] = [...new Set(v.map((x) => texto(x, 'Palavra bloqueada', 1, 100).toLocaleLowerCase('pt-BR')))];
    } else if (k === 'pacotesPix') {
      if (!Array.isArray(v) || !v.length || v.length > 20) falhar('invalid-argument', 'Informe de 1 a 20 pacotes Pix.');
      resultado[k] = [...new Set(v.map((x) => inteiro(x, 'Pacote Pix', 1, 10000)))].sort((a, b) => a - b);
    } else if (k === 'playlistAtiva') resultado[k] = documento(v, 'Playlist');
    else if (k === 'nomeCasa') resultado[k] = texto(v, 'Nome da casa', 1, 100);
    else if (k === 'pixChave') resultado[k] = v === '' ? '' : texto(v, 'Chave Pix', 1, 77);
    else if (k === 'pixNome') resultado[k] = texto(v, 'Nome no Pix', 1, 25);
    else if (k === 'pixCidade') resultado[k] = texto(v, 'Cidade no Pix', 1, 15);
    else if (k === 'pixMaximo') resultado[k] = inteiro(v, 'Valor máximo do Pix', 1, 10000);
    else if (k === 'urlApp') {
      if (v !== '') {
        try {
          const u = new URL(v);
          if (u.username || u.password || !['http:', 'https:'].includes(u.protocol)) throw new Error();
        } catch { falhar('invalid-argument', 'Informe o endereço do aplicativo, começando com http:// ou https://.'); }
      }
      if (typeof v !== 'string' || v.length > 500) falhar('invalid-argument', 'URL do aplicativo inválida.');
      resultado[k] = v;
    } else falhar('invalid-argument', `Configuração desconhecida: ${k}.`);
  }
  return resultado;
}
async function recalcularPlaylists() {
  const agora = Date.now();
  const historico = await db.collection('fila').where('status', '==', 'tocada').where('terminouEm', '>=', timestamp(agora - 30 * 86400000)).orderBy('terminouEm', 'desc').get();
  const itens = dados(historico).filter((x) => x.tipo !== 'casa');
  const batch = db.batch();
  for (const [id, nome, dias] of [['auto_semana', 'Mais tocadas da semana', 7], ['auto_mes', 'Mais tocadas do mês', 30]]) {
    const contagem = new Map();
    for (const item of itens.filter((x) => millis(x.terminouEm) >= agora - dias * 86400000)) {
      const atual = contagem.get(item.videoId);
      if (atual) atual.total++;
      else contagem.set(item.videoId, { total: 1, video: Object.fromEntries(['videoId', 'titulo', 'canal', 'duracaoSeg', 'thumbUrl'].map((k) => [k, item[k] ?? null])) });
    }
    const videos = [...contagem.values()].sort((a, b) => b.total - a.total || a.video.videoId.localeCompare(b.video.videoId)).slice(0, 50).map((x) => x.video);
    batch.set(ref('playlistsCasa', id), { nome, tipo: id, itens: videos, atualizadaEm: timestamp(agora) });
  }
  await batch.commit();
  return { ok: true };
}
async function inserir(request, d) {
  if (!['agora', 'topo', 'fim'].includes(d.posicao)) falhar('invalid-argument', 'Escolha agora, topo ou fim.');
  const id = extrairVideoId(d.videoId || d.url);
  if (!id) falhar('invalid-argument', 'Informe um vídeo ou link válido.');
  const video = await lerVideo(id, d);
  const itemRef = db.collection('fila').doc();
  return db.runTransaction(async (tx) => {
    const ctx = await carregarContexto(tx);
    const permitido = filtrarResultado(video, ctx.config);
    if (!permitido.permitido) falhar('failed-precondition', permitido.motivo);
    const imediato = d.posicao === 'agora' || !ctx.estado.itemAtualId || ctx.atual?.tipo === 'casa';
    const reembolsar = imediato ? await prepararReembolso(tx, ctx.atual, request.auth.uid) : () => {};
    const primeiro = ctx.fila[0];
    const ultimo = ctx.fila.at(-1);
    const prioridade = d.posicao === 'topo' ? Math.max(2, primeiro?.prioridade || 0) : 1;
    const ordem = d.posicao === 'topo' ? Math.min(ctx.agora, primeiro?.ordem ?? ctx.agora) - 1 : d.posicao === 'fim' && ultimo ? Math.max(ctx.agora, ...ctx.fila.map((x) => x.ordem)) + 1 : ctx.agora;
    const item = criarItem(video, { tipo: 'adm', prioridade: d.posicao === 'fim' ? Math.min(1, ultimo?.prioridade ?? 1) : prioridade, ordem, status: imediato ? 'tocando' : 'na_fila' }, ctx);
    tx.create(itemRef, item);
    if (imediato) {
      cortar(tx, ctx, { uid: request.auth.uid, apelido: 'Balcão' });
      reembolsar();
      tocar(tx, ctx, itemRef.id, item);
    } else gravarEstado(tx, ctx);
    return { itemId: itemRef.id, acao: imediato ? 'tocando' : 'enfileirou' };
  });
}
async function admAcao(request) {
  const d = request.data || {};
  const adminUid = request.auth.uid;
  if (d.acao === 'recalcularPlaylists') return recalcularPlaylists();
  if (d.acao === 'inserir') return inserir(request, d);
  if (['vetar', 'mover', 'pular'].includes(d.acao)) {
    return db.runTransaction(async (tx) => {
      const ctx = await carregarContexto(tx, { avancar: d.acao === 'pular' });
      if (d.acao === 'pular') {
        const reembolsar = await prepararReembolso(tx, ctx.atual, adminUid);
        if (ctx.atual) tx.update(ref('fila', ctx.atual.id), { status: 'tirada', terminouEm: ctx.em });
        reembolsar();
        return { estado: proximaDaFila(tx, ctx) };
      }
      const id = documento(d.itemId, 'Pedido');
      const item = ctx.fila.find((x) => x.id === id);
      if (!item) {
        if (d.acao === 'vetar') return { ok: true }; // Reenvio de um veto já aplicado.
        falhar('failed-precondition', 'Este pedido não está mais na fila.');
      }
      if (d.acao === 'vetar') {
        const reembolsar = await prepararReembolso(tx, item, adminUid);
        tx.update(ref('fila', id), { status: 'vetada', terminouEm: ctx.em });
        reembolsar();
      } else {
        if (!['cima', 'baixo'].includes(d.direcao)) falhar('invalid-argument', 'Direção inválida.');
        const fila = ordenarFila(ctx.fila);
        const index = fila.findIndex((x) => x.id === id);
        const vizinho = fila[index + (d.direcao === 'cima' ? -1 : 1)];
        if (vizinho) {
          // Empate de millis recebe um desempate antes da troca, tornando o movimento visível.
          const ordemItem = item.ordem === vizinho.ordem ? item.ordem + (d.direcao === 'cima' ? 0.001 : -0.001) : item.ordem;
          tx.update(ref('fila', id), { prioridade: vizinho.prioridade, ordem: vizinho.ordem });
          tx.update(ref('fila', vizinho.id), { prioridade: item.prioridade, ordem: ordemItem });
        }
      }
      gravarEstado(tx, ctx);
      return { ok: true };
    });
  }
  if (['creditos', 'bloquear'].includes(d.acao)) {
    const uid = documento(d.uid, 'Usuário');
    return db.runTransaction(async (tx) => {
      const s = await tx.get(ref('usuarios', uid));
      if (!s.exists) falhar('not-found', 'Usuário não encontrado.');
      if (d.acao === 'bloquear') {
        if (typeof d.bloqueado !== 'boolean') falhar('invalid-argument', 'Informe o estado de bloqueio.');
        tx.update(s.ref, { bloqueado: d.bloqueado });
        return { ok: true };
      }
      const delta = inteiro(d.delta, 'Ajuste de créditos', -100000, 100000);
      const obs = texto(d.obs, 'Motivo do ajuste', 1, 500);
      if (!delta) falhar('invalid-argument', 'O ajuste deve ser diferente de zero.');
      const creditos = s.data().creditos + delta;
      if (!Number.isSafeInteger(creditos) || creditos < 0) falhar('failed-precondition', 'O saldo não pode ficar negativo.');
      tx.update(s.ref, { creditos });
      lancar(tx, { uid, delta, saldoDepois: creditos, motivo: 'ajuste_adm', adminUid, obs });
      return { creditos };
    });
  }
  if (d.acao === 'config') {
    const campos = validarConfig(d.campos);
    await db.runTransaction(async (tx) => {
      await tx.get(ref('config', 'geral'));
      if (campos.playlistAtiva && !(await tx.get(ref('playlistsCasa', campos.playlistAtiva))).exists) falhar('not-found', 'Playlist não encontrada.');
      tx.set(ref('config', 'geral'), campos, { merge: true });
    });
    return { ok: true };
  }
  if (d.acao === 'playlistAtiva') {
    const id = documento(d.id, 'Playlist');
    await db.runTransaction(async (tx) => {
      if (!(await tx.get(ref('playlistsCasa', id))).exists) falhar('not-found', 'Playlist não encontrada.');
      tx.set(ref('config', 'geral'), { playlistAtiva: id }, { merge: true });
    });
    return { ok: true };
  }
  if (d.acao === 'salvarPlaylist') {
    const id = d.id ? documento(d.id, 'Playlist') : db.collection('playlistsCasa').doc().id;
    if (['auto_semana', 'auto_mes'].includes(id)) falhar('permission-denied', 'As playlists automáticas são geradas pelo sistema.');
    const nome = texto(d.nome, 'Nome da playlist', 1, 100);
    if (!Array.isArray(d.itens) || d.itens.length > 50) falhar('invalid-argument', 'A playlist aceita até 50 músicas.');
    // Normalizamos cada vídeo no servidor e eliminamos duplicatas.
    const unicos = new Map();
    for (const item of d.itens) {
      const videoId = extrairVideoId(item?.videoId);
      if (!videoId) falhar('invalid-argument', 'A playlist contém um vídeo inválido.');
      if (!unicos.has(videoId)) unicos.set(videoId, item);
    }
    const itens = [];
    const entradas = [...unicos];
    for (let inicio = 0; inicio < entradas.length; inicio += 10) {
      const videos = await Promise.all(entradas.slice(inicio, inicio + 10).map(([videoId, fallback]) => lerVideo(videoId, fallback)));
      itens.push(...videos.map((video) => Object.fromEntries(['videoId', 'titulo', 'canal', 'duracaoSeg', 'thumbUrl'].map((k) => [k, video[k] ?? null]))));
    }
    await ref('playlistsCasa', id).set({ nome, tipo: 'manual', itens, atualizadaEm: timestamp() });
    return { id };
  }
  if (d.acao === 'excluirPlaylist') {
    const id = documento(d.id, 'Playlist');
    if (['auto_semana', 'auto_mes'].includes(id)) falhar('permission-denied', 'Não é possível excluir uma playlist automática.');
    await db.runTransaction(async (tx) => {
      const [p, c] = await Promise.all([tx.get(ref('playlistsCasa', id)), tx.get(ref('config', 'geral'))]);
      if (!p.exists) return;
      tx.delete(p.ref);
      if (c.data()?.playlistAtiva === id) tx.set(c.ref, { playlistAtiva: 'auto_semana' }, { merge: true });
    });
    return { ok: true };
  }
  if (d.acao === 'confirmarPagamento') return pix.confirmar(d.pagamentoId, adminUid);
  if (d.acao === 'cancelarPagamento') return pix.cancelar(d.pagamentoId, adminUid);
  if (d.acao === 'vender') return pix.venderNoBalcao(request);
  if (d.acao === 'validarWhatsapp') return contas.admValidarWhatsapp(adminUid, documento(d.uid, 'Usuário'));
  if (d.acao === 'senha') return contas.admSenha(request);
  falhar('invalid-argument', 'Ação do balcão desconhecida.');
}
async function admRemover(request) {
  const adminUid = request.auth.uid;
  const uid = documento(request.data?.uid, 'Administrador');
  if (uid === adminUid) falhar('failed-precondition', 'Você não pode remover o próprio acesso.');
  await db.runTransaction(async (tx) => {
    const admins = await tx.get(db.collection('admins'));
    if (!admins.docs.some((x) => x.id === adminUid)) falhar('permission-denied', 'Seu acesso de administrador foi removido.');
    if (!admins.docs.some((x) => x.id === uid)) return;
    if (admins.size <= 1) falhar('failed-precondition', 'Não é possível remover o último administrador.');
    tx.delete(ref('admins', uid));
  });
  return { ok: true };
}
module.exports = { admEntrar, playerAssumir, playerBatimento, playerEvento, admAcao, admAdicionar: contas.admAdicionar, admRemover, recalcularPlaylists, validarConfig };
